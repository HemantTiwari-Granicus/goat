/**
 * Types for the W3C ARIA-AT corpus.
 *
 * ARIA-AT assertions are deliberately assistive-technology-agnostic: they say
 * "role 'checkbox' is conveyed", never "NVDA utters the string X". That is what
 * makes them satisfiable without running a real screen reader — see docs/plan.md §3.
 */

export type Priority = 1 | 2 | 3;

/**
 * What kind of evidence can satisfy an assertion, measured across all 40 APG
 * patterns. See docs/build.md §I.1 for the distribution.
 */
export type Bucket =
  /** Readable from the accessibility tree at rest. */
  | 'AX_STATIC'
  /** Needs a before/after capture to observe a transition. */
  | 'AX_DELTA'
  /** Needs simulated screen-reader output — ordering, boundaries, live regions. */
  | 'VSR'
  /** Genuinely requires a real AT. Exactly 2 of 395 priority-1 assertions. */
  | 'UNSAT';

/**
 * Which gate can actually produce the evidence.
 *
 * The `aria-snapshot` / `cdp-ax-tree` split is not cosmetic. Playwright's ARIA
 * snapshot structurally omits accessible *descriptions* and every range value
 * (valuenow/valuetext/min/max) — verified by reading `ariaSnapshot.ts`. Those
 * assertions are invisible to it and must go through CDP. See docs/architecture.md C1.
 */
export type EvidenceSource =
  /** G2a — Playwright `locator.ariaSnapshot()`. Cross-browser, cheap. */
  | 'aria-snapshot'
  /** G2b — CDP `Accessibility.getPartialAXTree`. Chromium-only. */
  | 'cdp-ax-tree'
  /** G2a/G2b captured either side of an interaction. */
  | 'ax-delta'
  /** G3 — screen-reader simulator. */
  | 'simulator'
  /** Nothing we can run. Verifier must report INCONCLUSIVE, never PASS. */
  | 'none';

/** Which upstream file the assertion was read from. */
export type AssertionSource =
  /** Modern schema: `tests/apg/<pattern>/data/assertions.csv`. */
  | 'v2_assertions_csv'
  /**
   * Pre-2021 schema: assertions inline in `tests.csv` as assertion1..N columns,
   * priority encoded as a "2:" prefix. 13 of 40 patterns still use this and have
   * no assertions.csv at all — a naive fetcher silently loses a third of the
   * corpus, including both patterns carrying UNSAT assertions.
   */
  | 'v1_tests_csv_derived';

export interface AriaAtAssertion {
  /** APG pattern directory name, e.g. "checkbox". */
  readonly pattern: string;
  /** Stable id within the pattern, e.g. "roleCheckbox". */
  readonly assertionId: string;
  /** 1 = MUST, 2 = SHOULD, 3 = MAY. Only priority 1 is gate-enforcing. */
  readonly priority: Priority;
  /** Human-readable requirement, e.g. "Role 'checkbox' is conveyed". */
  readonly statement: string;
  /** Verb phrase form, e.g. "convey role 'checkbox'". */
  readonly phrase: string;
  /** ARIA/HTML features this assertion exercises. */
  readonly refIds: readonly string[];
  readonly source: AssertionSource;
  readonly bucket: Bucket;
  /** Fine-grained classification, e.g. "accessible name", "value (valuenow/valuetext)". */
  readonly kind: string;
  /** Why it landed in this bucket. */
  readonly reason: string;
  /** Which gate must produce the evidence. Derived from bucket + kind. */
  readonly evidence: EvidenceSource;
}

export interface PatternCoverage {
  readonly pattern: string;
  readonly priority1Count: number;
  readonly buckets: Readonly<Record<Bucket, number>>;
  /** True when no priority-1 assertion is UNSAT. 38 of 40 patterns. */
  readonly fullyCovered: boolean;
  /** Priority-1 assertion ids we cannot verify without a real AT. */
  readonly unsatisfiable: readonly string[];
  /** Distinct evidence sources needed — tells the verifier which gates to run. */
  readonly evidenceRequired: readonly EvidenceSource[];
}

export interface CorpusStats {
  readonly patterns: number;
  readonly assertions: number;
  readonly priority1: number;
  readonly buckets: Readonly<Record<Bucket, number>>;
  readonly evidence: Readonly<Record<EvidenceSource, number>>;
  readonly fullyCoveredPatterns: number;
}
