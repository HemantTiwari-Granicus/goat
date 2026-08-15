import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { withSpecId, type AssertionSpec, type Assertion } from '@wcag-bot/assertion-spec';
import {
  PlaywrightSubstrate,
  createContrastGate,
  createSimulatorGate,
  verify,
  type PageSession,
} from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, 'fixtures/ribbon.html')).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

function specFor(assertions: Assertion[], selector: string): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: { key: 'C-1', url: 'https://t.example.com/C-1', title: 'c', body: '' },
    criterion: { wcagSc: '1.4.3', level: 'AA' },
    substrate: { kind: 'component', harnessUrl: FIXTURE, component: 'C', fixture: 'default' },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });
}

const reset = async () => {
  await session.page.goto(FIXTURE, { waitUntil: 'load' });
};

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open(specFor([], 'body'));
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

const runContrast = (assertions: Assertion[], selector: string) =>
  // Fixture scans, nothing patched — declared so unmeasured-regression PASSes stay legal here.
  verify({ spec: specFor(assertions, selector), run: 'unpatched', gates: [createContrastGate(session)] });

const runSimulator = (assertions: Assertion[], selector: string) =>
  verify({
    spec: specFor(assertions, selector),
    run: 'unpatched',
    gates: [createSimulatorGate(session, { reset })],
  });

describe('G7 — contrast', () => {
  it('passes text that meets the ratio', async () => {
    const r = await runContrast(
      [{ kind: 'contrast', id: 'good', selector: '#contrast .good', minRatio: 4.5 }],
      '#contrast',
    );
    expect(r.verdict).toBe('PASS');
    expect(String(r.target[0]?.actual)).toMatch(/:1 \(/);
  });

  it('fails text below the ratio and reports the measured number', async () => {
    const r = await runContrast(
      [{ kind: 'contrast', id: 'bad', selector: '#contrast .bad', minRatio: 4.5 }],
      '#contrast',
    );
    expect(r.verdict).toBe('FAIL');
    expect(String(r.target[0]?.actual)).toMatch(/^\d\.\d{2}:1/);
  });

  it('abstains over a gradient rather than inventing a background colour', async () => {
    // axe reports these as `incomplete`, never as violations, so a gate that
    // only reads violations ships them green having never checked them.
    const r = await runContrast(
      [{ kind: 'contrast', id: 'grad', selector: '#contrast .gradient', minRatio: 4.5 }],
      '#contrast',
    );
    expect(r.verdict).toBe('INCONCLUSIVE');
    expect(r.target[0]?.reason).toMatch(/image or gradient/);
  });

  it('abstains on a translucent foreground', async () => {
    // Composited colour varies per pixel; any single ratio would be fiction.
    const r = await runContrast(
      [{ kind: 'contrast', id: 'alpha', selector: '#contrast .translucent', minRatio: 4.5 }],
      '#contrast',
    );
    expect(r.verdict).toBe('INCONCLUSIVE');
    expect(r.target[0]?.reason).toMatch(/translucent/);
  });

  it('requires every matched node to meet the ratio', async () => {
    const r = await runContrast(
      [{ kind: 'contrast', id: 'all', selector: '#contrast p', minRatio: 4.5 }],
      '#contrast',
    );
    expect(r.verdict).toBe('FAIL');
  });

  it('fails cleanly when the selector matches nothing', async () => {
    const r = await runContrast(
      [{ kind: 'contrast', id: 'none', selector: '#contrast .missing', minRatio: 4.5 }],
      '#contrast',
    );
    expect(r.verdict).toBe('INCONCLUSIVE');
    expect(r.target[0]?.status).toBe('inapplicable');
  });
});

describe('G3 — screen reader simulator', () => {
  it('announces a landmark boundary and its contents', async () => {
    const r = await runSimulator(
      [
        {
          kind: 'announcement',
          id: 'nav',
          steps: [],
          expectPhrases: ['navigation', 'Alpha'],
        },
      ],
      '#sim-nav',
    );
    expect(r.verdict).toBe('PASS');
  });

  it('fails when an expected phrase is never announced', async () => {
    const r = await runSimulator(
      [{ kind: 'announcement', id: 'nav', steps: [], expectPhrases: ['Gamma'] }],
      '#sim-nav',
    );
    expect(r.verdict).toBe('FAIL');
    expect(r.target[0]?.reason).toMatch(/not announced/);
  });

  it('enforces announcement order, not just presence', async () => {
    // A screen reader saying the right words in the wrong order is a different
    // experience, so order is part of the assertion.
    const r = await runSimulator(
      [{ kind: 'announcement', id: 'nav', steps: [], expectPhrases: ['Beta', 'Alpha'] }],
      '#sim-nav',
    );
    expect(r.verdict).toBe('FAIL');
    expect(r.target[0]?.reason).toMatch(/out of order/);
  });

  it('declares itself as mutating, since it drives the virtual cursor', () => {
    expect(createSimulatorGate(session, { reset }).mutatesPage).toBe(true);
  });

  it('abstains, rather than FAILing, when the container does not exist', async () => {
    // This test used to assert FAIL, and that expectation was the defect
    // (docs/defects.md D4): G3 was the only gate that turned "no element matched"
    // into a verdict about the code. A stale selector is "I could not look".
    // Pinned in full in `defect-d4-g3.test.ts`.
    const r = await runSimulator(
      [{ kind: 'announcement', id: 'x', steps: [], expectPhrases: ['anything'] }],
      '#not-here',
    );
    expect(r.verdict).toBe('INCONCLUSIVE');
    expect(r.target[0]?.status).toBe('inconclusive');
    expect(r.target[0]?.reason).toMatch(/matched no element/);
  });
});
