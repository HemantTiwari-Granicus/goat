/**
 * Live classification: the same `createCursorInvoker` the fix path uses, with
 * every protection that path already had and the classify shell-pipe lacked.
 *
 * `--mode ask` (read-only), process-group SIGTERM→SIGKILL, settle-on-exit, an
 * explicit timeout, and an empty scratch cwd asserted empty before and after.
 * Ticket prose stays behind `<<<TICKET` / `TICKET` via `buildClassificationRequest`.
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
  type Prediction,
  type SessionOutcome,
} from '@wcag-bot/inference';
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
  type ModelInvoker,
} from './types.js';

export interface LiveClassifyInput {
  readonly ticketKey: string;
  /** Verbatim ticket text. Fenced as data before it reaches the model. */
  readonly ticketText: string;
}

export interface LiveClassifyConfig {
  /** Defaults to `createCursorInvoker` — the only spawn seam. Injected by tests. */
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

export type LiveClassifyAccepted = {
  readonly status: 'accepted';
  readonly prediction: Prediction;
  readonly attemptsUsed: number;
  readonly providerIdentity?: ProviderIdentity;
};

export type LiveClassifyEscalated = {
  readonly status: 'escalate';
  readonly prediction?: Prediction;
  readonly reason: string;
  readonly attemptsUsed: number;
  readonly refusal?: SessionOutcome['refusal'];
  readonly providerIdentity?: ProviderIdentity;
};

export type LiveClassifyModelFailed = ScratchInvokeFailure & {
  readonly status: 'model-failed';
  readonly attemptsUsed: number;
  readonly providerIdentity?: ProviderIdentity;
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
    };
  }
  if (input.ticketText.trim() === '') {
    return {
      status: 'escalate',
      reason:
        'ticket text is required for --live classification. Without it there is nothing to ' +
        'fence as data, and the model would be classifying an empty string.',
      attemptsUsed: 0,
    };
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
      ok: false,
      kind: 'invoke-failed',
      result: {
        ok: false,
        kind: 'spawn-failed',
        detail:
          `[provider-unresolved] ${resolution.reason} ` +
          `(missing: ${resolution.missing.join('; ')})`,
      },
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
    if (probe.verdict === 'fail') {
      return {
        status: 'model-failed',
        attemptsUsed: 0,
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
      };
    }
    if (probe.verdict === 'unknown' && !allowUnknownProbe()) {
      return {
        status: 'model-failed',
        attemptsUsed: 0,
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
      };
    }
  }

  const session = new ClassificationSession(ticketKey);
  let prompt = buildClassificationRequest(input.ticketText);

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
    if (!invoked.ok) {
      return {
        status: 'model-failed',
        attemptsUsed: session.attempts,
        providerIdentity,
        ...invoked,
      };
    }

    const outcome = session.submit(invoked.reply);
    if (outcome.status === 'accepted') {
      return {
        status: 'accepted',
        prediction: outcome.prediction!,
        attemptsUsed: session.attempts,
        providerIdentity,
      };
    }
    if (outcome.status === 'retry') {
      prompt =
        `${outcome.retryInstruction ?? ''}\n\n---\n\n${buildClassificationRequest(input.ticketText)}`;
      continue;
    }
    return {
      status: 'escalate',
      attemptsUsed: session.attempts,
      reason: outcome.reason ?? 'refused',
      providerIdentity,
      ...(outcome.prediction ? { prediction: outcome.prediction } : {}),
      ...(outcome.refusal ? { refusal: outcome.refusal } : {}),
    };
  }

  return {
    status: 'escalate',
    attemptsUsed: session.attempts,
    reason: `classification of ${ticketKey} exhausted the attempt budget without a terminal outcome`,
    providerIdentity,
  };
}

export { CLASSIFY_SCRATCH_PREFIX, invokeInEmptyScratch } from './scratch.js';
