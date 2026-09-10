import { describe, it, expect } from 'vitest';
import { withSpecId, type AssertionSpec } from '@wcag-bot/assertion-spec';
import {
  verify,
  CLEAN_REGRESSION,
  type Gate,
  type Regression,
  type RunDeclaration,
} from '../src/index.js';

/**
 * The run declaration — closing the hole round 10 left on record.
 *
 * CLAUDE.md, round 10: *"The trigger is only as honest as the caller: `verify()`
 * cannot detect that a patch was applied, so a runner that verifies a fix and
 * forgets `baseline` still gets no escalation. That residual hole belongs to the
 * runner."* Forgetting was silent because the absence of `baseline` was doing
 * double duty as the claim "this is a baseline run" — "I forgot" and "there was
 * nothing to check" were the same bytes.
 *
 * `RunOptions.run` splits them. The caller now *says* which run this is:
 *
 *   - `'unpatched'` — nothing to regress; an unmeasured regression may PASS.
 *   - `'patched'`   — evidence required; omitting it is an INCONCLUSIVE.
 *   - `{ patched: true, acceptUnmeasuredRegression }` — an explicit, printed
 *     waiver for pipelines that measure regression outside `verify()`.
 *   - nothing       — a would-be PASS with an unmeasured regression ABSTAINS.
 *     FAILs are untouched: silence never suppresses evidence.
 *
 * Every test here runs on stub gates: the contract under test is `verify()`'s,
 * not a browser's.
 */

const specWith = (assertions: AssertionSpec['assertions']): AssertionSpec =>
  withSpecId({
    specVersion: 1,
    ticket: { key: 'RD-1', url: 'https://t.example.com/RD-1', title: 'run declaration', body: '' },
    criterion: { wcagSc: '4.1.2', level: 'A' },
    substrate: {
      kind: 'component',
      harnessUrl: 'http://localhost:6006/iframe.html?id=x',
      component: 'Btn',
      fixture: 'default',
    },
    target: { selector: '.x' },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 2, maxLinesChanged: 20 },
  });

const spec: AssertionSpec = specWith([
  { kind: 'ax-node', id: 'a1', selector: 'button', expect: { role: 'button' } },
]);

const decidesA1: Gate = {
  id: 'G2a',
  mutatesPage: false,
  appliesTo: () => true,
  run: async () => ({
    gate: 'G2a',
    status: 'pass',
    assertions: [{ assertionId: 'a1', status: 'pass', actual: 'button' }],
    durationMs: 1,
  }),
};

const failsA1: Gate = {
  id: 'G2a',
  mutatesPage: false,
  appliesTo: () => true,
  run: async () => ({
    gate: 'G2a',
    status: 'fail',
    assertions: [{ assertionId: 'a1', status: 'fail', expected: 'button', actual: '' }],
    durationMs: 1,
  }),
};

const DIRTY: Regression = {
  measured: true,
  newViolations: [{ engine: 'axe', ruleId: 'image-alt', fingerprint: 'img[src=x]' }],
  axTreeDiff: [],
  visualDiff: [],
  unitTests: 'skipped',
  unresolvedIncomplete: [],
  baselineLimitations: [],
};

describe('silence cannot approve', () => {
  it('an undeclared run that would PASS with an unmeasured regression ABSTAINS', async () => {
    // THE HOLE, executed: this exact call is a runner verifying a fix and
    // forgetting both `run` and `baseline`. It used to return a clean PASS.
    const r = await verify({ spec, gates: [decidesA1] });

    expect(r.verdict).toBe('INCONCLUSIVE');
    expect(r.regression.measured).toBe(false);
    expect(r.reasons.join(' ')).toMatch(/nothing declared whether this run was verifying a patch/);
    expect(r.reasons.join(' ')).toMatch(/run: 'unpatched'/);
  });

  it('the SAME call declared unpatched PASSes, and the verdict names the claim', async () => {
    const r = await verify({ spec, run: 'unpatched', gates: [decidesA1] });

    expect(r.verdict).toBe('PASS');
    expect(r.regression.measured).toBe(false);
    expect(r.reasons.join(' ')).toMatch(/NOT measured/);
    expect(r.reasons.join(' ')).toMatch(/declared it unpatched/);
  });

  it('an undeclared run with MEASURED evidence still PASSes — silence only blocks the unmeasured', async () => {
    // The declaration exists to stop unmeasured PASSes, not to nag runs whose
    // evidence is complete. G5-measured runs keep working undeclared.
    const r = await verify({ spec, gates: [decidesA1], regression: CLEAN_REGRESSION });

    expect(r.verdict).toBe('PASS');
    expect(r.reasons.join(' ')).toMatch(/found nothing new/);
  });

  it('an undeclared FAILING run still FAILs — silence never suppresses evidence', async () => {
    const r = await verify({ spec, gates: [failsA1] });
    expect(r.verdict).toBe('FAIL');
  });

  it('silence is diagnosed LAST — a more specific problem is never buried under it', async () => {
    // An uncovered assertion must be reported as an uncovered assertion. The
    // declaration boilerplate only fires on a run that would otherwise PASS.
    const twoAssertions = specWith([
      { kind: 'ax-node', id: 'a1', selector: 'button', expect: { role: 'button' } },
      { kind: 'contrast', id: 'uncovered', selector: 'button', minRatio: 4.5 },
    ]);
    const r = await verify({ spec: twoAssertions, gates: [decidesA1] });

    expect(r.verdict).toBe('INCONCLUSIVE');
    expect(r.reasons.join(' ')).toMatch(/uncovered was not evaluated by any gate/);
    expect(r.reasons.join(' ')).not.toMatch(/nothing declared whether/);
  });
});

describe("declared 'patched' — forgetting the evidence is loud", () => {
  it('a declared-patched run with no regression evidence ABSTAINS', async () => {
    // The task the declaration exists for: the caller SAID a patch is under
    // verification, then brought nothing to compare with. This used to require
    // remembering `baseline`; now the claim alone arms the check.
    const r = await verify({ spec, run: 'patched', gates: [decidesA1] });

    expect(r.verdict).toBe('INCONCLUSIVE');
    expect(r.reasons.join(' ')).toMatch(/no regression check ran/);
  });

  it('a declared-patched run with measured-clean evidence PASSes', async () => {
    const r = await verify({
      spec,
      run: 'patched',
      gates: [decidesA1],
      regression: CLEAN_REGRESSION,
    });

    expect(r.verdict).toBe('PASS');
    expect(r.reasons.join(' ')).toMatch(/found nothing new/);
  });

  it('supplying `baseline` still infers patched — the round-10 trigger is preserved', async () => {
    const before = await verify({ spec, gates: [failsA1] });
    expect(before.verdict).toBe('FAIL');

    const r = await verify({ spec, gates: [decidesA1], baseline: before });

    expect(r.verdict).toBe('INCONCLUSIVE');
    expect(r.reasons.join(' ')).toMatch(/no regression check ran/);
  });
});

describe('the explicit waiver', () => {
  const WAIVED: RunDeclaration = {
    patched: true,
    acceptUnmeasuredRegression: 'G5 runs as pipeline step 11, outside this call',
  };

  it('PASSes, and prints the waiver where a reader will meet it', async () => {
    const r = await verify({ spec, run: WAIVED, gates: [decidesA1] });

    expect(r.verdict).toBe('PASS');
    expect(r.regression.measured).toBe(false);
    expect(r.reasons.join(' ')).toMatch(
      /explicitly waived by the caller: G5 runs as pipeline step 11/,
    );
  });

  it('waives ABSENCE only — measured-dirty evidence still FAILs under a waiver', async () => {
    const r = await verify({ spec, run: WAIVED, gates: [decidesA1], regression: DIRTY });

    expect(r.verdict).toBe('FAIL');
    expect(r.reasons.join(' ')).toMatch(/image-alt/);
  });
});

describe('contradictions and malformed declarations throw — caller bugs, not verdicts', () => {
  it("rejects run: 'unpatched' alongside a baseline", async () => {
    const before = await verify({ spec, gates: [failsA1] });
    await expect(
      verify({ spec, run: 'unpatched', gates: [decidesA1], baseline: before }),
    ).rejects.toThrow(/both cannot be true/);
  });

  it('rejects an unknown declaration string rather than reading it as silence', async () => {
    // Downgrading a botched claim to 'undeclared' would be the round-9
    // `params: {nonesuch}` shape again: the caller TRIED to declare.
    await expect(
      verify({ spec, run: 'banana' as unknown as RunDeclaration, gates: [decidesA1] }),
    ).rejects.toThrow(/invalid run declaration/);
  });

  it('rejects a waiver with no reason — a silent skip is what this field forbids', async () => {
    await expect(
      verify({
        spec,
        run: { patched: true, acceptUnmeasuredRegression: '   ' },
        gates: [decidesA1],
      }),
    ).rejects.toThrow(/waiver without a reason/);
  });

  it('throws BEFORE any gate runs — a caller bug must not spend the budget first', async () => {
    let gateRan = false;
    const spying: Gate = {
      id: 'G2a',
      mutatesPage: false,
      appliesTo: () => true,
      run: async () => {
        gateRan = true;
        return { gate: 'G2a', status: 'pass', assertions: [], durationMs: 1 };
      },
    };
    await expect(
      verify({ spec, run: 'nonsense' as unknown as RunDeclaration, gates: [spying] }),
    ).rejects.toThrow();
    expect(gateRan).toBe(false);
  });
});
