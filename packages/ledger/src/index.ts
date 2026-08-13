/**
 * `@wcag-bot/ledger`: append-only experience records + deterministic recall.
 *
 * Verification never imports this package. The writer is injected at the CLI /
 * MCP boundary as `deps.ledger` (LEARNING.md §0 / §2). Retrieval is read-only
 * and attaches only at classification and fix-authoring (LEARNING.md §3).
 */
export {
  LEDGER_OUTCOMES,
  LedgerRecordSchema,
  LedgerAttemptSchema,
  LedgerPatchSchema,
  LedgerPatchFileSchema,
  LedgerHunkSchema,
  LedgerGateEvidenceSchema,
  parseLedgerRecord,
  assertSafeLedgerPath,
  type LedgerOutcome,
  type LedgerRecord,
  type LedgerAttempt,
  type LedgerPatch,
  type LedgerPatchFile,
  type LedgerHunk,
  type LedgerGateEvidence,
} from './types.js';

export {
  fingerprintNode,
  fingerprintFromEvidence,
  attributeNamesFromSnippet,
  normaliseLandmark,
  type NodeFacts,
  type NodeFingerprintInput,
} from './fingerprint.js';

export {
  createLedgerWriter,
  listLedgerTenants,
  sanitiseTargetRepo,
  type LedgerWriter,
  type LedgerWriterOptions,
} from './writer.js';

export {
  buildLedgerRecord,
  type BuildRecordOptions,
  type RunSnapshot,
  type SnapshotPatchFile,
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
  createLedgerSink,
  type LedgerActivation,
  type ResolveLedgerOptions,
} from './activate.js';

export {
  retrieve,
  selectClassificationExemplars,
  selectFixExemplars,
  RECALL_TIERS,
  DEFAULT_RECALL_K,
  type RecallTier,
  type RecallHit,
  type RetrieveQuery,
} from './retrieve.js';

export {
  exemplarFence,
  renderClassificationExemplars,
  renderFixExemplars,
  renderFixExemplarsUnderBudget,
  EXEMPLAR_FENCE_TOKEN,
} from './exemplars.js';

export {
  loadClassificationExemplarsSection,
  loadFixExemplarsSection,
} from './load-recall.js';
