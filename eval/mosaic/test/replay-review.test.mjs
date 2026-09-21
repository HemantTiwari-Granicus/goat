import { describe, it } from 'vitest';
import assert from 'node:assert/strict';
import { REVIEW_CASES, summarizeVitest } from '../replay-review.mjs';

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
  });
});
