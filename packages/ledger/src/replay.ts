/**
 * Exact-tier replay (LEARNING.md §3c).
 *
 * Re-apply a stored patch as a candidate with provenance `replay:<recordId>`.
 * Memory says "seen before", never "still true": the caller still runs steps
 * 8–12 unchanged. Stale `specHash` hits are excluded (demoted by retrieve).
 */
import { createHash } from 'node:crypto';
import type { LedgerHunk, LedgerPatch, LedgerRecord } from './types.js';
import { retrieve, type RecallHit, type RetrieveQuery } from './retrieve.js';

export const REPLAY_PROVENANCE_PREFIX = 'replay:';

/** Stable, human-readable id for provenance and PR bodies. */
export function replayRecordId(record: LedgerRecord): string {
  const digest = createHash('sha256')
    .update(record.ticket)
    .update('\0')
    .update(record.recordedAt)
    .update('\0')
    .update(record.fingerprint)
    .digest('hex')
    .slice(0, 12);
  return `${record.ticket}@${digest}`;
}

export function replayProvenance(record: LedgerRecord): string {
  return `${REPLAY_PROVENANCE_PREFIX}${replayRecordId(record)}`;
}

export function isReplayProvenance(provenance: string | undefined): boolean {
  return typeof provenance === 'string' && provenance.startsWith(REPLAY_PROVENANCE_PREFIX);
}

/**
 * Exact-tier, PR-READY, non-demoted, with at least one non-empty hunk.
 * Newest exact hit wins (retrieve already ranks by tier then recency).
 */
export function selectReplayCandidate(
  records: readonly LedgerRecord[],
  query: RetrieveQuery,
): RecallHit | null {
  const hits = retrieve(records, { ...query, k: query.k ?? 8 });
  for (const hit of hits) {
    if (hit.demoted) continue;
    if (hit.tier !== 'exact') continue;
    if (hit.record.outcome !== 'PR-READY') continue;
    if (!hasReplayablePatch(hit.record.patch)) continue;
    return hit;
  }
  return null;
}

function hasReplayablePatch(patch: LedgerPatch | null): boolean {
  if (!patch) return false;
  return patch.files.some((f) => f.hunks.some((h) => h.beforeLines.length > 0 || h.afterLines.length > 0));
}

/** One file edit ready for `buildPatch` / the codemod applier. */
export interface ReplayEdit {
  readonly path: string;
  readonly before: string;
  readonly after: string;
}

export type MaterializeReplayResult =
  | { readonly ok: true; readonly edits: readonly ReplayEdit[]; readonly record: LedgerRecord; readonly provenance: string }
  | { readonly ok: false; readonly reason: string };

/**
 * Apply stored hunks onto current file text. Refuses when any hunk's
 * `beforeLines` no longer match (the recurrence is not byte-identical).
 */
export function materializeReplayEdits(
  record: LedgerRecord,
  readText: (repoRelativePath: string) => string | null,
): MaterializeReplayResult {
  if (!hasReplayablePatch(record.patch)) {
    return { ok: false, reason: 'ledger record has no replayable hunks' };
  }
  const edits: ReplayEdit[] = [];
  for (const file of record.patch!.files) {
    if (file.hunks.length === 0) continue;
    const current = readText(file.path);
    if (current === null) {
      return { ok: false, reason: `replay cannot read ${file.path}` };
    }
    const after = applyHunks(current, file.hunks);
    if (after === null) {
      return {
        ok: false,
        reason:
          `replay hunks no longer match ${file.path} — the stored before-lines are absent, ` +
          `so this is not the same defect recurrence`,
      };
    }
    if (after === current) {
      return {
        ok: false,
        reason: `replay of ${file.path} would be a no-op on the current tree`,
      };
    }
    edits.push({ path: file.path, before: current, after });
  }
  if (edits.length === 0) {
    return { ok: false, reason: 'replay produced no file edits' };
  }
  return {
    ok: true,
    edits,
    record,
    provenance: replayProvenance(record),
  };
}

/**
 * Apply hunks bottom-up so line numbers stay valid. Returns null on mismatch.
 */
export function applyHunks(text: string, hunks: readonly LedgerHunk[]): string | null {
  const lines = text.split('\n');
  const ordered = [...hunks].sort((a, b) => b.beforeStart - a.beforeStart);
  for (const hunk of ordered) {
    const start = hunk.beforeStart - 1;
    if (start < 0 || start + hunk.beforeLines.length > lines.length) return null;
    for (let i = 0; i < hunk.beforeLines.length; i += 1) {
      if (lines[start + i] !== hunk.beforeLines[i]) return null;
    }
    lines.splice(start, hunk.beforeLines.length, ...hunk.afterLines);
  }
  return lines.join('\n');
}
