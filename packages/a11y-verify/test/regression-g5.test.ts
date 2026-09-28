import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { withSpecId, type AssertionSpec } from '@wcag-bot/assertion-spec';
import {
  PlaywrightSubstrate,
  createStandardGates,
  createRegressionGate,
  scanForRegression,
  compareRegressionScans,
  toRegression,
  identifyFinding,
  newFindings,
  rulesThatGrew,
  formatFeedback,
  AXE_ENGINE,
  verify,
  type PageSession,
} from '../src/index.js';
import { compileFromKey } from '@wcag-bot/gate0';

/**
 * G5 — non-regression. Unblocked by ADR 0002 on 2026-08-12.
 *
 * The ADR refused to let this gate be written on positional identity until the
 * alternative was measured. It was, against the shipped implementations:
 *
 *   one unchanged `<button id="keep">`, only sibling markup differing
 *     axe ancestry  -> 3 distinct keys
 *     xpath         -> 2 distinct keys
 *
 * and IBM Equal Access 4.0.30's `BaselineManager` reduces each issue to exactly
 * `{ ruleId, xpath }` with `xpath = issue.path.dom` — positional, per its own
 * documented examples (`/html[1]/body[1]/div[2]/table[3]`). So ADR 0002's
 * option 3 is out and its decision rule selects option 1 (content-addressed)
 * with option 4 (rule counting) as the backstop.
 *
 * The two failure modes this gate must not have, both from ADR 0002:
 *   - a patch that adds one element must NOT make pre-existing violations look
 *     new (false-FAIL storm), and
 *   - a violation that merely moved must NOT be indistinguishable from one
 *     genuinely fixed (false-PASS).
 */

const here = dirname(fileURLToPath(import.meta.url));
const BOOT = pathToFileURL(join(here, 'fixtures/g5-boot.html')).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

const spec = (selector: string): AssertionSpec =>
  withSpecId({
    specVersion: 1,
    ticket: { key: 'G5', url: 'https://t.example.com/G5', title: 'g5', body: '' },
    criterion: { wcagSc: '4.1.2', level: 'A' },
    // Every case replaces the document with `setContent`; the substrate only
    // needs somewhere real to boot.
    substrate: { kind: 'component', harnessUrl: BOOT, component: 'g5', fixture: 'default' },
    target: { selector },
    assertions: [{ kind: 'ax-node', id: 'a1', selector, expect: { namePattern: '.+' } }],
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });

/** `#keep` is broken throughout; only the siblings around it change. */
const page = (variant: 'baseline' | 'before' | 'after' | 'plus-new' | 'fixed') => `
<!doctype html><html lang="en"><meta charset="utf-8"><title>t</title>
<main>
  <h1>heading</h1>
  <div id="edit"><button id="target" aria-label="the intended change">ok</button></div>
  <div id="box">
    ${variant === 'before' ? '<button id="added-before" aria-label="added">x</button>' : ''}
    <button id="keep"></button>
    ${variant === 'after' ? '<button id="added-after" aria-label="added">x</button>' : ''}
    ${variant === 'plus-new' ? '<button id="broke-this"></button>' : ''}
    ${variant === 'fixed' ? '' : ''}
  </div>
</main></html>`;

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open(spec('#edit'));
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

const scanOf = async (variant: Parameters<typeof page>[0]) => {
  await session.page.setContent(page(variant));
  return scanForRegression(session, '#edit');
};

const runGate = async (variant: Parameters<typeof page>[0], baseline: Awaited<ReturnType<typeof scanOf>>) => {
  await session.page.setContent(page(variant));
  return verify({
    spec: spec('#edit'),
    gates: [createRegressionGate(session, { baseline, intendedScope: '#edit' })],
  });
};

describe('identity survives the attack that blocked this gate', () => {
  it('records the exact injected axe engine on a real scan', async () => {
    const scan = await scanOf('baseline');
    expect(scan.engine).toEqual(AXE_ENGINE);
    expect(scan.engine.version).toBe('4.13.0');
  });

  it('gives ONE key for an unchanged element across sibling insertion', async () => {
    const keys = new Set<string>();
    for (const variant of ['baseline', 'before', 'after'] as const) {
      const scan = await scanOf(variant);
      const keep = scan.findings.find((f) => f.identity.descriptor.includes('id=keep'));
      expect(keep, `#keep not found in ${variant}`).toBeDefined();
      keys.add(keep!.identity.key);
    }
    // axe's ancestry gives 3 here and xpath gives 2. This must give 1.
    expect(keys.size).toBe(1);
  });

  it('does not report a pre-existing violation as new when a sibling is added', async () => {
    const before = await scanOf('baseline');
    const r = await runGate('before', before);
    expect(r.gates.G5?.status).toBe('pass');
    expect(r.gates.G5?.detail?.['axeEngine']).toEqual(AXE_ENGINE);
  });

  it('reports a genuinely new violation outside the intended change, naming the node', async () => {
    const before = await scanOf('baseline');
    const r = await runGate('plus-new', before);
    expect(r.gates.G5?.status).toBe('fail');
    // Every finding here carries an id, so the gate may claim node granularity.
    expect(r.gates.G5?.detail?.['granularity']).toBe('node');
    expect(r.gates.G5?.assertions[0]?.actual).toMatch(/broke-this/);
  });

  /**
   * The honest-degradation path. A page-level finding (`html-has-lang`,
   * `page-has-heading-one`) sits on `<html>`, which carries no stable attribute
   * and no author-supplied name — so nothing can tell it from another node of
   * the same shape. The gate must then report per-rule and SAY so, rather than
   * claiming a precision its key cannot support. ADR 0002's option 4.
   */
  it('keeps stable node evidence even when an unrelated finding is not identifiable', async () => {
    const bare = (extra: string) => `<!doctype html><meta charset="utf-8"><title>t</title>
      <div id="edit"></div><div id="box"><button id="keep"></button>${extra}</div>`;

    await session.page.setContent(bare(''));
    const before = await scanForRegression(session, '#edit');
    expect(before.allIdentifiable).toBe(false); // <html> has no stable attrs

    await session.page.setContent(bare('<button id="broke-this"></button>'));
    const r = await verify({
      spec: spec('#edit'),
      gates: [createRegressionGate(session, { baseline: before, intendedScope: '#edit' })],
    });
    expect(r.gates.G5?.status).toBe('fail');
    expect(r.gates.G5?.detail?.['granularity']).toBe('node');
    expect(r.gates.G5?.assertions[0]?.actual).toMatch(/broke-this/);
    expect(r.gates.G5?.assertions[0]?.expected).toMatch(/no new violations/);
  });

  it('reports violations introduced inside the intended change', async () => {
    // intendedScope is attribution metadata. The target assertion checks one
    // requirement; it cannot exempt every other accessibility property in the
    // same subtree.
    const before = await scanOf('baseline');
    await session.page.setContent(page('baseline'));
    await session.page.evaluate(() => {
      const b = document.createElement('button'); // broken, but inside #edit
      document.getElementById('edit')?.appendChild(b);
    });
    const r = await verify({
      spec: spec('#edit'),
      gates: [createRegressionGate(session, { baseline: before, intendedScope: '#edit' })],
    });
    expect(r.gates.G5?.status).toBe('fail');
    expect(r.regression.newViolations.map((v) => v.ruleId)).toContain('button-name');
  });
});

describe('G5 uses the pinned engine for nested stacking contexts', () => {
  const nestedStack = (effect: 'transform' | 'opacity', background: string) => `
    <!doctype html><html lang="en"><head><title>axe stack</title></head><body>
      <main><div id="edit" style="position:relative;z-index:1;width:200px;height:100px">
        <div style="position:absolute"><div style="${effect === 'transform' ? 'transform:translate3d(0,0,0)' : 'opacity:.99'}">
          <span id="stack-target" style="background:${background};color:#000">contrast text</span>
        </div></div>
      </div></main>
    </body></html>`;

  it.each(['transform', 'opacity'] as const)(
    'passes the nested-%s high-contrast arm and finds the low-contrast candidate through G5',
    async (effect) => {
    await session.page.setContent(nestedStack(effect, '#fff'));
    const high = await scanForRegression(session, '#edit');
    expect(high.engine).toEqual(AXE_ENGINE);
    expect(high.findings.some((finding) => finding.ruleId === 'color-contrast')).toBe(false);
    expect(high.incomplete.some((finding) => finding.ruleId === 'color-contrast')).toBe(false);

    await session.page.setContent(nestedStack(effect, '#111'));
    const lowResult = await verify({
      spec: spec('#edit'),
      gates: [createRegressionGate(session, { baseline: high, intendedScope: '#edit' })],
    });
    expect(lowResult.gates.G5?.status).toBe('fail');
    expect(lowResult.regression.newViolations.map((violation) => violation.ruleId)).toContain('color-contrast');
    expect(lowResult.gates.G5?.detail?.['axeEngine']).toEqual(AXE_ENGINE);
    },
  );
});

describe('M0 whole-page regression contract through the compiled name spec', () => {
  const compiledNameSpec = () => {
    const compiled = compileFromKey({
      key: 'act:97a4e1',
      ticket: spec('#target').ticket,
      substrate: spec('#target').substrate,
      targetSelector: '#target',
    });
    if (!compiled.ok) throw new Error(compiled.reason);
    return compiled.spec;
  };

  const documentFor = (content: string) =>
    `<!doctype html><html lang="en"><head><title>G5 M0</title></head>` +
    `<body><h1>G5 M0</h1><main>${content}</main></body></html>`;

  async function verifyCandidate(beforeHtml: string, afterHtml: string, intendedScope = '#target') {
    const compiled = compiledNameSpec();
    const reset = async () => session.page.setContent(documentFor(afterHtml));
    await session.page.setContent(documentFor(beforeHtml));
    const baselineScan = await scanForRegression(session, intendedScope);
    const baseline = await verify({
      spec: compiled,
      run: 'unpatched',
      gates: createStandardGates(session, {
        reset: async () => session.page.setContent(documentFor(beforeHtml)),
      }),
    });
    await reset();
    return verify({
      spec: compiled,
      run: 'patched',
      baseline,
      gates: [
        ...createStandardGates(session, { reset }),
        createRegressionGate(session, { baseline: baselineScan, intendedScope }),
      ],
    });
  }

  it('blocks a name fix that introduces bad contrast on the same target', async () => {
    const r = await verifyCandidate(
      '<button id="target"><span aria-hidden="true">+</span></button>',
      '<button id="target" aria-label="Add" style="color:#ccc;background:#fff">Add</button>',
    );
    expect(r.target.some((a) => a.status === 'pass')).toBe(true);
    expect(r.gates.G5?.status).toBe('fail');
    expect(r.regression.newViolations.map((v) => v.ruleId)).toContain('color-contrast');
    expect(r.verdict).toBe('FAIL');
  });

  it('allows the same name fix when it introduces no new finding', async () => {
    const r = await verifyCandidate(
      '<button id="target"><span aria-hidden="true">+</span></button>',
      '<button id="target" aria-label="Add">Add</button>',
    );
    expect(r.gates.G5?.status).toBe('pass');
    expect(r.verdict).toBe('PASS');
  });

  it('catches a same-rule sibling regression inside the intended subtree', async () => {
    const r = await verifyCandidate(
      '<section id="target"><button id="fixed"><span aria-hidden="true">+</span></button></section>',
      '<section id="target"><button id="fixed" aria-label="Add">Add</button><button></button></section>',
    );
    expect(r.gates.G5?.status).toBe('fail');
    expect(r.regression.newViolations.map((v) => v.ruleId)).toContain('button-name');
  });

  it('compares a full-document intended scope because findings are no longer exempted', async () => {
    const r = await verifyCandidate(
      '<button id="target"><span aria-hidden="true">+</span></button>',
      '<button id="target" aria-label="Add">Add</button><img src="x.png">',
      'body',
    );
    expect(r.gates.G5?.status).toBe('fail');
    expect(r.regression.newViolations.map((v) => v.ruleId)).toContain('image-alt');
  });

  it('carries a newly introduced gradient incomplete into the regression result', async () => {
    const r = await verifyCandidate(
      '<button id="target"><span aria-hidden="true">+</span></button>',
      '<button id="target" aria-label="Add">Add</button>' +
        '<p style="color:#ccc;background:linear-gradient(white,white)">Unreadable</p>',
    );
    expect(r.regression.unresolvedIncomplete.map((v) => v.ruleId)).toContain('color-contrast');
    expect(r.regression.newViolations).toHaveLength(0);
    expect(r.gates.G5?.status).toBe('inconclusive');
    expect(r.verdict).toBe('INCONCLUSIVE');
    expect(r.reasons.join(' ')).toMatch(/regression evidence is incomplete/);
    expect(r.reasons.join(' ')).not.toMatch(/infrastructure failure/);
  });

  it('keeps a definite new violation as FAIL when incomplete evidence also exists', async () => {
    const r = await verifyCandidate(
      '<button id="target"><span aria-hidden="true">+</span></button>',
      '<button id="target" aria-label="Add">Add</button>' +
        '<p id="solid" style="color:#ccc;background:#fff">Known violation</p>' +
        '<p id="gradient" style="color:#ccc;background:linear-gradient(white,white)">Unreadable</p>',
    );
    expect(r.gates.G5?.status).toBe('fail');
    expect(r.regression.newViolations.map((v) => v.ruleId)).toContain('color-contrast');
    expect(r.regression.unresolvedIncomplete.map((v) => v.ruleId)).toContain('color-contrast');
    expect(r.verdict).toBe('FAIL');
  });

  it('keeps identifiable unchanged outside incomplete visible as a baseline limitation', async () => {
    const gradient = '<p id="known-gradient" style="color:#ccc;background:linear-gradient(white,white)">Unreadable</p>';
    const r = await verifyCandidate(
      '<button id="target"><span aria-hidden="true">+</span></button>' + gradient,
      '<button id="target" aria-label="Add">Add</button>' + gradient,
    );
    expect(r.verdict).toBe('PASS');
    expect(r.regression.baselineLimitations.map((v) => v.ruleId)).toContain('color-contrast');
    expect(formatFeedback(r)).toMatch(/baseline limitation/);
  });
});

describe('G5 abstains rather than passing when it cannot answer', () => {
  it('is INCONCLUSIVE with no baseline, never a pass', async () => {
    await session.page.setContent(page('baseline'));
    const r = await verify({ spec: spec('#edit'), gates: [createRegressionGate(session, {})] });
    expect(r.gates.G5?.status).toBe('inconclusive');
    expect(String(r.gates.G5?.detail?.['error'])).toMatch(/no baseline/);
    expect(r.verdict).toBe('INCONCLUSIVE');
  });

  it('preserves invalid baseline evidence as unresolved, never as a synthetic violation', async () => {
    const baseline = await scanOf('baseline');
    const invalid = JSON.parse(JSON.stringify(baseline)) as Record<string, unknown>;
    delete invalid.incomplete;
    await session.page.setContent(page('baseline'));
    const gate = await createRegressionGate(session, {
      baseline: invalid as unknown as typeof baseline,
      intendedScope: '#edit',
    }).run({ spec: spec('#edit') });
    const regression = toRegression(gate);
    expect(gate.status).toBe('inconclusive');
    expect(regression.measured).toBe(false);
    expect(regression.newViolations).toHaveLength(0);
    expect(regression.unresolvedIncomplete).toMatchObject([
      { reason: 'scan-invalid', ruleId: 'scan-completion' },
    ]);
  });
});

describe('typed incomplete comparison', () => {
  const identity = { key: 'same', nodeIdentifiable: true, descriptor: 'p#same (color-contrast)' };
  const incomplete = (
    reason: 'axe-incomplete' | 'coverage-gap',
    inTargetScope: boolean,
  ) => ({ ruleId: 'color-contrast', identity, reason, inTargetScope });
  const scan = (items: ReturnType<typeof incomplete>[], counts: Partial<{
    scopeMatched: number;
    outsideElements: number;
    totalElements: number;
  }> = {}) => ({
    engine: AXE_ENGINE,
    findings: [],
    incomplete: items,
    scanError: null,
    allIdentifiable: true,
    intendedScope: '#target',
    coversDocument: false,
    scopeMatched: 1,
    outsideElements: 3,
    totalElements: 4,
    ...counts,
  });

  it('preserves an operational scan failure before completed-scan engine validation', () => {
    const result = compareRegressionScans(scan([]), { scanError: 'axe threw' });
    expect(result.measured).toBe(false);
    expect(result.reason).toMatch(/fix arm regression scan failed: axe threw/);
    expect(result.reason).not.toMatch(/engine identity/);
    expect(result.newIncomplete).toMatchObject([{ reason: 'scan-invalid' }]);
  });

  it('requires engine identity when a scan claims successful completion', () => {
    const { engine: _engine, ...missingEngine } = scan([]);
    const result = compareRegressionScans(scan([]), missingEngine);
    expect(result.measured).toBe(false);
    expect(result.reason).toMatch(/fix arm regression scan has no axe engine identity/);
  });

  it.each(['', '   ', false, 42])(
    'refuses malformed scanError value %j',
    (scanError) => {
      const result = compareRegressionScans(scan([]), { scanError });
      expect(result.measured).toBe(false);
      expect(result.reason).toMatch(/invalid scanError status/);
    },
  );

  it('blocks a same-node change from axe-incomplete to coverage-gap', () => {
    const result = compareRegressionScans(
      scan([incomplete('axe-incomplete', false)]),
      scan([incomplete('coverage-gap', false)]),
    );
    expect(result.measured).toBe(true);
    expect(result.newIncomplete).toMatchObject([{ reason: 'coverage-gap' }]);
    expect(result.baselineLimitations).toHaveLength(0);
  });

  it('keeps required-surface uncertainty blocking if it moves outside in the fix arm', () => {
    const result = compareRegressionScans(
      scan([incomplete('axe-incomplete', true)]),
      scan([incomplete('axe-incomplete', false)]),
    );
    expect(result.newIncomplete).toMatchObject([
      { reason: 'axe-incomplete', inTargetScope: true },
    ]);
    expect(result.newOrChangedIncomplete).toHaveLength(0);
    expect(result.persistentRequiredUncertainty).toMatchObject([
      { reason: 'axe-incomplete', inTargetScope: true },
    ]);
    expect(result.baselineLimitations).toHaveLength(0);
  });

  it.each([Number.NaN, Number.POSITIVE_INFINITY, -1, 1.5])(
    'rejects invalid scan count %s as unresolved scan evidence',
    (invalidCount) => {
      const result = compareRegressionScans(
        scan([], { scopeMatched: invalidCount }),
        scan([]),
      );
      expect(result.measured).toBe(false);
      expect(result.newIncomplete).toMatchObject([
        { reason: 'scan-invalid', ruleId: 'scan-completion' },
      ]);
    },
  );

  it.each(['ruleId', 'key', 'descriptor'] as const)(
    'rejects an empty %s before malformed uncertainty can pair as a baseline limitation',
    (field) => {
      const item = incomplete('axe-incomplete', false);
      const malformed = field === 'ruleId'
        ? { ...item, ruleId: '  ' }
        : { ...item, identity: { ...item.identity, [field]: '  ' } };
      const result = compareRegressionScans(scan([malformed]), scan([malformed]));
      expect(result.measured).toBe(false);
      expect(result.newIncomplete).toMatchObject([
        { reason: 'scan-invalid', ruleId: 'scan-completion' },
      ]);
      expect(result.baselineLimitations).toHaveLength(0);
    },
  );

  it('keeps an unchanged anonymous incomplete outside scope blocking because identity cannot pair it', () => {
    const anonymous = {
      ...incomplete('axe-incomplete', false),
      identity: {
        key: 'anonymous-color-contrast',
        nodeIdentifiable: false,
        descriptor: 'div (color-contrast)',
      },
    };
    const result = compareRegressionScans(scan([anonymous]), scan([anonymous]));
    expect(result.measured).toBe(true);
    expect(result.newOrChangedIncomplete).toHaveLength(0);
    expect(result.persistentRequiredUncertainty).toHaveLength(0);
    expect(result.ambiguousPersistentUncertainty).toMatchObject([
      { reason: 'identity-ambiguous', ruleId: 'color-contrast' },
    ]);
    expect(result.newIncomplete).toEqual(result.ambiguousPersistentUncertainty);
    expect(result.baselineLimitations).toHaveLength(0);
  });

  it('refuses to compare scans produced by different axe source bytes', () => {
    const before = scan([]);
    const after = {
      ...scan([]),
      engine: { ...AXE_ENGINE, sourceSha256: '0'.repeat(64) },
    };
    const result = compareRegressionScans(before, after);
    expect(result.measured).toBe(false);
    expect(result.reason).toContain('different axe engines');
    expect(result.newIncomplete).toMatchObject([{ reason: 'scan-invalid' }]);
  });
});

describe('identity loss across an intentional label removal', () => {
  const finding = (ruleId: string, tag: string, attrs: Record<string, string> = {}) => ({
    ruleId,
    identity: identifyFinding({ ruleId, tag, attrs, accessibleName: attrs['aria-label'] }),
    inTargetScope: true,
  });
  const scan = (findings: ReturnType<typeof finding>[]) => ({
    engine: AXE_ENGINE,
    findings,
    incomplete: [],
    scanError: null,
    allIdentifiable: findings.every(f => f.identity.nodeIdentifiable),
    intendedScope: 'td',
    coversDocument: false,
    scopeMatched: 1,
    outsideElements: 3,
    totalElements: 4,
  });

  it('marks a same-count named-to-anonymous region finding ambiguous, not new or clean', () => {
    const result = compareRegressionScans(
      scan([finding('region', 'td', { 'aria-label': 'Title' })]),
      scan([finding('region', 'td')]),
    );
    expect(result.measured).toBe(true);
    expect(result.regressed).toBe(false);
    expect(result.newFindings).toHaveLength(0);
    expect(result.newIncomplete).toMatchObject([
      { ruleId: 'region', reason: 'identity-ambiguous', inTargetScope: true },
    ]);
  });

  it('still reports rule-count growth when an old named node loses identity', () => {
    const result = compareRegressionScans(
      scan([finding('region', 'td', { 'aria-label': 'Title' })]),
      scan([finding('region', 'td'), finding('region', 'td')]),
    );
    expect(result.regressed).toBe(true);
    expect(result.granularity).toBe('rule');
    expect(result.newFindings).toHaveLength(1);
    expect(result.newIncomplete).toMatchObject([{ reason: 'identity-ambiguous' }]);
  });

  it('still reports a new identifiable node when a different violation disappears', () => {
    const result = compareRegressionScans(
      scan([finding('button-name', 'button', { id: 'old' })]),
      scan([finding('button-name', 'button', { id: 'new' })]),
    );
    expect(result.regressed).toBe(true);
    expect(result.newFindings).toHaveLength(1);
    expect(result.newFindings[0]?.identity.descriptor).toContain('id=new');
    expect(result.newIncomplete).toHaveLength(0);
  });

  it('retains a clean result for the same identifiable violation in both arms', () => {
    const unchanged = finding('region', 'td', { 'data-testid': 'cell' });
    const result = compareRegressionScans(scan([unchanged]), scan([unchanged]));
    expect(result.regressed).toBe(false);
    expect(result.newFindings).toHaveLength(0);
    expect(result.newIncomplete).toHaveLength(0);
  });

  it('keeps an unchanged anonymous rule count as blocking uncertainty', () => {
    const anonymous = finding('region', 'td');
    const result = compareRegressionScans(scan([anonymous]), scan([anonymous]));
    expect(result.regressed).toBe(false);
    expect(result.newFindings).toHaveLength(0);
    expect(result.newIncomplete).toMatchObject([
      { ruleId: 'region', reason: 'identity-ambiguous', inTargetScope: true },
    ]);
  });
});

describe('the identity primitives', () => {
  it('ignores position entirely and keys on stable attributes', () => {
    const a = identifyFinding({ ruleId: 'button-name', tag: 'BUTTON', attrs: { id: 'keep' } });
    const b = identifyFinding({ ruleId: 'button-name', tag: 'button', attrs: { id: 'keep' } });
    expect(a.key).toBe(b.key);
    expect(a.nodeIdentifiable).toBe(true);
  });

  it('flags a node nothing distinguishes, so the gate can degrade honestly', () => {
    const anon = identifyFinding({ ruleId: 'button-name', tag: 'button' });
    expect(anon.nodeIdentifiable).toBe(false);
  });

  it('ignores framework-generated ids, which change on every render', () => {
    // A React `useId` or MUI id is worse than no id: it makes an unchanged node
    // look new on every scan, which is the false-FAIL storm in another guise.
    const r1 = identifyFinding({ ruleId: 'x', tag: 'div', attrs: { id: ':r7:' } });
    const r2 = identifyFinding({ ruleId: 'x', tag: 'div', attrs: { id: ':r9:' } });
    expect(r1.key).toBe(r2.key);
    expect(r1.nodeIdentifiable).toBe(false);
  });

  it('counts duplicates as a multiset, so one broken button becoming two is caught', () => {
    const one = identifyFinding({ ruleId: 'button-name', tag: 'button' });
    const before = [{ identity: one }];
    const after = [{ identity: one }, { identity: one }];
    // Set difference would report zero here. That is the bug this guards.
    expect(newFindings(before, after)).toHaveLength(1);
    expect(newFindings(after, before)).toHaveLength(0);
  });

  it('rule counting catches growth without needing identity at all', () => {
    const grew = rulesThatGrew(
      [{ ruleId: 'button-name' }],
      [{ ruleId: 'button-name' }, { ruleId: 'button-name' }, { ruleId: 'image-alt' }],
    );
    expect(grew).toEqual([
      { ruleId: 'button-name', before: 1, after: 2 },
      { ruleId: 'image-alt', before: 0, after: 1 },
    ]);
  });
});
