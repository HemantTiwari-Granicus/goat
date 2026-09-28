import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { REVIEW_CASES, summarizeVitest, verifyHostAssertionCoverage, verifyHostReplayMatrix } from '../replay-review.mjs';
import { BROWSER_SCENARIOS, verifyBrowserReplayMatrix } from '../replay-review-browser.mjs';

function report(statuses, suiteStatus = 'passed') {
  return { numFailedTestSuites: suiteStatus === 'failed' ? 1 : 0, testResults: [{ name: 'actual-production.test.tsx', status: suiteStatus,
    assertionResults: statuses.map((status, i) => ({ status, fullName: `requirement ${i}`, failureMessages: status === 'failed' ? ['observed requirement failure'] : [] })) }] };
}

describe('historical review replay evidence', () => {
  it('pins exact historical commits and keeps the reviewed #1000 as a valid control', () => {
    for (const recipe of REVIEW_CASES) for (const phase of ['base', 'reviewed', 'corrected']) assert.match(recipe[phase], /^[a-f0-9]{40}$/);
    assert.equal(REVIEW_CASES[0].expected.reviewed, 'PASS');
    assert.equal(REVIEW_CASES[1].expected.reviewed, 'FAIL');
    assert.equal(REVIEW_CASES[2].expected.reviewed, 'FAIL');
    assert.deepEqual(REVIEW_CASES[2].tests.map(p => p.split('/').at(-1)), ['Dialog.test.tsx', 'Form.dialog.test.tsx', 'FormFieldAddress.test.tsx', 'MapCoordinates.test.tsx']);
    assert.deepEqual(REVIEW_CASES.map(recipe => recipe.hostAssertions.length), [3, 8, 5]);
  });
  it('does not count a collection failure, empty run, or killed process as a reproduced defect', () => {
    assert.equal(summarizeVitest(null, 1).verdict, 'INCONCLUSIVE');
    assert.equal(summarizeVitest(report([], 'failed'), 1).verdict, 'INCONCLUSIVE');
    assert.equal(summarizeVitest(report(['failed'], 'failed'), null).verdict, 'INCONCLUSIVE');
    assert.equal(summarizeVitest(report(['passed']), 1).verdict, 'INCONCLUSIVE');
  });
  it('distinguishes executed assertion failures from filtered tests and successful controls', () => {
    assert.equal(summarizeVitest(report(['passed', 'skipped']), 0).verdict, 'PASS');
    assert.equal(summarizeVitest(report(['passed', 'failed'], 'failed'), 1).verdict, 'FAIL');
    assert.equal(summarizeVitest(report(['skipped']), 0).verdict, 'INCONCLUSIVE');
    const mixed = report(['failed'], 'failed');
    mixed.testResults[0].message = 'afterAll failed: server teardown did not complete';
    assert.equal(summarizeVitest(mixed, 1).verdict, 'INCONCLUSIVE');
  });
  it('requires each frozen host assertion exactly once before a cell can match', () => {
    const item = REVIEW_CASES[2];
    const assertions = item.hostAssertions.map(requirement => ({
      name: `Historical production caller ${requirement.title}`,
      file: `/tmp/packages/mosaic/src/__tests__/${requirement.file}`,
      status: requirement.expected.reviewed,
    }));
    const complete = verifyHostAssertionCoverage(item, 'reviewed', assertions);
    assert.equal(complete.complete, true);
    assert.equal(complete.matchesExpected, true);

    const missing = verifyHostAssertionCoverage(item, 'reviewed', assertions.slice(1));
    assert.equal(missing.complete, false);
    assert.equal(missing.matchesExpected, false);

    const duplicate = verifyHostAssertionCoverage(item, 'reviewed', [...assertions, assertions[0]]);
    assert.equal(duplicate.complete, false);
    assert.equal(duplicate.matchesExpected, false);
    const wrongFile = verifyHostAssertionCoverage(item, 'reviewed', [{ ...assertions[0], file: '/tmp/wrong.test.tsx' }, ...assertions.slice(1)]);
    assert.equal(wrongFile.complete, false);
  });
  it('requires all nine host PR/revision cells, complete assertion coverage, and no duplicates', () => {
    const rows = REVIEW_CASES.flatMap(item => ['base', 'reviewed', 'corrected'].map(phase => ({
      pr: item.pr, phase, expected: item.expected[phase], verdict: item.expected[phase],
      assertionCoverage: { complete: true, matchesExpected: true },
    })));
    const matrix = verifyHostReplayMatrix(rows);
    assert.equal(matrix.expected.length, 9);
    assert.equal(matrix.complete, true);
    assert.equal(matrix.matchesExpected, true);
    assert.equal(verifyHostReplayMatrix(rows.slice(1)).matchesExpected, false);
    assert.equal(verifyHostReplayMatrix([...rows, rows[0]]).matchesExpected, false);
    const incomplete = rows.map(row => ({ ...row }));
    incomplete[0].assertionCoverage = { complete: false, matchesExpected: false };
    assert.equal(verifyHostReplayMatrix(incomplete).matchesExpected, false);
  });
  it('requires all 36 browser cases and preserves the generic Dialog control beside its callers', () => {
    assert.equal(BROWSER_SCENARIOS.length, 6);
    const rows = BROWSER_SCENARIOS.flatMap(cell => ['base', 'reviewed', 'corrected'].flatMap(phase =>
      ['chromium', 'webkit'].map(engine => ({ pr: cell.pr, phase, engine, scenario: cell.scenario,
        expected: cell.expected[phase], verdict: cell.expected[phase] }))));
    const matrix = verifyBrowserReplayMatrix(rows);
    assert.equal(matrix.expected.length, 36);
    assert.equal(matrix.complete, true);
    assert.equal(matrix.matchesExpected, true);
    assert.equal(rows.find(row => row.pr === 1002 && row.phase === 'reviewed' && row.scenario === 'dialog')?.expected, 'PASS');
    assert.equal(rows.find(row => row.pr === 1002 && row.phase === 'reviewed' && row.scenario === 'form')?.expected, 'FAIL');
    assert.equal(verifyBrowserReplayMatrix(rows.slice(1)).matchesExpected, false);
    assert.equal(verifyBrowserReplayMatrix([...rows, rows[0]]).matchesExpected, false);
  });
});
