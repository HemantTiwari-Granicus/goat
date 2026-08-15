/**
 * `@wcag-bot/ledger`: append-only experience records.
 *
 * Verification never imports this package. The writer is injected at the CLI /
 * MCP boundary as `deps.ledger` (LEARNING.md §0 / §2).
 */
export {
  LEDGER_OUTCOMES,
  LedgerRecordSchema,
  LedgerAttemptSchema,
  LedgerPatchSchema,
  LedgerGateEvidenceSchema,
  parseLedgerRecord,
  assertSafeLedgerPath,
  type LedgerOutcome,
  type LedgerRecord,
  type LedgerAttempt,
  type LedgerPatch,
  type LedgerGateEvidence,
} from './types.js';

export {
  fingerprintNode,
  fingerprintFromEvidence,
  attributeNamesFromSnippet,
  normaliseLandmark,
  type NodeFingerprintInput,
} from './fingerprint.js';

export {
  assertInsideRoot,
  createLedgerWriter,
  foldTenantSlug,
  listLedgerTenants,
  sanitiseTargetRepo,
  type LedgerWriter,
  type LedgerWriterOptions,
  type MalformedLedgerLine,
  type ReadAllDetailed,
} from './writer.js';

export {
  buildLedgerRecord,
  type BuildRecordOptions,
  type RunSnapshot,
  type VerdictSnap,
} from './record.js';

export {
  collectLedgerStats,
  formatLedgerStats,
  type LedgerStats,
} from './stats.js';

export {
  resolveLedgerActivation,
  ledgerStatusLine,
  ledgerOutcomeLine,
  isExplicitLedgerOff,
  createLedgerSink,
  type LedgerActivation,
  type LedgerTally,
  type ResolveLedgerOptions,
} from './activate.js';
