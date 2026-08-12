import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { withSpecId, type AssertionSpec } from '@wcag-bot/assertion-spec';
import {
  PlaywrightSubstrate,
  createRegressionGate,
  scanForRegression,
  identifyFinding,
  newFindings,
  rulesThatGrew,
  verify,
  type PageSession,
} from '../src/index.js';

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
  it('degrades to rule-level counting when a finding cannot be identified, and still catches it', async () => {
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
    expect(r.gates.G5?.detail?.['granularity']).toBe('rule');
    expect(r.gates.G5?.assertions[0]?.actual).toMatch(/button-name: 1 → 2/);
    expect(r.gates.G5?.assertions[0]?.expected).toMatch(/no rule increases/);
  });

  it('does not blame the ticket for violations inside the intended change', async () => {
    // `#edit` is the target; the target assertions own it. G5 asks about
    // collateral only, or every ticket would fail its own regression gate.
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
    expect(r.gates.G5?.status).toBe('pass');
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
