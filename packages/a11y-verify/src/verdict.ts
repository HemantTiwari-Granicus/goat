import type {
  AssertionOutcome,
  GateId,
  GateResult,
  Regression,
  Verdict,
} from './types.js';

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
}

export interface VerdictDecision {
  readonly verdict: Verdict;
  readonly reasons: readonly string[];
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
 *   3. An undecidable assertion blocks PASS. The two ARIA-AT assertions that need
 *      a real AT must report INCONCLUSIVE, never a vacuous pass.
 *   4. A spec where nothing was applicable cannot PASS. "No assertion failed" is
 *      not evidence when no assertion ran — this is the worst failure mode an
 *      oracle has, because it is silent.
 */
export function computeVerdict(input: VerdictInput): VerdictDecision {
  const reasons: string[] = [];

  // 1. Infrastructure failure — not evidence about the code.
  const brokenGates = Object.values(input.gates).filter((g) => g.status === 'inconclusive');
  if (brokenGates.length > 0) {
    for (const g of brokenGates) {
      reasons.push(`gate ${g.gate} could not run${detailSuffix(g)}`);
    }
    reasons.push('infrastructure failure — escalate rather than retry');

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
    const r0 = input.regression;
    if (r0.newViolations.length > 0) {
      reasons.push(
        `(observed before the gate failure) ${r0.newViolations.length} new violation(s): ` +
          `${r0.newViolations.map((v) => v.ruleId).slice(0, 5).join(', ')}`,
      );
    }
    if (r0.axTreeDiff.length > 0) {
      reasons.push(
        `(observed before the gate failure) accessibility tree changed outside the target ` +
          `subtree (${r0.axTreeDiff.length} node(s))`,
      );
    }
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
  if (r.newViolations.length > 0) {
    reasons.push(
      `${r.newViolations.length} new violation(s) introduced: ${r.newViolations
        .map((v) => v.ruleId)
        .slice(0, 5)
        .join(', ')}`,
    );
  }
  if (r.axTreeDiff.length > 0) {
    reasons.push(
      `accessibility tree changed outside the target subtree (${r.axTreeDiff.length} node(s))`,
    );
  }
  if (r.visualDiff.length > 0) {
    reasons.push(`visual regression in ${r.visualDiff.length} fixture(s)`);
  }
  if (r.unitTests === 'fail') {
    reasons.push('unit tests failed on the touched packages');
  }
  if (r.unresolvedIncomplete.length > 0) {
    // Gradient/background-image contrast never *fails* in axe — it lands here.
    reasons.push(
      `${r.unresolvedIncomplete.length} unresolved incomplete result(s): ${r.unresolvedIncomplete
        .map((v) => v.ruleId)
        .slice(0, 5)
        .join(', ')} — resolve or waive explicitly`,
    );
  }

  if (reasons.length > 0) return { verdict: 'FAIL', reasons };

  // 3. Undecidable assertions block a pass.
  const undecided = input.target.filter((a) => a.status === 'inconclusive');
  if (undecided.length > 0) {
    for (const a of undecided) {
      reasons.push(`assertion ${a.assertionId} is undecidable${a.reason ? `: ${a.reason}` : ''}`);
    }
    return { verdict: 'INCONCLUSIVE', reasons };
  }

  // 4. Every assertion the spec asked for must have been decided.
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

  // 5. Nothing actually ran.
  const passed = input.target.filter((a) => a.status === 'pass');
  if (passed.length === 0) {
    reasons.push(
      input.target.length === 0
        ? 'no assertions were evaluated'
        : 'every assertion was inapplicable — nothing was verified',
    );
    return { verdict: 'INCONCLUSIVE', reasons };
  }

  reasons.push(`${passed.length} assertion(s) passed with no regression`);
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
