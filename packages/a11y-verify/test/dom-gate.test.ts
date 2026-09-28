import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { withSpecId, type AssertionSpec, type Assertion } from '@wcag-bot/assertion-spec';
import {
  PlaywrightSubstrate,
  createDomGate,
  createAriaSnapshotGate,
  verify,
  type PageSession,
} from '../src/index.js';

/**
 * G8 (DOM attributes) and `mustExist`.
 *
 * Both exist because of a measured hole: the oracle could not express two whole
 * classes of real ticket. G8 covers properties about markup that keeps a node
 * *out of* the accessibility tree; `mustExist` covers defects that ARE an
 * absence, which every gate previously reported as `inapplicable`.
 *
 * `inapplicable` is the right default — "I could not look" is never a pass — so
 * these tests care most about the boundary: the opt-in must not quietly turn
 * ordinary missing-selector abstention into failure.
 */

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, 'fixtures/composites.html')).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

function specFor(assertions: Assertion[], selector = 'body'): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: { key: 'G8-1', url: 'https://t.example.com/G8-1', title: 'g8', body: '' },
    criterion: { wcagSc: '1.3.1', level: 'A' },
    substrate: { kind: 'component', harnessUrl: FIXTURE, component: 'C', fixture: 'default' },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });
}

const runDom = async (a: Assertion) => {
  const r = await verify({ spec: specFor([a]), gates: [createDomGate(session)] });
  const o = r.target.find((x) => x.assertionId === a.id);
  if (!o) throw new Error(`no outcome for ${a.id}`);
  return o;
};

const runAx = async (a: Assertion) => {
  const r = await verify({ spec: specFor([a]), gates: [createAriaSnapshotGate(session)] });
  const o = r.target.find((x) => x.assertionId === a.id);
  if (!o) throw new Error(`no outcome for ${a.id}`);
  return o;
};

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open(specFor([]));
  await session.page.goto(FIXTURE, { waitUntil: 'load' });
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

describe('G8 — attributeAbsent (DMSMVR-4209)', () => {
  it('detects aria-label on a generic wrapper', async () => {
    await session.page.evaluate(() => {
      const d = document.createElement('div');
      d.id = 'g8-labelled';
      d.setAttribute('aria-label', 'record-title');
      d.textContent = 'Quarterly Review';
      document.body.appendChild(d);
    });
    const o = await runDom({
      kind: 'dom',
      id: 'nolabel',
      selector: '#g8-labelled',
      expect: { attributeAbsent: ['aria-label'] },
    });
    expect(o.status).toBe('fail');
    expect(o.actual).toMatch(/record-title/);
  });

  it('confirms the fix once the attribute is gone', async () => {
    await session.page.evaluate(() => {
      document.getElementById('g8-labelled')?.removeAttribute('aria-label');
    });
    expect((await runDom({
      kind: 'dom',
      id: 'nolabel',
      selector: '#g8-labelled',
      expect: { attributeAbsent: ['aria-label'] },
    })).status).toBe('pass');
  });

  /**
   * The reason G8 exists at all. A nameless, roleless element is not a node in
   * the accessibility tree, so the AX gate cannot decide this property in
   * either direction — it reports the same thing whether the defect is present
   * or fixed, which is indistinguishable from having checked nothing.
   */
  it('decides a property the AX gate structurally cannot', async () => {
    const ax = await runAx({
      kind: 'ax-node',
      id: 'axname',
      selector: '#g8-labelled',
      expect: { name: '' },
    });
    expect(ax.status).not.toBe('pass');
    expect(ax.status).not.toBe('fail'); // it abstains — no node to assert on

    const dom = await runDom({
      kind: 'dom',
      id: 'nolabel',
      selector: '#g8-labelled',
      expect: { attributeAbsent: ['aria-label'] },
    });
    expect(dom.status).toBe('pass'); // G8 decides it
  });
});

describe('G8 — count and attributePresent', () => {
  it('checks every measured table column header for the exact scope value and count', async () => {
    await session.page.evaluate(() => {
      const table = document.createElement('table');
      table.id = 'g8-column-scope';
      const head = table.createTHead();
      const row = head.insertRow();
      for (let index = 0; index < 3; index += 1) {
        const th = document.createElement('th');
        th.textContent = `Column ${index + 1}`;
        th.setAttribute('scope', 'col');
        row.appendChild(th);
      }
      document.body.appendChild(table);
    });
    const expected = {
      kind: 'dom' as const,
      id: 'column-header-scope',
      selector: '#g8-column-scope th',
      expect: { attributePresent: { scope: 'col' }, count: 3 },
    };
    expect((await runDom(expected)).status).toBe('pass');

    await session.page.locator('#g8-column-scope th').nth(2).evaluate((element) => element.setAttribute('scope', 'row'));
    const wrongValue = await runDom(expected);
    expect(wrongValue.status).toBe('fail');
    expect(wrongValue.actual).toMatch(/expected "col"/);

    const wrongCount = await runDom({ ...expected, expect: { ...expected.expect, count: 4 } });
    expect(wrongCount.status).toBe('fail');
    expect(wrongCount.actual).toMatch(/3 found/);
  });

  it('fails when a required element is absent, rather than abstaining', async () => {
    const o = await runDom({
      kind: 'dom',
      id: 'exists',
      selector: '#g8-not-there',
      expect: { count: 1 },
    });
    expect(o.status).toBe('fail');
    expect(o.actual).toMatch(/0 found/);
  });

  /**
   * Regression: `count: 0` could never PASS. The empty-match guard fired first
   * and returned INCONCLUSIVE with the self-contradicting reason "no count was
   * asserted". "No element matches X" is a legitimate assertion — it is how
   * "no generic container anywhere carries aria-label" is expressed.
   */
  it('passes count: 0 when nothing matches, and fails it when something does', async () => {
    expect((await runDom({
      kind: 'dom', id: 'zero', selector: '#g8-definitely-absent', expect: { count: 0 },
    })).status).toBe('pass');

    // An element the fixture itself defines, so this does not depend on any
    // other test having run first.
    const present = await runDom({
      kind: 'dom', id: 'zero', selector: '#skip-good', expect: { count: 0 },
    });
    expect(present.status).toBe('fail');
    expect(present.actual).toMatch(/1 found/);
  });

  it('abstains on an empty match when no count was asserted', async () => {
    // Without a count the gate has no basis to call absence a defect.
    const o = await runDom({
      kind: 'dom',
      id: 'attr',
      selector: '#g8-not-there',
      expect: { attributeAbsent: ['aria-label'] },
    });
    expect(o.status).toBe('inconclusive');
  });

  it('checks an exact attribute value, and null means any value', async () => {
    await session.page.evaluate(() => {
      const d = document.createElement('div');
      d.id = 'g8-attrs';
      d.setAttribute('role', 'main');
      d.setAttribute('tabindex', '-1');
      document.body.appendChild(d);
    });
    expect((await runDom({
      kind: 'dom', id: 'p', selector: '#g8-attrs',
      expect: { attributePresent: { role: 'main', tabindex: null } },
    })).status).toBe('pass');

    const wrong = await runDom({
      kind: 'dom', id: 'p', selector: '#g8-attrs',
      expect: { attributePresent: { role: 'navigation' } },
    });
    expect(wrong.status).toBe('fail');
    expect(wrong.actual).toMatch(/expected "navigation"/);
  });

  /**
   * Measured false-PASS (2026-09-09). `attributePresent: { x: null }` means
   * "present, any value" — but the gate only checked `!== null`, so an empty
   * or whitespace-only attribute counted as present. A screen reader gets no
   * accessible name from `aria-label=""`, so a fix seat could satisfy "add an
   * accessible name" with a blank attribute and collect a green oracle.
   *
   * Fixed semantics: `{ x: null }` now means "present AND non-blank". An
   * explicit empty string in the spec — `{ x: '' }` — still passes on an
   * empty attribute, so the legitimate `alt=""` decorative idiom survives.
   */
  it('rejects a blank value where the spec asked for "present, any value"', async () => {
    await session.page.evaluate(() => {
      const empty = document.createElement('button');
      empty.id = 'g8-blank-label-empty';
      empty.setAttribute('aria-label', '');
      empty.textContent = 'X';
      document.body.appendChild(empty);

      const whitespace = document.createElement('button');
      whitespace.id = 'g8-blank-label-whitespace';
      whitespace.setAttribute('aria-label', '   ');
      whitespace.textContent = 'Y';
      document.body.appendChild(whitespace);

      const named = document.createElement('button');
      named.id = 'g8-blank-label-named';
      named.setAttribute('aria-label', 'Save');
      named.textContent = 'Z';
      document.body.appendChild(named);
    });

    const empty = await runDom({
      kind: 'dom', id: 'blank', selector: '#g8-blank-label-empty',
      expect: { attributePresent: { 'aria-label': null } },
    });
    const whitespace = await runDom({
      kind: 'dom', id: 'blank', selector: '#g8-blank-label-whitespace',
      expect: { attributePresent: { 'aria-label': null } },
    });
    const named = await runDom({
      kind: 'dom', id: 'named', selector: '#g8-blank-label-named',
      expect: { attributePresent: { 'aria-label': null } },
    });

    expect(empty.status).toBe('fail');
    expect(empty.actual).toMatch(/present but blank/);
    expect(whitespace.status).toBe('fail');
    expect(whitespace.actual).toMatch(/present but blank/);
    // A real, non-blank value must still pass — the fix must not turn
    // `{ x: null }` into a stricter-than-intended check.
    expect(named.status).toBe('pass');
  });

  /**
   * `alt=""` is the legitimate decorative-image idiom, and a spec that asks
   * for it explicitly (`attributePresent: { alt: '' }`, not `null`) must keep
   * passing against an empty attribute — only the `null` ("any value") case
   * gains the non-blank requirement.
   */
  it('still passes an explicit empty-string expectation against alt=""', async () => {
    await session.page.evaluate(() => {
      const img = document.createElement('img');
      img.id = 'g8-decorative-alt';
      img.setAttribute('alt', '');
      img.setAttribute('src', 'x.png');
      document.body.appendChild(img);
    });
    const o = await runDom({
      kind: 'dom', id: 'decorative', selector: '#g8-decorative-alt',
      expect: { attributePresent: { alt: '' } },
    });
    expect(o.status).toBe('pass');
  });
});

describe('mustExist (DMSMVR-4196)', () => {
  it('abstains on a missing element by default — absence is not evidence of breakage', async () => {
    const o = await runAx({
      kind: 'ax-node',
      id: 'link',
      selector: '#no-such-skip-link',
      expect: { role: 'link' },
    });
    expect(o.status).toBe('inapplicable');
  });

  it('fails on a missing element when the spec declares absence IS the defect', async () => {
    const o = await runAx({
      kind: 'ax-node',
      id: 'link',
      selector: '#no-such-skip-link',
      expect: { role: 'link' },
      mustExist: true,
    });
    expect(o.status).toBe('fail');
    expect(o.actual).toMatch(/no element matched/);
  });

  it('still evaluates the expectation normally when the element does exist', async () => {
    // mustExist must not short-circuit into a pass just because something matched.
    const o = await runAx({
      kind: 'ax-node',
      id: 'link',
      selector: '#skip-good',
      expect: { role: 'button' }, // it is a link, not a button
      mustExist: true,
    });
    expect(o.status).toBe('fail');
  });
});
