/**
 * Ledger retrieval (LEARNING.md §1 + §3).
 *
 * Deterministic, dependency-free: filter by rule key, rank by fingerprint match
 * then recency, cap at k=2. Reads the ledger; never writes.
 *
 * Tiers (strictest first):
 *   exact — same componentPath + same rule key
 *   class — same rule key + same fingerprint
 *   rule  — same rule key only
 *
 * `specHash` staleness (§5): when the current template hash disagrees with a
 * record's, that hit demotes to rule-tier (exact/class disabled for it).
 */
import type { LedgerRecord } from './types.js';

export const RECALL_TIERS = ['exact', 'class', 'rule'] as const;
export type RecallTier = (typeof RECALL_TIERS)[number];

export const DEFAULT_RECALL_K = 2;

export interface RetrieveQuery {
  readonly ruleKey: string;
  /** Structured fingerprint of the current failing node. */
  readonly fingerprint: string;
  /** Repo-relative component path when known. */
  readonly componentPath?: string | null;
  /**
   * Current Gate-0 / spec content hash. When set and a record's `specHash`
   * differs (both non-null), that record demotes to rule-tier.
   */
  readonly specHash?: string | null;
  /** Cap. Default 2. */
  readonly k?: number;
}

export interface RecallHit {
  readonly record: LedgerRecord;
  readonly tier: RecallTier;
  /** True when specHash mismatched and the hit was demoted to rule-tier. */
  readonly demoted: boolean;
}

const TIER_RANK: Record<RecallTier, number> = { exact: 0, class: 1, rule: 2 };

/**
 * Retrieve up to k hits for a query. Pure function over an in-memory record
 * list (callers load via `LedgerWriter.readAll`).
 */
export function retrieve(
  records: readonly LedgerRecord[],
  query: RetrieveQuery,
): readonly RecallHit[] {
  const k = query.k ?? DEFAULT_RECALL_K;
  if (k <= 0) return [];
  const ruleKey = query.ruleKey.trim();
  if (!ruleKey) return [];

  const candidates: RecallHit[] = [];
  for (const record of records) {
    if (record.ruleKey !== ruleKey) continue;
    const demoted = isStale(record, query.specHash);
    const tier = demoted ? 'rule' : classifyTier(record, query);
    candidates.push({ record, tier, demoted });
  }

  candidates.sort((a, b) => {
    const tr = TIER_RANK[a.tier] - TIER_RANK[b.tier];
    if (tr !== 0) return tr;
    // Within a tier: fingerprint match first, then recency (newest first).
    const aFp = a.record.fingerprint === query.fingerprint ? 0 : 1;
    const bFp = b.record.fingerprint === query.fingerprint ? 0 : 1;
    if (aFp !== bFp) return aFp - bFp;
    const aAt = a.record.recordedAt;
    const bAt = b.record.recordedAt;
    if (aAt < bAt) return 1;
    if (aAt > bAt) return -1;
    return a.record.ticket < b.record.ticket ? -1 : a.record.ticket > b.record.ticket ? 1 : 0;
  });

  return candidates.slice(0, k);
}

function isStale(record: LedgerRecord, currentSpecHash: string | null | undefined): boolean {
  if (currentSpecHash === null || currentSpecHash === undefined || currentSpecHash === '') {
    return false;
  }
  if (record.specHash === null || record.specHash === '') return false;
  return record.specHash !== currentSpecHash;
}

function classifyTier(record: LedgerRecord, query: RetrieveQuery): RecallTier {
  const path = query.componentPath?.trim() || null;
  // exact: same componentPath + same rule key (target repo is the JSONL namespace)
  if (path && record.componentPath && record.componentPath === path) {
    return 'exact';
  }
  if (record.fingerprint === query.fingerprint) return 'class';
  return 'rule';
}

/**
 * Classification few-shot selection (§3a).
 *
 * Up to 2 prior tickets. Positive exemplars are **PR-READY only** (oracle-
 * verified). When abstain keys have precedent in the ledger, reserve one slot
 * for an ESCALATED abstain exemplar so abstention stays taught, not eroded.
 */
export function selectClassificationExemplars(
  records: readonly LedgerRecord[],
  opts: {
    readonly ruleKey?: string | null;
    readonly k?: number;
    readonly currentSpecHash?: string | null;
  } = {},
): readonly RecallHit[] {
  const k = opts.k ?? DEFAULT_RECALL_K;
  const abstainPrecedent = records.filter(
    (r) =>
      r.outcome === 'ESCALATED' &&
      typeof r.ruleKey === 'string' &&
      r.ruleKey.startsWith('abstain:'),
  );
  // Newest abstain first.
  abstainPrecedent.sort((a, b) => (a.recordedAt < b.recordedAt ? 1 : a.recordedAt > b.recordedAt ? -1 : 0));

  const positivePool = records.filter((r) => {
    if (r.outcome !== 'PR-READY') return false;
    if (opts.ruleKey && r.ruleKey !== opts.ruleKey) return false;
    return true;
  });

  const hits: RecallHit[] = [];
  if (abstainPrecedent.length > 0 && k > 0) {
    const abs = abstainPrecedent[0]!;
    hits.push({
      record: abs,
      tier: 'rule',
      demoted: isStale(abs, opts.currentSpecHash),
    });
  }

  const remaining = k - hits.length;
  if (remaining <= 0) return hits;

  // Prefer same-rule positives; fall back to any PR-READY.
  const sameRule = positivePool.filter((r) => opts.ruleKey && r.ruleKey === opts.ruleKey);
  const ordered = (sameRule.length > 0 ? sameRule : positivePool)
    .slice()
    .sort((a, b) => (a.recordedAt < b.recordedAt ? 1 : a.recordedAt > b.recordedAt ? -1 : 0));

  for (const r of ordered) {
    if (hits.some((h) => h.record.ticket === r.ticket && h.record.recordedAt === r.recordedAt)) {
      continue;
    }
    hits.push({
      record: r,
      tier: opts.ruleKey && r.ruleKey === opts.ruleKey ? 'rule' : 'rule',
      demoted: isStale(r, opts.currentSpecHash),
    });
    if (hits.length >= k) break;
  }
  return hits;
}

/**
 * Fix-prompt exemplar selection (§3b): **class-tier only**, PR-READY with a
 * non-empty minimal patch. Exact-tier hits belong to L2 replay (§3c), not to
 * prompt injection — injecting them here would double-apply. Stale specHash
 * demotions (rule-tier) are excluded: they must not inject a diff under a
 * template that has changed.
 */
export function selectFixExemplars(
  records: readonly LedgerRecord[],
  query: RetrieveQuery,
): readonly RecallHit[] {
  const hits = retrieve(records, query);
  return hits.filter(
    (h) =>
      !h.demoted &&
      h.tier === 'class' &&
      h.record.outcome === 'PR-READY' &&
      h.record.patch !== null &&
      h.record.patch.files.some((f) => f.hunks.length > 0),
  );
}
