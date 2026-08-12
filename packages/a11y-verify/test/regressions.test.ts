import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { withSpecId, type AssertionSpec, type Assertion } from '@wcag-bot/assertion-spec';
import {
  PlaywrightSubstrate,
  createAriaSnapshotGate,
  createCdpAxTreeGate,
  verify,
  computeVerdict,
  CLEAN_REGRESSION,
  needsCdp,
  type Gate,
  type PageSession,
} from '../src/index.js';

/**
 * Regression tests for defects found by adversarial review.
 *
 * Every case here produced an incorrect PASS, or an unreachable verdict, before
 * the corresponding fix. A false-PASS is the only error class that reaches
 * production, so each one earns a permanent test.
 */

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, 'fixtures/ribbon.html')).href;

function specFor(assertions: Assertion[], selector = 'body'): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: { key: 'R-1', url: 'https://t.example.com/R-1', title: 'r', body: '' },
    criterion: { wcagSc: '4.1.2', level: 'A' },
    substrate: { kind: 'component', harnessUrl: FIXTURE, component: 'R', fixture: 'default' },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });
}

let substrate: PlaywrightSubstrate;
let session: PageSession;

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open(specFor([]));
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

describe('spec/outcome reconciliation', () => {
  it('does not PASS when a spec assertion no gate covers is silently dropped', async () => {
    // Was: verdict computed only from gate output, so uncovered assertions
    // vanished and the run passed on the remainder.
    const spec = specFor([
      {
        kind: 'ax-node',
        id: 'covered',
        selector: '.ribbon .labelled',
        expect: { role: 'button', name: 'Save document' },
      },
      { kind: 'contrast', id: 'uncovered', selector: '.ribbon', minRatio: 4.5 },
      { kind: 'behavior', id: 'alsoUncovered', scenario: 'escape-closes' },
    ]);

    const result = await verify({ spec, gates: [createAriaSnapshotGate(session)] });

    expect(result.verdict).toBe('INCONCLUSIVE');
    expect(result.reasons.join(' ')).toMatch(/uncovered was not evaluated by any gate/);
    expect(result.reasons.join(' ')).toMatch(/alsoUncovered/);
  });

  it('does not PASS when a gate reports under a mistyped assertion id', async () => {
    const spec = specFor([
      { kind: 'ax-node', id: 'realId', selector: 'button', expect: { role: 'button' } },
    ]);
    const typo: Gate = {
      id: 'G1',
      mutatesPage: false,
      appliesTo: () => true,
      run: async () => ({
        gate: 'G1',
        status: 'pass',
        assertions: [{ assertionId: 'reelId', status: 'pass' }],
        durationMs: 1,
      }),
    };

    const result = await verify({ spec, gates: [typo] });
    expect(result.verdict).toBe('INCONCLUSIVE');
    expect(result.reasons.join(' ')).toMatch(/realId was not evaluated/);
  });

  it('treats inapplicable as undecided even when a sibling assertion passed', () => {
    // "axe did not evaluate this rule on this subtree" is the absence of
    // evidence. Previously a single passing sibling was enough for PASS.
    const d = computeVerdict({
      gates: {},
      target: [
        { assertionId: 'a1', status: 'pass' },
        { assertionId: 'a2', status: 'inapplicable', reason: 'rule not evaluated' },
      ],
      regression: CLEAN_REGRESSION,
      expectedAssertionIds: ['a1', 'a2'],
      regressionExpectation: 'not-expected',
    });
    expect(d.verdict).toBe('INCONCLUSIVE');
    expect(d.reasons.join(' ')).toMatch(/a2 was not verified/);
  });

  it('honours a gate-level failure that carries no per-assertion outcome', () => {
    // The non-regression gate has no natural assertion id for "the tree changed
    // outside the target subtree", so a gate-level fail must count alone.
    const d = computeVerdict({
      gates: {
        G5: {
          gate: 'G5',
          status: 'fail',
          assertions: [],
          durationMs: 1,
          detail: { error: 'tree changed outside target' },
        },
      },
      target: [{ assertionId: 'a1', status: 'pass' }],
      regression: CLEAN_REGRESSION,
      expectedAssertionIds: ['a1'],
      regressionExpectation: 'not-expected',
    });
    expect(d.verdict).toBe('FAIL');
    expect(d.reasons.join(' ')).toMatch(/G5 reported failure/);
  });
});

describe('gate registration', () => {
  it('rejects duplicate gate ids rather than silently dropping one', async () => {
    // Results are keyed by gate id, so the loser's FAIL was erased before
    // mergeOutcomes could see it. Running G2a across engines makes this reachable.
    const spec = specFor([
      { kind: 'ax-node', id: 'a1', selector: 'button', expect: { role: 'button' } },
    ]);
    const g = (status: 'pass' | 'fail'): Gate => ({
      id: 'G2a',
      mutatesPage: false,
      appliesTo: () => true,
      run: async () => ({
        gate: 'G2a',
        status,
        assertions: [{ assertionId: 'a1', status }],
        durationMs: 1,
      }),
    });

    await expect(verify({ spec, gates: [g('fail'), g('pass')] })).rejects.toThrow(/duplicate gate ids/);
  });

  it('turns a malformed gate result into INCONCLUSIVE instead of throwing', async () => {
    const spec = specFor([
      { kind: 'ax-node', id: 'a1', selector: 'button', expect: { role: 'button' } },
    ]);
    const malformed = {
      id: 'G1',
      mutatesPage: false,
      appliesTo: () => true,
      run: async () => ({ gate: 'G1', status: 'pass', durationMs: 1 }),
    } as unknown as Gate;

    const result = await verify({ spec, gates: [malformed] });
    expect(result.verdict).toBe('INCONCLUSIVE');
    expect(result.gates.G1?.detail?.['error']).toMatch(/malformed/);
  });
});

describe('node targeting', () => {
  it('does not satisfy an assertion from a descendant of a roleless wrapper', async () => {
    // Was: snapshot of #wrapper is its child's, so role="tab" was asserted
    // against a plain <div> and passed.
    const spec = specFor([
      {
        kind: 'ax-node',
        id: 'wrapperRole',
        selector: '#wrapper',
        expect: { role: 'tab', name: 'Inner tab' },
      },
    ]);
    const result = await verify({ spec, gates: [createAriaSnapshotGate(session)] });

    expect(result.verdict).toBe('INCONCLUSIVE');
    expect(result.target[0]?.reason).toMatch(/no accessible role of its own/);
  });

  it('checks every node for a CDP-only assertion, not just the first', async () => {
    // Was: G2b used DOM.querySelector (singular) and its single-node pass
    // overrode G2a's all-node abstention. Node 0 is correct; nodes 1 and 2 are not.
    const spec = specFor([
      { kind: 'ax-node', id: 'allVolumes', selector: '.vol', expect: { value: '70 percent' } },
    ]);
    const result = await verify({
      spec,
      gates: [createAriaSnapshotGate(session), createCdpAxTreeGate(session)],
    });

    expect(result.verdict).toBe('FAIL');
    expect(result.target[0]?.reason).toMatch(/2 of 3 nodes failed/);
  });
});

describe('state observability', () => {
  it('is INCONCLUSIVE for a state the snapshot cannot render at all', async () => {
    // Was: compared against an absent key and reported a confident wrong FAIL on
    // correct markup, with nothing rerouting it.
    const spec = specFor([
      {
        kind: 'ax-node',
        id: 'required',
        selector: '#required-btn',
        expect: { state: { required: true } },
      },
    ]);
    const result = await verify({ spec, gates: [createAriaSnapshotGate(session)] });
    expect(result.verdict).not.toBe('FAIL');
    const g2a = result.gates.G2a?.assertions.find((a) => a.assertionId === 'required');
    expect(g2a?.status).toBe('inconclusive');
    expect(g2a?.reason).toMatch(/does not render state "required"/);
  });

  it('routes an unrenderable state to CDP instead of deadlocking', async () => {
    // Was: G2a abstained, G2b.appliesTo returned false, so the assertion could
    // never be decided by anything.
    expect(needsCdp({ state: { required: true } })).toBe(true);
    expect(needsCdp({ state: { expanded: false } })).toBe(true);
    expect(needsCdp({ state: { expanded: true } })).toBe(false);

    const spec = specFor([
      {
        kind: 'ax-node',
        id: 'collapsed',
        selector: '#disclosure',
        expect: { state: { expanded: false } },
      },
    ]);
    expect(createCdpAxTreeGate(session).appliesTo(spec)).toBe(true);

    const result = await verify({
      spec,
      run: 'unpatched',
      gates: [createAriaSnapshotGate(session), createCdpAxTreeGate(session)],
    });
    expect(result.verdict).toBe('PASS');
  });
});
