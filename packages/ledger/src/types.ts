/**
 * The ledger record: a projection of one completed run.
 *
 * LEARNING.md §2. Failures and refusals are first-class. Timestamps live here
 * and nowhere else new (the stated determinism carve-out). Absolute paths and
 * harnessUrl are forbidden in every field.
 */
import { z } from 'zod';

export const LEDGER_OUTCOMES = ['PR-READY', 'ESCALATED'] as const;
export type LedgerOutcome = (typeof LEDGER_OUTCOMES)[number];

export const LedgerAttemptSchema = z.object({
  provider: z.string().min(1),
  outcome: z.enum(['patch', 'refused']),
  detail: z.string(),
});
export type LedgerAttempt = z.infer<typeof LedgerAttemptSchema>;

/**
 * One contiguous before→after hunk. Lines only — never a whole file.
 * LEARNING.md §2: the minimal patch, load-bearing for L2 replay.
 */
export const LedgerHunkSchema = z.object({
  beforeStart: z.number().int().positive(),
  afterStart: z.number().int().positive(),
  beforeLines: z.array(z.string()),
  afterLines: z.array(z.string()),
});
export type LedgerHunk = z.infer<typeof LedgerHunkSchema>;

export const LedgerPatchFileSchema = z.object({
  path: z.string().min(1),
  linesChanged: z.number().int().nonnegative(),
  /** Minimal hunks. Empty when the writer had no before/after (pre-L1 records). */
  hunks: z.array(LedgerHunkSchema),
});
export type LedgerPatchFile = z.infer<typeof LedgerPatchFileSchema>;

export const LedgerPatchSchema = z.object({
  files: z.array(LedgerPatchFileSchema),
  summary: z.string(),
});
export type LedgerPatch = z.infer<typeof LedgerPatchSchema>;

export const LedgerGateEvidenceSchema = z.object({
  baseline: z.string().nullable(),
  fixed: z.string().nullable(),
  vacuity: z.string().nullable(),
  g5: z.string().nullable(),
});
export type LedgerGateEvidence = z.infer<typeof LedgerGateEvidenceSchema>;

export const LedgerRecordSchema = z
  .object({
    ticket: z.string().min(1),
    ruleKey: z.string().nullable(),
    specHash: z.string().nullable(),
    /** Repo-relative when known. Never absolute. */
    componentPath: z.string().nullable(),
    fingerprint: z.string().min(1),
    outcome: z.enum(LEDGER_OUTCOMES),
    escalationCause: z.string().nullable(),
    provenance: z.string().nullable(),
    patch: LedgerPatchSchema.nullable(),
    gateEvidence: LedgerGateEvidenceSchema,
    attempts: z.array(LedgerAttemptSchema),
    recordedAt: z.string().min(1),
  })
  .strict();

export type LedgerRecord = z.infer<typeof LedgerRecordSchema>;

export function parseLedgerRecord(raw: unknown): LedgerRecord {
  return LedgerRecordSchema.parse(raw);
}

/** Reject absolute paths and URL-shaped values before they reach a record. */
export function assertSafeLedgerPath(value: string, field: string): void {
  if (value.startsWith('/') || /^[A-Za-z]:[\\/]/.test(value)) {
    throw new Error(`${field} must be repo-relative, not absolute: ${JSON.stringify(value)}`);
  }
  if (/^[a-zA-Z][a-zA-Z0-9+.-]*:/.test(value)) {
    throw new Error(`${field} must not be a URL: ${JSON.stringify(value)}`);
  }
  if (value.includes('..')) {
    throw new Error(`${field} must not contain '..': ${JSON.stringify(value)}`);
  }
}
