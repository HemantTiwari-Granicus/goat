import type {
  AttemptTelemetry,
  FixOutcome,
  RawTokenUsage,
  RawTokenUsageValue,
  RunIterationTelemetry,
  RunTelemetrySummary,
  TelemetryValue,
} from './types.js';

export const ZERO_RAW_TOKENS: RawTokenUsage = {
  inputTokens: 0,
  outputTokens: 0,
  cacheReadTokens: 0,
  cacheWriteTokens: 0,
};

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
    measuredValue,
    unmeasuredSegments,
    reasons:
      reasons.length > 0
        ? reasons
        : ['provider did not publish this metric for one or more segments'],
  };
}

function metricFromRaw(
  raw: RawTokenUsageValue,
  pick: (value: RawTokenUsage) => number,
): TelemetryValue {
  if (raw.status === 'measured') return measured(pick(raw.value));
  return unavailable(pick(raw.measuredValue), raw.unmeasuredSegments, raw.reasons);
}

function aggregateMetrics(metrics: readonly TelemetryValue[]): TelemetryValue {
  if (metrics.length === 0) return measured(0);
  let measuredValue = 0;
  let unmeasuredSegments = 0;
  const reasons: string[][] = [];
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

/**
 * Build numbered iteration rows from provider-attempt telemetry records.
 */
export function iterationsFromAttemptTelemetry(
  attempts: readonly AttemptTelemetry[],
): RunIterationTelemetry[] {
  return attempts.map((attempt, index) => ({
    n: index + 1,
    model: attempt.model,
    rawTokens: attempt.rawTokens,
    tokensIn: metricFromRaw(attempt.rawTokens, (raw) => raw.inputTokens),
    tokensOut: metricFromRaw(attempt.rawTokens, (raw) => raw.outputTokens),
    tokens: metricFromRaw(attempt.rawTokens, effectiveTokens),
    costUsd: attempt.costUsd,
  }));
}

/**
 * Summarize one run's iteration telemetry into run-level totals.
 */
export function summarizeRunTelemetry(
  iterations: readonly RunIterationTelemetry[],
): RunTelemetrySummary {
  const tokensIn = aggregateMetrics(iterations.map((it) => it.tokensIn));
  const tokensOut = aggregateMetrics(iterations.map((it) => it.tokensOut));
  const tokens = aggregateMetrics(iterations.map((it) => it.tokens));
  const costUsd = aggregateMetrics(iterations.map((it) => it.costUsd));

  const unmeasuredSegments = iterations.reduce((sum, it) => {
    const perIteration = Math.max(
      unmeasuredSegmentsOfRaw(it.rawTokens),
      unmeasuredSegmentsOfMetric(it.costUsd),
    );
    return sum + perIteration;
  }, 0);

  return { tokensIn, tokensOut, tokens, costUsd, iterations, unmeasuredSegments };
}

/**
 * Read telemetry rows from a `FixOutcome`.
 *
 * - Preferred source: `FixOutcome.attempted[].telemetry` (fallback chain).
 * - Fallback source: `FixOutcome.telemetry` (single-provider fixer).
 */
export function attemptTelemetryFromFixOutcome(
  outcome: FixOutcome,
): AttemptTelemetry[] {
  if (outcome.attempted && outcome.attempted.length > 0) {
    return outcome.attempted
      .map((attempt) => attempt.telemetry)
      .filter((telemetry): telemetry is AttemptTelemetry => telemetry !== undefined);
  }
  return outcome.telemetry ? [outcome.telemetry] : [];
}

