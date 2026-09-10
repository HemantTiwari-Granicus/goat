/**
 * Live classification: the same provider the fix path uses, selected at the same
 * seam, with every protection that path already had and the classify shell-pipe
 * lacked.
 *
 * **Which provider is `resolveInvoker`'s answer, not this file's.** It reads
 * `WCAG_BOT_PROVIDER` through `selectProvider`, so `cursor-agent` is a default,
 * never the only seat. Measured 2026-08-25: `WCAG_BOT_PROVIDER=claude-code wcag
 * classify --live` reached the Claude seat with no code change, first attempt,
 * $0.060242. The earlier wording here said `createCursorInvoker` was the only
 * spawn seam; that was stale, and cursor is suspended, so a reader who believed
 * it would go and build something that already exists.
 *
 * A read-only grant enforced by the selected provider — cursor's `--mode ask`,
 * or Claude Code's stronger `--tools ""` — plus process-group SIGTERM→SIGKILL,
 * settle-on-exit, an explicit timeout, and an empty scratch cwd asserted empty
 * before and after. Ticket prose stays behind `<<<TICKET` / `TICKET` via
 * `buildClassificationRequest`.
 *
 * The retry budget is the in-process `ClassificationSession` — one store for the
 * whole run, so exhausting it refuses rather than spawning a fresh CLI process
 * with a fresh budget (the headless pipe gap).
 */
import { tmpdir } from 'node:os';
import {
  ClassificationSession,
  MAX_ATTEMPTS,
  buildClassificationRequest,
  parseParameterFacts,
  type ParameterFacts,
  type Prediction,
  type SessionOutcome,
} from '@wcag-bot/inference';
import { sumInvocationTelemetry, type ClassifierAccounting } from '@wcag-bot/runner';
import { resolveCursorBinary } from './cursor.js';
import {
  captureProviderIdentity,
  formatProviderIdentity,
  type ProviderIdentity,
} from './provider-identity.js';
import { resolveInvoker, type InvokerResolution } from './provider-select.js';
import {
  allowUnknownProbe,
  preflightProviderProbe,
  type ProviderProbeResult,
} from './provider-probe.js';
import { CLASSIFY_SCRATCH_PREFIX, invokeInEmptyScratch, type ScratchInvokeFailure } from './scratch.js';
import {
  DEFAULT_MODEL_TIMEOUT_MS,
  type ModelInvocationTelemetry,
  type ModelInvoker,
} from './types.js';

/**
 * Step 1 spent nothing because no model was reached: the ticket key was blank,
 * the ticket text was blank, or the provider would not resolve. All three
 * refuse above the first `invoke`, so this is a claim and not a guess.
 */
const NO_MODEL_CALL: ClassifierAccounting = { kind: 'no-model-call' };

export interface LiveClassifyInput {
  readonly ticketKey: string;
  /** Verbatim ticket text. Fenced as data before it reaches the model. */
  readonly ticketText: string;
  /** Exact bytes of a separately supplied facts file; its digest is computed here. */
  readonly parameterFacts?: {
    readonly raw: string;
  };
}

export interface LiveClassifyConfig {
  /**
   * Defaults to whatever `resolveInvoker` selects — `WCAG_BOT_PROVIDER`, else
   * `cursor-agent`. Injected by tests, and injecting it bypasses selection
   * entirely: that is the test seam, and it is why `resolution` below is null
   * when this field is set.
   */
  readonly invoke?: ModelInvoker;
  /** Defaults to `$WCAG_BOT_CURSOR_BIN`, then `cursor-agent`. */
  readonly binary?: string;
  /** Defaults to `DEFAULT_MODEL_TIMEOUT_MS` (300 s). */
  readonly timeoutMs?: number;
  /** Where scratch cwds are created. Defaults to `os.tmpdir()`. */
  readonly scratchRoot?: string;
  /**
   * Run the empirical provider capability probe before the first model call.
   * Defaults to on when `WCAG_BOT_PROVIDER_PROBE` is set; off otherwise.
   * Tests that inject a stub leave this unset (or `false`).
   */
  readonly probe?: boolean;
  /** Injected identity for tests; otherwise captured once per call. */
  readonly identity?: ProviderIdentity;
}

/**
 * Every arm carries `accounting`, required, in the runner's own vocabulary.
 *
 * Required on the two failure arms as well as the accepted one: a classification
 * that was refused still spent whatever the model charged to refuse it, and the
 * probe's own call — measured at roughly 15 000 effective tokens — is spent
 * before any of the three arms can be reached. It is the runner's
 * `ClassifierAccounting` rather than a local shape so that wiring `classifyLive`
 * behind `deps.classify` is a field copy and not a translation.
 */
export type LiveClassifyAccepted = {
  readonly status: 'accepted';
  readonly prediction: Prediction;
  readonly attemptsUsed: number;
  readonly accounting: ClassifierAccounting;
  readonly providerIdentity?: ProviderIdentity;
  readonly parameterFacts?: ParameterFacts;
  readonly parameterFactsApplied?: boolean;
};

export type LiveClassifyEscalated = {
  readonly status: 'escalate';
  readonly prediction?: Prediction;
  readonly reason: string;
  readonly attemptsUsed: number;
  readonly accounting: ClassifierAccounting;
  readonly refusal?: SessionOutcome['refusal'];
  readonly providerIdentity?: ProviderIdentity;
  readonly parameterFacts?: ParameterFacts;
  readonly parameterFactsApplied?: false;
};

export type LiveClassifyModelFailed = ScratchInvokeFailure & {
  readonly status: 'model-failed';
  readonly attemptsUsed: number;
  readonly accounting: ClassifierAccounting;
  readonly providerIdentity?: ProviderIdentity;
  readonly parameterFacts?: ParameterFacts;
  readonly parameterFactsApplied?: false;
  /** Set when the failure is a blocked provider-probe preflight. */
  readonly probe?: ProviderProbeResult;
};

export type LiveClassifyResult = LiveClassifyAccepted | LiveClassifyEscalated | LiveClassifyModelFailed;

/**
 * Classify one ticket by invoking the host model in-process.
 *
 * Same catalogue validation and abstention rules as `wcag classify --answer`;
 * the only change is *how* the answer is obtained.
 */
export async function classifyLive(
  input: LiveClassifyInput,
  config: LiveClassifyConfig = {},
): Promise<LiveClassifyResult> {
  const ticketKey = input.ticketKey.trim();
  if (ticketKey === '') {
    return {
      status: 'escalate',
      reason:
        'ticketKey is required and must not be empty — the retry budget is per ticket, ' +
        'so an unnamed ticket has no budget to keep',
      attemptsUsed: 0,
      accounting: NO_MODEL_CALL,
    };
  }
  if (input.ticketText.trim() === '') {
    return {
      status: 'escalate',
      reason:
        'ticket text is required for --live classification. Without it there is nothing to ' +
        'fence as data, and the model would be classifying an empty string.',
      attemptsUsed: 0,
      accounting: NO_MODEL_CALL,
    };
  }

  let parameterFacts: ParameterFacts | undefined;
  if (input.parameterFacts) {
    const parsedFacts = parseParameterFacts(input.parameterFacts.raw, ticketKey);
    if (!parsedFacts.ok) {
      return {
        status: 'escalate',
        reason: `parameter facts refused before model invocation: ${parsedFacts.reason}`,
        attemptsUsed: 0,
        accounting: NO_MODEL_CALL,
      };
    }
    parameterFacts = parsedFacts.facts;
  }

  // Same selection point as the fix path, so `wcag classify --live` and
  // `wcag run` can never disagree about which provider they are talking to. An
  // injected `invoke` bypasses it: that is the test seam.
  const resolution: InvokerResolution | null =
    config.invoke === undefined
      ? resolveInvoker(config.binary === undefined ? {} : { binary: config.binary })
      : null;
  if (resolution !== null && !resolution.ok) {
    // Reported through the existing `model-failed` arm rather than a new one:
    // from the caller's side this is the same fact — no model was reached and
    // nothing about the ticket was learned — and the detail names the config
    // error, so a second result shape would buy nothing but a second thing to
    // handle.
    return {
      status: 'model-failed',
      attemptsUsed: 0,
      accounting: NO_MODEL_CALL,
      telemetry: null,
      ok: false,
      kind: 'invoke-failed',
      result: {
        ok: false,
        kind: 'spawn-failed',
        detail:
          `[provider-unresolved] ${resolution.reason} ` +
          `(missing: ${resolution.missing.join('; ')})`,
      },
      ...(parameterFacts ? { parameterFacts, parameterFactsApplied: false as const } : {}),
    };
  }

  const binary = resolution?.ok === true ? resolution.binary : resolveCursorBinary(config.binary);
  const invoke = config.invoke ?? (resolution as Extract<InvokerResolution, { ok: true }>).invoke;
  const timeoutMs = config.timeoutMs ?? DEFAULT_MODEL_TIMEOUT_MS;
  const scratchRoot = config.scratchRoot ?? tmpdir();
  // A stub invoker must not force a real `--version` spawn (tests, offline CI).
  const providerIdentity =
    config.identity ??
    (config.invoke !== undefined
      ? {
          binary,
          absolutePath: null,
          version: null,
          capturedAt: new Date().toISOString(),
        }
      : await captureProviderIdentity({ binary }));

  /**
   * Everything this call has spent, folded as it goes.
   *
   * `null` means no model has been reached *yet* — distinct from "reached and
   * unaccounted", which is an `unavailable` telemetry value inside the fold.
   * `sumInvocationTelemetry` is what makes the fold safe across the retry:
   * attempt 1's tokens are spent whether or not attempt 2 answered, and if
   * either attempt went unaccounted the total says so instead of quietly
   * reporting the half it does know as if it were the whole.
   */
  let spent: ModelInvocationTelemetry | null = null;
  let modelCalls = 0;
  const spend = (telemetry: ModelInvocationTelemetry | null): void => {
    if (telemetry === null) return;
    modelCalls += 1;
    spent = spent === null ? telemetry : sumInvocationTelemetry(spent, telemetry);
  };
  const accounting = (): ClassifierAccounting =>
    spent === null
      ? NO_MODEL_CALL
      : { kind: 'model-calls', model: binary, invocations: modelCalls, telemetry: spent };

  const probe = await preflightProviderProbe({
    invoke,
    binary,
    scratchRoot,
    timeoutMs: Math.min(timeoutMs, 60_000),
    identity: providerIdentity,
    invokeInjected: config.invoke !== undefined,
    ...(config.probe === undefined ? {} : { probe: config.probe }),
  });
  if (probe !== null) {
    // The probe is a real model call and its cost belongs to this
    // classification, whichever way its verdict goes.
    spend(probe.invocation);
    if (probe.verdict === 'fail') {
      return {
        status: 'model-failed',
        attemptsUsed: 0,
        accounting: accounting(),
        telemetry: probe.invocation,
        ok: false,
        kind: 'invoke-failed',
        result: {
          ok: false,
          kind: 'spawn-failed',
          detail:
            `provider capability probe FAIL — ${probe.reason} ` +
            `[${formatProviderIdentity(providerIdentity)}]`,
        },
        providerIdentity,
        probe,
        ...(parameterFacts ? { parameterFacts, parameterFactsApplied: false as const } : {}),
      };
    }
    if (probe.verdict === 'unknown' && !allowUnknownProbe()) {
      return {
        status: 'model-failed',
        attemptsUsed: 0,
        accounting: accounting(),
        telemetry: probe.invocation,
        ok: false,
        kind: 'invoke-failed',
        result: {
          ok: false,
          kind: 'spawn-failed',
          detail:
            `provider capability probe UNKNOWN — ${probe.reason} ` +
            `Model invocation blocked (set ${'WCAG_BOT_PROVIDER_PROBE_ALLOW_UNKNOWN'}=1 to warn-and-continue). ` +
            `[${formatProviderIdentity(providerIdentity)}]`,
        },
        providerIdentity,
        probe,
        ...(parameterFacts ? { parameterFacts, parameterFactsApplied: false as const } : {}),
      };
    }
  }

  const session = new ClassificationSession(ticketKey, parameterFacts);
  let prompt = buildClassificationRequest(input.ticketText, parameterFacts);

  // Bounded by MAX_ATTEMPTS inside ClassificationSession: only an unreadable
  // envelope buys a second turn, then escalate. The loop cannot run forever.
  for (let turn = 0; turn < MAX_ATTEMPTS + 1; turn++) {
    const invoked = await invokeInEmptyScratch(
      invoke,
      prompt,
      timeoutMs,
      scratchRoot,
      CLASSIFY_SCRATCH_PREFIX,
    );
    spend(invoked.telemetry);
    if (!invoked.ok) {
      return {
        status: 'model-failed',
        attemptsUsed: session.attempts,
        accounting: accounting(),
        providerIdentity,
        ...(parameterFacts ? { parameterFacts, parameterFactsApplied: false as const } : {}),
        ...invoked,
      };
    }

    const outcome = session.submit(invoked.reply);
    if (outcome.status === 'accepted') {
      return {
        status: 'accepted',
        prediction: outcome.prediction!,
        attemptsUsed: session.attempts,
        accounting: accounting(),
        providerIdentity,
        ...(parameterFacts
          ? {
              parameterFacts,
              parameterFactsApplied: outcome.prediction?.key === parameterFacts.candidateKey,
            }
          : {}),
      };
    }
    if (outcome.status === 'retry') {
      prompt =
        `${outcome.retryInstruction ?? ''}\n\n---\n\n${buildClassificationRequest(input.ticketText, parameterFacts)}`;
      continue;
    }
    return {
      status: 'escalate',
      attemptsUsed: session.attempts,
      accounting: accounting(),
      reason: outcome.reason ?? 'refused',
      providerIdentity,
      ...(outcome.prediction ? { prediction: outcome.prediction } : {}),
      ...(outcome.refusal ? { refusal: outcome.refusal } : {}),
      ...(parameterFacts ? { parameterFacts, parameterFactsApplied: false as const } : {}),
    };
  }

  return {
    status: 'escalate',
    attemptsUsed: session.attempts,
    accounting: accounting(),
    reason: `classification of ${ticketKey} exhausted the attempt budget without a terminal outcome`,
    providerIdentity,
    ...(parameterFacts ? { parameterFacts, parameterFactsApplied: false as const } : {}),
  };
}

export { CLASSIFY_SCRATCH_PREFIX, invokeInEmptyScratch } from './scratch.js';
