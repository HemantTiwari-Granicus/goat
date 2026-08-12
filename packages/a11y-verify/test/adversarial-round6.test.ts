import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { withSpecId, type AssertionSpec, type Assertion } from '@wcag-bot/assertion-spec';
import {
  PlaywrightSubstrate,
  createBehaviorGate,
  createDomGate,
  verify,
  type PageSession,
} from '../src/index.js';

/**
 * Round 6 — defects found by an adversarial pass over round 5's own new code.
 *
 * Every one was live while 208 tests were green and the ticket pipeline
 * reported 7 solved. That is the fifth consecutive round to find false-PASSes
 * in code with passing tests; assume a seventh would too.
 */

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, 'fixtures/adversarial.html')).href;
const SHADOW = pathToFileURL(join(here, 'fixtures/shadow-focus.html')).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

const specFor = (assertions: Assertion[], url = FIXTURE): AssertionSpec =>
  withSpecId({
    specVersion: 1,
    ticket: { key: 'R6', url: 'https://t.example.com/R6', title: 'r6', body: '' },
    criterion: { wcagSc: '2.1.1', level: 'A' },
    substrate: { kind: 'component', harnessUrl: url, component: 'C', fixture: 'default' },
    target: { selector: 'body' },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });

const run = async (a: Assertion, gate: 'behavior' | 'dom', url = FIXTURE) => {
  const reset = async () => {
    await session.page.goto(url, { waitUntil: 'load' });
  };
  await reset();
  const g = gate === 'dom' ? createDomGate(session) : createBehaviorGate(session, { reset });
  const r = await verify({ spec: specFor([a], url), gates: [g] });
  const o = r.target.find((x) => x.assertionId === a.id);
  if (!o) throw new Error(`no outcome for ${a.id}`);
  return o;
};

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open(specFor([]));
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

describe('currentItem: aria-activedescendant is meaningless once focus leaves', () => {
  /**
   * `(owner ?? root).getAttribute('aria-activedescendant')` read the attribute
   * off the composite root precisely when focus was NOT inside it, so a
   * composite that dumps the user onto a sibling button reported an item still
   * inside. Both composite scenarios PASSed the exact DMSMVR-5192 defect, and
   * the `next === null` escape detector was unreachable on any activedescendant
   * widget that leaves its attribute set on the way out.
   */
  it('detects an escape from an activedescendant composite', async () => {
    const o = await run(
      {
        kind: 'behavior',
        id: 'b',
        scenario: 'arrow-key-stays-within-composite',
        params: { composite: '#ad-list' },
      },
      'behavior',
    );
    expect(o.status).toBe('fail');
    expect(o.actual).toMatch(/escaped/);
  });

  it('does not report traversal as sound when focus left the composite', async () => {
    const o = await run(
      {
        kind: 'behavior',
        id: 'b',
        scenario: 'arrow-keys-traverse-composite',
        params: { composite: '#ad-list' },
      },
      'behavior',
    );
    expect(o.status).toBe('fail');
  });
});

describe('focus-visible is decided by pixels, not by a string diff', () => {
  const fv = (within: string): Assertion => ({
    kind: 'behavior',
    id: 'f',
    scenario: 'focus-visible-at-every-stop',
    params: { within },
  });

  /**
   * The widened ancestor/child sample accepted ANY string difference, so
   * `:focus-within { transform: translateZ(0) }` — which paints nothing —
   * reported a visible indicator at every stop on a page with
   * `outline: none !important` everywhere.
   *
   * Note the instrument matters: comparing the two screenshots as PNG *bytes*
   * does not work. PNG is entropy-coded, and layer promotion shifts
   * antialiasing, so this exact case produced 92% differing bytes while
   * painting nothing. The pixels must be decoded and thresholded.
   */
  it('fails a page whose only focus "indicator" is a no-op ancestor transform', async () => {
    const o = await run(fv('#fv-wrap'), 'behavior');
    expect(o.status).toBe('fail');
    expect(o.actual).toMatch(/no perceptible focus change/);
  });

  it('still confirms a ring drawn on a CHILD', async () => {
    expect((await run(fv('#ring-on-child'), 'behavior', SHADOW)).status).toBe('pass');
  });

  it('still confirms a ring drawn on an ANCESTOR via :focus-within', async () => {
    expect((await run(fv('.wrap'), 'behavior', SHADOW)).status).toBe('pass');
  });
});

describe('G8 sees into shadow roots and refuses vacuous expectations', () => {
  /**
   * `document.querySelectorAll` stops at every shadow boundary, and with
   * `count: 0` asserted that turned "I could not look" into a PASS. Note a
   * hand-rolled piercing walk does NOT fix this: re-running the whole selector
   * at each shadow root never matches a selector with a light-DOM ancestor part
   * (`#host .thing`), which is the shape every real spec uses.
   */
  it('finds a defect hidden inside a shadow root instead of passing count: 0', async () => {
    const o = await run(
      {
        kind: 'dom',
        id: 'd',
        selector: '#shadow-host .nutshell > div',
        expect: { count: 0 },
      },
      'dom',
    );
    expect(o.status).toBe('fail');
  });

  it('reports the offending attribute on a shadow-DOM element', async () => {
    const o = await run(
      {
        kind: 'dom',
        id: 'd',
        selector: '#shadow-host .nutshell > div',
        expect: { attributeAbsent: ['aria-label'] },
      },
      'dom',
    );
    expect(o.status).toBe('fail');
    expect(o.actual).toMatch(/record-title/);
  });

  /**
   * The vacuous-expectation hole `evaluateExpectation` closed for `state: {}`,
   * reopened by a gate written afterwards. The schema's `.refine` counts
   * top-level keys, so `attributePresent: {}` satisfies it — one key present,
   * zero properties checkable — and the loops iterate nothing and fall to PASS.
   */
  it('abstains on an expectation with no checkable property', async () => {
    const o = await run(
      { kind: 'dom', id: 'd', selector: '#outside', expect: { attributePresent: {} } },
      'dom',
    );
    expect(o.status).toBe('inconclusive');
    expect(o.reason).toMatch(/no checkable property/);
  });
});

describe('pointer-activation aims at an element it has scrolled into view', () => {
  /**
   * Driving `page.mouse` skips the scroll-into-view that `locator.click()` does
   * for free. Playwright reports an element below the fold as visible, so the
   * mouse landed on empty viewport and the gate blamed the page with a cause
   * that is false: "something consumed the pointer sequence".
   */
  it('reaches a button below the fold rather than blaming the page', async () => {
    const o = await run(
      {
        kind: 'behavior',
        id: 'p',
        scenario: 'pointer-activation-reaches-target',
        params: { item: '#below' },
      },
      'behavior',
    );
    expect(o.status).toBe('pass');
  });
});
