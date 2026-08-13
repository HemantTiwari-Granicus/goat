import { describe, it, expect } from 'vitest';
// eslint-disable-next-line @typescript-eslint/ban-ts-comment
// @ts-ignore — a plain .mjs script module, deliberately outside `src/`
import { summarise, formatReport } from '../scripts/calibration-report.mjs';

/**
 * D11 — an errored case must never silently reduce a scored bucket.
 *
 * Two consecutive calibration runs on *identical* code reported `correctly
 * FAILed` 88 then 91 against a canonical 92, and `errors` 10 then 5 against a
 * canonical 0. The oracle had not moved: measured on this tree, run 1 and run 2
 * returned byte-identical verdicts on all 310 cases that produced one, and
 * differed only on the 9 that errored.
 *
 * What made that read as an oracle regression is arithmetic in the report. An
 * `ERROR` case stayed inside `failed` (its expected bucket) while leaving
 * `failed.filter(FAIL)` (the numerator), so **a harness failure was counted as
 * an oracle miss.** The same shape ran on the gate itself: `falsePass / failed`
 * held the denominator at 106 while an error removed a case that could have
 * produced a false-PASS, so an unscoreable case quietly *improved* the headline
 * safety number. CLAUDE.md already names that class — *"unscoreable cases leave
 * the false-PASS denominator silently — the same shape as the defect that
 * corrupted run 4"* — and it was live in the reporting code the whole time.
 *
 * The fix is to exclude every unscoreable case from every bucket and to **name
 * the excluded set in the output**, so a denominator that moves is visible one
 * line above the rate that moved with it.
 *
 * Pre-fix behaviour, for the record: `summarise` with `scored = compiled` (the
 * inline bucketing this module replaced) fails the first four tests below.
 */

interface Case {
  id: string;
  ruleId: string;
  ruleName: string;
  expected: 'failed' | 'passed' | 'inapplicable';
  verdict: string;
  reasons?: string[];
}

const c = (over: Partial<Case> & Pick<Case, 'id' | 'expected' | 'verdict'>): Case => ({
  ruleId: 'r1',
  ruleName: 'a rule',
  reasons: [],
  ...over,
});

/**
 * Ten cases: four `failed` (one of which errored), three `passed` (one errored),
 * two `inapplicable`, one refused. Small enough to compute by hand, which is the
 * point — every expectation below is a number a reader can check.
 */
const RUN: Case[] = [
  c({ id: 'f1', expected: 'failed', verdict: 'FAIL' }),
  c({ id: 'f2', expected: 'failed', verdict: 'FAIL' }),
  c({ id: 'f3', expected: 'failed', verdict: 'INCONCLUSIVE' }),
  c({
    id: 'f4',
    expected: 'failed',
    verdict: 'ERROR',
    ruleId: 'bc659a',
    reasons: ['page.goto: Navigation to "…" is interrupted by another navigation'],
  }),
  c({ id: 'p1', expected: 'passed', verdict: 'PASS' }),
  c({ id: 'p2', expected: 'passed', verdict: 'FAIL' }),
  c({ id: 'p3', expected: 'passed', verdict: 'ERROR', ruleId: 'b4f0c3' }),
  c({ id: 'i1', expected: 'inapplicable', verdict: 'PASS' }),
  c({ id: 'i2', expected: 'inapplicable', verdict: 'INCONCLUSIVE' }),
  c({ id: 'x1', expected: 'failed', verdict: 'REFUSED' }),
];

describe('D11 — an unscoreable case leaves the denominator, not the numerator', () => {
  it('excludes errored cases from every expected-outcome bucket', () => {
    const s = summarise(RUN, 100);
    // 4 `failed` rows, one of which errored -> the scored denominator is 3.
    expect(s.failed.length).toBe(3);
    expect(s.passed.length).toBe(2);
    expect(s.inapplicable.length).toBe(2);
    expect(s.unscoreable.map((r: Case) => r.id)).toEqual(['f4', 'p3']);
    // Pre-fix: failed=4, passed=3 — the errored cases counted against the
    // oracle in the denominator of a rate they contributed nothing to.
  });

  it('reports correctly-FAILed over the cases that were actually scored', () => {
    const s = summarise(RUN, 100);
    expect(s.correctlyFailed.length).toBe(2);
    // 2/3, not 2/4. The pre-fix arithmetic reported 50% where the oracle scored
    // 66.67% — the exact mechanism behind `88/106` and `91/106` on a tree whose
    // real answer was `89/103` and `92/106`.
    expect(s.correctlyFailed.length / s.failed.length).toBeCloseTo(2 / 3, 10);
  });

  it('does not let an unscoreable case flatter the false-PASS gate', () => {
    // The safety claim is `falsePass / failed`. Holding `failed` at its
    // pre-error size while an error removes a case that *could* have produced a
    // false-PASS makes the rate look better than the run earned. The denominator
    // must shrink with the population.
    const s = summarise(RUN, 100);
    expect(s.falsePass.length).toBe(0);
    expect(s.failed.length).toBe(3);
    expect(s.failed.every((r: Case) => r.verdict !== 'ERROR')).toBe(true);
  });

  it('keeps coverage a property of Gate 0, not of this run', () => {
    // Coverage answers "what can Gate 0 compile?", which an unrelated harness
    // failure must not move. So `compiled` still counts the errored cases and
    // `scored` is reported next to it rather than replacing it.
    const s = summarise(RUN, 100);
    expect(s.compiled).toBe(9);
    expect(s.scored).toBe(7);
  });

  it('names every unscoreable case in the report, and says they are excluded', () => {
    const text = formatReport(summarise(RUN, 100)).join('\n');
    expect(text).toContain('UNSCOREABLE');
    expect(text).toContain('f4');
    expect(text).toContain('p3');
    expect(text).toContain('bc659a');
    // The exclusion has to be visible where the numbers are, or the next reader
    // compares a moved denominator against a recorded one and calls the oracle
    // regressed.
    expect(text).toContain('excluded from every bucket');
    expect(text).toContain('correctly FAILed        : 2/3');
  });

  it('names the members of the bucket that moves, not just its size', () => {
    // With the harness contamination gone, `correctly FAILed` still reads 91 or
    // 92 between runs, and the whole difference is one case moving between FAIL
    // and INCONCLUSIVE. A count cannot say which; the members can, so two runs
    // are diffable rather than merely different.
    const text = formatReport(summarise(RUN, 100)).join('\n');
    expect(text).toContain('abstained on a `failed` case');
    expect(text).toContain('f3');
  });

  it('says so explicitly when nothing errored, so silence is not the same line', () => {
    const clean = RUN.filter((r) => r.verdict !== 'ERROR');
    const text = formatReport(summarise(clean, 100)).join('\n');
    expect(text).toContain('every compiled case produced a verdict');
    expect(text).not.toContain('UNSCOREABLE');
  });
});
