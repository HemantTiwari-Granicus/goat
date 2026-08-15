/**
 * Typed, offline lookup over the W3C ARIA-AT corpus.
 *
 * Everything here is keyed lookup — no search, no similarity. Gate 0 produces a
 * pattern name, and that name indexes straight into the assertion set (docs/plan.md §12).
 */
import data from '../data/assertions.json' with { type: 'json' };
import type {
  AriaAtAssertion,
  Bucket,
  CorpusStats,
  EvidenceSource,
  PatternCoverage,
  Priority,
} from './types.js';

export type * from './types.js';

const ASSERTIONS = data.assertions as readonly AriaAtAssertion[];
const PATTERNS = data.patterns as readonly string[];

const byPattern = new Map<string, AriaAtAssertion[]>();
for (const a of ASSERTIONS) {
  const list = byPattern.get(a.pattern);
  if (list) list.push(a);
  else byPattern.set(a.pattern, [a]);
}

/** All 40 APG pattern names present in the corpus. */
export function listPatterns(): readonly string[] {
  return PATTERNS;
}

export function isKnownPattern(pattern: string): boolean {
  return byPattern.has(pattern);
}

/**
 * Assertions for a pattern, optionally filtered by priority.
 *
 * Gate 4 requires priority 1 only. Priority 2 stays advisory: its unsatisfiable
 * rate is 12.5% against priority 1's 0.5%, because W3C were already filtering
 * AT-specific assertions out of priority 1 (docs/build.md §I.1).
 */
export function getAssertions(
  pattern: string,
  opts: { priority?: Priority } = {},
): readonly AriaAtAssertion[] {
  const all = byPattern.get(pattern);
  if (!all) throw new Error(`unknown APG pattern: ${pattern}`);
  return opts.priority === undefined ? all : all.filter((a) => a.priority === opts.priority);
}

/** The priority-1 (MUST) set — what Gate 4 enforces. */
export function getRequiredAssertions(pattern: string): readonly AriaAtAssertion[] {
  return getAssertions(pattern, { priority: 1 });
}

/**
 * Coverage report for a pattern.
 *
 * `fullyCovered === false` means the pattern carries a priority-1 assertion we
 * cannot verify without a real screen reader. The verifier must emit
 * INCONCLUSIVE for those assertions — never PASS. Two patterns are affected:
 * `combobox-select-only` and `menubar-editor`, both asserting AT-internal
 * navigation-mode state rather than anything about the page.
 */
export function getCoverage(pattern: string): PatternCoverage {
  const p1 = getRequiredAssertions(pattern);
  const buckets: Record<Bucket, number> = { AX_STATIC: 0, AX_DELTA: 0, VSR: 0, UNSAT: 0 };
  const evidence = new Set<EvidenceSource>();
  const unsatisfiable: string[] = [];

  for (const a of p1) {
    buckets[a.bucket]++;
    evidence.add(a.evidence);
    if (a.bucket === 'UNSAT') unsatisfiable.push(a.assertionId);
  }

  return {
    pattern,
    priority1Count: p1.length,
    buckets,
    fullyCovered: unsatisfiable.length === 0,
    unsatisfiable,
    evidenceRequired: [...evidence].sort(),
  };
}

/**
 * Which gates must run to decide this pattern. Lets the verifier skip CDP (and
 * its Chromium-only constraint) entirely when no assertion needs it.
 */
export function getRequiredEvidence(pattern: string): readonly EvidenceSource[] {
  return getCoverage(pattern).evidenceRequired;
}

/** Priority-1 assertions that no gate can satisfy. Empty for 38 of 40 patterns. */
export function getUnsatisfiable(pattern: string): readonly AriaAtAssertion[] {
  return getRequiredAssertions(pattern).filter((a) => a.bucket === 'UNSAT');
}

/** Corpus-wide totals. Asserted in tests so a bad regeneration fails loudly. */
export function getStats(): CorpusStats {
  const p1 = ASSERTIONS.filter((a) => a.priority === 1);
  const buckets: Record<Bucket, number> = { AX_STATIC: 0, AX_DELTA: 0, VSR: 0, UNSAT: 0 };
  const evidence: Record<EvidenceSource, number> = {
    'aria-snapshot': 0,
    'cdp-ax-tree': 0,
    'ax-delta': 0,
    simulator: 0,
    none: 0,
  };
  for (const a of p1) {
    buckets[a.bucket]++;
    evidence[a.evidence]++;
  }
  return {
    patterns: PATTERNS.length,
    assertions: ASSERTIONS.length,
    priority1: p1.length,
    buckets,
    evidence,
    fullyCoveredPatterns: PATTERNS.filter((p) => getCoverage(p).fullyCovered).length,
  };
}
