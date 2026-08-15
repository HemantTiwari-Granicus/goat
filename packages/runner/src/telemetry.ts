/**
 * Run accounting — **fail-closed, and the failure that matters is a confident
 * zero.**
 *
 * Two facts share one shape everywhere else in this file's neighbourhood, and
 * keeping them apart is the whole job:
 *
 *   - *"zero model calls were made"* — a claim, made by a producer that knows
 *     it made none (a deterministic transform; a runner that never reached step
 *     7). It aggregates to `measured(0)`.
 *   - *"we did not record the calls that were made"* — an absence. It
 *     aggregates to `unavailable`, with a reason and a segment count.
 *
 * An empty metric set is the second, never the first. It used to be the first:
 * `aggregateMetrics([])` returned `measured(0)`, so any outcome carrying no
 * telemetry reported `costUsd: {status:'measured', value:0}` beside
 * `unmeasuredSegments: 0` — an instrument asserting that nothing was missing
 * from a total it had never been given a single number for.
 */
import type {
  AttemptTelemetry,
  FixOutcome,
  ModelCallTelemetry,
  RawTokenUsage,
  RawTokenUsageValue,
  RunIterationTelemetry,
  RunTelemetryInput,
  RunTelemetrySummary,
  TelemetryValue,
  UnmeasuredSegment,
} from './types.js';
import { UNMEASURED, UNMEASURED_RAW_TOKENS } from './types.js';

export const ZERO_RAW_TOKENS: RawTokenUsage = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
};

/**
 * What an empty input means, said out loud rather than answered with `0`.
 *
 * Reached when a run produced no accounting rows, no unmeasured segments and no
 * zero-call declaration — i.e. nobody said anything at all. The totals are then
 * unknown, and this sentence is what a reader sees instead of a number.
 */
export const NOTHING_RECORDED_REASON =
  'no producer published telemetry for this run and none declared that it made zero model calls, ' +
  'so every total here is unknown rather than zero';

/** The reason attached when a fixer returns an outcome carrying no telemetry. */
export const FIXER_PUBLISHED_NO_TELEMETRY =
  'the fixer published no telemetry, so any model call it made is unaccounted';

/**
 * Frozen definition used across this package for `iteration.tokens`.
 *
 * `effectiveTokens` is the raw sum:
 *   inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens
 *
 * No cache normalization is applied here. Any future normalized view must be a
 * separate function with its own name and ADR.
 */
export function effectiveTokens(raw: RawTokenUsage): number {
  return raw.inputTokens + raw.outputTokens + raw.cacheReadTokens + raw.cacheWriteTokens;
}

function mergeReasons(groups: readonly (readonly string[])[]): readonly string[] {
  const seen = new Set<string>();
  const merged: string[] = [];
  for (const group of groups) {
    for (const reason of group) {
      const trimmed = reason.trim();
      if (trimmed === '' || seen.has(trimmed)) continue;
      seen.add(trimmed);
      merged.push(trimmed);
    }
  }
  return merged;
}

function measured(value: number): TelemetryValue {
  return { status: 'measured', value };
}

function unavailable(
  measuredValue: number,
  unmeasuredSegments: number,
  reasons: readonly string[],
): TelemetryValue {
  return {
    status: 'unavailable',
    value: UNMEASURED,
    measuredValue,
    unmeasuredSegments,
    reasons:
      reasons.length > 0
        ? reasons
        : ['provider did not publish this metric for one or more segments'],
  };
}

/** The declared-zero raw tuple: measured, and measured at nothing. */
export function noModelCallsRawTokens(): RawTokenUsageValue {
  return { status: 'measured', value: { ...ZERO_RAW_TOKENS } };
}

export function unavailableRawTokens(
  measuredValue: RawTokenUsage,
  unmeasuredSegments: number,
  reasons: readonly string[],
): RawTokenUsageValue {
  return {
    status: 'unavailable',
    value: UNMEASURED_RAW_TOKENS,
    measuredValue,
    unmeasuredSegments,
    reasons:
      reasons.length > 0
        ? reasons
        : ['provider did not publish raw token counters for one or more segments'],
  };
}

function metricFromRaw(
  raw: RawTokenUsageValue,
  pick: (value: RawTokenUsage) => number,
): TelemetryValue {
  if (raw.status === 'measured') return measured(pick(raw.value));
  return unavailable(pick(raw.measuredValue), raw.unmeasuredSegments, raw.reasons);
}

/**
 * Sum a metric across rows, with the two absences kept apart.
 *
 * `zeroCallDeclarations` is what makes `measured(0)` reachable from an empty
 * row set: somebody stated the zero. Without a statement, an empty row set is
 * `unavailable`, whatever the caller hoped.
 */
function aggregateMetrics(
  metrics: readonly TelemetryValue[],
  unmeasured: readonly UnmeasuredSegment[],
  zeroCallDeclarations: number,
): TelemetryValue {
  if (metrics.length === 0 && unmeasured.length === 0 && zeroCallDeclarations === 0) {
    return unavailable(0, 1, [NOTHING_RECORDED_REASON]);
  }

  let measuredValue = 0;
  let unmeasuredSegments = unmeasured.length;
  const reasons: string[][] = [unmeasured.map((segment) => segment.reason)];
  for (const metric of metrics) {
    if (metric.status === 'measured') {
      measuredValue += metric.value;
      continue;
    }
    measuredValue += metric.measuredValue;
    unmeasuredSegments += metric.unmeasuredSegments;
    reasons.push([...metric.reasons]);
  }
  if (unmeasuredSegments === 0) return measured(measuredValue);
  return unavailable(measuredValue, unmeasuredSegments, mergeReasons(reasons));
}

function unmeasuredSegmentsOfMetric(metric: TelemetryValue): number {
  return metric.status === 'unavailable' ? metric.unmeasuredSegments : 0;
}

function unmeasuredSegmentsOfRaw(raw: RawTokenUsageValue): number {
  return raw.status === 'unavailable' ? raw.unmeasuredSegments : 0;
}

function rowFromCall(call: ModelCallTelemetry, n: number): RunIterationTelemetry {
  return {
    n,
    model: call.model,
    phase: call.phase,
    rawTokens: call.rawTokens,
    tokensIn: metricFromRaw(call.rawTokens, (raw) => raw.inputTokens),
    tokensOut: metricFromRaw(call.rawTokens, (raw) => raw.outputTokens),
    tokens: metricFromRaw(call.rawTokens, effectiveTokens),
    costUsd: call.costUsd,
  };
}

/**
 * Build numbered per-**model-call** rows from provider-attempt telemetry.
 *
 * A producer that made calls and published no per-call breakdown contributes a
 * single `attempt-total` row carrying its own totals — the numbers it did
 * publish, labelled as the summary they are, rather than one row per call
 * invented out of a division.
 */
export function iterationsFromAttemptTelemetry(
  attempts: readonly AttemptTelemetry[],
): RunIterationTelemetry[] {
  const rows: RunIterationTelemetry[] = [];
  for (const attempt of attempts) {
    if (attempt.calls.length > 0) {
      for (const call of attempt.calls) rows.push(rowFromCall(call, rows.length + 1));
      continue;
    }
    if (attempt.invocations > 0) {
      rows.push(
        rowFromCall(
          {
            model: attempt.model,
            phase: `attempt-total (${attempt.invocations} call(s), no per-call breakdown published)`,
            rawTokens: attempt.rawTokens,
            costUsd: attempt.costUsd,
          },
          rows.length + 1,
        ),
      );
    }
  }
  return rows;
}

/**
 * Summarize one run's accounting into run-level totals.
 *
 * Every total is `unavailable` unless the input positively accounts for the
 * run, and `unmeasuredReasons` is non-empty exactly when `unmeasuredSegments`
 * is — so no reporter can print a total without being able to print what is
 * missing from it.
 */
export function summarizeRunTelemetry(input: RunTelemetryInput): RunTelemetrySummary {
  const { iterations, unmeasured, zeroCallDeclarations } = input;

  const tokensIn = aggregateMetrics(
    iterations.map((it) => it.tokensIn),
    unmeasured,
    zeroCallDeclarations,
  );
  const tokensOut = aggregateMetrics(
    iterations.map((it) => it.tokensOut),
    unmeasured,
    zeroCallDeclarations,
  );
  const tokens = aggregateMetrics(
    iterations.map((it) => it.tokens),
    unmeasured,
    zeroCallDeclarations,
  );
  const costUsd = aggregateMetrics(
    iterations.map((it) => it.costUsd),
    unmeasured,
    zeroCallDeclarations,
  );

  const perRow = iterations.reduce((sum, it) => {
    return (
      sum +
      Math.max(unmeasuredSegmentsOfRaw(it.rawTokens), unmeasuredSegmentsOfMetric(it.costUsd))
    );
  }, 0);

  const nothingRecorded =
    iterations.length === 0 && unmeasured.length === 0 && zeroCallDeclarations === 0;

  const unmeasuredSegments = perRow + unmeasured.length + (nothingRecorded ? 1 : 0);
  const unmeasuredReasons = mergeReasons([
    nothingRecorded ? [NOTHING_RECORDED_REASON] : [],
    unmeasured.map((segment) => segment.reason),
    ...iterations.map((it) =>
      it.rawTokens.status === 'unavailable' ? [...it.rawTokens.reasons] : [],
    ),
    ...iterations.map((it) => (it.costUsd.status === 'unavailable' ? [...it.costUsd.reasons] : [])),
  ]);

  return { tokensIn, tokensOut, tokens, costUsd, iterations, unmeasuredSegments, unmeasuredReasons };
}

/** A run nobody accounted for, stated as such. Never a zero. */
export function unrecordedRunTelemetry(...reasons: readonly string[]): RunTelemetrySummary {
  return summarizeRunTelemetry({
    iterations: [],
    unmeasured: reasons.map((reason) => ({ reason })),
    zeroCallDeclarations: 0,
  });
}

/** Fold two inputs — the fix step's, plus whatever the rest of the run knows. */
export function mergeTelemetryInputs(
  ...inputs: readonly RunTelemetryInput[]
): RunTelemetryInput {
  const iterations: RunIterationTelemetry[] = [];
  const unmeasured: UnmeasuredSegment[] = [];
  let zeroCallDeclarations = 0;
  for (const input of inputs) {
    for (const row of input.iterations) iterations.push({ ...row, n: iterations.length + 1 });
    unmeasured.push(...input.unmeasured);
    zeroCallDeclarations += input.zeroCallDeclarations;
  }
  return { iterations, unmeasured, zeroCallDeclarations };
}

/**
 * Whether an `invocations: 0` attempt is a claim this module can act on.
 *
 * A zero-call declaration is the one route by which an empty row set becomes
 * `measured(0)`, so it has to be **self-consistent**: a producer stating it made
 * no model call while carrying non-zero or unavailable totals is contradicting
 * itself, and `iterationsFromAttemptTelemetry` emits no row for it — so the
 * numbers it did carry would vanish into a confident zero. Same class as the
 * empty-array case, arriving through a field rather than through a length.
 */
function isCredibleZeroDeclaration(attempt: AttemptTelemetry): boolean {
  if (attempt.invocations !== 0 || attempt.calls.length > 0) return false;
  if (attempt.rawTokens.status !== 'measured' || attempt.costUsd.status !== 'measured') return false;
  return effectiveTokens(attempt.rawTokens.value) === 0 && attempt.costUsd.value === 0;
}

/**
 * Add segments to an input **without replacing the ones it already carries.**
 *
 * Spreading and then assigning `unmeasured:` silently dropped whatever
 * `inputFromAttempts` had recorded — the same "an absence overwrites a fact"
 * shape this module is about, in an object literal.
 */
function withExtraUnmeasured(
  input: RunTelemetryInput,
  extra: readonly UnmeasuredSegment[],
): RunTelemetryInput {
  return { ...input, unmeasured: [...input.unmeasured, ...extra] };
}

function inputFromAttempts(attempts: readonly AttemptTelemetry[]): RunTelemetryInput {
  const contradictory = attempts.filter(
    (a) => a.invocations === 0 && a.calls.length === 0 && !isCredibleZeroDeclaration(a),
  );
  return {
    iterations: iterationsFromAttemptTelemetry(attempts),
    unmeasured: contradictory.map((a) => ({
      reason:
        `provider "${a.model}" declared invocations: 0 while carrying totals that are not a ` +
        `measured zero, so its own numbers are recorded by no row; the contradiction is counted ` +
        `as unmeasured rather than resolved in either direction`,
    })),
    zeroCallDeclarations: attempts.filter(isCredibleZeroDeclaration).length,
  };
}

/**
 * Read a run's accounting out of a `FixOutcome`.
 *
 * - Preferred source: `FixOutcome.attempted[].telemetry` (the fallback chain).
 * - Fallback source: `FixOutcome.telemetry` (a single-provider fixer), also
 *   used when an attempt chain exists but no attempt in it published anything.
 * - **An attempt with no telemetry is an unmeasured segment naming that
 *   provider**, not a zero. The runner cannot know whether an opaque provider
 *   called a model; a provider that knows says so with `invocations: 0`.
 */
export function telemetryInputFromFixOutcome(outcome: FixOutcome): RunTelemetryInput {
  const attempted = outcome.attempted ?? [];
  if (attempted.length > 0) {
    const published = attempted
      .map((attempt) => attempt.telemetry)
      .filter((telemetry): telemetry is AttemptTelemetry => telemetry !== undefined);

    const silent = attempted.filter((attempt) => attempt.telemetry === undefined);
    const silentSegments: UnmeasuredSegment[] = silent.map((attempt) => ({
      reason:
        `provider "${attempt.provider}" published no telemetry for its attempt, so any model ` +
        `call it made is unaccounted`,
    }));

    if (published.length === 0 && outcome.telemetry) {
      // A chain in which nobody published, wrapping a producer that did. Reading
      // the chain alone would discard a real measurement — so the outer record
      // is kept.
      //
      // **The silent attempts are kept too, and that is the repair.** Returning
      // the outer record alone typed the total `measured` with
      // `unmeasuredSegments: 0` for a chain of N providers none of which said
      // anything: blocker 1 exactly, one branch away from the line it was found
      // on. Nothing states that a top-level record covers the whole chain, and
      // "it probably does" is the inference this module refuses everywhere else.
      // A measured subtotal beside N unmeasured segments is the honest reading.
      return withExtraUnmeasured(inputFromAttempts([outcome.telemetry]), silentSegments);
    }

    return withExtraUnmeasured(inputFromAttempts(published), silentSegments);
  }

  if (outcome.telemetry) return inputFromAttempts([outcome.telemetry]);
  return {
    iterations: [],
    unmeasured: [{ reason: FIXER_PUBLISHED_NO_TELEMETRY }],
    zeroCallDeclarations: 0,
  };
}

/**
 * The `AttemptTelemetry` shape for a producer that calls no model at all.
 *
 * Exported so a deterministic fixer can make the claim rather than leaving the
 * runner to infer it from silence — which is the inference this whole module
 * exists to refuse.
 */
export function noModelCallsTelemetry(model: string): AttemptTelemetry {
  return {
    model,
    invocations: 0,
    calls: [],
    rawTokens: noModelCallsRawTokens(),
    costUsd: { status: 'measured', value: 0 },
  };
}
