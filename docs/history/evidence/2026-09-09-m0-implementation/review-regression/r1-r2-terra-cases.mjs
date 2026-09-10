import {
  compareRegressionScans,
  PlaywrightSubstrate,
  createRegressionGate,
  scanForRegression,
  toRegression,
} from '../../../../../packages/a11y-verify/dist/index.js';
import { withSpecId } from '../../../../../packages/assertion-spec/dist/index.js';

const finding = (key = 'k', inTargetScope = false) => ({
  ruleId: 'color-contrast',
  identity: { key, nodeIdentifiable: true, descriptor: 'p[id=target] (color-contrast)' },
  inTargetScope,
});
const incomplete = (inTargetScope, reason = 'axe-incomplete') => ({
  ...finding('incomplete', inTargetScope),
  reason,
});
const scan = (overrides = {}) => ({
  findings: [],
  incomplete: [],
  scanError: null,
  allIdentifiable: true,
  intendedScope: '#target',
  coversDocument: false,
  scopeMatched: 1,
  outsideElements: 3,
  totalElements: 4,
  ...overrides,
});

const syntheticCases = {
  // REFUTE: a changed kind is identified only by key, so it is laundered into
  // an unchanged limitation rather than blocking the decision.
  changed_kind_is_not_new_or_changed: compareRegressionScans(
    scan({ incomplete: [incomplete(false, 'axe-incomplete')] }),
    scan({ incomplete: [incomplete(false, 'coverage-gap')] }),
  ),
  // REFUTE: a baseline in-scope uncertainty can move outside and become a
  // non-blocking limitation despite having been unresolved in the target.
  baseline_in_scope_moves_outside: compareRegressionScans(
    scan({ incomplete: [incomplete(true)] }),
    scan({ incomplete: [incomplete(false)] }),
  ),
  // REFUTE: validateScan accepts NaN metadata although its argument is unknown.
  non_finite_scope_metadata_is_measured_clean: compareRegressionScans(
    scan({ scopeMatched: Number.NaN, outsideElements: Number.NaN, totalElements: Number.NaN }),
    scan({ scopeMatched: Number.NaN, outsideElements: Number.NaN, totalElements: Number.NaN }),
  ),
  // GUARD: a legacy scan missing the required incomplete channel remains unmeasured.
  legacy_scan_is_unmeasured: compareRegressionScans(
    (() => { const legacy = scan(); delete legacy.incomplete; return legacy; })(),
    scan(),
  ),
  // GUARD: a definite violation and uncertainty both remain blocking.
  violation_and_incomplete_remain_blocking: compareRegressionScans(
    scan(),
    scan({ findings: [finding('new-violation')], incomplete: [incomplete(false)] }),
  ),
};

console.log(JSON.stringify({ syntheticCases }, null, 2));

const fixture = 'data:text/html,' + encodeURIComponent(
  '<!doctype html><html lang="en"><title>t</title><body><main><button id="target" aria-label="Add">Add</button></main></body></html>',
);
const spec = withSpecId({
  specVersion: 1,
  ticket: { key: 'R1-review', url: 'https://example.test/R1', title: 'review', body: '' },
  criterion: { wcagSc: '4.1.2', level: 'A' },
  substrate: { kind: 'component', harnessUrl: fixture, component: 'review', fixture: 'default' },
  target: { selector: '#target' },
  assertions: [],
  scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 1, maxLinesChanged: 1 },
});
const substrate = new PlaywrightSubstrate();
const session = await substrate.open(spec);
const before = await scanForRegression(session, '#target');
await session.page.setContent(
  '<!doctype html><html lang="en"><title>t</title><body><main><button id="target" aria-label="Add">Add</button><p style="color:#ccc;background:linear-gradient(white,white)">Unreadable</p></main></body></html>',
);
const gradientOnly = await createRegressionGate(session, { baseline: before, intendedScope: '#target' }).run({ spec });
const invalidBaseline = { ...before };
delete invalidBaseline.incomplete;
const invalidScan = await createRegressionGate(session, { baseline: invalidBaseline, intendedScope: '#target' }).run({ spec });
console.log(JSON.stringify({
  gradient_only: {
    gateStatus: gradientOnly.status,
    regression: toRegression(gradientOnly),
    runnerCurrentBranch: gradientOnly.status === 'fail'
      ? 'REGRESSION-DETECTED, although the only actual result is incomplete'
      : 'unexpected',
  },
  invalid_baseline_scan: {
    gateStatus: invalidScan.status,
    detail: invalidScan.detail,
    expected: 'inconclusive',
  },
}, null, 2));
await session.close();
await substrate.dispose();
