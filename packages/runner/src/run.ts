/**
 * `runTicket` — the spine. Ticket in, PR-ready patch or evidenced escalation out.
 *
 * PHASE5 §0's twelve steps as **ordinary control flow**: no agent framework, no
 * retry-until-success, no cleverness. CLAUDE.md settles that — fixed gates plus a
 * bounded pipeline is a function, and a function is what can be reasoned about
 * when it refuses.
 *
 * The invariant every step obeys: **a step that cannot proceed returns a typed
 * escalation carrying the evidence it collected.** Never a guess, never a silent
 * continue, never a default that stands in for an answer nobody gave. Seven of
 * the ten real tickets reach PR-READY and three escalate, and the three
 * escalations are the load-bearing half — RESULTS.md's central finding is that a
 * codemod handles *missing* behaviour well and *wrong* behaviour not at all, and
 * a runner that papered over that would ship the confident wrong fix instead.
 *
 * Only `PASS` + vacuity-guarded + G5-clean produces a patch.
 *
 * ## It requires a substrate that WATCHES SOURCE. Read this before pointing it
 * ## at a component library.
 *
 * Steps 9 and 10 write a patch, revert it, and re-read the **served** app to
 * check the defect comes back. Between the write and the read they wait, on the
 * stated assumption that *"a dev server rebuilds on its own schedule"* (see the
 * settle comment further down this file). That assumption is a **requirement**,
 * and it is not universally true.
 *
 * Measured 2026-08-25 on sv-mosaic: `packages/storybook` depends on
 * `@simpleview/sv-mosaic: workspace:*`, whose `exports` resolve to `dist/esm`,
 * and neither `vite.config.ts` nor `.storybook/main.ts` aliases the package to
 * `src`. Storybook serves **prebuilt** output, and `build:esm` is a manual step,
 * not a watch. Pointed at that project, this runner waits for a rebuild that
 * never happens and reports a fail-closed verdict against a fix that is real.
 *
 * **The direction is safe — a false FAIL, never a false pass — but the
 * diagnosis is wrong, and a reader would blame the fix.**
 *
 * Two ways to satisfy the requirement:
 *
 * 1. **Serve a watching substrate.** For mosaic that is `pnpm host:dev`, which
 *    runs `build:esm` and then the library's own `tspc --watch` alongside
 *    storybook. Plain `storybook dev` is not enough.
 * 2. **Use the acceptance harness instead.** `eval/mosaic/acceptance.mjs`
 *    rebuilds each arm itself, which is precisely why B3-minimal names it as
 *    the OracleRunner rather than reusing `wcag run`. That reasoning was not
 *    written down anywhere before 2026-08-25.
 *
 * A project's answer is recorded, per project, in
 * `@wcag-bot/project-profile`'s `ui.substrate.watchesSource` — a required field
 * with no default, because a default of `true` here is a claim nobody checked.
 */
import {
  checkScope,
  dispositionOfCause,
  dispositionOfRenderedRefusal,
  isAnyRefusalCause,
  isRefusalDisposition,
  resolveSubstrate,
  SpecValidationError,
  type AssertionSpec,
  type Substrate,
} from '@wcag-bot/assertion-spec';
import { compileFromKey, ACT_KEY_PREFIX, type CompileResult } from '@wcag-bot/gate0';
import {
  applySetup,
  createRegressionGate,
  createStandardGates,
  assertLandedOnRequestedOrigin,
  gateCoverageGaps,
  scanForRegression,
  toRegression,
  verify,
  type Gate,
  type GateResult,
  type PageSession,
  type RegressionScan,
  type VerifyResult,
  type RunDeclaration,
} from '@wcag-bot/a11y-verify';
import { resolveParams, resolutionNeedsPage } from './resolve.js';
import { createPlaywrightOpener } from './substrate.js';
import {
  CLASSIFIER_ANSWER_UNREADABLE,
  CLASSIFIER_DID_NOT_RETURN,
  mergeTelemetryInputs,
  summarizeRunTelemetry,
  telemetryInputFromClassifier,
  telemetryInputFromFixOutcome,
} from './telemetry.js';
import {
  PIPELINE_STEPS,
  UNMEASURED,
  UNMEASURED_RAW_TOKENS,
  type ClassifierAccounting,
  type Classification,
  type RawTokenUsage,
  type ApplyOutcome,
  type AssertionEvidence,
  type PatchApplier,
  type RevertOutcome,
  type Escalation,
  type EscalationBase,
  type FixAttempt,
  type FixOutcome,
  type FixRefusalDisposition,
  type FixRequest,
  type OpenedSubstrate,
  type Outcome,
  type Patch,
  type PrReady,
  type RegressionEvidence,
  type ResolvedParams,
  type RunResult,
  type RunTelemetryInput,
  type UnmeasuredSegment,
  type RunTicketDeps,
  type RunTicketInput,
  type ScopeEvidence,
  type StepName,
  type StepRecord,
  type TestHookEvidence,
  type VerdictEvidence,
} from './types.js';

const stepIndex = (name: StepName): number => PIPELINE_STEPS.indexOf(name) + 1;

/** F6's default bound on `deps.ledger`. Overridable via `deps.ledgerTimeoutMs`. */
const DEFAULT_LEDGER_TIMEOUT_MS = 5000;

/**
 * Recursively freeze a structured-clone of a value so a sink's mutation is
 * both impossible-in-effect (a frozen assignment is silently a no-op in
 * sloppy mode and throws in strict mode — ESM output is strict, so it throws,
 * and the caller here already treats a throwing sink as opaque) and loud.
 * Only ever called on `structuredClone`'s OWN output, which contains no
 * cycles it did not already have and no exotic objects `Object.freeze`
 * cannot handle.
 */
function deepFreeze<T>(value: T): T {
  if (value !== null && typeof value === 'object' && !Object.isFrozen(value)) {
    Object.freeze(value);
    for (const key of Object.keys(value as Record<string, unknown>)) {
      deepFreeze((value as Record<string, unknown>)[key]);
    }
  }
  return value;
}

/**
 * Call the ledger sink with a deep-frozen CLONE of the result, bounded by
 * `timeoutMs` — never the live object, and never allowed to hang the run
 * (F6). Two failure modes are folded into "the ledger produced nothing this
 * time", exactly like every other opaque-sink path in this file:
 *
 * - the sink throws, including by hitting the frozen clone (caught, same as
 *   before this fix);
 * - the sink's promise has not settled by `timeoutMs` (abandoned, and its
 *   eventual rejection — if any — is caught so it can never surface as an
 *   unhandled rejection).
 *
 * If `result` itself cannot be structurally cloned (no function in this
 * runner's data model should ever produce that, but the guarantee holds
 * regardless), the sink is not called at all — never a silent fallback to
 * handing it the live object, which is the one thing this exists to prevent.
 */
async function callLedgerSink(
  sink: (result: RunResult) => void | Promise<void>,
  result: RunResult,
  timeoutMs: number,
): Promise<void> {
  let clone: RunResult;
  try {
    clone = deepFreeze(structuredClone(result));
  } catch {
    // Non-cloneable payload: treated as a failed write, not a reason to fall
    // back to the live object.
    return;
  }

  const settled = (async () => {
    try {
      await sink(clone);
    } catch {
      // Opaque sink: the CLI/MCP boundary owns logging. Verification stays clean.
    }
  })();
  // Whichever way the race below resolves, `settled` must never surface an
  // unhandled rejection later — it cannot reject (the try/catch above), but
  // this stays defensive against a future change to that block.
  settled.catch(() => undefined);

  if (timeoutMs <= 0) return; // 0 (or negative): don't wait, but let it run.

  await new Promise<void>((resolveRace) => {
    let done = false;
    const finish = (): void => {
      if (done) return;
      done = true;
      resolveRace();
    };
    const timer = setTimeout(finish, timeoutMs);
    if (typeof (timer as { unref?: () => void }).unref === 'function') {
      (timer as { unref: () => void }).unref();
    }
    settled.then(finish, finish);
  });
}

/**
 * Step 10's two writes each get this long for the *served app* to reflect them —
 * see `RunTicketDeps.substrateSettleMs`, which overrides it, and `0` re-checks
 * once. Sized against the substrate this defect was measured on: live Apex
 * recompiles in ~500–800 ms, so 10 s is more than an order of magnitude of
 * headroom and still bounds a genuinely vacuous spec to one budget.
 */
const DEFAULT_SUBSTRATE_SETTLE_MS = 10_000;
/** Between re-checks. The re-check itself reloads, so this is only anti-spin. */
const SETTLE_INTERVAL_MS = 250;
/** Backstop against a frozen injected clock, never the intended stopping rule. */
const MAX_SETTLE_ATTEMPTS = 40;

const FIX_REFUSED_TICKET_ACTION =
  'A refusal is the product working. The baseline reproduced, so this ticket comes back ' +
  'with a verified defect and a stated reason no bounded transform covers it — that is ' +
  'a human fix, not a retry.';

const FIX_REFUSED_INFRASTRUCTURE_ACTION =
  'This refusal is infrastructure, not a ticket finding. No fix attempt completed against the code ' +
  'under test: fix the environment/provider issue named in the refusal reason, then retry this ticket.';

/**
 * What a triager reads when the reason names no cause either refusal vocabulary
 * publishes.
 *
 * It must not claim a human code fix is needed: nothing established that. The
 * baseline did reproduce, so the *defect* is real and stated either way, but who
 * owns the refusal is genuinely unknown here, and the two answers go to different
 * people. Saying so is the honest report, and it names the one thing that settles
 * it (make the fixer render its cause in brackets, the way both real providers
 * already do).
 */
const FIX_REFUSED_UNCLASSIFIED_ACTION =
  'The refusal reason names no cause this build can classify, so who owns it is unknown: it may ' +
  'be an environment problem that never reached the code, or a considered no about this ticket. ' +
  'Read the reason below before routing it — and if it came from a fixer you own, render its ' +
  'cause as a leading [cause] so the next run classifies itself.';

/**
 * Who owns a `FIX-REFUSED`, from the rendered reason string alone.
 *
 * The fallback route — see `refusalDispositionFromOutcome`, which is what step
 * 7 actually calls and which prefers `FixOutcome.cause` over this. Kept as its
 * own exported function for a producer that only ever has a string: a renderer
 * with no structured field, or a caller re-deriving a disposition from a
 * `reason` it read back out of storage.
 *
 * Two guards on one trust boundary, deliberately: `dispositionOfRenderedRefusal`
 * looks the token up in a `Map` rather than with `in` (a prototype key such as
 * `constructor` matched the old record and returned `Object`, a function in a
 * field typed `'infrastructure' | 'ticket' | null` — which `JSON.stringify` then
 * dropped, so the evidence block emitted no `disposition` key at all), and this
 * re-narrows the result at the point the runner consumes it. A `deps.fix` that
 * hands back a hostile reason string reaches both.
 *
 * Exported because it is the runner's boundary, and because a test can then prove
 * by execution that computing it touches no filesystem and imports nothing built:
 * see `test/disposition.test.ts`, which calls this in a child process where every
 * specifier containing `fix-agent` is made unresolvable.
 */
export function refusalDispositionFromReason(reason: string): FixRefusalDisposition | null {
  const disposition = dispositionOfRenderedRefusal(reason);
  return isRefusalDisposition(disposition) ? disposition : null;
}

/**
 * Who owns a `FIX-REFUSED` — **the one place precedence between the structured
 * field and the rendered string is decided.**
 *
 * `outcome.cause` wins whenever the producer set it, full stop: this function
 * never falls back to parsing `reason` once `cause` is present, even if the
 * cause turns out to be unmapped (`dispositionOfCause` then answers `null`,
 * same as an unrecognised bracket) — a producer that attaches a `cause` is
 * making a claim, and a fixer that hands back a reason string disagreeing with
 * its own structured field has a bug in the fixer, not something this function
 * should paper over by trusting the string instead. Only when `cause` is
 * **absent** does this fall back to `refusalDispositionFromReason`, for a
 * producer — `@wcag-bot/codemod`'s runner adapter, `@wcag-bot/fix-agent`'s
 * `renderRefusal` — that has not been updated to attach the field, or one like
 * the fallback fixer's composed two-provider reason that deliberately never
 * does.
 *
 * `isAnyRefusalCause` re-narrows before `dispositionOfCause` is even called —
 * the same "two guards on one trust boundary" shape as
 * `refusalDispositionFromReason` below, because `outcome` can arrive from a
 * `Fixer` written in plain JS with no compiler holding it to `AnyRefusalCause`
 * (`eval/phase5/fixer.mjs` is exactly that). `dispositionOfCause` alone would
 * already answer `null` for a value neither map publishes, so this changes no
 * outcome — it just means the boundary check that stands here does not depend
 * on trusting the type declaration a `.mjs` file cannot enforce.
 */
export function refusalDispositionFromOutcome(
  outcome: Extract<FixOutcome, { readonly ok: false }>,
): FixRefusalDisposition | null {
  if (outcome.cause !== undefined) {
    const disposition = isAnyRefusalCause(outcome.cause) ? dispositionOfCause(outcome.cause) : null;
    return isRefusalDisposition(disposition) ? disposition : null;
  }
  return refusalDispositionFromReason(outcome.reason);
}

/** What a settle cost, so the step trace and the escalations can state it. */
interface SettleResult {
  readonly result: VerifyResult;
  readonly attempts: number;
  readonly elapsedMs: number;
  /** Whether the substrate ever said the awaited thing. */
  readonly settled: boolean;
}

/** "…after 3 re-check(s) over 640ms" — only when it actually took waiting. */
function settleNote(s: SettleResult): string {
  return s.attempts === 1 ? '' : ` after ${s.attempts} re-check(s) over ${s.elapsedMs}ms`;
}

/** Where the substrate renders. Mirrors `substrateUrl` without needing a spec. */
function urlOf(substrate: Substrate): string {
  if (substrate.kind === 'component') {
    if (!substrate.harnessUrl) {
      throw new Error('component substrate is missing harnessUrl after resolution');
    }
    return substrate.harnessUrl;
  }
  return substrate.url;
}

/**
 * Verify against a navigation URL without putting that URL on the spec.
 *
 * When `harnessPath` carries identity, `parseSpec` rejects both path and URL on
 * the same substrate. The runner's patched-arm override navigates separately;
 * verify sees a URL-only substrate copy whose `specId` is unchanged.
 */
function specForVerify(target: AssertionSpec, url: string): AssertionSpec {
  if (target.substrate.kind !== 'component') return target;
  const { harnessPath: _identity, harnessUrl: _runtime, ...rest } = target.substrate;
  return { ...target, substrate: { ...rest, harnessUrl: url } };
}

/** Gate 0 compile input: path-only when identity is repo-relative. */
function substrateForCompile(substrate: Substrate): Substrate {
  if (substrate.kind === 'component' && substrate.harnessPath) {
    const { harnessUrl: _runtimeOnly, ...rest } = substrate;
    return rest;
  }
  return substrate;
}

/**
 * Validate a classifier's answer **and hand back a snapshot of it**.
 *
 * Two jobs, deliberately in one function, because splitting them is the defect.
 * Round 18c: a validator that inspects `answer.accounting` and then lets someone
 * else re-read `answer.accounting` is checking a *different read* from the one
 * that counts. A plain-JavaScript caller — and this repo's eval harnesses are
 * plain JavaScript — can hang a getter off any of these fields, pass validation
 * with a good number and serve a different one to the read a microsecond later.
 * Neither the validator nor the read-before-remove ordering can catch that,
 * because both are reads of a value the producer still controls.
 *
 * So every field is read **exactly once**, into a plain frozen object, and it is
 * that object the run accounts from. `answer.accounting` is never touched again.
 *
 * Returns `{ok: true, accounting}` with the snapshot, or `{ok: false, violation}`
 * with the sentence to escalate on. Every "no" is decided before step 1 removes
 * its unmeasured marker, so a rejected answer reports `unavailable` rather than
 * a confident zero.
 *
 * What it deliberately does not do: decide whether a number is *plausible*. It
 * rejects the impossible — negatives, non-finite, absent — and believes the
 * rest. A producer reporting 500 tokens when it spent 5,000 is not detectable
 * from here, and a validator that pretended otherwise would be the fake check
 * this repo refuses. Likewise `{kind: 'no-model-call'}` is believed: that is a
 * claim only the producer can make and only the producer can break.
 */
type ClassifierCheck =
  | { readonly ok: false; readonly violation: string }
  /** The answer said `ok`. Everything the run needs from it, already read. */
  | { readonly ok: true; readonly answered: true; readonly accounting: ClassifierAccounting; readonly classification: Classification }
  /** The answer was an abstention. Same deal. */
  | { readonly ok: true; readonly answered: false; readonly accounting: ClassifierAccounting; readonly reason: string; readonly code: string | undefined };

function checkClassifierAnswer(answer: unknown): ClassifierCheck {
  const no = (violation: string): ClassifierCheck => ({ ok: false, violation });

  if (typeof answer !== 'object' || answer === null) {
    return no(`the answer is ${answer === null ? 'null' : typeof answer}, not a ClassifierResult object`);
  }
  const a = answer as Record<string, unknown>;

  const ok = a['ok'];
  if (typeof ok !== 'boolean') {
    return no('`ok` is missing or is not a boolean, so neither arm of the union applies');
  }

  const accounting = readAccounting(a['accounting']);
  if (typeof accounting === 'string') return no(accounting);

  if (ok) {
    const classification = a['classification'];
    if (typeof classification !== 'object' || classification === null) {
      return no('`ok: true` with no `classification` object — the key the rest of the run compiles from');
    }
    const key = (classification as Record<string, unknown>)['key'];
    if (typeof key !== 'string' || key.trim() === '') {
      return no('`classification.key` is missing, blank, or not a string');
    }
    const params = (classification as Record<string, unknown>)['params'];
    if (typeof params !== 'object' || params === null) {
      return no('`classification.params` is missing or is not an object');
    }
    // Snapshotted for the same reason `accounting` is: `classification.key` was
    // re-read from the caller's object after validation until round 18d, so a
    // getter could pass the check with one key and hand the rest of the run a
    // different one to compile from — a wrong key is a confident fix to the
    // wrong problem, which is the worst output this system produces. `key` is a
    // primitive and is genuinely captured; `params` is spread, which reads each
    // own property once. A deep clone is deliberately not attempted: `params` is
    // an open record consumed by resolution, and cloning it would change what it
    // means. One level is what is claimed here.
    return {
      ok: true,
      answered: true,
      accounting,
      classification: { key, params: { ...(params as Record<string, unknown>) } as Classification['params'] },
    };
  }

  const reason = a['reason'];
  if (typeof reason !== 'string' || reason.trim() === '') {
    return no('`ok: false` with no `reason` — an abstention that does not say why is not an abstention');
  }
  const code = a['code'];
  return {
    ok: true,
    answered: false,
    accounting,
    reason,
    code: typeof code === 'string' && code !== '' ? code : undefined,
  };
}

/** A count of tokens or a number of dollars: real, finite, and not negative. */
const isCount = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;

const RAW_TOKEN_FIELDS = [
  'inputTokens',
  'outputTokens',
  'cacheReadTokens',
  'cacheWriteTokens',
] as const;

/**
 * Read the four token counters once each, or say what is wrong with them.
 *
 * Negative is rejected rather than tolerated: a negative counter does not merely
 * report a wrong total, it **subtracts from one**, so a single bad row can hide
 * another row's real spend. That is the one implausible value cheap enough to
 * rule out, and the only one this function claims to.
 */
function readRawTokens(v: unknown): RawTokenUsage | string {
  if (typeof v !== 'object' || v === null) return 'is not an object';
  const src = v as Record<string, unknown>;
  const out: Record<string, number> = {};
  for (const field of RAW_TOKEN_FIELDS) {
    const n = src[field];
    if (!isCount(n)) {
      return `has no usable \`${field}\` (it must be a finite number and not negative)`;
    }
    out[field] = n;
  }
  return out as unknown as RawTokenUsage;
}

/**
 * Read one measured-or-unavailable value once, whole.
 *
 * A status word has to carry the payload it promises. Round 18b:
 * `{status: 'measured'}` with no `value` used to pass, throw nothing, and come
 * out as `{status: 'measured', value: null}` beside `unmeasuredSegments: 0` — a
 * measurement label on nothing at all, and `null` sums as `0`. Round 18c adds
 * the other half of the `'unavailable'` arm: an absence that does not say how
 * many segments were missed, or why, is not an absence anyone can act on.
 */
function readTelemetryValue<T>(
  path: string,
  v: unknown,
  readPayload: (raw: unknown) => T | string,
): { readonly value: T | null; readonly status: 'measured' | 'unavailable'; readonly measuredValue: T; readonly unmeasuredSegments: number; readonly reasons: readonly string[] } | string {
  if (typeof v !== 'object' || v === null) {
    return `\`${path}\` is missing, so it states neither a measurement nor an absence`;
  }
  const src = v as Record<string, unknown>;
  const status = src['status'];

  if (status === 'measured') {
    const payload = readPayload(src['value']);
    if (typeof payload === 'string') {
      return `\`${path}\` says \`measured\` and its \`value\` ${payload}; a measurement label on an absent or impossible number is the confident zero this module exists to refuse`;
    }
    return { status: 'measured', value: payload, measuredValue: payload, unmeasuredSegments: 0, reasons: [] };
  }

  if (status === 'unavailable') {
    const partial = readPayload(src['measuredValue']);
    if (typeof partial === 'string') {
      return `\`${path}\` says \`unavailable\` and its \`measuredValue\` ${partial}, so the partial total it reports has nothing in it`;
    }
    const segments = src['unmeasuredSegments'];
    if (!isCount(segments) || segments < 1) {
      return `\`${path}\` says \`unavailable\` and counts ${JSON.stringify(segments)} unmeasured segments; an absence with no segment behind it is a measurement wearing the wrong label`;
    }
    const rawReasons = src['reasons'];
    if (!Array.isArray(rawReasons)) {
      return `\`${path}\` says \`unavailable\` and carries no \`reasons\` array, so nothing here says what went unrecorded`;
    }
    const reasons: string[] = [];
    for (const r of rawReasons) {
      if (typeof r !== 'string' || r.trim() === '') {
        return `\`${path}.reasons\` contains an entry that is not a non-empty string`;
      }
      reasons.push(r);
    }
    if (reasons.length === 0) {
      return `\`${path}.reasons\` is empty; an absence has to say what it could not see`;
    }
    return {
      status: 'unavailable',
      value: null,
      measuredValue: partial,
      unmeasuredSegments: segments,
      reasons,
    };
  }

  return `\`${path}.status\` is ${JSON.stringify(status)}; it must be 'measured' or 'unavailable'`;
}

/** Read the whole accounting object once, or say what is wrong with it. */
function readAccounting(accounting: unknown): ClassifierAccounting | string {
  if (typeof accounting !== 'object' || accounting === null) {
    return (
      '`accounting` is missing — it is required on both arms of ClassifierResult, and without it ' +
      'the model call that produced this answer has nowhere to be recorded'
    );
  }
  const acc = accounting as Record<string, unknown>;
  const kind = acc['kind'];
  if (kind === 'no-model-call') return { kind: 'no-model-call' };
  if (kind !== 'model-calls') {
    return `\`accounting.kind\` is ${JSON.stringify(kind)}; it must be 'no-model-call' or 'model-calls'`;
  }

  const model = acc['model'];
  if (typeof model !== 'string' || model.trim() === '') {
    return '`accounting.model` is missing or blank on a `model-calls` arm';
  }
  const invocations = acc['invocations'];
  if (!isCount(invocations)) {
    return '`accounting.invocations` is missing, negative, or not a finite number';
  }
  const telemetry = acc['telemetry'];
  if (typeof telemetry !== 'object' || telemetry === null) {
    return '`accounting.telemetry` is missing on a `model-calls` arm';
  }
  const t = telemetry as Record<string, unknown>;

  const rawTokens = readTelemetryValue('accounting.telemetry.rawTokens', t['rawTokens'], readRawTokens);
  if (typeof rawTokens === 'string') return rawTokens;
  const costUsd = readTelemetryValue('accounting.telemetry.costUsd', t['costUsd'], (raw) =>
    isCount(raw) ? raw : 'is not a finite number, or is negative',
  );
  if (typeof costUsd === 'string') return costUsd;

  // Rebuilt from the values already read. Nothing below points at the caller's
  // object any more, so a getter cannot serve one answer here and another later.
  return {
    kind: 'model-calls',
    model,
    invocations,
    telemetry: {
      rawTokens:
        rawTokens.status === 'measured'
          ? { status: 'measured', value: rawTokens.measuredValue }
          : {
              status: 'unavailable',
              value: UNMEASURED_RAW_TOKENS,
              measuredValue: rawTokens.measuredValue,
              unmeasuredSegments: rawTokens.unmeasuredSegments,
              reasons: rawTokens.reasons,
            },
      costUsd:
        costUsd.status === 'measured'
          ? { status: 'measured', value: costUsd.measuredValue }
          : {
              status: 'unavailable',
              value: UNMEASURED,
              measuredValue: costUsd.measuredValue,
              unmeasuredSegments: costUsd.unmeasuredSegments,
              reasons: costUsd.reasons,
            },
    },
  };
}

export async function runTicket(
  input: RunTicketInput,
  deps: RunTicketDeps,
): Promise<RunResult> {
  // Ledger is called once the run has a result; never consulted for control
  // flow. A sink failure must not change the outcome verification produced —
  // and neither may a sink that mutates what it was handed or never returns
  // (F6): it gets a frozen clone, bounded by `ledgerTimeoutMs`.
  const result = await runTicketBody(input, deps);
  if (deps.ledger) {
    await callLedgerSink(deps.ledger, result, deps.ledgerTimeoutMs ?? DEFAULT_LEDGER_TIMEOUT_MS);
  }
  return result;
}

async function runTicketBody(
  input: RunTicketInput,
  deps: RunTicketDeps,
): Promise<RunResult> {
  const clock = deps.now ?? (() => Date.now());
  const settleBudgetMs = deps.substrateSettleMs ?? DEFAULT_SUBSTRATE_SETTLE_MS;
  const startedAt = clock();
  const steps: StepRecord[] = [];
  let opened: OpenedSubstrate | undefined;

  let compileKey: string | null = null;
  let specId: string | null = null;

  /**
   * The fix step's own accounting, once step 7 has run.
   *
   * `null` means step 7 was never reached, and that is a **claim the runner is
   * entitled to make**: it knows it never asked a fixer, so the fix-side model
   * spend really is zero. It is spelled as a zero-call declaration rather than
   * as an empty row set, because an empty row set is what "nobody told us
   * anything" looks like and the two must not aggregate the same way.
   */
  let fixTelemetry: RunTelemetryInput | null = null;

  /**
   * Step 1's own accounting, once an injected classifier has returned.
   *
   * `null` covers **four** paths. Two of them are a claim that step 1 spent
   * nothing, and the runner is entitled to make it because it knows nothing ran:
   *
   *   1. **The caller supplied the key.** Step 1 was skipped; no classifier was
   *      asked and none could have spent anything.
   *   2. **No classifier was injected either.** Step 1 escalates `NO-KEY`
   *      immediately, still without asking anybody anything.
   *
   * The other two are absences, and both leave a segment behind in
   * `unmeasuredSegments` so the run reports `unavailable` rather than zero:
   *
   *   3. **One ran and never returned** — it threw before answering
   *      (`CLASSIFIER_DID_NOT_RETURN`).
   *   4. **One returned an answer that broke the contract**
   *      (`CLASSIFIER_ANSWER_UNREADABLE`). A JavaScript caller can omit or
   *      mangle any field where TypeScript cannot see it, and `Classifier` is an
   *      exported contract.
   *
   * Path 4 used to fall through to a measured zero, because the placeholder came
   * out before the code that reads the answer.
   *
   * **The admitted gap, stated rather than buried:** a classifier that returns a
   * well-formed `{kind: 'no-model-call'}` *while having called a model* is
   * believed. That declaration is a claim only the producer can make and only
   * the producer can break — this runner has no independent view of what a
   * classifier spent, so there is nothing here to check it against. Validation
   * covers the shape of an answer, never its truth.
   */
  let classifyTelemetry: RunTelemetryInput | null = null;

  /**
   * Stretches of this run that made model calls nobody accounted for.
   *
   * Step 1 used to be the standing one: `Classifier` published no usage at all,
   * so every run that classified with a model was INCOMPLETE by construction.
   * It now publishes `accounting`, and what is left here are the two cases that
   * field cannot cover — a classifier that threw before it could answer, and
   * one whose answer carried no readable `accounting` for the runner to take.
   */
  const unmeasuredSegments: UnmeasuredSegment[] = [];

  const telemetryNow = (): RunTelemetryInput =>
    mergeTelemetryInputs(
      fixTelemetry ?? {
        iterations: [],
        unmeasured: [],
        // The runner declaring its own zero: the fixer was never called.
        zeroCallDeclarations: 1,
      },
      classifyTelemetry ?? { iterations: [], unmeasured: [], zeroCallDeclarations: 0 },
      { iterations: [], unmeasured: unmeasuredSegments, zeroCallDeclarations: 0 },
    );

  /**
   * What step 8 put on disk, visible to the top-level handler.
   *
   * Round-16 finding 2: an uncaught throw left the `finally` disposing the
   * browser while the patch stayed written, so a run that exploded after step 8
   * left an unreviewed change in someone's tree and reported nothing. The
   * handler cannot put files back — or say it did not — without knowing this.
   */
  let onDisk: { patch: Patch; request: FixRequest; files: readonly string[] } | undefined;

  const record = (
    step: StepName,
    status: StepRecord['status'],
    detail: string,
    since: number,
  ): void => {
    steps.push({ step, index: stepIndex(step), status, detail, durationMs: clock() - since });
  };

  const done = (outcome: Outcome): RunResult => ({
    ticket: input.ticket.key,
    compileKey,
    specId,
    outcome,
    telemetry: summarizeRunTelemetry(telemetryNow()),
    steps,
    durationMs: clock() - startedAt,
  });

  /** Record the escalation on the step that produced it and return the result. */
  const escalate = (esc: Escalation, since: number): RunResult => {
    record(esc.step, 'escalated', `${esc.kind}: ${esc.summary}`, since);
    return done(esc);
  };

  const base = (step: StepName, summary: string, action: string): EscalationBase => ({
    step,
    stepIndex: stepIndex(step),
    summary,
    action,
  });

  try {
    let substrate: Substrate;
    try {
      substrate = resolveSubstrate(input.substrate, input.repoRoot);
    } catch (err) {
      const message = err instanceof SpecValidationError ? err.message : String(err);
      return escalate(
        {
          ...base(
            'classify',
            `substrate could not be resolved: ${message}`,
            'When harnessPath is set, supply repoRoot and ensure harnessPath is a valid repo-relative path. ' +
              'When harnessPath is absent, supply harnessUrl directly.',
          ),
          kind: 'RUNNER-FAULT',
          error: message,
          errorName: err instanceof Error ? err.constructor.name : 'Error',
          substrateLeft: 'clean',
        },
        clock(),
      );
    }

    /* ---- 1. classify — prose to a key + prose params ---------------------- */
    let t = clock();
    let classification = input.classification;
    if (!classification) {
      if (!deps.classify) {
        return escalate(
          {
            ...base(
              'classify',
              'no classification was supplied and no classifier was injected',
              'Supply `classification` (the host model\'s validated answer), or inject a classifier.',
            ),
            kind: 'NO-KEY',
            reason:
              'runTicket was called with neither `input.classification` nor `deps.classify`. ' +
              'The runner does not classify: the model-shaped step belongs to the host ' +
              '(PHASE3 §6), and inventing a key here is exactly the confident wrong answer ' +
              'the abstention discipline exists to prevent.',
          },
          t,
        );
      }
      // Recorded BEFORE the call, so a classifier that throws still leaves the
      // segment behind: the tokens it spent before throwing are exactly as
      // unaccounted as the ones it spent before returning, and a throw is the
      // one outcome that carries no `accounting` field to read.
      const didNotReturn: UnmeasuredSegment = { reason: CLASSIFIER_DID_NOT_RETURN };
      unmeasuredSegments.push(didNotReturn);
      const answer = await deps.classify(input);

      // Check the whole answer BEFORE the marker comes out, not just the part
      // this line happens to touch. TypeScript forbids a malformed
      // `ClassifierResult`, and TypeScript is not the whole caller set:
      // `Classifier` is an exported contract and this repo's own eval harnesses
      // are JavaScript (`eval/phase5/run.mjs`, `eval/variance/run.mjs` and
      // `eval/phase5/live-ticket.mjs` all call `runTicket`). Round 18 found two
      // ways past a narrower check — an answer with a readable `accounting` and
      // no `classification`, which throws four lines later at `classification.key`,
      // and a legacy answer with no `accounting` at all, which threw a bare
      // TypeError into the top-level handler. Both landed after the marker was
      // gone, so both reported a *measured zero* for classify with nothing behind
      // it. One validation, one place, before anything is removed.
      const checked = checkClassifierAnswer(answer);
      if (!checked.ok) {
        const violation = checked.violation;
        // The marker's default reason says the classifier never returned. It
        // did; it returned something unreadable, and that is a different fact.
        // Swap the reason rather than adding a second segment: one unaccounted
        // stretch happened, not two.
        unmeasuredSegments.splice(unmeasuredSegments.indexOf(didNotReturn), 1, {
          reason: `${CLASSIFIER_ANSWER_UNREADABLE}${violation}`,
        });
        return escalate(
          {
            ...base(
              'classify',
              `the injected classifier broke the ClassifierResult contract: ${violation}`,
              'Fix the classifier. `ClassifierResult` requires `accounting` on both arms, a ' +
                '`classification` with a string `key` on the ok arm, and a non-empty `reason` on ' +
                'the other. Nothing about the ticket has been established by this run.',
            ),
            kind: 'RUNNER-FAULT',
            error: violation,
            errorName: 'ClassifierContractViolation',
            substrateLeft: 'clean',
          },
          t,
        );
      }

      // It returned something readable, so it speaks for itself — but the read
      // still happens before the removal, so a throw from anywhere inside
      // `telemetryInputFromClassifier` leaves the marker behind too. Whatever it
      // published — including "a call was made and nobody accounted for it" —
      // goes into the same totals every other step uses.
      // `checked.accounting`, never `answer.accounting`: the snapshot is what was
      // validated, so it is what the run accounts from. Re-reading the caller's
      // object here would reintroduce the gap between the check and the use.
      const publishedByClassifier = telemetryInputFromClassifier(checked.accounting);
      unmeasuredSegments.splice(unmeasuredSegments.indexOf(didNotReturn), 1);
      classifyTelemetry = publishedByClassifier;
      // From here on the run reads `checked`, never `answer`. Round 18d: the
      // key was still being re-read off the caller's object after validation,
      // so a getter could pass the check with one key and hand the rest of the
      // run a different one to compile from. A wrong key produces a confident
      // fix to the wrong problem, which is the worst output this system makes.
      if (!checked.answered) {
        return escalate(
          {
            ...base(
              'classify',
              `the classifier produced no key: ${checked.reason}`,
              'A human names the rule, or the key space gains one. An abstention is a correct ' +
                'answer here, not a failure — a wrong key produces a confident fix to the wrong problem.',
            ),
            kind: 'NO-KEY',
            reason: checked.reason,
            ...(checked.code === undefined ? {} : { code: checked.code }),
          },
          t,
        );
      }
      classification = checked.classification;
    }
    compileKey = classification.key;
    record(
      'classify',
      'ok',
      `${compileKey}${
        Object.keys(classification.params).length
          ? ` with ${Object.keys(classification.params).join(', ')}`
          : ''
      }${input.classification ? ' (caller-supplied)' : ''}`,
      t,
    );

    /* ---- 2. resolve — prose params to selectors --------------------------- */
    //
    // The step that needs the page before the pipeline says it has one. Opening
    // early is recorded as the `open` step at its own index, so a reader of the
    // trace sees exactly when it happened rather than being told a tidier story.
    t = clock();
    const openSession = deps.openSession ?? createPlaywrightOpener();
    const openSubstrate = async (why: string): Promise<Escalation | undefined> => {
      if (opened) return undefined;
      const at = clock();
      try {
        opened = await openSession(substrate);
        // D15's left-open half. The default opener checks this too, but
        // `openSession` is INJECTED — the live-Apex harness hand-rolled its own
        // and measured a login page for twelve steps because HTTP 200 is what
        // an identity provider returns. A check that only exists inside one
        // opener protects only the callers who did not need protecting, so the
        // runner re-asks the question of whatever opener it was handed.
        assertLandedOnRequestedOrigin(urlOf(substrate), opened.session.page.url());
        record('open', 'ok', `${urlOf(substrate)}${why}`, at);
        return undefined;
      } catch (err) {
        const message = err instanceof Error ? err.message : String(err);
        record('open', 'escalated', `SUBSTRATE-UNAVAILABLE: ${message}`, at);
        return {
          ...base(
            'open',
            `the substrate did not open: ${message}`,
            'Infrastructure, not the code under test. Check the harness is running and the URL ' +
              'is reachable, then re-run. Nothing about this ticket has been measured.',
          ),
          kind: 'SUBSTRATE-UNAVAILABLE',
          url: urlOf(substrate),
          error: message,
        };
      }
    };

    const supplied = input.selectors ?? {};
    if (resolutionNeedsPage(compileKey, classification.params, supplied)) {
      const failed = await openSubstrate(
        ' (opened at step 2: resolving a prose phrase needs a live page)',
      );
      if (failed) return done(failed);
    }

    const resolution = await resolveParams({
      // `null` when every slot was caller-supplied, which is the case where
      // nothing needs asking. `resolveParams` and `resolutionNeedsPage` share
      // one rule for that so the two cannot drift into disagreeing.
      session: opened?.session ?? null,
      compileKey,
      phrases: classification.params,
      supplied,
    });

    if (resolution.failures.length > 0) {
      const causes = resolution.failures.map((f) => `${f.slot} (${f.cause})`).join(', ');
      return escalate(
        {
          ...base(
            'resolve',
            `${resolution.failures.length} param(s) could not be resolved to an element: ${causes}`,
            'Name the selector for the listed slots and re-run — a caller-supplied selector always ' +
              'wins. Do NOT pick one of the candidates on the bot\'s behalf without checking it: ' +
              'ambiguity here is an escalation, not a ranking problem.',
          ),
          kind: 'UNRESOLVABLE-SELECTOR',
          compileKey,
          failures: resolution.failures,
          resolved: resolution.params,
        },
        t,
      );
    }
    const params = resolution.params;
    record(
      'resolve',
      'ok',
      Object.keys(params).length === 0
        ? 'no params to resolve'
        : Object.values(params)
            .map((p) => `${p.slot}=${JSON.stringify(p.value)} (${p.source})`)
            .join(', '),
      t,
    );

    /* ---- 3. compile — Gate 0 --------------------------------------------- */
    t = clock();
    const targetSelector = input.targetSelector ?? resolution.targetSelector;
    const key = compileKey;
    const compile = (): CompileResult =>
      compileFromKey({
        key,
        // An ACT template declares no params and refuses any that are passed —
        // it is scoped by `targetSelector` alone. A resolved slot for such a key
        // has already become that selector; it stays in `params` for provenance
        // and must not be forwarded.
        ...(Object.keys(params).length > 0 && !key.startsWith(ACT_KEY_PREFIX)
          ? { params: patternParams(params) }
          : {}),
        ticket: {
          key: input.ticket.key,
          url: input.ticket.url,
          title: input.ticket.title,
          body: input.ticket.body,
        },
        substrate: substrateForCompile(substrate),
        ...(targetSelector ? { targetSelector } : {}),
        ...(input.componentPath ? { componentPath: input.componentPath } : {}),
        ...(input.scope ? { scope: input.scope } : {}),
        ...(substrate.kind === 'component' && substrate.harnessPath
          ? { repoRoot: input.repoRoot }
          : input.repoRoot
            ? { repoRoot: input.repoRoot }
            : {}),
      });

    const baselineUrl = urlOf(substrate);
    const compiled = compile();
    if (!compiled.ok) {
      return escalate(
        {
          ...base(
            'compile',
            `Gate 0 refused ${compileKey}: ${compiled.reason}`,
            'The key space cannot state this ticket. Either the classification is wrong, or a ' +
              'template is missing — both go to a human, and neither is fixable by re-running.',
          ),
          kind: 'GATE0-REFUSED',
          compileKey,
          refusal: compiled.refusal,
          reason: compiled.reason,
        },
        t,
      );
    }
    const spec = compiled.spec;
    specId = spec.specId;

    // The compiled criterion must agree with the one the ticket was filed under.
    // Cheap, and it catches a template silently reclassifying a whole class of
    // ticket — drift that is invisible in a PASS/FAIL column.
    if (input.ticket.wcagSc && spec.criterion.wcagSc !== input.ticket.wcagSc) {
      return escalate(
        {
          ...base(
            'compile',
            `${compileKey} compiled SC ${spec.criterion.wcagSc}; the ticket is filed under ${input.ticket.wcagSc}`,
            'One of the two is wrong. Adjudicate before fixing: a spec verifying a different ' +
              'criterion than the ticket reports will pass while the reported defect survives.',
          ),
          kind: 'CRITERION-MISMATCH',
          compileKey,
          compiledSc: spec.criterion.wcagSc,
          ticketSc: input.ticket.wcagSc,
        },
        t,
      );
    }
    record('compile', 'ok', `${spec.specId} — SC ${spec.criterion.wcagSc}, ${spec.assertions.length} assertion(s)`, t);

    /* ---- 4. open --------------------------------------------------------- */
    const failedOpen = await openSubstrate('');
    if (failedOpen) return done(failedOpen);
    const session = opened!.session;

    const goto = async (url: string, target: AssertionSpec): Promise<void> => {
      await session.page.goto(url, { waitUntil: 'load' });
      await applySetup(session.page, target.substrate.setup);
    };

    /**
     * The single oracle composition. Product path uses `createStandardGates`;
     * `deps.composeGates` is tests-only (see RunTicketDeps).
     */
    const composeGates = (
      reset: () => Promise<void>,
    ): readonly Gate[] =>
      deps.composeGates
        ? deps.composeGates(session, reset)
        : createStandardGates(session, { reset });

    // Refuse before baseline when the gate set cannot decide the spec. Without
    // this, an incomplete set (historically: no G1) left every `kind:'rule'`
    // assertion uncovered, `verify()` returned INCONCLUSIVE, and step 5 lied
    // that the baseline did not reproduce.
    {
      t = clock();
      const gaps = gateCoverageGaps(
        spec,
        composeGates(async () => {}).map((g) => g.id),
      );
      if (gaps.length > 0) {
        const named = gaps
          .map((g) => `${g.assertionId} (${g.assertionKind}, needs ${g.missingGate})`)
          .join('; ');
        return escalate(
          {
            ...base(
              'compile',
              `the composed gate set cannot decide: ${named}`,
              'This is not a reproduction failure — the oracle never looked. Wire the missing ' +
                'gate (or refuse the template). Do not treat this as BASELINE-DID-NOT-REPRODUCE.',
            ),
            kind: 'GATE-SET-INCOMPLETE',
            compileKey: compileKey!,
            gaps,
          },
          t,
        );
      }
    }

    // Every `verify()` here declares which kind of run it is. Silence used to
    // mean "no regression", which made "I forgot" indistinguishable from
    // "there was nothing to check"; an undeclared run that would PASS with an
    // unmeasured regression now abstains instead.
    const run = async (
      url: string,
      target: AssertionSpec,
      declaration: RunDeclaration,
    ): Promise<VerifyResult> => {
      const reset = async (): Promise<void> => {
        await goto(url, target);
      };
      await reset();
      return verify({
        spec: specForVerify(target, url),
        run: declaration,
        gates: [...composeGates(reset)],
      });
    };

    /**
     * Re-run a spec until the substrate says what step 10 is waiting for, or
     * until the budget is spent. **D9's residual.**
     *
     * A write lands on *disk*; the page under test is served by an app that
     * rebuilds on its own schedule, and step 10 used to read the substrate once,
     * immediately, after each of its two writes. On live Apex that won by
     * ~500–800 ms of webpack — one observation, not a guarantee.
     *
     * This is not a sleep: every attempt is a real verification, so the wait ends
     * the moment the app agrees and costs nothing on an app that was already
     * ready. What a *spent* budget buys is the thing the escalations were missing
     * — a measured bound. "Re-checked 6 times over 10 s and the defect never came
     * back" rules out the not-caught-up reading; "it may not have rebuilt yet"
     * only names it.
     */
    const settleFor = async (
      url: string,
      target: AssertionSpec,
      declaration: RunDeclaration,
      wanted: (r: VerifyResult) => boolean,
    ): Promise<SettleResult> => {
      const startedAt = clock();
      let attempts = 1;
      let result = await run(url, target, declaration);
      // The attempt cap is a backstop, not a policy: `deps.now` is injectable and
      // a frozen clock would spin here forever. It is reported alongside the
      // attempts, so hitting it is visible rather than silent.
      while (
        !wanted(result) &&
        clock() - startedAt < settleBudgetMs &&
        attempts < MAX_SETTLE_ATTEMPTS
      ) {
        await session.page.waitForTimeout(SETTLE_INTERVAL_MS);
        result = await run(url, target, declaration);
        attempts += 1;
      }
      return { result, attempts, elapsedMs: clock() - startedAt, settled: wanted(result) };
    };

    /* ---- 5. baseline — must FAIL ----------------------------------------- */
    t = clock();
    const baselineResult = await run(baselineUrl, spec, 'unpatched');
    const baseline = evidenceOf(baselineResult, baselineUrl);
    if (baselineResult.verdict !== 'FAIL') {
      return escalate(
        {
          ...base(
            'baseline',
            `the spec does not reproduce the ticket — baseline verdict was ${baselineResult.verdict}, not FAIL`,
            'Never fix on this. The ticket is stale, already fixed, or the substrate is not in the ' +
              'state it describes. Check the substrate and the setup steps first.',
          ),
          kind: 'BASELINE-DID-NOT-REPRODUCE',
          compileKey,
          baseline,
        },
        t,
      );
    }
    record('baseline', 'ok', `FAIL reproduced — ${summarise(baseline)}`, t);

    /* ---- 6. scan — G5's "before" ----------------------------------------- */
    //
    // Taken here and not later: by the time the gate runs, the patch is applied
    // and the before-state is gone. Taken AFTER the baseline verification
    // because the scan marks the intended scope with an attribute, and a
    // read-only gate must never observe a page a later step has written to.
    //
    // **Reloaded first, and that is load-bearing.** Step 5 runs G6, which
    // clicks and presses keys; the page it leaves behind is not the page the
    // after-scan will see, and a regression diff across two different STATES
    // reports the state difference as a regression. Measured on DMSMVR-4195:
    // the baseline verification opens the search overlay (`role="dialog"`), axe
    // suppresses its page-level rules while a dialog is open, and the before
    // scan therefore recorded 0 `landmark-one-main` and 0 `page-has-heading-one`
    // where the freshly-loaded after-scan found 1 of each. G5 correctly reported
    // "2 new violations outside the intended change"; both were artefacts of
    // this runner comparing an opened page with a closed one.
    t = clock();
    let before: RegressionScan | undefined;
    let beforeError: string | undefined;
    try {
      await goto(baselineUrl, spec);
      before = await scanForRegression(session, input.intendedScope);
      record(
        'scan',
        'ok',
        `${before.findings.length} pre-existing finding(s); intendedScope=${JSON.stringify(
          input.intendedScope,
        )} matched ${before.scopeMatched} element(s)`,
        t,
      );
    } catch (err) {
      beforeError = err instanceof Error ? err.message : String(err);
      record('scan', 'skipped', `before-scan failed: ${beforeError}`, t);
    }

    /* ---- 7. fix ---------------------------------------------------------- */
    t = clock();
    const fixRequest: FixRequest = {
      ticket: input.ticket,
      spec,
      compileKey,
      params,
      baseline,
      ...(input.fixHint !== undefined ? { hint: input.fixHint } : {}),
    };
    let fixOutcome;
    /**
     * Set only when the *runner* authored the refusal reason, in which case it
     * already knows the answer and must not go back to the parser for it: a
     * fixer that throws is "this run could not happen", by definition. `null`
     * here means "ask the reason string", not "unknown".
     */
    let runnerAuthoredDisposition: FixRefusalDisposition | null = null;
    /** Set when the fixer threw: there is no outcome to read accounting off. */
    let fixThrew: string | null = null;
    try {
      fixOutcome = await deps.fix(fixRequest);
    } catch (err) {
      fixThrew = err instanceof Error ? err.message : String(err);
      fixOutcome = {
        ok: false as const,
        reason: `the fixer threw rather than refusing: ${fixThrew}`,
      };
      runnerAuthoredDisposition = 'infrastructure';
    }
    // A throw discards whatever the fixer had spent by then. That is an
    // unmeasured segment with a stated cause — never an empty row set, which
    // would total to a confident zero for a provider that may have made several
    // model calls before it exploded.
    fixTelemetry =
      fixThrew === null
        ? telemetryInputFromFixOutcome(fixOutcome)
        : {
            iterations: [],
            unmeasured: [
              {
                reason:
                  `the fixer threw at step 7 (${fixThrew}), so any model call it made before the ` +
                  `throw went unrecorded`,
              },
            ],
            zeroCallDeclarations: 0,
          };
    // A composed fixer (codemod first, model second) is still one `deps.fix`, so
    // the runner cannot see that two providers ran — it is told. Folded into the
    // reason and the step line rather than stored unread: an optional field
    // nothing consumes is the `ApplyOutcome.written?` shape, and here it is the
    // difference between "no codemod covers this" and "no codemod covers this
    // and the model refused too", which are different tickets.
    const chain = describeAttempts(fixOutcome.attempted);
    if (!fixOutcome.ok) {
      const refusalDisposition =
        runnerAuthoredDisposition ?? refusalDispositionFromOutcome(fixOutcome);
      const refusalAction =
        refusalDisposition === 'infrastructure'
          ? FIX_REFUSED_INFRASTRUCTURE_ACTION
          : refusalDisposition === 'ticket'
            ? FIX_REFUSED_TICKET_ACTION
            : FIX_REFUSED_UNCLASSIFIED_ACTION;
      return escalate(
        {
          ...base(
            'fix',
            `the fixer refused: ${fixOutcome.reason}`,
            refusalAction,
          ),
          kind: 'FIX-REFUSED',
          compileKey,
          disposition: refusalDisposition,
          reason: `${fixOutcome.reason}${chain}`,
          baseline,
          ...(fixOutcome.attempted ? { attempted: fixOutcome.attempted } : {}),
        },
        t,
      );
    }
    const patch = fixOutcome.patch;
    // A transform that reports success while changing nothing is the shape that
    // shipped a false-PASS the first time (DMSMVR-4196: a duplicate attribute
    // the parser discards, reported as a change). Treated as a refusal, because
    // that is what it factually is.
    if (patch.files.length === 0 || patch.changes.length === 0) {
      return escalate(
        {
          ...base(
            'fix',
            'the fixer reported success with an empty patch',
            'A fixer bug, not a ticket outcome: it claimed a change it did not make. Fix the ' +
              'transform before re-running this ticket.',
          ),
          kind: 'FIX-REFUSED',
          compileKey,
          // Not `null`: the runner authored this refusal and knows whose it is.
          // The fixer claimed a change it did not make, so nothing was learned
          // about the ticket — which is what `infrastructure` means. `null` is
          // reserved for a cause no vocabulary here can classify.
          disposition: 'infrastructure',
          reason:
            `the fixer returned ok with ${patch.files.length} file(s) and ` +
            `${patch.changes.length} change(s) — a patch that touches nothing cannot be verified, ` +
            `and reporting it as a fix is how a no-op transform passes as a solved ticket`,
          baseline,
          ...(fixOutcome.attempted ? { attempted: fixOutcome.attempted } : {}),
        },
        t,
      );
    }
    record(
      'fix',
      'ok',
      `${patch.files.length} file(s): ${patch.changes.join('; ')}` +
        (patch.provenance ? ` [${patch.provenance}]` : '') +
        chain,
      t,
    );

    /* ---- 8. scope — the write boundary, ON THE PATH ----------------------- */
    //
    // `checkScope` is not reimplemented here. It was declared in every spec
    // since the beginning and read by nothing, which is not theoretical: a
    // transform stripped an `aria-label` from a section its ticket never
    // mentioned and every gate stayed green, because the oracle only inspects
    // the subtree the assertions name.
    t = clock();
    const check = checkScope(spec.scope, patch.files);
    const scopeEvidence: ScopeEvidence = {
      ok: check.ok,
      files: patch.files,
      violations: check.violations,
      reasons: check.reasons,
      allowedWritePaths: spec.scope.allowedWritePaths,
      maxFilesChanged: spec.scope.maxFilesChanged,
      maxLinesChanged: spec.scope.maxLinesChanged,
    };
    if (!check.ok) {
      return escalate(
        {
          ...base(
            'scope',
            `the patch left the spec's write boundary: ${check.reasons.join('; ')}`,
            'The patch is discarded unverified. Either the fix genuinely needs those paths — in ' +
              'which case a human widens the scope deliberately — or the transform reached ' +
              'somewhere it should not have.',
          ),
          kind: 'OUT-OF-SCOPE',
          patch,
          scope: scopeEvidence,
        },
        t,
      );
    }
    // Only now may anything be written. `applyPatch` is a separate injected
    // call for exactly this reason: a fixer that wrote as it produced would put
    // an out-of-scope patch on disk before the check above could refuse it, and
    // a boundary enforced after the write is a report.
    //
    // It is also **required**, and this branch is why. An absent applier used to
    // mean "write nothing": the run passed the boundary, wrote nothing, verified
    // the UNPATCHED page and reported FIX-DID-NOT-VERIFY — an escalation blaming
    // the transform for something that never ran. Observed on the first live-Apex
    // run, where step 8 said success and the working tree was untouched. A caller
    // whose patch is already materialised now says so, and that declaration is
    // printed rather than inferred from silence.
    let appliedUrl: string | undefined;
    let alreadyApplied: string | undefined;
    let written: readonly string[] = [];
    const application = deps.applyPatch;
    if (typeof application === 'function') {
      let applied;
      try {
        applied = await application(patch, fixRequest);
      } catch (err) {
        applied = {
          ok: false as const,
          reason: `the patch applier threw: ${err instanceof Error ? err.message : String(err)}`,
        };
      }
      if (!applied.ok) {
        return escalate(
          {
            ...base(
              'scope',
              `the patch passed the write boundary and could not be written: ${applied.reason}`,
              'Nothing was verified and nothing shipped. A stale file means someone else moved on ' +
                'from the source the transform read — re-run from the current tree.',
            ),
            kind: 'PATCH-NOT-APPLIED',
            patch,
            reason: applied.reason,
            ...('kind' in applied && applied.kind ? { detail: applied.kind } : {}),
          },
          t,
        );
      }
      // An applier that says `ok` and names no file wrote nothing, and "wrote
      // nothing" reaching step 9 is D6 with a success flag on it: the unpatched
      // page verifies, and `FIX-DID-NOT-VERIFY` blames a transform that was
      // never on disk. `written` used to be optional and *nothing read it*, so
      // the two cases were byte-identical — the same shape as `EMPTY_REGRESSION`
      // making "not measured" indistinguishable from "measured clean".
      //
      // An applier with genuinely nothing to write says `ok: false` with a
      // reason, or the caller declares `{ alreadyApplied }`. Neither is silence.
      const wrote = Array.isArray(applied.written) ? applied.written : undefined;
      if (wrote === undefined || wrote.length === 0) {
        return escalate(
          {
            ...base(
              'scope',
              'the patch applier reported success and wrote no file',
              'Nothing about the FIX has been measured. Either the applier has a bug, or the ' +
                'patch really was already on disk — in which case declare it with ' +
                '`applyPatch: { alreadyApplied: <why> }` so the run says so out loud.',
            ),
            kind: 'PATCH-NOT-APPLIED',
            patch,
            reason:
              `the applier returned ok with ${
                wrote === undefined ? 'no `written` list at all' : 'an empty `written` list'
              }, so the ${patch.files.length} file(s) it was handed (${patch.changes.join('; ')}) ` +
              `are not known to be on disk — and step 9 would have verified the unpatched ` +
              `substrate and reported FIX-DID-NOT-VERIFY against a transform that never ran`,
            detail: 'nothing-written',
          },
          t,
        );
      }
      written = wrote;
      onDisk = { patch, request: fixRequest, files: wrote };
      appliedUrl = applied.patchedSubstrateUrl;
    } else {
      // A declaration, or nothing. Nothing is the defect; an empty or wrong-typed
      // declaration is the round-9 `params: { nonesuch }` shape one layer out and
      // must not be downgraded into silence either.
      const declared =
        application !== null &&
        typeof application === 'object' &&
        typeof (application as { alreadyApplied?: unknown }).alreadyApplied === 'string'
          ? (application as { alreadyApplied: string }).alreadyApplied.trim()
          : '';
      if (declared === '') {
        const wouldHaveVerified = patch.patchedSubstrateUrl ?? baselineUrl;
        return escalate(
          {
            ...base(
              'scope',
              'the patch passed the write boundary and nothing was asked to write it',
              'A wiring error, not a ticket outcome. Inject `deps.applyPatch` (the codemod\'s ' +
                'applier is the one that touches disk), or — if the patch really is already ' +
                'materialised — declare it with `applyPatch: { alreadyApplied: <why> }`. Nothing ' +
                'about the FIX has been measured: re-run once one of those is true.',
            ),
            kind: 'NO-PATCH-APPLIER',
            patch,
            reason:
              `deps.applyPatch is ${
                application === undefined
                  ? 'absent'
                  : `${JSON.stringify(application)} — neither a function nor a non-empty ` +
                    '{ alreadyApplied } declaration'
              }. The patch (${patch.files.length} file(s): ${patch.changes.join('; ')}) was ` +
              `produced and scope-checked and then written by nobody, so step 9 would have ` +
              `verified ${
                wouldHaveVerified === baselineUrl
                  ? 'the UNPATCHED substrate and reported FIX-DID-NOT-VERIFY against a transform ' +
                    'that never ran'
                  : `${wouldHaveVerified}, which no step of this run produced`
              }`,
            wouldHaveVerified,
          },
          t,
        );
      }
      alreadyApplied = declared;
    }
    record(
      'scope',
      'ok',
      `${patch.files.length} file(s) within ${spec.scope.allowedWritePaths.join(', ')}` +
        (alreadyApplied === undefined
          ? // Name the files. ` — written` was a claim about the world that this
            // step never checked and could not substantiate: it printed
            // identically whether the applier wrote every file or none.
            ` — wrote ${written.length}: ${written.join(', ')}`
          : ` — not written; caller declares: ${alreadyApplied}`),
      t,
    );

    /* ---- 9. verify the patched substrate — must PASS ---------------------- */
    t = clock();
    const patchedUrl = appliedUrl ?? patch.patchedSubstrateUrl ?? baselineUrl;
    // Patched navigation uses `overrideHarnessUrl` via `run(..., url)` — the
    // compiled spec keeps baseline identity; specId is unchanged.
    const patchedSpec = spec;
    const patchedRun: RunDeclaration = {
      patched: true,
      // Truthful, not a shortcut: verify() holds no before-scan at this step.
      // Step 11 does the diff with the step-6 scan and escalates on !measured,
      // so declaring 'patched' here would abstain every ticket for evidence
      // that arrives two steps later.
      acceptUnmeasuredRegression:
        'G5 runs as pipeline step 11 (measureRegression) with the step-6 before-scan',
    };
    const fixedResult = await run(patchedUrl, patchedSpec, patchedRun);
    const fixed = evidenceOf(fixedResult, patchedUrl);
    if (fixedResult.verdict !== 'PASS') {
      return escalate(
        {
          ...base(
            'verify',
            `the patch did not satisfy the spec — verdict ${fixedResult.verdict}`,
            'The patch is not opened as a PR. Read the failing assertions: they say what the fix ' +
              'still has to establish. Do not re-run the same transform expecting a different answer.' +
              // The declaration is repeated HERE, on the escalation it would
              // otherwise misdiagnose. Nothing wrote this patch during the run,
              // so if the claim below is wrong the transform is not what failed —
              // which is the sentence a triager acted on before D6 was fixed.
              (alreadyApplied === undefined
                ? ''
                : ` NOTE: nothing wrote this patch during the run — the caller declared at step 8 ` +
                  `that it was already materialised ("${alreadyApplied}")` +
                  (patchedUrl === baselineUrl
                    ? `, and step 9 read the same URL step 5 did (${patchedUrl}). If that ` +
                      `declaration is wrong, this verdict is about the UNPATCHED page and says ` +
                      `nothing about the transform.`
                    : `. If that declaration is wrong, this verdict says nothing about the transform.`)),
          ),
          kind: 'FIX-DID-NOT-VERIFY',
          patch,
          baseline,
          fixed,
        },
        t,
      );
    }
    record('verify', 'ok', `PASS — ${summarise(fixed)}`, t);

    /* ---- 10. vacuity guard ------------------------------------------------ */
    //
    // The same spec, against the UNTOUCHED substrate, must still FAIL. Without
    // this a spec that asserts nothing passes step 9 and looks like a fix. It is
    // re-run rather than reusing step 5's verdict on purpose: a fixer that
    // edited the original in place would otherwise be invisible.
    t = clock();
    const guardResult = await run(baselineUrl, spec, 'unpatched');
    let vacuity = evidenceOf(guardResult, baselineUrl);
    if (guardResult.verdict !== 'FAIL') {
      // D9. Two worlds produce this, and they need opposite responses.
      //
      // If the baseline is a *different* substrate, the guard looked at an
      // untouched copy and did not find the defect: the spec asserts nothing, or
      // the fixer wrote into the baseline. That is today's VACUOUS-PASS and it is
      // an oracle defect.
      //
      // If baseline and patched are the same URL there is only one instance —
      // Apex's source is hostPath-mounted and hot-reloads — so step 8 overwrote
      // the thing this step re-reads. The guard is not reporting a vacuous spec,
      // it is reporting that it had nothing left to look at, and saying
      // "the spec asserts nothing" here sends a triager to rewrite a correct fix.
      const singleSubstrate = patchedUrl === baselineUrl;
      const reverter = deps.revertPatch;

      if (singleSubstrate && reverter !== undefined) {
        // Revert → re-check → re-apply. Every branch below leaves the substrate
        // in a stated condition, because this is somebody's live working tree.
        // A dependency that throws becomes a typed refusal, never an exception —
        // the same handling `deps.fix` and the step-8 applier already get. It
        // matters more here than for either of them: the reverter runs *after* a
        // write, so an escaping exception leaves the substrate patched AND takes
        // away the escalation that would have said so.
        let reverted: RevertOutcome;
        try {
          reverted = await reverter(patch, fixRequest);
        } catch (err) {
          reverted = {
            ok: false,
            reason: `the reverter threw rather than refusing: ${
              err instanceof Error ? err.message : String(err)
            }`,
          };
        }
        const restored = reverted.ok ? reverted.restored : undefined;
        if (!reverted.ok || restored === undefined || restored.length === 0) {
          return escalate(
            {
              ...base(
                'vacuity',
                'the patch could not be reverted, so the guard still has no unpatched substrate to read',
                'THE SUBSTRATE IS STILL PATCHED — an unreviewed change is live in the working tree ' +
                  'and no PR covers it. Restore it by hand before anything else, then fix the ' +
                  'reverter. Nothing about this fix has been proven.',
              ),
              kind: 'REVERT-FAILED',
              patch,
              fixed,
              reason: !reverted.ok
                ? reverted.reason
                : 'the reverter returned ok and restored no file, which is indistinguishable from ' +
                  'not having run — the same shape as an applier reporting success having written nothing',
              substrateLeft: 'patched',
            },
            t,
          );
        }

        // The tree is back to its unpatched state, so a fault from here until
        // the re-apply must not tell a human to go looking for files that are
        // no longer there.
        onDisk = undefined;

        // **Waited for, not read once.** The reverter reports that the write
        // landed on DISK; what this guard needs is the defect visible in the
        // SERVED app, and a dev server rebuilds on its own schedule. Reading
        // immediately made the verdict a race — it fails closed, so losing it
        // costs a correct fix rather than shipping a bad one, but a VACUOUS-PASS
        // blaming a correct fix is the misdiagnosis D9 itself began as.
        const recheck = await settleFor(baselineUrl, spec, 'unpatched', (r) => r.verdict === 'FAIL');
        vacuity = evidenceOf(recheck.result, baselineUrl);
        if (!recheck.settled) {
          // Now this IS the vacuous reading, and it is a stronger one than the
          // two-substrate case: the fix was physically removed and the defect
          // still does not reproduce.
          return escalate(
            {
              ...base(
                'vacuity',
                `with the patch reverted the substrate still does not FAIL ` +
                  `(${recheck.result.verdict}${settleNote(recheck)}), so the PASS was not caused by the fix`,
                'Do not ship. The fix was taken off disk and the defect did not come back, so the ' +
                  'spec asserts nothing the patch changed. This is an oracle defect and outranks ' +
                  'the ticket. The substrate has been left REVERTED — i.e. as it was before the run. ' +
                  'The substrate not having caught up is the competing reading, and it is now BOUNDED ' +
                  `rather than open: the revert restored ${restored.length} file(s) on disk, and the ` +
                  `spec was then re-run ${recheck.attempts} time(s) over ${recheck.elapsedMs}ms — a ` +
                  'served app rebuilds on its own schedule, so if this one is slower than that budget, ' +
                  'raise `deps.substrateSettleMs` and re-run before believing the oracle defect.',
              ),
              kind: 'VACUOUS-PASS',
              patch,
              fixed,
              vacuity,
              afterRevert: { restored, substrateLeft: 'reverted' },
            },
            t,
          );
        }

        // The defect reproduced without the fix. Put the patch back: step 11
        // measures the regression against a patched page.
        //
        // If the caller declared `{ alreadyApplied }` there is no applier to call,
        // and this run has just reverted something it never wrote. Saying
        // `{ ok: true }` here would be the defect this file exists to prevent —
        // a success flag standing in for an action nobody took — so the absence
        // is reported as what it is.
        const reapply = async (): Promise<ApplyOutcome> => {
          try {
            return await (application as PatchApplier)(patch, fixRequest);
          } catch (err) {
            return {
              ok: false,
              reason: `the applier threw while re-applying: ${
                err instanceof Error ? err.message : String(err)
              }`,
            };
          }
        };
        const reapplied: ApplyOutcome =
          typeof application === 'function'
            ? await reapply()
            : {
                ok: false,
                reason:
                  `the patch was declared already-applied ("${alreadyApplied}") and no ` +
                  '`applyPatch` function was supplied, so the runner reverted a patch it cannot ' +
                  'put back. Pass a PatchApplier alongside `revertPatch` when the substrate has ' +
                  'one instance',
              };
        if (!reapplied.ok || reapplied.written.length === 0) {
          return escalate(
            {
              ...base(
                'vacuity',
                'the vacuity guard PASSED and the patch could not be re-applied afterwards',
                'THE SUBSTRATE IS LEFT REVERTED — the fix is no longer on disk. The finding itself ' +
                  'is good: the defect reproduced with the patch removed, so the fix is real and ' +
                  'the patch is worth opening by hand. This run cannot continue, because step 11 ' +
                  'measures the regression against a patched page and there is not one.',
              ),
              kind: 'SUBSTRATE-LEFT-REVERTED',
              patch,
              fixed,
              vacuity,
              reason: reapplied.ok
                ? 'the applier returned ok and re-wrote no file'
                : reapplied.reason,
              substrateLeft: 'reverted',
            },
            t,
          );
        }
        // Back on disk, so a fault after this point must say so again.
        onDisk = { patch, request: fixRequest, files: reapplied.written };

        // **The same race, the other way round — and this side used to fail
        // OPEN.** The re-apply lands on disk; step 11 then navigates to
        // `patchedUrl` and diffs against the step-6 before-scan. An app still
        // serving the REVERTED build gets compared with a scan of the unpatched
        // page, so nothing is new, G5 reports clean, and the run ships a
        // regression verdict that measured a page without the patch in it. The
        // fix verdicts would all be honestly earned; the regression one would be
        // "nobody looked" wearing "nothing broke" — which is the distinction
        // REGRESSION-NOT-MEASURED exists to keep. So the fix has to be visible
        // again before step 11 is allowed to measure anything.
        const back = await settleFor(patchedUrl, patchedSpec, patchedRun, (r) => r.verdict === 'PASS');
        if (!back.settled) {
          return escalate(
            {
              ...base(
                'vacuity',
                `the vacuity guard PASSED, the patch was re-applied, and the substrate never showed ` +
                  `the fix again (${back.result.verdict}${settleNote(back)})`,
                'Not shipped, and the finding survives: the defect DID reproduce with the fix off ' +
                  'disk, so the fix is real and the patch is worth opening by hand. What cannot be ' +
                  'established is anything step 11 would have said — it measures the regression ' +
                  'against a patched page, and this run could not confirm it has one. CHECK THE ' +
                  'WORKING TREE: the applier reported re-writing the files, so the substrate is ' +
                  'left PATCHED by its account, but that account is exactly what went unobserved. ' +
                  'Either the re-write did not land, or the app rebuilds slower than ' +
                  '`deps.substrateSettleMs`.',
              ),
              kind: 'REAPPLY-NOT-OBSERVED',
              patch,
              fixed,
              vacuity,
              afterReapply: evidenceOf(back.result, patchedUrl),
              reason:
                `the applier reported re-writing ${reapplied.written.length} file(s) and ` +
                `${back.attempts} re-check(s) over ${back.elapsedMs}ms never saw the spec PASS again`,
              substrateLeft: 'patched',
            },
            t,
          );
        }
        record(
          'vacuity',
          'ok',
          `reverted ${restored.length} file(s) and the defect reproduced${settleNote(recheck)} — ` +
            `${summarise(vacuity)}; patch re-applied to ${reapplied.written.length} file(s) and the ` +
            `fix was observable again${settleNote(back)}`,
          t,
        );
        t = clock();
      } else {
        // No reverter. **The runner cannot tell the two causes apart from here**
        // — "the fixer wrote into the baseline" and "this substrate has one
        // instance" produce the identical observation, one URL whose bytes have
        // already changed. So it reports the conservative kind and names both
        // readings rather than asserting the one it cannot establish. Softening a
        // fixer that clobbered the baseline into "inject a dependency" would be a
        // misdiagnosis in the more dangerous direction.
        return escalate(
          {
            ...base(
              'vacuity',
              `the unpatched substrate no longer FAILs (${guardResult.verdict}), so the PASS was not caused by the fix`,
              'Do not ship. Either the spec asserts nothing, or the fixer wrote into the baseline ' +
                'itself. This is an oracle defect and outranks the ticket.' +
                (singleSubstrate
                  ? ` THIRD READING (D9): ${baselineUrl} is serving as both the baseline and the ` +
                    'patched substrate, so if this app has one instance — a hostPath mount that ' +
                    'hot-reloads, say — the guard did not find a vacuous spec, it found that the ' +
                    'patch had already overwritten what it re-reads. Inject `deps.revertPatch` and ' +
                    'the guard measures which of the three it is instead of leaving you to guess.'
                  : ''),
            ),
            kind: 'VACUOUS-PASS',
            patch,
            fixed,
            vacuity,
          },
          t,
        );
      }
    } else {
      record('vacuity', 'ok', `unpatched substrate still FAILs — ${summarise(vacuity)}`, t);
    }

    /* ---- 11. regression — G5, after vs before ----------------------------- */
    t = clock();
    const regression = await measureRegression({
      session,
      before,
      beforeError,
      intendedScope: input.intendedScope,
      spec: patchedSpec,
      goto: () => goto(patchedUrl, patchedSpec),
    });
    if (
      regression.status === 'fail' &&
      (regression.regression?.newViolations.length ?? 0) > 0
    ) {
      return escalate(
        {
          ...base(
            'regression',
            `the patch introduced ${regression.regression?.newViolations.length ?? 0} violation(s) on the evaluated page`,
            'Not shipped. The target requirement passed, but another accessibility property regressed — ' +
              'including properties inside the intended change that the target assertion did not cover.',
          ),
          kind: 'REGRESSION-DETECTED',
          patch,
          regression,
          fixed,
        },
        t,
      );
    }
    if (
      regression.status === 'fail' ||
      regression.status === 'inconclusive' ||
      !regression.measured
    ) {
      const unresolved = regression.regression?.unresolvedIncomplete ?? [];
      const hasUnresolved = unresolved.length > 0;
      return escalate(
        {
          ...base(
            'regression',
            hasUnresolved
              ? `${unresolved.length} regression result(s) remain unresolved: ${unresolved
                  .map((v) => `${v.reason}/${v.ruleId}`)
                  .slice(0, 5)
                  .join(', ')}`
              : `no regression check ran: ${String(regression.detail['error'] ?? 'G5 abstained')}`,
            hasUnresolved
              ? 'Not shipped. The scan found incomplete or missing coverage, not a proven violation. ' +
                'Resolve the uncertainty or record an explicit reviewed waiver, then re-run.'
              : 'Not shipped. "Nothing broke" and "nobody looked" are different facts and this run has ' +
                'the second. Resolve the scan error or missing target and re-run.',
          ),
          kind: 'REGRESSION-NOT-MEASURED',
          patch,
          regression,
          fixed,
        },
        t,
      );
    }
    record('regression', 'ok', `G5 clean — ${regression.assertions.map((a) => a.actual ?? a.id).join('; ')}`, t);

    /* ---- 12. outcome ------------------------------------------------------ */
    t = clock();
    const testHooks = await scanTestHooks(deps, patch, fixRequest);
    const warnings: string[] = [];
    if (!testHooks.checked) warnings.push(testHooks.note);
    else if (testHooks.references.length > 0) {
      warnings.push(
        `${testHooks.references.length} test(s) locate an element by a string this patch changes ` +
          `— CI goes red and the PR is rejected regardless of this verdict: ` +
          `${testHooks.references.map((r) => `${r.file}${r.line ? `:${r.line}` : ''} (${r.hook})`).join(', ')}`,
      );
    }
    for (const p of Object.values(params)) {
      if (p.source === 'substrate' && p.kind === 'selector') {
        warnings.push(
          `${p.slot} was resolved from the phrase "${p.phrase}" against the live page, not supplied: ${p.evidence}`,
        );
      }
    }
    // Round 10's rule for the regression waiver, applied to this one: a waiver is
    // printed in the outcome, never held privately. A reviewer of this PR is being
    // told that the runner did not itself write the patch it just verified.
    if (alreadyApplied !== undefined) {
      warnings.push(
        `this run wrote nothing: no PatchApplier was injected and the caller declared the patch ` +
          `already materialised ("${alreadyApplied}"). The PASS is against ${patchedUrl}; that ` +
          `this URL carries this patch is the caller's claim, not this run's evidence.`,
      );
    }

    const prReady: PrReady = {
      kind: 'PR-READY',
      compileKey,
      specId: spec.specId,
      params,
      patch,
      ...(fixOutcome.attempted ? { attempted: fixOutcome.attempted } : {}),
      baseline,
      fixed,
      vacuity,
      regression,
      scope: scopeEvidence,
      testHooks,
      warnings,
    };
    record('outcome', 'ok', `PR-READY${warnings.length ? ` with ${warnings.length} warning(s)` : ''}`, t);
    return done(prReady);
  } catch (err) {
    /**
     * Round-16 finding 2. Every other exit from this function is a step deciding
     * it cannot proceed; this is the step never getting to decide. Observed
     * against a substrate that restarts on write (`tsnd --respawn`, 6–8 s dead):
     * Playwright raised `TimeoutError`, it left `runTicket` raw, and the caller
     * got a stack trace instead of a `RunResult` — while the `finally` below
     * disposed the browser and left the patch sitting in the working tree.
     *
     * The invariant this file opens with says a step that cannot proceed returns
     * a typed escalation. The path that returned nothing at all was the one
     * nobody wrote, which is this repo's most repeated shape: the safe path
     * existed, worked, and was well tested, so nobody asked whether it was the
     * only path.
     */
    const at = clock();
    const error = err instanceof Error ? err.message : String(err);
    const errorName = err instanceof Error ? err.constructor.name : typeof err;

    // Put the tree back if this run had already written to it. A fault is not a
    // reason to leave an unreviewed change behind, and "I could not" must be
    // said out loud rather than inferred from a missing field.
    let substrateLeft: 'clean' | 'patched' | 'unknown' = 'clean';
    let revertNote: string | undefined;
    if (onDisk) {
      const reverter = deps.revertPatch;
      if (!reverter) {
        substrateLeft = 'patched';
        revertNote =
          'no `revertPatch` was supplied, so the runner could not undo its own write';
      } else {
        try {
          const undone = await reverter(onDisk.patch, onDisk.request);
          if (undone.ok && undone.restored.length > 0) {
            substrateLeft = 'clean';
            revertNote = `reverted ${undone.restored.length} file(s) after the fault`;
          } else {
            substrateLeft = 'patched';
            revertNote = undone.ok
              ? 'the reverter returned ok and restored no file, which is indistinguishable from not having run'
              : undone.reason;
          }
        } catch (revertErr) {
          // The revert itself threw: the tree's state is genuinely unknown, and
          // guessing either way would be worse than saying so.
          substrateLeft = 'unknown';
          revertNote = `the reverter threw while cleaning up after the fault: ${
            revertErr instanceof Error ? revertErr.message : String(revertErr)
          }`;
        }
      }
    }

    const lastStep = steps.length > 0 ? steps[steps.length - 1]!.step : 'classify';
    const stateLine =
      substrateLeft === 'clean'
        ? 'The working tree is clean.'
        : substrateLeft === 'patched'
          ? `THE WORKING TREE IS STILL PATCHED — ${onDisk?.files.length ?? 0} file(s) written by this ` +
            `run are still on disk and no PR covers them. Restore them by hand.`
          : 'THE WORKING TREE STATE IS UNKNOWN — the cleanup itself failed. Check it by hand before re-running.';

    return escalate(
      {
        ...base(
          lastStep,
          `the runner threw where no step handles it: ${errorName}: ${error}`,
          `This is a bot defect, not a verdict on the ticket — nothing about the code under test ` +
            `has been established. ${stateLine} A ${errorName} here usually means the substrate ` +
            `went away mid-run: a dev server that RESTARTS on write instead of hot-reloading is ` +
            `dead for several seconds, which no readiness budget covers. Re-run against a settled ` +
            `substrate, and if it recurs raise the settle budget with \`substrateSettleMs\`.`,
        ),
        kind: 'RUNNER-FAULT',
        error,
        errorName,
        substrateLeft,
        ...(onDisk ? { written: onDisk.files } : {}),
        ...(revertNote ? { revertNote } : {}),
      },
      at,
    );
  } finally {
    await opened?.dispose().catch(() => undefined);
  }
}

/* ------------------------------------------------------------------------- *
 * Helpers
 * ------------------------------------------------------------------------- */

/**
 * The provider chain, appended to the one line step 7 already prints and to the
 * refusal that already carries the last provider's reason. Empty when the fixer
 * is a single provider, which is every fixer that existed before this field.
 */
function describeAttempts(attempted: readonly FixAttempt[] | undefined): string {
  if (!attempted || attempted.length === 0) return '';
  return ` [providers: ${attempted.map((a) => `${a.provider}=${a.outcome} (${a.detail})`).join(' → ')}]`;
}

/** Gate 0's `PatternParams` shape — slot to primitive, dropping the provenance. */
function patternParams(params: ResolvedParams): Record<string, string | number> {
  const out: Record<string, string | number> = {};
  for (const p of Object.values(params)) out[p.slot] = p.value;
  return out;
}

function evidenceOf(result: VerifyResult, url: string): VerdictEvidence {
  return {
    verdict: result.verdict,
    specId: result.specId,
    url,
    assertions: result.target.map(
      (a): AssertionEvidence => ({
        id: a.assertionId,
        status: a.status,
        ...(a.expected !== undefined ? { expected: a.expected } : {}),
        ...(a.actual !== undefined ? { actual: a.actual } : {}),
        ...(a.reason !== undefined ? { reason: a.reason } : {}),
      }),
    ),
    reasons: result.reasons,
    gates: Object.fromEntries(
      Object.entries(result.gates).map(([id, g]) => [id, g?.status ?? 'missing']),
    ),
    durationMs: result.durationMs,
  };
}

function summarise(e: VerdictEvidence): string {
  return e.assertions
    .map((a) => `${a.id}:${a.status}${a.actual !== undefined ? ` ${JSON.stringify(a.actual)}` : ''}`)
    .join(' | ');
}

interface MeasureRegressionArgs {
  readonly session: PageSession;
  readonly before: RegressionScan | undefined;
  readonly beforeError: string | undefined;
  readonly intendedScope: string | null;
  readonly spec: AssertionSpec;
  readonly goto: () => Promise<void>;
}

/**
 * Run G5 on the patched page against the before-scan.
 *
 * The gate is consumed exactly as it is written — `scanForRegression` before the
 * patch, `createRegressionGate` after — and this runner is `toRegression`'s
 * caller at the runner layer. Nothing here reimplements the diff: the identity
 * scheme is ADR 0002's and belongs to the gate.
 *
 * Every failure mode lands on `measured: false`, which the caller turns into an
 * escalation rather than a pass. "We did not measure whether this patch broke
 * anything" must never read as "this patch broke nothing".
 */
async function measureRegression(args: MeasureRegressionArgs): Promise<RegressionEvidence> {
  const unmeasured = (error: string, detail: Record<string, unknown> = {}): RegressionEvidence => ({
    measured: false,
    status: 'inconclusive',
    intendedScope: args.intendedScope,
    assertions: [],
    detail: { error, ...detail },
    regression: null,
  });

  if (!args.before) {
    return unmeasured(
      args.beforeError ??
        'no before-scan was taken, so there is nothing to compare the patched page against',
    );
  }

  let result: GateResult;
  try {
    // Back to the patched page: step 10 navigated away to re-check the
    // untouched substrate, and a regression gate reading the wrong page would
    // compare the baseline against itself and call it clean.
    await args.goto();
    result = await createRegressionGate(args.session, {
      baseline: args.before,
      intendedScope: args.intendedScope,
    }).run({ spec: args.spec });
  } catch (err) {
    return unmeasured(`G5 threw: ${err instanceof Error ? err.message : String(err)}`);
  }

  let regression = null;
  try {
    regression = toRegression(result);
  } catch (err) {
    return unmeasured(
      `G5 produced a result its own toRegression() could not shape: ${
        err instanceof Error ? err.message : String(err)
      }`,
      { gateStatus: result.status },
    );
  }

  return {
    measured: regression.measured,
    status: result.status,
    intendedScope: args.intendedScope,
    assertions: result.assertions.map(
      (a): AssertionEvidence => ({
        id: a.assertionId,
        status: a.status,
        ...(a.expected !== undefined ? { expected: a.expected } : {}),
        ...(a.actual !== undefined ? { actual: a.actual } : {}),
        ...(a.reason !== undefined ? { reason: a.reason } : {}),
      }),
    ),
    detail: result.detail ?? {},
    regression,
  };
}

/**
 * PHASE5 §4's detection requirement: 5 of 10 real fixes had to update test
 * selectors in lockstep, and a bot that changes an `aria-label` used as a
 * Playwright hook turns CI red — the PR is rejected regardless of the verdict.
 *
 * When no scanner is injected the result says **nobody looked**. It never says
 * "no references found", which would be the same laundering `Regression` grew a
 * `measured` flag to stop.
 */
async function scanTestHooks(
  deps: RunTicketDeps,
  patch: Patch,
  req: FixRequest,
): Promise<TestHookEvidence> {
  if (!deps.findTestReferences) {
    return {
      checked: false,
      references: [],
      note:
        'no test-hook scanner was injected, so nothing checked whether a test locates an element ' +
        'by a string this patch changes. Measured on the real backlog: 5 of 10 fixes had to update ' +
        'test selectors in lockstep, and CI failing sinks the PR whatever the oracle said.',
    };
  }
  try {
    const references = await deps.findTestReferences(patch, req);
    return {
      checked: true,
      references,
      note:
        references.length === 0
          ? 'no test locates an element by a string this patch changes'
          : `${references.length} test reference(s) would have to change in lockstep`,
    };
  } catch (err) {
    return {
      checked: false,
      references: [],
      note: `the test-hook scanner threw, so nothing was checked: ${
        err instanceof Error ? err.message : String(err)
      }`,
    };
  }
}
