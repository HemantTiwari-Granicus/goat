import { describe, it, expect, beforeAll, afterAll, afterEach } from 'vitest';
import { pathToFileURL } from 'node:url';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { withSpecId, type AssertionSpec, type Assertion } from '@wcag-bot/assertion-spec';
import {
  PlaywrightSubstrate,
  createAriaSnapshotGate,
  createCdpAxTreeGate,
  createRulesGate,
  createPinnedAxeBuilder,
  verify,
  formatFeedback,
  type PageSession,
} from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, 'fixtures/ribbon.html')).href;

function specFor(assertions: Assertion[], selector = 'body'): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: { key: 'FIX-1', url: 'https://t.example.com/FIX-1', title: 'fixture', body: '' },
    criterion: { wcagSc: '4.1.2', level: 'A' },
    substrate: {
      kind: 'component',
      harnessUrl: FIXTURE,
      component: 'Ribbon',
      fixture: 'default',
    },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });
}

let substrate: PlaywrightSubstrate;
let session: PageSession;

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open(specFor([]) as AssertionSpec);
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

describe('G2a — aria snapshot', () => {
  it('fails an icon-only button with no accessible name', async () => {
    const spec = specFor([
      {
        kind: 'ax-node',
        id: 'nameNotEmpty',
        selector: '.ribbon .unlabelled',
        expect: { role: 'button', namePattern: '.+' },
      },
    ]);
    const result = await verify({ spec, run: 'unpatched', gates: [createAriaSnapshotGate(session)] });

    expect(result.verdict).toBe('FAIL');
    const outcome = result.target.find((a) => a.assertionId === 'nameNotEmpty');
    expect(outcome?.status).toBe('fail');
    // The feedback must locate the problem, not just count it.
    const feedback = formatFeedback(result);
    expect(feedback).toMatch(/nameNotEmpty/);
    expect(feedback).toMatch(/\.ribbon \.unlabelled/);
  });

  it('passes the correctly labelled control', async () => {
    const spec = specFor([
      {
        kind: 'ax-node',
        id: 'labelled',
        selector: '.ribbon .labelled',
        expect: { role: 'button', name: 'Save document' },
      },
    ]);
    const result = await verify({ spec, run: 'unpatched', gates: [createAriaSnapshotGate(session)] });
    expect(result.verdict).toBe('PASS');
  });

  it('requires every matched node to satisfy the expectation, not just the first', async () => {
    // `.ribbon button` matches the unlabelled one and the labelled one. Passing on
    // the first match would close a ticket while leaving instances broken.
    const spec = specFor([
      {
        kind: 'ax-node',
        id: 'allNamed',
        selector: '.ribbon button',
        expect: { role: 'button', namePattern: '.+' },
      },
    ]);
    const result = await verify({ spec, run: 'unpatched', gates: [createAriaSnapshotGate(session)] });
    expect(result.verdict).toBe('FAIL');
  });

  it('reads a true state from the snapshot', async () => {
    const spec = withSpecId({
      ...specFor([
        {
          kind: 'ax-node',
          id: 'expanded',
          selector: '#disclosure',
          expect: { role: 'button', state: { expanded: true } },
        },
      ]),
      substrate: {
        kind: 'component',
        harnessUrl: FIXTURE,
        component: 'Ribbon',
        fixture: 'default',
        setup: [{ do: 'click', selector: '#disclosure' }],
      },
    }) as AssertionSpec;

    const opened = await substrate.open(spec);
    try {
      const result = await verify({ spec, run: 'unpatched', gates: [createAriaSnapshotGate(opened)] });
      expect(result.verdict).toBe('PASS');
    } finally {
      await opened.close();
    }
  }, 30_000);

  it('cannot decide a FALSE state, because the snapshot only renders true ones', async () => {
    // aria-expanded="false" and no aria-expanded at all are different to a screen
    // reader — "collapsed" versus silence — but Playwright's snapshot renders
    // neither. Treating absence as false would be a confident wrong answer.
    const spec = specFor([
      {
        kind: 'ax-node',
        id: 'collapsed',
        selector: '#disclosure',
        expect: { role: 'button', state: { expanded: false } },
      },
    ]);
    const result = await verify({ spec, run: 'unpatched', gates: [createAriaSnapshotGate(session)] });

    expect(result.verdict).toBe('INCONCLUSIVE');
    expect(result.target[0]?.status).toBe('inconclusive');
    expect(result.target[0]?.reason).toMatch(/only when true/);
  });

  it('is INCONCLUSIVE — never PASS — when asked for a range value it cannot see', async () => {
    // The 14.2% of ARIA-AT priority-1 assertions the snapshot structurally omits.
    // Reporting "absent" here would be a confident wrong answer.
    const spec = specFor([
      {
        kind: 'ax-node',
        id: 'volumeValue',
        selector: '#volume',
        expect: { value: '70 percent' },
      },
    ]);
    const result = await verify({ spec, run: 'unpatched', gates: [createAriaSnapshotGate(session)] });

    expect(result.verdict).toBe('INCONCLUSIVE');
    const outcome = result.target.find((a) => a.assertionId === 'volumeValue');
    expect(outcome?.status).toBe('inconclusive');
    expect(outcome?.reason).toMatch(/cannot observe/);
    // Crucially the GATE still ran fine — this is a routing outcome, not infra failure.
    expect(result.gates.G2a?.status).not.toBe('inconclusive');
  });

  it('fails cleanly when the selector matches nothing', async () => {
    const spec = specFor([
      { kind: 'ax-node', id: 'missing', selector: '.does-not-exist', expect: { role: 'button' } },
    ]);
    const result = await verify({ spec, run: 'unpatched', gates: [createAriaSnapshotGate(session)] });
    // Nothing matched, so nothing was verified — escalate rather than blame the code.
    expect(result.verdict).toBe('INCONCLUSIVE');
    expect(result.target[0]?.status).toBe('inapplicable');
  });
});

describe('G2b — CDP accessibility tree', () => {
  it('reads the range value the snapshot cannot', async () => {
    const spec = specFor([
      { kind: 'ax-node', id: 'volumeValue', selector: '#volume', expect: { value: '70 percent' } },
    ]);
    const result = await verify({ spec, run: 'unpatched', gates: [createCdpAxTreeGate(session)] });
    expect(result.verdict).toBe('PASS');
  });

  it('reads the accessible description the snapshot cannot', async () => {
    const spec = specFor([
      {
        kind: 'ax-node',
        id: 'emailHint',
        selector: '#email',
        expect: { description: 'We will never share your address.' },
      },
    ]);
    const result = await verify({ spec, run: 'unpatched', gates: [createCdpAxTreeGate(session)] });
    expect(result.verdict).toBe('PASS');
  });

  it('fails a wrong expected value rather than passing vacuously', async () => {
    const spec = specFor([
      { kind: 'ax-node', id: 'volumeValue', selector: '#volume', expect: { value: '30 percent' } },
    ]);
    const result = await verify({ spec, run: 'unpatched', gates: [createCdpAxTreeGate(session)] });
    expect(result.verdict).toBe('FAIL');
  });

  it('does not apply when nothing needs CDP, so Chromium-only stays opt-in', async () => {
    const spec = specFor([
      { kind: 'ax-node', id: 'role', selector: '#volume', expect: { role: 'slider' } },
    ]);
    const gate = createCdpAxTreeGate(session);
    expect(gate.appliesTo(spec)).toBe(false);
  });
});

describe('G1 — axe', () => {
  afterEach(async () => {
    // The nested-stack calibration replaces the whole document. Restore the
    // shared fixture so this production-path control cannot contaminate the
    // pre-existing G1 and composed-gate cases below it.
    await session.page.goto(FIXTURE);
  });

  const nestedStack = (effect: 'transform' | 'opacity', color: string, background: string) => `
    <!doctype html><html lang="en"><head><title>axe stack</title></head><body>
      <div style="position:relative;z-index:1;width:200px;height:100px">
        <div style="position:absolute"><div style="${effect === 'transform' ? 'transform:translate3d(0,0,0)' : 'opacity:.99'}">
          <span id="stack-target" style="background:${background};color:${color}">contrast text</span>
        </div></div>
      </div>
    </body></html>`;

  it('injects the direct engine bytes into the browser', async () => {
    await session.page.setContent(nestedStack('transform', '#000', '#fff'));
    const results = await createPinnedAxeBuilder(session.page).analyze();
    expect(results.testEngine).toEqual({ name: 'axe-core', version: '4.13.0' });
  });

  it.each(['transform', 'opacity'] as const)(
    'decides the upstream nested-%s high and low controls through G1',
    async (effect) => {
    const contrastSpec = specFor(
      [{ kind: 'rule', id: 'contrast', engine: 'axe', ruleId: 'color-contrast' }],
      '#stack-target',
    );
    await session.page.setContent(nestedStack(effect, '#000', '#fff'));
    const high = await verify({ spec: contrastSpec, run: 'unpatched', gates: [createRulesGate(session)] });
    expect(high.target.find((outcome) => outcome.assertionId === 'contrast')?.status).toBe('pass');
    expect(high.gates.G1?.detail?.['axeEngine']).toMatchObject({ version: '4.13.0' });

    await session.page.setContent(nestedStack(effect, '#000', '#111'));
    const low = await verify({ spec: contrastSpec, run: 'unpatched', gates: [createRulesGate(session)] });
    expect(low.target.find((outcome) => outcome.assertionId === 'contrast')?.status).toBe('fail');
    expect(low.gates.G1?.detail?.['axeEngine']).toMatchObject({ version: '4.13.0' });
    },
  );

  it('detects the missing button name', async () => {
    const spec = specFor(
      [{ kind: 'rule', id: 'buttonName', engine: 'axe', ruleId: 'button-name' }],
      '.ribbon',
    );
    const result = await verify({ spec, run: 'unpatched', gates: [createRulesGate(session)] });
    expect(result.gates.G1?.detail?.['axeEngine']).toMatchObject({
      name: 'axe-core',
      version: '4.13.0',
      sourceSha256: expect.stringMatching(/^[0-9a-f]{64}$/),
    });
    expect(result.verdict).toBe('FAIL');
    expect(result.gates.G1?.detail?.['violations']).toBeGreaterThan(0);
  });

  it('produces fingerprints stable enough to diff across runs', async () => {
    const spec = specFor(
      [{ kind: 'rule', id: 'buttonName', engine: 'axe', ruleId: 'button-name' }],
      '.ribbon',
    );
    const a = await verify({ spec, run: 'unpatched', gates: [createRulesGate(session)] });
    const b = await verify({ spec, run: 'unpatched', gates: [createRulesGate(session)] });
    const fps = (r: typeof a) => r.target.flatMap((t) => (t.nodes ?? []).map((n) => n.selector));
    expect(fps(a)).toEqual(fps(b));
    expect(fps(a).length).toBeGreaterThan(0);
  });

  it('passes a rule that genuinely ran clean', async () => {
    const spec = specFor(
      [{ kind: 'rule', id: 'buttonName', engine: 'axe', ruleId: 'button-name' }],
      '.widgets',
    );
    const result = await verify({ spec, run: 'unpatched', gates: [createRulesGate(session)] });
    expect(['PASS', 'INCONCLUSIVE']).toContain(result.verdict);
    // Whatever the verdict, it must not be a silent pass on an unevaluated rule.
    const outcome = result.target[0];
    if (result.verdict === 'PASS') expect(outcome?.status).toBe('pass');
    else expect(outcome?.status).toBe('inapplicable');
  });
});

describe('gates composed', () => {
  it('routes each assertion to the gate that can decide it', async () => {
    const spec = specFor([
      {
        kind: 'ax-node',
        id: 'labelled',
        selector: '.ribbon .labelled',
        expect: { role: 'button', name: 'Save document' },
      },
      { kind: 'ax-node', id: 'volumeValue', selector: '#volume', expect: { value: '70 percent' } },
    ]);
    const result = await verify({
      spec,
      run: 'unpatched',
      gates: [createAriaSnapshotGate(session), createCdpAxTreeGate(session)],
    });

    // G2a decides `labelled` and abstains on `volumeValue`; G2b decides that one.
    // The abstention must not block the overall PASS.
    const decided = result.target.filter((a) => a.status === 'pass');
    expect(decided.map((a) => a.assertionId).sort()).toEqual(['labelled', 'volumeValue']);
    expect(result.verdict).toBe('PASS');
  });
});

describe('substrate', () => {
  it('applies setup steps to reach a stateful bug', async () => {
    // Mounting is not enough: the disclosure starts collapsed.
    const spec = withSpecId({
      ...specFor([
        {
          kind: 'ax-node',
          id: 'expanded',
          selector: '#disclosure',
          expect: { state: { expanded: true } },
        },
      ]),
      substrate: {
        kind: 'component',
        harnessUrl: FIXTURE,
        component: 'Ribbon',
        fixture: 'default',
        setup: [{ do: 'click', selector: '#disclosure' }],
      },
    }) as AssertionSpec;

    const stateful = await substrate.open(spec);
    try {
      const result = await verify({ spec, run: 'unpatched', gates: [createAriaSnapshotGate(stateful)] });
      expect(result.verdict).toBe('PASS');
    } finally {
      await stateful.close();
    }
  }, 30_000);

  it('refuses to verify a substrate that did not load', async () => {
    const spec = specFor([]);
    const broken = withSpecId({
      ...spec,
      substrate: { kind: 'component', harnessUrl: 'http://127.0.0.1:1/nope', component: 'X', fixture: 'd' },
    }) as AssertionSpec;
    await expect(substrate.open(broken, { timeoutMs: 5_000 })).rejects.toThrow();
  }, 20_000);
});
