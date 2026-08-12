import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { withSpecId, type AssertionSpec } from '@wcag-bot/assertion-spec';
import {
  PlaywrightSubstrate,
  createRegressionGate,
  scanForRegression,
  toRegression,
  formatFeedback,
  verify,
  type Gate,
  type PageSession,
} from '../src/index.js';

/**
 * Round 10 — the two G5 defects round 9 found and did not fix.
 *
 * 1. **An executed vacuous PASS.** `scanForRegression` marks the scope root and
 *    every descendant, so a scope of `body` — normal for a `page` substrate, and
 *    schema-valid — leaves nothing outside it. Both sides of the diff are empty,
 *    and the gate returns *"no new violations outside body (0 pre-existing,
 *    unchanged)"* having compared nothing. The same patch with `intendedScope:
 *    '#edit'` correctly FAILs with `image-alt: 0 → 1`.
 *
 * 2. **The gate was not wired to the verdict.** `toRegression` — the shim from
 *    G5's `GateResult` to the `Regression` the verdict consumes — had zero
 *    callers repo-wide, and `verify()` substituted `EMPTY_REGRESSION`, whose
 *    `newViolations: []` is indistinguishable from "measured and clean". Three
 *    states (measured-clean, measured-dirty, not-measured) were being collapsed
 *    into two, and the verdict printed *"N assertion(s) passed with no
 *    regression"* from runs that measured none.
 *
 * Written against the PRE-fix API — `verify`, `createRegressionGate`,
 * `scanForRegression`, `toRegression` and `formatFeedback` all existed — so the
 * file loads and runs against the old build, which is what makes the before/after
 * count meaningful rather than an import error.
 *
 * The tests marked GUARD pass in both directions on purpose. Two of them are the
 * constraints that make the fix safe: a genuinely clean page with a real outside
 * must still PASS (not abstain), and a run with no patch to verify must not be
 * dragged to INCONCLUSIVE — that would turn the Phase 2 eval's 7 SOLVED into 0.
 */

const here = dirname(fileURLToPath(import.meta.url));
const BOOT = pathToFileURL(join(here, 'fixtures/g5-boot.html')).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

const spec = (target: string): AssertionSpec =>
  withSpecId({
    specVersion: 1,
    ticket: { key: 'G5-R10', url: 'https://t.example.com/G5-R10', title: 'g5 round 10', body: '' },
    criterion: { wcagSc: '4.1.2', level: 'A' },
    substrate: { kind: 'component', harnessUrl: BOOT, component: 'g5', fixture: 'default' },
    // The whole point of defect 1 is that this is routinely `body` and that is
    // legal — a `page` substrate has no smaller target to name.
    target: { selector: target },
    assertions: [{ kind: 'ax-node', id: 'a1', selector: '#target', expect: { namePattern: '.+' } }],
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });

/**
 * `#edit` is the intended change. The collateral `<img>` sits in `#box`, well
 * outside it — the shape of a patch that breaks something it was never asked to
 * touch, which is the only thing G5 exists to catch.
 */
const PAGE = (opts: { collateral?: boolean; brokenInsideEdit?: boolean } = {}) => `
<!doctype html><html lang="en"><meta charset="utf-8"><title>t</title>
<main>
  <h1>heading</h1>
  <div id="edit">
    <button id="target" aria-label="the intended change">ok</button>
    ${opts.brokenInsideEdit ? '<img id="inside-img" src="inside.png">' : ''}
  </div>
  <div id="box">
    <button id="keep" aria-label="keep">k</button>
    ${opts.collateral ? '<img id="collateral" src="collateral.png">' : ''}
  </div>
</main></html>`;

/** No `<html lang>`, so a finding lands on `<html>`, which nothing identifies. */
const BARE = (extra = '') =>
  `<!doctype html><meta charset="utf-8"><title>t</title>` +
  `<div id="edit"></div><div id="box"><button id="keep"></button>${extra}</div>`;

/** A gate that decides the spec's only assertion, so the verdict turns on regression alone. */
const decidesA1: Gate = {
  id: 'G2a',
  mutatesPage: false,
  appliesTo: () => true,
  run: async () => ({
    gate: 'G2a',
    status: 'pass',
    assertions: [{ assertionId: 'a1', status: 'pass', actual: 'the intended change' }],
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
    assertions: [{ assertionId: 'a1', status: 'fail', expected: 'a name', actual: '' }],
    durationMs: 1,
  }),
};

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open(spec('#edit'));
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

/** Scan `html` as the before-state, then put the after-state on the page. */
const beforeAndAfter = async (
  scope: string | null,
  beforeHtml: string,
  afterHtml: string,
) => {
  await session.page.setContent(beforeHtml);
  const baseline = await scanForRegression(session, scope as string);
  await session.page.setContent(afterHtml);
  return baseline;
};

describe('defect 1 — a scope covering the document made every diff vacuous', () => {
  it('ABSTAINS when the intended scope is the whole document, instead of passing', async () => {
    // The executed defect, verbatim: scope `body`, a patch that adds an alt-less
    // `<img>` outside the edit, and a gate that reported
    // "no new violations outside body (0 pre-existing, unchanged)".
    const baseline = await beforeAndAfter('body', PAGE(), PAGE({ collateral: true }));
    const r = await verify({
      spec: spec('body'),
      gates: [createRegressionGate(session, { baseline, intendedScope: 'body' })],
    });

    expect(r.gates.G5?.status).toBe('inconclusive');
    expect(String(r.gates.G5?.detail?.['error'])).toMatch(/entire scanned document/);
    expect(r.verdict).toBe('INCONCLUSIVE');
  });

  it('GUARD — the same patch is still caught when the scope names what was edited', async () => {
    const baseline = await beforeAndAfter('#edit', PAGE(), PAGE({ collateral: true }));
    const r = await verify({
      spec: spec('#edit'),
      gates: [createRegressionGate(session, { baseline, intendedScope: '#edit' })],
    });

    expect(r.gates.G5?.status).toBe('fail');
    expect(String(r.gates.G5?.assertions[0]?.actual)).toMatch(/collateral/);
    expect(String(r.gates.G5?.assertions[0]?.actual)).toMatch(/image-alt/);
  });

  it('ABSTAINS rather than defaulting the intended scope to the spec target', async () => {
    // `intendedScope ?? ctx.spec.target.selector` silently turned "the caller did
    // not say what was edited" into "assume the edit is the target". With a
    // narrow target that guess FAILs the patch for a change it did not make; with
    // `body` it passes everything. Neither is an answer.
    const baseline = await beforeAndAfter('#edit', PAGE(), PAGE({ collateral: true }));
    const r = await verify({
      spec: spec('#edit'),
      gates: [createRegressionGate(session, { baseline })],
    });

    expect(r.gates.G5?.status).toBe('inconclusive');
    expect(String(r.gates.G5?.detail?.['error'])).toMatch(/no intendedScope/);
  });

  it('ABSTAINS on the same omission when the target is `body` — the vacuous PASS in its executed form', async () => {
    const baseline = await beforeAndAfter('body', PAGE(), PAGE({ collateral: true }));
    const r = await verify({
      spec: spec('body'),
      gates: [createRegressionGate(session, { baseline })],
    });

    expect(r.gates.G5?.status).toBe('inconclusive');
  });

  it('GUARD — a clean page with a real outside still PASSes; abstention is not a blanket refusal', async () => {
    // The reason the trigger has to be structural. A count-based rule ("too few
    // findings outside to be meaningful") would reject exactly this case, which
    // is the one the gate exists to confirm.
    const baseline = await beforeAndAfter('#edit', PAGE(), PAGE());
    const r = await verify({
      spec: spec('#edit'),
      gates: [createRegressionGate(session, { baseline, intendedScope: '#edit' })],
    });

    expect(r.gates.G5?.status).toBe('pass');
  });

  it('reports the SIZE of the outside, so a reader can judge whether the comparison meant anything', async () => {
    const baseline = await beforeAndAfter('#edit', PAGE(), PAGE());
    const r = await verify({
      spec: spec('#edit'),
      gates: [createRegressionGate(session, { baseline, intendedScope: '#edit' })],
    });

    const detail = r.gates.G5?.detail ?? {};
    expect(detail['intendedScope']).toBe('#edit');
    expect(detail['outsideElements']).toBeGreaterThan(0);
    expect(Number(detail['totalElements'])).toBeGreaterThan(Number(detail['outsideElements']));
  });

  it('ABSTAINS when the baseline and the after-scan partitioned the page differently', async () => {
    // A baseline scanned with nothing exempt against an after-scan that exempts
    // `#edit` makes everything newly exempt read as "removed" and hides anything
    // genuinely new inside it. The two numbers are not comparable.
    const baseline = await beforeAndAfter(
      null,
      PAGE({ brokenInsideEdit: true }),
      PAGE({ brokenInsideEdit: true }),
    );
    const r = await verify({
      spec: spec('#edit'),
      gates: [createRegressionGate(session, { baseline, intendedScope: '#edit' })],
    });

    expect(r.gates.G5?.status).toBe('inconclusive');
    expect(String(r.gates.G5?.detail?.['error'])).toMatch(/partition the page differently/);
  });

  it('ABSTAINS when the intended scope matches no element — the false-FAIL twin', async () => {
    const baseline = await beforeAndAfter('#nonexistent', PAGE(), PAGE({ collateral: true }));
    const r = await verify({
      spec: spec('#edit'),
      gates: [createRegressionGate(session, { baseline, intendedScope: '#nonexistent' })],
    });

    expect(r.gates.G5?.status).toBe('inconclusive');
    expect(String(r.gates.G5?.detail?.['error'])).toMatch(/matched no element/);
  });

  it('treats an explicit null scope as "nothing is exempt" — `?? target` swallowed it', async () => {
    // `null` is an answer ("nothing is exempt"); `undefined` is a missing answer.
    // The gate must not treat them alike — and `intendedScope ?? target` did
    // exactly that, because `??` is nullish: an explicit null was silently
    // replaced by the spec's target, and this break inside the edit came back
    // PASS. A fourth executed false-PASS from the same one-line default.
    const baseline = await beforeAndAfter(null, PAGE(), PAGE({ brokenInsideEdit: true }));
    const r = await verify({
      spec: spec('#edit'),
      gates: [createRegressionGate(session, { baseline, intendedScope: null })],
    });

    expect(r.gates.G5?.status).toBe('fail');
    expect(String(r.gates.G5?.assertions[0]?.actual)).toMatch(/inside-img/);
  });
});

describe('defect 2 — G5 ran, and the verdict never heard about it', () => {
  it('carries a node-level G5 failure into VerifyResult.regression', async () => {
    const baseline = await beforeAndAfter('#edit', PAGE(), PAGE({ collateral: true }));
    const r = await verify({
      spec: spec('#edit'),
      gates: [createRegressionGate(session, { baseline, intendedScope: '#edit' })],
    });

    expect(r.regression.measured).toBe(true);
    expect(r.regression.newViolations.length).toBeGreaterThan(0);
    expect(r.regression.newViolations.map((v) => v.ruleId)).toContain('image-alt');
    // …and all the way through to the verdict's own words, which is the claim
    // the missing wiring made untrue.
    expect(r.verdict).toBe('FAIL');
    expect(r.reasons.join(' ')).toMatch(/new violation\(s\) introduced/);
  });

  it('carries a RULE-level G5 failure too — the branch that produces no nodes at all', async () => {
    // The old shim read `assertion.nodes`, which only the node-granularity branch
    // populates. A rule-level regression therefore yielded an EMPTY regression:
    // measured and dirty, reported as measured and clean.
    const baseline = await beforeAndAfter(
      '#edit',
      BARE(),
      BARE('<button id="broke-this"></button>'),
    );
    const r = await verify({
      spec: spec('#edit'),
      gates: [createRegressionGate(session, { baseline, intendedScope: '#edit' })],
    });

    expect(r.gates.G5?.detail?.['granularity']).toBe('rule');
    expect(r.regression.newViolations.map((v) => v.ruleId)).toContain('button-name');
    // …and the rule-level regression must flip the verdict on its own, with the
    // Regression-driven reason line — not merely populate a field somewhere. The
    // reason text below is produced from `regression.newViolations`, so it fails
    // if the violations reach the result object but not the verdict.
    expect(r.verdict).toBe('FAIL');
    expect(r.reasons.join(' ')).toMatch(/new violation\(s\) introduced: button-name/);
  });

  it('does not launder an ABSTAINING G5 into measured-and-clean', async () => {
    await session.page.setContent(PAGE());
    const r = await verify({
      spec: spec('#edit'),
      gates: [createRegressionGate(session, {})],
    });

    expect(r.gates.G5?.status).toBe('inconclusive');
    expect(r.regression.measured).toBe(false);
  });

  it('says "not measured" instead of "no regression" when nothing measured it', async () => {
    // `run: 'unpatched'` is what entitles this PASS to its unmeasured
    // regression since the declaration was added; the claim under test is the
    // WORDING of that PASS.
    const r = await verify({ spec: spec('#edit'), run: 'unpatched', gates: [decidesA1] });

    expect(r.verdict).toBe('PASS');
    expect(r.regression.measured).toBe(false);
    expect(r.reasons.join(' ')).toMatch(/NOT measured/);
    expect(r.reasons.join(' ')).not.toMatch(/passed with no regression/);
  });

  it('tells the fixer the same truth — feedback never claims an unmeasured check', async () => {
    const r = await verify({ spec: spec('#edit'), run: 'unpatched', gates: [decidesA1] });
    expect(formatFeedback(r)).toMatch(/No regression check ran/);
  });

  it('escalates when a PATCH was verified and no regression check ran', async () => {
    // `RunOptions.baseline` is the field that already means "this is the post-fix
    // run" (`GateContext.baseline`: absent on a baseline run). No new spec field
    // was invented for it.
    const before = await verify({ spec: spec('#edit'), gates: [failsA1] });
    expect(before.verdict).toBe('FAIL');

    const after = await verify({
      spec: spec('#edit'),
      gates: [decidesA1],
      baseline: before,
    });

    expect(after.verdict).toBe('INCONCLUSIVE');
    expect(after.reasons.join(' ')).toMatch(/no regression check ran/);
  });

  it('GUARD — a run with no patch to verify still PASSes; this is what keeps 7 SOLVED at 7', async () => {
    // eval/phase2/run.mjs runs four gates and no G5, and its baseline runs have
    // nothing to regress. Making "not measured" escalate unconditionally would
    // have turned every one of those into INCONCLUSIVE. Since the run
    // declaration was added, "no patch to verify" is something the caller SAYS
    // (`run: 'unpatched'`) rather than something inferred from a missing field —
    // the undeclared shape of this same call is pinned in run-declaration.test.ts
    // as an abstention, not a pass.
    const r = await verify({ spec: spec('#edit'), run: 'unpatched', gates: [decidesA1] });
    expect(r.verdict).toBe('PASS');
  });

  it('maps each of G5’s three states, and a failing gate never yields an empty regression', () => {
    expect(
      toRegression({ gate: 'G5', status: 'inconclusive', assertions: [], durationMs: 1 }).measured,
    ).toBe(false);

    const clean = toRegression({ gate: 'G5', status: 'pass', assertions: [], durationMs: 1 });
    expect(clean.measured).toBe(true);
    expect(clean.newViolations).toHaveLength(0);

    // The rule-level shape: a failure with no per-node evidence anywhere on the
    // result. It must still arrive as a regression, or the FAIL evaporates.
    const dirty = toRegression({
      gate: 'G5',
      status: 'fail',
      assertions: [
        { assertionId: 'g5-no-rule-grew', status: 'fail', actual: 'button-name: 1 → 2' },
      ],
      durationMs: 1,
    });
    expect(dirty.measured).toBe(true);
    expect(dirty.newViolations.length).toBeGreaterThan(0);
  });
});
