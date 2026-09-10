import type {
  AssertionOutcome,
  GateId,
  GateResult,
  Regression,
  Verdict,
} from './types.js';

/**
 * What this run is entitled to claim about regression, derived from the
 * caller's declaration (`RunOptions.run`) — never from what happened to be
 * measured.
 *
 * Round 10 keyed the escalation on a boolean inferred from `baseline !== undefined`
 * and recorded the residue: *"a runner that verifies a fix and forgets `baseline`
 * still gets no escalation"* — the forgotten case was byte-identical to the
 * legitimate baseline run. This type is the four-way answer that makes silence
 * its own state:
 *
 *  - `'required'`      — the caller declared a patch is under verification (or
 *                        supplied `baseline`, which means the same thing). An
 *                        unmeasured regression blocks PASS.
 *  - `'not-expected'`  — the caller declared **no patch precedes this run**, so
 *                        there is genuinely nothing to regress. The only state
 *                        in which an unmeasured regression may accompany a PASS
 *                        without further ceremony.
 *  - `{ waived }`      — the caller declared a patch IS being verified and
 *                        explicitly accepted the missing check, with a reason
 *                        the verdict prints. Loud where forgetting was silent.
 *  - `'undeclared'`    — the caller said nothing. Indistinguishable from
 *                        forgetting, so a would-be PASS with an unmeasured
 *                        regression abstains instead. FAIL evidence is
 *                        unaffected — silence never suppresses a failure.
 */
export type RegressionExpectation =
  | 'required'
  | 'not-expected'
  | 'undeclared'
  | { readonly waived: string };

export interface VerdictInput {
  readonly gates: Readonly<Partial<Record<GateId, GateResult>>>;
  readonly target: readonly AssertionOutcome[];
  readonly regression: Regression;
  /**
   * Every assertion id the spec asked for.
   *
   * Without this the verdict is computed purely from what gates happened to
   * report, so an assertion no gate covered vanishes silently and the run passes
   * on the remainder.
   *
   * **Required.** It was optional, defaulting to `[]` — which is fail-open, the
   * exact pattern this codebase refuses everywhere else. The real entry point
   * always supplied it, so nothing was wrong in production; but the eval
   * harness, the tests and any future MCP entry point reached `computeVerdict`
   * directly, and each of those would have silently skipped the check. Pass an
   * explicit `[]` where a test genuinely asserts nothing.
   */
  readonly expectedAssertionIds: readonly string[];
  /**
   * What this run may claim about regression — see `RegressionExpectation`.
   *
   * Most `verify()` calls legitimately have no regression evidence: a baseline
   * run has nothing to regress against, and the Phase 2 eval runs four gates and
   * no G5. Forcing INCONCLUSIVE on every unmeasured run would turn 7 SOLVED into
   * 0 — a regression, not a fix. So the escalation is conditional — but the
   * condition is now a *declaration*, not an inference: `'not-expected'` must be
   * said, never assumed from an absent field.
   *
   * **Required, not optional.** `expectedAssertionIds` used to default to `[]`
   * and that default was fail-open; an expectation defaulting to `'not-expected'`
   * would be the identical mistake, since every caller that forgot it would
   * silently opt out of the check it exists to enforce. This replaced the
   * round-10 `regressionRequired: boolean`, whose `false` collapsed "nothing to
   * check" and "nobody said" into one value.
   */
  readonly regressionExpectation: RegressionExpectation;
}

export interface VerdictDecision {
  readonly verdict: Verdict;
  readonly reasons: readonly string[];
}

/**
 * Every reason kind a `Regression` can independently prove wrong.
 *
 * Shared between step 1 (a crashed gate, escalating INCONCLUSIVE) and step 2b
 * (the normal FAIL path) below so the two cannot drift apart. They used to be
 * two hand-written blocks: step 1 carried only `newViolations` and
 * `axTreeDiff` forward, silently dropping `unitTests`, `visualDiff` and
 * `unresolvedIncomplete` — the three kinds step 2b already knew how to
 * report. A run with failing unit tests plus one crashed gate escalated as
 * "infrastructure failure, not a code problem" with no mention of the
 * failing tests (P0b-4).
 *
 * `prefix` frames the same five facts for whichever step is asking: step 2b
 * passes `''` ("this failed on THIS run"), step 1 passes
 * `'(observed before the gate failure) '` ("this was measured before an
 * unrelated gate crashed, and is still true").
 */
function regressionFailureReasons(r: Regression, prefix: string): string[] {
  const out: string[] = [];
  if (r.newViolations.length > 0) {
    out.push(
      `${prefix}${r.newViolations.length} new violation(s) introduced: ${r.newViolations
        .map((v) => v.ruleId)
        .slice(0, 5)
        .join(', ')}`,
    );
  }
  if (r.axTreeDiff.length > 0) {
    out.push(
      `${prefix}accessibility tree changed outside the target subtree (${r.axTreeDiff.length} node(s))`,
    );
  }
  if (r.visualDiff.length > 0) {
    out.push(`${prefix}visual regression in ${r.visualDiff.length} fixture(s)`);
  }
  if (r.unitTests === 'fail') {
    out.push(`${prefix}unit tests failed on the touched packages`);
  }
  return out;
}

function regressionUncertaintyReasons(r: Regression, prefix: string): string[] {
  if (r.unresolvedIncomplete.length === 0) return [];
  return [
    `${prefix}${r.unresolvedIncomplete.length} unresolved incomplete result(s): ${r.unresolvedIncomplete
      .map((v) => v.ruleId)
      .slice(0, 5)
      .join(', ')} — resolve or waive explicitly`,
  ];
}

/**
 * Collapse per-gate outcomes into one outcome per assertion.
 *
 * Several gates legitimately report on the same assertion: G2a abstains on a
 * range value it cannot observe and G2b decides it. Without merging, that
 * abstention would sit alongside the decision and block a PASS forever — the
 * routing design would silently never pass anything.
 *
 * A definitive result beats an abstention. Two definitive results that CONTRADICT
 * each other are not resolved in either direction: that means two independent
 * implementations of the same spec disagree, which is a bug in this pipeline, and
 * a verdict built on it would be untrustworthy whichever side we picked.
 */
export function mergeOutcomes(
  outcomes: readonly AssertionOutcome[],
): readonly AssertionOutcome[] {
  const byId = new Map<string, AssertionOutcome[]>();
  for (const o of outcomes) {
    const list = byId.get(o.assertionId);
    if (list) list.push(o);
    else byId.set(o.assertionId, [o]);
  }

  return [...byId.values()].map((group) => {
    if (group.length === 1) return group[0]!;

    const failed = group.filter((o) => o.status === 'fail');
    const passed = group.filter((o) => o.status === 'pass');

    if (failed.length > 0 && passed.length > 0) {
      return {
        assertionId: group[0]!.assertionId,
        status: 'inconclusive' as const,
        expected: failed[0]!.expected,
        actual: failed[0]!.actual,
        reason:
          'evidence sources disagree on this assertion — verifier bug, not a code defect',
        nodes: group.flatMap((o) => o.nodes ?? []),
      };
    }
    if (failed.length > 0) return failed[0]!;
    if (passed.length > 0) return passed[0]!;
    return group.find((o) => o.status === 'inconclusive') ?? group[0]!;
  });
}

/**
 * Decide PASS / FAIL / INCONCLUSIVE.
 *
 * The precedence is deliberate and each step exists to close a specific hole:
 *
 *   1. Gate-level inconclusive wins outright. A harness that failed to load says
 *      nothing about the code, so it must not become a FAIL that burns a loop
 *      iteration — that is how infrastructure flake gets misattributed to the bot
 *      and poisons precision-at-merge.
 *   2. A definite failure beats uncertainty elsewhere. FAIL is actionable and is
 *      the safe direction: nothing ships on it.
 *   3. Regression evidence that was expected and never arrived blocks PASS. "We
 *      did not look" is not "we looked and it was clean", and this is the gate
 *      guarding the most common failure mode there is (~30% of model-authored
 *      patches introduce a new violation).
 *   4. An undecidable assertion blocks PASS. The two ARIA-AT assertions that need
 *      a real AT must report INCONCLUSIVE, never a vacuous pass.
 *   5. A spec where nothing was applicable cannot PASS. "No assertion failed" is
 *      not evidence when no assertion ran — this is the worst failure mode an
 *      oracle has, because it is silent.
 *   6. (last) A would-be PASS from a run that never declared what kind of run it
 *      is, with no measured regression, abstains. Last because the missing
 *      declaration is a fact about the caller: every more specific diagnosis
 *      outranks it, but silence must never reach the PASS line.
 */
export function computeVerdict(input: VerdictInput): VerdictDecision {
  const reasons: string[] = [];

  // 1. Infrastructure failure — not evidence about the code.
  const brokenGates = Object.values(input.gates).filter((g) => g.status === 'inconclusive');
  if (brokenGates.length > 0) {
    for (const g of brokenGates) {
      reasons.push(
        g.gate === 'G5' && input.regression.unresolvedIncomplete.length > 0
          ? `gate G5 could not complete its regression decision${detailSuffix(g)}`
          : `gate ${g.gate} could not run${detailSuffix(g)}`,
      );
    }
    const onlyRegressionUncertainty = brokenGates.every(
      (g) => g.gate === 'G5' && input.regression.unresolvedIncomplete.length > 0,
    );
    reasons.push(
      onlyRegressionUncertainty
        ? 'regression evidence is incomplete — resolve the uncertainty or waive it explicitly'
        : 'infrastructure failure — escalate rather than retry',
    );

    // The precedence is right — a harness that failed to load says nothing
    // about the code — but discarding what the OTHER gates measured is not.
    // A run with a proven regression and one crashed gate told the escalating
    // human "this is not a code failure. Do not retry.", which is the opposite
    // of what was observed. Carry the surviving evidence forward.
    const survivingFailures = input.target.filter((a) => a.status === 'fail');
    for (const a of survivingFailures) {
      reasons.push(
        `(observed before the gate failure) assertion ${a.assertionId} failed: ` +
          `expected ${fmt(a.expected)}, got ${fmt(a.actual)}`,
      );
    }
    reasons.push(...regressionFailureReasons(input.regression, '(observed before the gate failure) '));
    reasons.push(...regressionUncertaintyReasons(input.regression, '(observed before the gate failure) '));
    return { verdict: 'INCONCLUSIVE', reasons };
  }

  // 2a. A gate can report failure structurally, without a per-assertion outcome.
  // The non-regression gate has no natural assertion id for "the tree changed
  // outside the target subtree", so a gate-level fail must count on its own.
  //
  // The `assertions.length === 0` qualifier was a false-PASS waiting for G5.
  // A gate reporting `status: 'fail'` alongside ANY non-failing outcome had its
  // failure silently dropped, and the run returned PASS. Today every shipped
  // gate derives its status from `outcomes.some(fail)`, so a failing assertion
  // always accompanies it and step 2b catches it — but G5 is documented right
  // here as the gate that fails structurally, and the moment it attaches
  // per-node evidence (one `pass` on an unaffected node is enough) its
  // regression verdict would vanish.
  //
  // A gate saying it failed is evidence on its own terms. If step 2b also
  // catches it, the duplicate reason is harmless; the missing one was not.
  for (const g of Object.values(input.gates)) {
    if (g.status === 'fail' && !g.assertions.some((a) => a.status === 'fail')) {
      reasons.push(`gate ${g.gate} reported failure${detailSuffix(g)}`);
    }
  }

  // 2b. Definite assertion failures.
  const failed = input.target.filter((a) => a.status === 'fail');
  for (const a of failed) {
    reasons.push(`assertion ${a.assertionId} failed: expected ${fmt(a.expected)}, got ${fmt(a.actual)}`);
  }

  // 2b. Regression — independent of whether the target assertions passed.
  const r = input.regression;
  reasons.push(...regressionFailureReasons(r, ''));

  if (reasons.length > 0) return { verdict: 'FAIL', reasons };

  // Incomplete or missing coverage is not proof of a page defect. It still
  // blocks PASS, but the honest outer result is INCONCLUSIVE. This sits after
  // definite failures so a known violation plus uncertainty remains FAIL.
  const regressionUncertainty = regressionUncertaintyReasons(r, '');
  if (regressionUncertainty.length > 0) {
    return { verdict: 'INCONCLUSIVE', reasons: regressionUncertainty };
  }

  // 3. A regression check that was expected and did not happen.
  //
  // Below the FAIL return on purpose: a definite failure is actionable and safe,
  // and nothing ships on it either way, so it outranks "we could not look".
  // Above the undecided-assertion check because it is the more specific reason.
  //
  // This is deliberately NOT unconditional. A baseline run has no patch to
  // regress, and the Phase 2 eval runs four gates and no G5; escalating those
  // would destroy 7 SOLVED verdicts to fix a defect none of them has. But the
  // exemption must be *claimed*, not inferred: `'not-expected'` and `{waived}`
  // are things a caller said, while `'undeclared'` is the caller saying nothing
  // — and round 10 measured what silence buys: a runner that verifies a fix and
  // forgets to say so gets a clean PASS from a run that compared nothing.
  const expectation = input.regressionExpectation;
  if (!r.measured && expectation === 'required') {
    reasons.push(
      'this run was verifying a patch, but no regression check ran — ' +
        'nothing compared the page before and after, so "no new violations" is ' +
        'unmeasured, not clean. Run G5 with a baseline scan, or supply regression evidence.',
    );
    return { verdict: 'INCONCLUSIVE', reasons };
  }

  // 4. Undecidable assertions block a pass.
  const undecided = input.target.filter((a) => a.status === 'inconclusive');
  if (undecided.length > 0) {
    for (const a of undecided) {
      reasons.push(`assertion ${a.assertionId} is undecidable${a.reason ? `: ${a.reason}` : ''}`);
    }
    return { verdict: 'INCONCLUSIVE', reasons };
  }

  // 5. Every assertion the spec asked for must have been decided.
  //
  // `inapplicable` counts as undecided: "axe did not evaluate this rule on this
  // subtree" is the absence of evidence, not evidence of absence. And an id the
  // spec asked for that appears in no gate output at all — because no gate
  // covers that assertion kind, or because a gate emitted a mistyped id — is the
  // purest false-PASS there is, since nothing anywhere records that it was skipped.
  const decided = new Set(
    input.target.filter((a) => a.status === 'pass' || a.status === 'fail').map((a) => a.assertionId),
  );
  const unverified = input.expectedAssertionIds.filter((id) => !decided.has(id));
  if (unverified.length > 0) {
    for (const id of unverified) {
      const outcome = input.target.find((a) => a.assertionId === id);
      reasons.push(
        outcome
          ? `assertion ${id} was not verified (${outcome.status})${outcome.reason ? `: ${outcome.reason}` : ''}`
          : `assertion ${id} was not evaluated by any gate`,
      );
    }
    return { verdict: 'INCONCLUSIVE', reasons };
  }

  // 6. Nothing actually ran.
  const passed = input.target.filter((a) => a.status === 'pass');
  if (passed.length === 0) {
    reasons.push(
      input.target.length === 0
        ? 'no assertions were evaluated'
        : 'every assertion was inapplicable — nothing was verified',
    );
    return { verdict: 'INCONCLUSIVE', reasons };
  }

  // 7. A run that would PASS on its evidence, but never said what kind of run
  // it is. LAST on purpose, unlike the 'required' escalation at step 3: a
  // missing declaration is a fact about the CALLER, not about the page, so
  // every more specific diagnosis above outranks it — an uncovered assertion
  // must be reported as an uncovered assertion, not buried under boilerplate
  // about declarations. What this step guarantees is exactly one thing: silence
  // plus an unmeasured regression can never reach the PASS line below. "I
  // forgot to check" and "there was nothing to check" are the same bytes from
  // here, and round 10 measured what assuming the second one buys.
  if (!r.measured && expectation === 'undeclared') {
    reasons.push(
      'every assertion passed, but nothing declared whether this run was verifying a patch, ' +
        'and no regression check ran — from silence, "I forgot to check" and "there was ' +
        'nothing to check" cannot be told apart, so this PASS is withheld. Declare ' +
        "run: 'unpatched' if no patch precedes this run, run: 'patched' plus regression " +
        'evidence if one does, or waive the check explicitly with acceptUnmeasuredRegression.',
    );
    return { verdict: 'INCONCLUSIVE', reasons };
  }

  // Say which state this PASS is. The old text asserted "with no regression"
  // unconditionally, so a run that never compared anything reported the same
  // sentence as one that did — the claim the reader most needs to distinguish,
  // printed identically either way. An unmeasured PASS can only reach this line
  // under an explicit claim (steps 3 blocked 'required' and 'undeclared'), so
  // the line also says WHICH claim licensed it.
  reasons.push(
    r.measured
      ? `${passed.length} assertion(s) passed, and the regression check found nothing new` +
        (r.baselineLimitations.length > 0
          ? `; ${r.baselineLimitations.length} unchanged baseline limitation(s) remain explicit`
          : '')
      : typeof expectation === 'object'
        ? `${passed.length} assertion(s) passed; regression was NOT measured on this run — ` +
          `explicitly waived by the caller: ${expectation.waived}`
        : `${passed.length} assertion(s) passed; regression was NOT measured on this run — ` +
          `the caller declared it unpatched, so there was nothing to regress`,
  );
  return { verdict: 'PASS', reasons };
}

/**
 * A baseline run must FAIL: that is what proves the issue reproduces and that the
 * fixture is correct. A passing baseline means the ticket is stale, already fixed,
 * or pointed at the wrong substrate — escalate, never attempt a fix.
 */
export function isValidBaseline(result: { verdict: Verdict }): boolean {
  return result.verdict === 'FAIL';
}

function detailSuffix(g: GateResult): string {
  const msg = g.detail?.['error'];
  return typeof msg === 'string' ? `: ${msg}` : '';
}

function fmt(v: unknown): string {
  if (v === undefined) return 'undefined';
  if (typeof v === 'string') return JSON.stringify(v);
  try {
    return JSON.stringify(v);
  } catch {
    return String(v);
  }
}
