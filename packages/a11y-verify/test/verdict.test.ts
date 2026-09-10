import { describe, it, expect } from 'vitest';
import { withSpecId, type AssertionSpec } from '@wcag-bot/assertion-spec';
import {
  verify,
  computeVerdict,
  isValidBaseline,
  formatFeedback,
  madeProgress,
  countFailing,
  CLEAN_REGRESSION,
  type Gate,
  type GateResult,
  type AssertionOutcome,
  type Regression,
} from '../src/index.js';

const spec: AssertionSpec = withSpecId({
  specVersion: 1,
  ticket: { key: 'T-1', url: 'https://t.example.com/T-1', title: 't', body: '' },
  criterion: { wcagSc: '4.1.2', level: 'A' },
  substrate: {
    kind: 'component',
    harnessUrl: 'http://localhost:6006/iframe.html?id=x',
    component: 'Btn',
    fixture: 'default',
  },
  target: { selector: '.x' },
  assertions: [{ kind: 'ax-node', id: 'a1', selector: 'button', expect: { role: 'button' } }],
  scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 2, maxLinesChanged: 20 },
});

const outcome = (o: Partial<AssertionOutcome> & { assertionId: string }): AssertionOutcome => ({
  status: 'pass',
  ...o,
});

const gate = (id: Gate['id'], result: Partial<GateResult>): Gate => ({
  id,
  // These stubs return canned results and never reach a page, so read-only is
  // the honest declaration whatever the id says.
  mutatesPage: false,
  appliesTo: () => true,
  run: async () => ({ gate: id, status: 'pass', assertions: [], durationMs: 1, ...result }),
});

// Measured and clean by default: these cases are about verdict precedence, and
// each of them means "somebody looked". The unmeasured state is a third value
// now, exercised in adversarial-round10.test.ts.
const regression = (r: Partial<Regression> = {}): Regression => ({ ...CLEAN_REGRESSION, ...r });

describe('verdict precedence', () => {
  it('PASSes when assertions pass and nothing regressed', () => {
    const d = computeVerdict({
      gates: { G1: { gate: 'G1', status: 'pass', assertions: [], durationMs: 1 } },
      target: [outcome({ assertionId: 'a1', status: 'pass' })],
      regression: regression(),
      expectedAssertionIds: ['a1'],
      regressionExpectation: 'not-expected',
    });
    expect(d.verdict).toBe('PASS');
  });

  it('refuses to PASS when an expected assertion no gate covered goes missing', () => {
    // The reason `expectedAssertionIds` is required rather than defaulting to
    // `[]`. An assertion no gate reports on vanishes silently, and the run
    // passes on the remainder — the purest false-PASS available.
    const d = computeVerdict({
      gates: { G1: { gate: 'G1', status: 'pass', assertions: [], durationMs: 1 } },
      target: [outcome({ assertionId: 'a1', status: 'pass' })],
      regression: regression(),
      expectedAssertionIds: ['a1', 'a2-no-gate-covers-this'],
      regressionExpectation: 'not-expected',
    });
    expect(d.verdict).toBe('INCONCLUSIVE');
    expect(d.reasons.join(' ')).toMatch(/a2-no-gate-covers-this/);
  });

  it('a broken gate is INCONCLUSIVE, never FAIL — infra flake must not burn an iteration', () => {
    const d = computeVerdict({
      gates: {
        G2a: {
          gate: 'G2a',
          status: 'inconclusive',
          assertions: [],
          durationMs: 1,
          detail: { error: 'harness did not load' },
        },
      },
      target: [outcome({ assertionId: 'a1', status: 'fail' })],
      regression: regression(),
      expectedAssertionIds: ['a1'],
      regressionExpectation: 'not-expected',
    });
    expect(d.verdict).toBe('INCONCLUSIVE');
    expect(d.reasons.join(' ')).toMatch(/harness did not load/);
    expect(d.reasons.join(' ')).toMatch(/escalate rather than retry/);
  });

  // P0b-4: step 1 (the broken-gate path above) hand-built its own regression
  // reasons and only carried newViolations and axTreeDiff forward, silently
  // dropping unitTests/visualDiff/unresolvedIncomplete — the exact three kinds
  // step 2b, twenty lines below, already knows how to report. A run with
  // failing unit tests plus one crashed gate must not escalate as if the unit
  // tests were never touched.
  it('a broken gate still surfaces a failing-unit-tests regression the OTHER gates measured', () => {
    const d = computeVerdict({
      gates: {
        G2a: {
          gate: 'G2a',
          status: 'inconclusive',
          assertions: [],
          durationMs: 1,
          detail: { error: 'harness did not load' },
        },
      },
      target: [outcome({ assertionId: 'a1', status: 'pass' })],
      regression: regression({ unitTests: 'fail' }),
      expectedAssertionIds: ['a1'],
      regressionExpectation: 'not-expected',
    });
    expect(d.verdict).toBe('INCONCLUSIVE');
    expect(d.reasons.join(' ')).toMatch(/unit tests failed/);
  });

  it('FAILs on a failing assertion', () => {
    const d = computeVerdict({
      gates: {},
      target: [outcome({ assertionId: 'a1', status: 'fail', expected: 'button', actual: '' })],
      regression: regression(),
      expectedAssertionIds: ['a1'],
      regressionExpectation: 'not-expected',
    });
    expect(d.verdict).toBe('FAIL');
  });

  it('FAILs on regression even when every target assertion passed', () => {
    // The 30%-of-patches-introduce-new-violations case: the fix works, the patch
    // still broke something else.
    const d = computeVerdict({
      gates: {},
      target: [outcome({ assertionId: 'a1', status: 'pass' })],
      regression: regression({
        newViolations: [{ engine: 'axe', ruleId: 'duplicate-id', fingerprint: 'body>div[2]' }],
      }),
      expectedAssertionIds: ['a1'],
      regressionExpectation: 'not-expected',
    });
    expect(d.verdict).toBe('FAIL');
    expect(d.reasons.join(' ')).toMatch(/duplicate-id/);
  });

  it('FAILs on an accessibility tree change outside the target subtree', () => {
    const d = computeVerdict({
      gates: {},
      target: [outcome({ assertionId: 'a1', status: 'pass' })],
      regression: regression({ axTreeDiff: [{ selector: 'nav', change: 'role removed' }] }),
      expectedAssertionIds: ['a1'],
      regressionExpectation: 'not-expected',
    });
    expect(d.verdict).toBe('FAIL');
  });

  it('is INCONCLUSIVE on unresolved incomplete results', () => {
    // Gradient contrast never lands in violations. Ignoring incomplete ships it green.
    const d = computeVerdict({
      gates: {},
      target: [outcome({ assertionId: 'a1', status: 'pass' })],
      regression: regression({
        unresolvedIncomplete: [{
          engine: 'axe',
          ruleId: 'color-contrast',
          fingerprint: '.hero h1',
          reason: 'axe-incomplete',
          inTargetScope: false,
        }],
      }),
      expectedAssertionIds: ['a1'],
      regressionExpectation: 'not-expected',
    });
    expect(d.verdict).toBe('INCONCLUSIVE');
    expect(d.reasons.join(' ')).toMatch(/resolve or waive/);
  });

  it('is INCONCLUSIVE when an assertion cannot be decided', () => {
    // The two ARIA-AT assertions needing a real AT.
    const d = computeVerdict({
      gates: {},
      target: [
        outcome({ assertionId: 'a1', status: 'pass' }),
        outcome({
          assertionId: 'changeModeFromReading',
          status: 'inconclusive',
          reason: 'requires a real assistive technology',
        }),
      ],
      regression: regression(),
      expectedAssertionIds: ['a1', 'changeModeFromReading'],
      regressionExpectation: 'not-expected',
    });
    expect(d.verdict).toBe('INCONCLUSIVE');
    expect(d.reasons.join(' ')).toMatch(/requires a real assistive technology/);
  });

  it('refuses to PASS when nothing was applicable — the vacuous pass', () => {
    const d = computeVerdict({
      gates: {},
      target: [outcome({ assertionId: 'a1', status: 'inapplicable' })],
      regression: regression(),
      expectedAssertionIds: ['a1'],
      regressionExpectation: 'not-expected',
    });
    expect(d.verdict).toBe('INCONCLUSIVE');
    expect(d.reasons.join(' ')).toMatch(/nothing was verified|a1/);
  });

  it('refuses to PASS when no assertions ran at all', () => {
    const d = computeVerdict({
      gates: {},
      target: [],
      regression: regression(),
      expectedAssertionIds: [],
      regressionExpectation: 'not-expected',
    });
    expect(d.verdict).toBe('INCONCLUSIVE');
  });
});

describe('baseline', () => {
  it('accepts only a failing baseline', () => {
    expect(isValidBaseline({ verdict: 'FAIL' })).toBe(true);
  });

  it('rejects a passing baseline — issue not reproducible on this substrate', () => {
    // Also how a wrong fixture is caught: it renders, it just does not reproduce.
    expect(isValidBaseline({ verdict: 'PASS' })).toBe(false);
    expect(isValidBaseline({ verdict: 'INCONCLUSIVE' })).toBe(false);
  });
});

describe('gate isolation', () => {
  it('turns a throwing gate into INCONCLUSIVE rather than taking down the run', async () => {
    const boom: Gate = {
      id: 'G3',
      mutatesPage: false,
      appliesTo: () => true,
      run: async () => {
        throw new Error('simulator crashed');
      },
    };
    const result = await verify({ spec, gates: [boom] });
    expect(result.verdict).toBe('INCONCLUSIVE');
    expect(result.gates.G3?.status).toBe('inconclusive');
    expect(result.gates.G3?.detail?.['error']).toBe('simulator crashed');
  });

  // P0b-5: `appliesTo` used to run OUTSIDE the per-gate try/catch, so a gate
  // reading a spec field that is not there (an integration bug, not a page
  // defect) escaped `verify()` entirely instead of producing an inconclusive
  // VerifyResult — the one place the isolation promise mattered most.
  it('a throwing appliesTo() becomes an inconclusive gate result, not an escape from verify()', async () => {
    const boom: Gate = {
      id: 'G4',
      mutatesPage: false,
      appliesTo: () => {
        throw new Error('spec has no such field');
      },
      run: async () => ({ gate: 'G4', status: 'pass', assertions: [], durationMs: 0 }),
    };
    const result = await verify({ spec, gates: [boom] });
    expect(result.verdict).toBe('INCONCLUSIVE');
    expect(result.gates.G4?.status).toBe('inconclusive');
    expect(result.gates.G4?.detail?.['error']).toBe('spec has no such field');
  });

  it('skips gates with nothing to decide', async () => {
    const skipped: Gate = { id: 'G7', mutatesPage: false, appliesTo: () => false, run: async () => ({ gate: 'G7', status: 'pass', assertions: [], durationMs: 0 }) };
    const result = await verify({
      spec,
      run: 'unpatched',
      gates: [skipped, gate('G1', { assertions: [outcome({ assertionId: 'a1' })] })],
    });
    expect(result.gates.G7?.status).toBe('skipped');
    expect(result.verdict).toBe('PASS');
  });

  it('stamps the verifier version on every result', async () => {
    const result = await verify({ spec, gates: [gate('G1', { assertions: [outcome({ assertionId: 'a1' })] })] });
    expect(result.verifierVersion).toBeTruthy();
    expect(result.specId).toBe(spec.specId);
  });
});

describe('feedback to the fixer', () => {
  const failing = {
    verdict: 'FAIL' as const,
    specId: 'x',
    verifierVersion: '0.0.1',
    target: [
      outcome({
        assertionId: 'nameNotEmpty',
        status: 'fail',
        expected: 'non-empty accessible name',
        actual: '',
        nodes: [{ selector: '.ribbon button:nth-child(2)', axSubtree: { role: 'button', name: '' } }],
      }),
    ],
    regression: regression(),
    gates: {},
    reasons: [],
    durationMs: 1,
  };

  it('names the assertion, the expectation and the node — never a bare count', () => {
    const text = formatFeedback(failing);
    expect(text).toMatch(/nameNotEmpty/);
    expect(text).toMatch(/expected: "non-empty accessible name"/);
    expect(text).toMatch(/\.ribbon button:nth-child\(2\)/);
    expect(text).not.toMatch(/^\d+ violations?$/m);
  });

  it('tells the agent not to retry an inconclusive result', () => {
    const text = formatFeedback({ ...failing, verdict: 'INCONCLUSIVE', reasons: ['gate G2a could not run'] });
    expect(text).toMatch(/Do not retry/);
  });

  it('counts every failing signal, not just assertions', () => {
    expect(countFailing(failing)).toBe(1);
    expect(
      countFailing({
        ...failing,
        regression: regression({
          newViolations: [{ engine: 'axe', ruleId: 'r', fingerprint: 'f' }],
          unitTests: 'fail',
        }),
      }),
    ).toBe(3);
  });

  it('detects a stalled loop so it can abort instead of spending its budget', () => {
    const worse = { ...failing, regression: regression({ unitTests: 'fail' as const }) };
    expect(madeProgress(worse, failing)).toBe(true);
    expect(madeProgress(failing, failing)).toBe(false);
    expect(madeProgress(failing, worse)).toBe(false);
  });

  // P0b-6: a patch that makes the target selector stop matching (a rename, a
  // moved wrapper) turns `fail` into `inapplicable`, not into evidence the
  // defect is gone. `collapseNodes` and `computeVerdict` step 5 both already
  // treat `inapplicable` as undecided; `countFailing` must agree, or a broken
  // selector reads as a fixed one and `madeProgress` reports progress on a
  // patch that broke the target instead of fixing it.
  it('does not count a fail-turned-inapplicable as progress — a vanished selector is not a fix', () => {
    const brokeTheSelector = {
      ...failing,
      target: [
        outcome({
          assertionId: 'nameNotEmpty',
          status: 'inapplicable',
          reason: 'selector matched no nodes',
        }),
      ],
    };
    expect(countFailing(brokeTheSelector)).toBe(1);
    expect(madeProgress(failing, brokeTheSelector)).toBe(false);
  });
});
