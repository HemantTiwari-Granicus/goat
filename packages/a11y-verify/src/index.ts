import { parseSpec, type AssertionSpec } from '@wcag-bot/assertion-spec';
import {
  UNMEASURED_REGRESSION,
  type Gate,
  type GateId,
  type GateResult,
  type Regression,
  type VerifyResult,
} from './types.js';
import { toRegression } from './gates/regression.js';
import {
  computeVerdict,
  mergeOutcomes,
  type RegressionExpectation,
} from './verdict.js';
import { VERIFIER_VERSION } from './standard-gates.js';

export * from './types.js';
export * from './axe-engine.js';
export * from './verdict.js';
export * from './feedback.js';
export * from './ax/node.js';
export * from './substrate/playwright.js';
export {
  assertLandedOnRequestedOrigin,
  SubstrateRedirectedError,
} from './substrate/landed.js';
export * from './gates/aria-snapshot.js';
export * from './gates/cdp-ax-tree.js';
export * from './gates/rules.js';
export * from './gates/collapse.js';
export * from './gates/behavior.js';
export * from './gates/contrast.js';
export * from './gates/simulator.js';
export * from './gates/aria-at.js';
export * from './gates/dom.js';
export * from './gates/regression.js';
export * from './ax/identity.js';
export * from './ax/read.js';
export * from './ax/resolve.js';
export {
  ASSERTION_KIND_DECIDED_BY,
  STANDARD_VERIFY_GATE_IDS,
  VERIFIER_VERSION,
  readVerifierVersion,
  createStandardGates,
  gateCoverageGaps,
  gateSetCoversSpec,
  type GateCoverageGap,
  type StandardGatesOptions,
  type StandardVerifyGateId,
} from './standard-gates.js';

/**
 * The caller's declaration of **which kind of run this is** — the fact
 * `verify()` cannot observe for itself: whether a patch was applied to the
 * substrate this run is looking at.
 *
 *  - `'unpatched'` — no patch precedes this run (a baseline run, a calibration
 *    case, a plain scan). There is genuinely nothing to regression-check, and
 *    an unmeasured regression may accompany a PASS.
 *  - `'patched'` — a patch is under verification. A PASS now requires measured
 *    regression evidence (a G5 gate with a before-scan, or `regression`);
 *    declaring this and omitting the evidence is an INCONCLUSIVE, never a pass.
 *  - `{ patched: true, acceptUnmeasuredRegression }` — a patch is under
 *    verification and the caller **explicitly** accepts that this call measures
 *    no regression, with a reason the verdict prints. For pipelines that run G5
 *    outside `verify()` (the runner measures it as its own step 11) and for
 *    harnesses that measure the confirm direction only. What was silent
 *    forgetting becomes a grep-able sentence in the verdict.
 *
 * **Omitting the declaration is not an endorsement of the old behaviour.** An
 * undeclared run can still FAIL — a failure is evidence and silence never
 * suppresses it — but it can no longer PASS with an unmeasured regression:
 * round 10 left that hole open ("the trigger is only as honest as the caller")
 * and this type is what closes it. Undeclared-with-`baseline` still infers
 * `'patched'`, since supplying a pre-fix result to compare against already says
 * so; it is the *absence* of every signal that now abstains instead of passing.
 */
export type RunDeclaration =
  | 'unpatched'
  | 'patched'
  | { readonly patched: true; readonly acceptUnmeasuredRegression: string };

export interface RunOptions {
  readonly spec: AssertionSpec;
  readonly gates: readonly Gate[];
  /**
   * The pre-fix run this one is being compared against.
   *
   * Supplying it still declares this a **patch verification** (it is the field
   * that already carried the meaning — `GateContext.baseline`: *"Absent on a
   * baseline run"*), so a regression check stays mandatory whenever it is
   * present. What its presence can no longer do is carry the whole burden: its
   * *absence* used to read as "baseline run", which made forgetting it a silent
   * PASS. That side now belongs to `run` — see `RunDeclaration`.
   */
  readonly baseline?: VerifyResult;
  /**
   * Regression evidence the CALLER measured — visual diffs, unit tests, an
   * engine this package does not run. G5's own evidence no longer has to come
   * through here: when a G5 gate is in `gates`, `verify()` reads its result
   * directly and merges the two.
   *
   * Absent means *not measured*, which is now distinguishable from measured and
   * clean; it does not default to an empty-but-measured value.
   */
  readonly regression?: Regression;
  /**
   * Which kind of run this is — see `RunDeclaration`.
   *
   * Optional in the signature so existing callers keep compiling, but not
   * optional in effect: an undeclared run with no measured regression cannot
   * PASS. The declaration is where "there was nothing to check" stops being
   * inferable from silence.
   */
  readonly run?: RunDeclaration;
  readonly now?: () => number;
}

/**
 * Resolve the caller's declaration into what the verdict may claim.
 *
 * Throws on the two caller bugs, for the same reason an invalid spec throws: a
 * verdict implies the question was well-posed, and manufacturing one here would
 * hide the defect at exactly the layer meant to catch it.
 *
 *  - `'unpatched'` alongside `baseline` is a contradiction — handing over a
 *    pre-fix result to compare against IS the claim that this run verifies a
 *    patch. Silently preferring either side would let the two meanings drift.
 *  - A malformed declaration (an unknown string, a waiver without a reason)
 *    must not be shrugged into `'undeclared'`: the caller *tried* to declare,
 *    and downgrading a botched claim to silence is how `params: {nonesuch}`
 *    passed nine round-9 false-PASSes.
 */
function resolveExpectation(
  run: RunDeclaration | undefined,
  hasBaseline: boolean,
): RegressionExpectation {
  if (run === undefined) return hasBaseline ? 'required' : 'undeclared';
  if (run === 'unpatched') {
    if (hasBaseline) {
      throw new Error(
        "verify() was told run: 'unpatched' and also given `baseline` — a pre-fix result to " +
          'compare against is what makes a run a patch verification, so both cannot be true. ' +
          'Drop the baseline, or declare the run patched.',
      );
    }
    return 'not-expected';
  }
  if (run === 'patched') return 'required';
  const patched = (run as { patched?: unknown }).patched;
  const reason = (run as { acceptUnmeasuredRegression?: unknown }).acceptUnmeasuredRegression;
  if (patched !== true || typeof reason !== 'string' || reason.trim() === '') {
    throw new Error(
      `verify() was given an invalid run declaration ${JSON.stringify(run)} — ` +
        "expected 'unpatched', 'patched', or { patched: true, acceptUnmeasuredRegression: " +
        "'<non-empty reason>' }. A waiver without a reason is the silent skip this field exists " +
        'to make impossible.',
    );
  }
  return { waived: reason };
}

/**
 * Combine caller-supplied regression evidence with G5's.
 *
 * `measured` is a disjunction: either source having looked means somebody
 * looked. Everything else is a union, because two sources reporting different
 * regressions both reported real ones.
 */
function mergeRegression(a: Regression | undefined, b: Regression | undefined): Regression {
  if (!a) return b ?? UNMEASURED_REGRESSION;
  if (!b) return a;
  return {
    measured: a.measured || b.measured,
    newViolations: [...a.newViolations, ...b.newViolations],
    axTreeDiff: [...a.axTreeDiff, ...b.axTreeDiff],
    visualDiff: [...a.visualDiff, ...b.visualDiff],
    unresolvedIncomplete: [...a.unresolvedIncomplete, ...b.unresolvedIncomplete],
    baselineLimitations: [...a.baselineLimitations, ...b.baselineLimitations],
    // A failure anywhere is a failure; 'skipped' must never overwrite a real result.
    unitTests:
      a.unitTests === 'fail' || b.unitTests === 'fail'
        ? 'fail'
        : a.unitTests === 'pass' || b.unitTests === 'pass'
          ? 'pass'
          : 'skipped',
  };
}

/**
 * Run the applicable gates and decide a verdict.
 *
 * Gates are isolated: one throwing yields an `inconclusive` gate result rather
 * than taking down the run, so an integration bug surfaces as "could not verify"
 * instead of a spurious FAIL that burns a loop iteration.
 */
export async function verify(opts: RunOptions): Promise<VerifyResult> {
  const clock = opts.now ?? (() => Date.now());
  const started = clock();
  const gates: Partial<Record<GateId, GateResult>> = {};

  // Validate here, not only in Gate 0.
  //
  // `parseSpec` rejects vacuous assertions — a `namePattern` matching the empty
  // string, an expectation asserting no property — but it was called ONLY by
  // `compileFromRule`. Every other caller (the eval harness, the tests, any
  // future CLI or MCP entry point) reached the gates unvalidated, and an
  // expectation asserting nothing came back PASS. The guard existed and simply
  // was not on the path.
  //
  // A malformed spec is a caller bug, so it throws rather than returning
  // INCONCLUSIVE: a verdict implies the spec was checkable, and manufacturing
  // one here would hide the defect at exactly the layer meant to catch it.
  // Resolve the run declaration BEFORE anything runs: a contradictory or
  // malformed declaration is a caller bug, and it should throw before a browser
  // spins up, not after every gate has spent its budget.
  const regressionExpectation = resolveExpectation(opts.run, opts.baseline !== undefined);

  let validated: AssertionSpec;
  try {
    // Use the VALIDATED value, not the original. Running the gates against the
    // input object is harmless only while the schema neither defaults nor
    // transforms anything — a guarantee nobody was maintaining, and one that
    // broke the moment a `.default()` was added during this very review.
    validated = parseSpec(opts.spec);
  } catch (err) {
    const issues =
      err && typeof err === 'object' && 'issues' in err
        ? (err as { issues?: readonly { path: string; message: string }[] }).issues ?? []
        : [];
    throw new Error(
      `verify() was given an invalid AssertionSpec — ` +
        (issues.length > 0
          ? issues.map((i) => `${i.path}: ${i.message}`).join('; ')
          : String(err instanceof Error ? err.message : err)),
    );
  }

  // Results are keyed by gate id, so two gates sharing one would silently
  // overwrite each other — and the loser's FAIL would be erased before
  // `mergeOutcomes` ever saw it. Running G2a across several browser engines is
  // an intended use, so this is reachable, not theoretical.
  const ids = opts.gates.map((g) => g.id);
  const duplicates = ids.filter((id, i) => ids.indexOf(id) !== i);
  if (duplicates.length > 0) {
    throw new Error(
      `duplicate gate ids: ${[...new Set(duplicates)].join(', ')} — ` +
        `give each instance a distinct id or results will be silently dropped`,
    );
  }

  // Every gate must have said whether it mutates the page, and said it as a
  // boolean.
  //
  // `mutatesPage` was optional and the partition below read it as `!mutatesPage`,
  // so a gate that never declared sorted into the READ-ONLY group and ran first —
  // precisely the position from which it can create the state every later gate is
  // then asked to verify. Executed: an undeclared gate that clicks a disclosure,
  // ahead of a gate asserting `expanded: true`, returns PASS about the verifier's
  // own click.
  //
  // This is checked here, and not only in the type, because the type is not on
  // this path for everyone who reaches it: `tsconfig.include` is `src/**`, so
  // every gate literal under `test/` type-checks against nothing, and the MCP
  // server's callers are a host's JSON. Guards belong on the path.
  //
  // It THROWS rather than defaulting, because there is no safe default —
  // read-only lets an undeclared mutator manufacture evidence, and mutating puts
  // an undeclared reader behind G3/G5/G6, which all leave the page driven. It
  // also throws rather than abstaining, matching the duplicate-id check and the
  // run declaration above it: a structural defect in the arguments to `verify()`
  // is a caller bug, and a verdict implies the question was well-posed.
  const undeclared = opts.gates.filter((g) => typeof g.mutatesPage !== 'boolean');
  if (undeclared.length > 0) {
    throw new Error(
      `gate(s) ${undeclared.map((g) => g.id).join(', ')} did not declare mutatesPage as a ` +
        `boolean (got ${undeclared.map((g) => JSON.stringify(g.mutatesPage)).join(', ')}) — ` +
        `read-only gates are run before mutating ones so that a mutating gate cannot create ` +
        `the state a later gate is asked to verify, and a gate that does not say cannot be ` +
        `placed in either group safely. Declare mutatesPage: true if running it clicks, types, ` +
        `moves focus, navigates or writes to the DOM; false if it only reads.`,
    );
  }

  // Read-only gates run first, unconditionally, regardless of the order the
  // caller supplied. A mutating gate running first can put the page into the
  // state a later gate is asked to verify, turning the oracle into the source of
  // its own evidence. Ordering is too important to leave to the caller.
  //
  // Partitioned on the two boolean values explicitly, never on truthiness. The
  // check above has already established there is no third case, so this is not
  // load-bearing today; it is here so that deleting or weakening that check
  // cannot quietly restore the coercion this defect was made of — `'no'` sorted
  // into the mutating group and `0` into the read-only one, both the opposite of
  // what they say.
  const ordered = [
    ...opts.gates.filter((g) => g.mutatesPage === false),
    ...opts.gates.filter((g) => g.mutatesPage === true),
  ];

  for (const gate of ordered) {
    const gateStarted = clock();
    try {
      // `appliesTo` used to run OUTSIDE this try — the one call in the loop
      // that was not isolated. Every other gate integration bug (a bad
      // result shape, a throw from `run`) already surfaces as an
      // inconclusive gate result instead of taking the whole run down; a
      // throwing `appliesTo` (a gate reading a spec field that is not
      // there) escaped `verify()` entirely and produced no VerifyResult at
      // all — failing precisely when the isolation promise mattered most.
      if (!gate.appliesTo(validated)) {
        gates[gate.id] = {
          gate: gate.id,
          status: 'skipped',
          assertions: [],
          durationMs: 0,
          detail: { reason: 'no assertions of a kind this gate can decide' },
        };
        continue;
      }
      const result = await gate.run({
        spec: validated,
        ...(opts.baseline ? { baseline: opts.baseline } : {}),
      });
      // Validate the shape here rather than trusting it downstream: a gate that
      // returns a malformed result would otherwise throw outside this try block
      // and produce no VerifyResult at all — failing precisely when the
      // "surfaces as could-not-verify" promise matters most.
      if (!result || !Array.isArray(result.assertions)) {
        throw new Error(`gate ${gate.id} returned a malformed result`);
      }
      gates[gate.id] = result;
    } catch (err) {
      gates[gate.id] = {
        gate: gate.id,
        status: 'inconclusive',
        assertions: [],
        durationMs: clock() - gateStarted,
        detail: { error: err instanceof Error ? err.message : String(err) },
      };
    }
  }

  // Merge before deciding: G2a abstaining on what only G2b can see must not sit
  // alongside G2b's answer and block the verdict.
  const target = mergeOutcomes(Object.values(gates).flatMap((g) => g.assertions));

  // Wire G5 into the verdict. `toRegression` existed and had ZERO callers
  // repo-wide, so a G5 that ran and failed still reached `computeVerdict` as an
  // empty regression, `VerifyResult.regression` reported clean, and
  // `formatFeedback` printed nothing about the violations the patch introduced.
  // Dead code shaped exactly like the missing wiring reads as done, which is why
  // this is wired rather than deleted.
  const g5 = gates.G5;
  const regression = mergeRegression(opts.regression, g5 ? toRegression(g5) : undefined);

  const { verdict, reasons } = computeVerdict({
    gates,
    target,
    regression,
    // What this run declared about itself — resolved up top, before the gates
    // ran. Round 10 inferred a boolean from `baseline !== undefined` and left
    // the residue on record: a caller that verifies a fix and simply forgets
    // the field was indistinguishable from a baseline run, and PASSed. Now the
    // exemption has to be said out loud (`run: 'unpatched'`, or an explicit
    // waiver); silence plus an unmeasured regression abstains.
    regressionExpectation,
    // Reconciling against the spec is what stops an uncovered assertion from
    // disappearing into a PASS.
    expectedAssertionIds: validated.assertions.map((a) => a.id),
  });

  return {
    verdict,
    specId: validated.specId,
    verifierVersion: VERIFIER_VERSION,
    target,
    regression,
    gates,
    reasons,
    durationMs: clock() - started,
  };
}
