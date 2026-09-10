import type { AssertionSpec } from '@wcag-bot/assertion-spec';

export type GateId = 'G1' | 'G2a' | 'G2b' | 'G3' | 'G4' | 'G5' | 'G6' | 'G7' | 'G8';

export const GATE_NAMES: Readonly<Record<GateId, string>> = {
  G1: 'rule engines',
  G2a: 'aria snapshot',
  G2b: 'cdp ax tree',
  G3: 'screen reader simulator',
  G4: 'aria-at conformance',
  G5: 'non-regression delta',
  G6: 'keyboard behaviour',
  G7: 'contrast',
  G8: 'dom attributes',
};

/**
 * Gate-level status.
 *
 * `inconclusive` means the gate could not run — harness failed to load, fixture
 * threw, substrate timed out. It is an infrastructure failure, NOT evidence about
 * the code, and it must never be laundered into a `fail` that burns a loop
 * iteration. See `computeVerdict`.
 */
export type GateStatus = 'pass' | 'fail' | 'inconclusive' | 'skipped';

/**
 * Assertion-level status.
 *
 * `inconclusive` here is different from the gate-level meaning: the gate ran fine
 * but this particular assertion cannot be decided — the ARIA-AT assertions that
 * require a real AT are the canonical case. Two of 395 priority-1 assertions.
 */
export type AssertionStatus = 'pass' | 'fail' | 'inconclusive' | 'inapplicable';

export interface NodeEvidence {
  readonly selector: string;
  /** Serialised accessible node — the ARIA snapshot fragment or CDP AXNode. */
  readonly axSubtree?: unknown;
  readonly screenshot?: string;
}

export interface AssertionOutcome {
  readonly assertionId: string;
  readonly status: AssertionStatus;
  readonly expected?: unknown;
  readonly actual?: unknown;
  /** Why, when the status is `inconclusive` or `inapplicable`. */
  readonly reason?: string;
  readonly nodes?: readonly NodeEvidence[];
}

export interface GateResult {
  readonly gate: GateId;
  readonly status: GateStatus;
  readonly assertions: readonly AssertionOutcome[];
  readonly detail?: Readonly<Record<string, unknown>>;
  readonly durationMs: number;
}

export interface Violation {
  readonly engine: 'axe' | 'equal-access';
  readonly ruleId: string;
  /**
   * Stable identity for delta comparison. Uses the ancestry chain, never axe's
   * `target` selector — axe's own maintainers flag that field as unstable under
   * generated ids and classes, and it is mid-rework.
   */
  readonly fingerprint: string;
  readonly impact?: string;
  readonly html?: string;
}

/** An accessibility result that the regression scan could not decide. */
export interface RegressionUncertainty extends Violation {
  readonly reason: 'axe-incomplete' | 'coverage-gap' | 'identity-ambiguous' | 'scan-invalid';
  /** Attribution only. `true` never exempts a new or changed result. */
  readonly inTargetScope: boolean;
}

export interface Regression {
  /**
   * Whether a regression check actually ran.
   *
   * **The three states are `measured && clean`, `measured && dirty`, and
   * `!measured`.** They were collapsed into two: the old `EMPTY_REGRESSION` had
   * `newViolations: []`, which is byte-identical to "we compared before and
   * after and nothing broke". Every `verify()` call that ran no regression gate
   * therefore reported a clean regression, and the verdict printed *"N
   * assertion(s) passed with no regression"* from a run that measured none.
   *
   * An empty array is only evidence when someone looked. This flag is what says
   * whether anyone did, and it is required rather than optional so that a new
   * producer of `Regression` has to answer the question.
   */
  readonly measured: boolean;
  /** Must be empty. ~30% of LLM patches introduce new violations. */
  readonly newViolations: readonly Violation[];
  /** Tree changes outside the intended target subtree. Must be empty. */
  readonly axTreeDiff: readonly { readonly selector: string; readonly change: string }[];
  readonly visualDiff: readonly { readonly fixture: string; readonly pixelDelta: number }[];
  readonly unitTests: 'pass' | 'fail' | 'skipped';
  /**
   * axe results that could neither pass nor fail — gradient and background-image
   * contrast lands here rather than in violations. It blocks PASS as
   * INCONCLUSIVE; only a proven violation is a FAIL.
   */
  readonly unresolvedIncomplete: readonly RegressionUncertainty[];
  /**
   * Uncertainty already present on the baseline and still present outside the
   * changed surface. It is not evidence of a new regression, but it must remain
   * visible so a measured comparison is never described as completely clean.
   */
  readonly baselineLimitations: readonly RegressionUncertainty[];
}

export type Verdict = 'PASS' | 'FAIL' | 'INCONCLUSIVE';

export interface VerifyResult {
  readonly verdict: Verdict;
  readonly specId: string;
  /** A verdict is only meaningful alongside the version that produced it. */
  readonly verifierVersion: string;
  readonly target: readonly AssertionOutcome[];
  readonly regression: Regression;
  readonly gates: Readonly<Partial<Record<GateId, GateResult>>>;
  /** Human-readable justification for the verdict. Always populated. */
  readonly reasons: readonly string[];
  readonly durationMs: number;
}

export interface GateContext {
  readonly spec: AssertionSpec;
  /** Baseline captured before the fix, for delta gates. Absent on a baseline run. */
  readonly baseline?: VerifyResult;
}

export interface Gate {
  readonly id: GateId;
  /**
   * True when running this gate changes the page — clicks, key presses, focus
   * moves, navigation, injected attributes.
   *
   * This is load-bearing, not documentation. A mutating gate that runs before a
   * read-only one can put the page into the very state the read-only gate is
   * asked to verify, and the resulting PASS is evidence the verifier
   * manufactured itself. Measured: with gates ordered [G6, G2a, G2b] an
   * `aria-expanded: true` assertion passed only because G6 had clicked the
   * trigger; reordered, the same spec correctly failed.
   *
   * **Required, because neither group is a safe home for a gate that did not
   * say.** It was `mutatesPage?: boolean`, and `verify()` partitioned on
   * `!g.mutatesPage`, so a gate whose author forgot the line went into the
   * READ-ONLY group and ran *first* — the one position from which it can
   * fabricate the state every later gate reads. That is the fail-open default
   * `expectedAssertionIds: []` already was, in a different field.
   *
   * The obvious repair — default to `true` — only mirrors the defect. G3 and G6
   * reset *before* each assertion and never after, and G5 leaves its
   * `data-g5-scope` marks on the document, so a genuinely read-only gate pushed
   * into the mutating group observes a page three other gates have driven. Both
   * defaults produce the same false-PASS; only the direction of the lie changes.
   *
   * So absence is not defaulted, it is refused — see the validation in
   * `verify()`. Nothing here can be inferred from what the caller left out.
   *
   * If a gate is ever genuinely neither (mutates and then provably restores),
   * that is a third value to add to this field explicitly, with the restoration
   * verified rather than promised. It is not something to express by omission.
   */
  readonly mutatesPage: boolean;
  /** False when the spec contains nothing this gate can decide. */
  appliesTo(spec: AssertionSpec): boolean;
  run(ctx: GateContext): Promise<GateResult>;
}

/**
 * Nobody looked.
 *
 * Deliberately **not** named `EMPTY_REGRESSION` any more. That name described
 * the shape and hid the meaning, and every read of it — in `verify()`, in the
 * verdict's closing line, in `formatFeedback` — silently upgraded "not measured"
 * to "measured clean". Renaming it forces every use site to state which of the
 * three states it means.
 */
export const UNMEASURED_REGRESSION: Regression = {
  measured: false,
  newViolations: [],
  axTreeDiff: [],
  visualDiff: [],
  unitTests: 'skipped',
  unresolvedIncomplete: [],
  baselineLimitations: [],
};

/** Somebody looked and found nothing. Only a gate that actually ran may claim this. */
export const CLEAN_REGRESSION: Regression = { ...UNMEASURED_REGRESSION, measured: true };
