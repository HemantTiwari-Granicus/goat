/**
 * Read-only analytics over the review ledger.
 *
 * The one rule that matters here: a rate computed over zero observations
 * must say so, explicitly, and never collapse to 0, 1, 100%, NaN, or null.
 * The whole point of this instrument is that the repo has been planning
 * against a statistic with a zero denominator (precision-at-merge over zero
 * recorded reviews) — a stats function that quietly reports 0% reproduces
 * that exact bug with more ceremony.
 */
import { FAILURE_MODES, VERDICTS, type FailureMode, type ReviewVerdict, type Verdict } from './types.js';
import type { MalformedLedgerLine } from './writer.js';

export type RateResult =
  | { readonly status: 'ok'; readonly rate: number; readonly numerator: number; readonly denominator: number }
  | { readonly status: 'no-observations'; readonly reason: string };

export type FailureModeRateResult =
  | {
      readonly status: 'ok';
      readonly rates: Readonly<Record<FailureMode, number>>;
      readonly denominator: number;
    }
  | { readonly status: 'no-observations'; readonly reason: string };

export interface ReviewLedgerStats {
  readonly total: number;
  readonly malformedCount: number;
  readonly byVerdict: Readonly<Record<Verdict, number>>;
  readonly byFailureMode: Readonly<Record<FailureMode, number>>;
  /** accepted / total. Refuses when total === 0. */
  readonly precisionAtMerge: RateResult;
  /** Per-failure-mode share of every verdict that carries a failureMode (rejected + accepted-with-changes). Refuses when that count is 0. */
  readonly failureModeRate: FailureModeRateResult;
}

/** `accepted / total`. Never returns a number when `records` is empty. */
export function computePrecisionAtMerge(records: readonly ReviewVerdict[]): RateResult {
  if (records.length === 0) {
    return {
      status: 'no-observations',
      reason: 'ledger has 0 recorded verdicts; precision-at-merge is undefined, not 0',
    };
  }
  const accepted = records.filter((r) => r.verdict === 'accepted').length;
  return { status: 'ok', rate: accepted / records.length, numerator: accepted, denominator: records.length };
}

/**
 * Share of each failure mode among verdicts that carry one (rejected +
 * accepted-with-changes). Refuses over zero such verdicts — a repo that has
 * only ever recorded acceptances has no basis for a failure-mode rate,
 * regardless of how many acceptances it has.
 */
export function computeFailureModeRate(records: readonly ReviewVerdict[]): FailureModeRateResult {
  const withFailureMode = records.filter((r) => r.failureMode !== null);
  if (withFailureMode.length === 0) {
    return {
      status: 'no-observations',
      reason: 'ledger has 0 rejected/accepted-with-changes verdicts; failure-mode rate is undefined, not 0',
    };
  }
  const counts = zeroedFailureModeCounts();
  for (const r of withFailureMode) counts[r.failureMode as FailureMode]++;
  const rates = Object.fromEntries(
    FAILURE_MODES.map((m) => [m, counts[m] / withFailureMode.length]),
  ) as Record<FailureMode, number>;
  return { status: 'ok', rates, denominator: withFailureMode.length };
}

export function collectReviewLedgerStats(
  records: readonly ReviewVerdict[],
  malformed: readonly MalformedLedgerLine[] = [],
): ReviewLedgerStats {
  const byVerdict = zeroedVerdictCounts();
  const byFailureMode = zeroedFailureModeCounts();
  for (const r of records) {
    byVerdict[r.verdict]++;
    if (r.failureMode !== null) byFailureMode[r.failureMode]++;
  }
  return {
    total: records.length,
    malformedCount: malformed.length,
    byVerdict,
    byFailureMode,
    precisionAtMerge: computePrecisionAtMerge(records),
    failureModeRate: computeFailureModeRate(records),
  };
}

export function formatReviewLedgerStats(stats: ReviewLedgerStats): string {
  const lines = [
    `review-ledger stats: ${stats.total} verdict(s)`,
    ...(stats.malformedCount > 0
      ? [`  malformed line(s): ${stats.malformedCount} (ledger is not clean)`]
      : []),
    '  by verdict:',
    ...VERDICTS.map((v) => `    ${v}: ${stats.byVerdict[v]}`),
    '  by failureMode:',
    ...FAILURE_MODES.map((m) => `    ${m}: ${stats.byFailureMode[m]}`),
    '  precision-at-merge:',
    stats.precisionAtMerge.status === 'ok'
      ? `    ${(stats.precisionAtMerge.rate * 100).toFixed(1)}% (${stats.precisionAtMerge.numerator}/${stats.precisionAtMerge.denominator})`
      : `    NO OBSERVATIONS — ${stats.precisionAtMerge.reason}`,
    '  failure-mode rate (share of rejected + accepted-with-changes):',
    ...formatFailureModeRate(stats.failureModeRate),
  ];
  return lines.join('\n');
}

function formatFailureModeRate(result: FailureModeRateResult): string[] {
  if (result.status !== 'ok') return [`    NO OBSERVATIONS — ${result.reason}`];
  const { rates, denominator } = result;
  return [
    `    (of ${denominator})`,
    ...FAILURE_MODES.map((m) => `    ${m}: ${(rates[m] * 100).toFixed(1)}%`),
  ];
}

function zeroedVerdictCounts(): Record<Verdict, number> {
  return Object.fromEntries(VERDICTS.map((v) => [v, 0])) as Record<Verdict, number>;
}

function zeroedFailureModeCounts(): Record<FailureMode, number> {
  return Object.fromEntries(FAILURE_MODES.map((m) => [m, 0])) as Record<FailureMode, number>;
}
