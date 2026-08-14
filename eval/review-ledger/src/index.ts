/**
 * `@wcag-bot/eval-review-ledger`: the instrument that gives precision-at-merge
 * a denominator.
 *
 * Records human review verdicts, append-only. Never infers, predicts, or
 * scores one — `verdict`, `failureMode`, and `reviewer` are always supplied
 * by a human caller.
 */
export {
  VERDICTS,
  FAILURE_MODES,
  ReviewVerdictSchema,
  TicketRefSchema,
  RunRefSchema,
  PrRefSchema,
  parseReviewVerdict,
  InvalidReviewVerdictError,
  type Verdict,
  type FailureMode,
  type ReviewVerdict,
  type TicketRef,
  type RunRef,
  type PrRef,
} from './types.js';

export { createReviewLedger, type ReviewLedger, type ReadLedgerResult, type MalformedLedgerLine } from './writer.js';

export {
  deriveVerdictId,
  buildReviewVerdictCandidate,
  fillReviewVerdictDefaults,
  recordVerdict,
  type RecordVerdictInput,
} from './record.js';

export {
  collectReviewLedgerStats,
  computePrecisionAtMerge,
  computeFailureModeRate,
  formatReviewLedgerStats,
  type ReviewLedgerStats,
  type RateResult,
  type FailureModeRateResult,
} from './stats.js';

export { run, cmdRecord, cmdStats, parseFlags, USAGE, consoleIo, type Io } from './commands.js';
