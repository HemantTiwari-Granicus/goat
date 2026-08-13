/**
 * A realistic `PrReady` fixture, shaped like DMSMVR-4569 in
 * `eval/phase5/run.mjs` (`act:97a4e1`, a card icon-button naming fix) — every
 * field present with the values `runTicket`'s own steps would actually put
 * there, not placeholders. Not a mock of the runner: a plain data object
 * matching its frozen `PrReady` type.
 */
import type { Escalation, Outcome, PrReady } from '../src/types.js';

export const SPEC_ID = 'a1b2c3d4e5f6a7b8c9d0e1f2a3b4c5d6';

export function makePrReady(overrides: Partial<PrReady> = {}): PrReady {
  const url = 'file:///fixtures/tickets.html#t4569';

  const baseline: PrReady['baseline'] = {
    verdict: 'FAIL',
    specId: SPEC_ID,
    url,
    assertions: [
      { id: 'name-not-empty', status: 'fail', expected: 'a non-empty accessible name', actual: '' },
    ],
    reasons: ["name-not-empty failed: the button's accessible name is empty"],
    gates: { G1: 'fail', G2a: 'pass', G2b: 'pass', G8: 'pass' },
    durationMs: 132,
  };

  const fixed: PrReady['fixed'] = {
    verdict: 'PASS',
    specId: SPEC_ID,
    url,
    assertions: [
      { id: 'name-not-empty', status: 'pass', expected: 'a non-empty accessible name', actual: 'Add Note' },
    ],
    reasons: ['all target assertions passed'],
    gates: { G1: 'pass', G2a: 'pass', G2b: 'pass', G8: 'pass' },
    durationMs: 119,
  };

  const vacuity: PrReady['vacuity'] = {
    verdict: 'FAIL',
    specId: SPEC_ID,
    url,
    assertions: [
      { id: 'name-not-empty', status: 'fail', expected: 'a non-empty accessible name', actual: '' },
    ],
    reasons: ["name-not-empty failed: the button's accessible name is empty"],
    gates: { G1: 'fail', G2a: 'pass', G2b: 'pass', G8: 'pass' },
    durationMs: 124,
  };

  const regression: PrReady['regression'] = {
    measured: true,
    status: 'pass',
    intendedScope: '#t4569',
    assertions: [
      {
        id: 'g5-no-new-violations',
        status: 'pass',
        actual: 'no new violations outside #t4569 (0 pre-existing, unchanged; 42 of 50 element(s) were outside the intended change)',
      },
    ],
    detail: { granularity: 'node', intendedScope: '#t4569', before: 0, after: 0, outsideElements: 42, totalElements: 50 },
    regression: null,
  };

  const scope: PrReady['scope'] = {
    ok: true,
    files: [{ path: 'containers/react/src/fixtures/tickets.html', linesChanged: 4 }],
    violations: [],
    reasons: [],
    allowedWritePaths: ['containers/**'],
    maxFilesChanged: 15,
    maxLinesChanged: 400,
  };

  const testHooks: PrReady['testHooks'] = {
    checked: true,
    references: [],
    note: 'no test locates an element by a string this patch changes',
  };

  const base: PrReady = {
    kind: 'PR-READY',
    compileKey: 'act:97a4e1',
    specId: SPEC_ID,
    params: {},
    patch: {
      files: [{ path: 'containers/react/src/fixtures/tickets.html', linesChanged: 4 }],
      changes: ['added aria-label="Add Note" to button.add in #t4569'],
    },
    baseline,
    fixed,
    vacuity,
    regression,
    scope,
    testHooks,
    warnings: [],
  };

  return { ...base, ...overrides };
}

/**
 * A loosely-typed escalation: every `Escalation` variant has different
 * required fields (REGRESSION-DETECTED wants `patch`/`regression`/`fixed`,
 * NO-KEY wants `reason`, ...), and these tests only exercise the common
 * `EscalationBase` fields `preparePullRequest` actually reads before
 * throwing. `unknown` first, rather than fighting the union for each `kind`
 * override the tests pass.
 */
export function makeEscalation(overrides: Record<string, unknown> = {}): Outcome {
  const esc = {
    kind: 'FIX-REFUSED',
    step: 'fix',
    stepIndex: 7,
    summary: 'the fixer refused: the composite already binds keydown',
    action: 'A human repairs the existing handler; an additive transform cannot repair wrong logic.',
    compileKey: 'pattern:composite-arrow-boundary',
    reason: 'existing-behaviour: the composite already binds a keydown listener',
    baseline: makePrReady().baseline,
    ...overrides,
  };
  return esc as unknown as Escalation;
}
