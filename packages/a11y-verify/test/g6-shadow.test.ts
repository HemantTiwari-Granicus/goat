import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { withSpecId, type AssertionSpec, type Assertion } from '@wcag-bot/assertion-spec';
import { PlaywrightSubstrate, createBehaviorGate, verify, type PageSession } from '../src/index.js';

/**
 * G6 inside web components, and the iframe that used to poison the page.
 *
 * The tab walk resolved focus with `document.activeElement`, which retargets to
 * the shadow host — so every stop inside a shadow root collapsed onto one node
 * and the walk aborted, reporting `opaque: 'shadow-root'`. That was right while
 * nothing here could see inside, and needlessly blind once rounds 6 and 8
 * taught the other helpers to pierce: the first adopter's surface is a
 * component library, so abstaining on web components abstained on the target.
 */

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, 'fixtures/g6-shadow.html')).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

const specFor = (assertions: Assertion[], selector: string): AssertionSpec =>
  withSpecId({
    specVersion: 1,
    ticket: { key: 'G6S', url: 'https://t.example.com/G6S', title: 'g6s', body: '' },
    criterion: { wcagSc: '2.4.7', level: 'AA' },
    substrate: { kind: 'component', harnessUrl: FIXTURE, component: 'C', fixture: 'default' },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });

const reset = async () => {
  await session.page.goto(FIXTURE, { waitUntil: 'load' });
};

const run = async (scenario: string, selector: string) => {
  await reset();
  const a = { kind: 'behavior', id: 'x', scenario, params: { within: selector } } as Assertion;
  const r = await verify({
    spec: specFor([a], selector),
    gates: [createBehaviorGate(session, { reset })],
  });
  const o = r.target.find((x) => x.assertionId === 'x');
  if (!o) throw new Error('no outcome');
  return o;
};

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open(specFor([], 'body'));
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

describe('the tab walk sees inside a shadow root', () => {
  it('walks a composite whose tab stops live in a shadow root', async () => {
    const o = await run('tab-order-matches-dom', '#good');
    expect(o.status).toBe('pass');
    expect(o.actual).toMatch(/3 tab stops/);
  });

  it('confirms focus indicators on shadow-DOM stops', async () => {
    expect((await run('focus-visible-at-every-stop', '#good')).status).toBe('pass');
  });

  it('still detects a shadow-DOM stop with no focus indicator', async () => {
    // Seeing inside must not become passing everything inside.
    const o = await run('focus-visible-at-every-stop', '#bad');
    expect(o.status).toBe('fail');
    expect(o.actual).toMatch(/1 of 3/);
  });
});

describe('an iframe only blocks what it actually obscures', () => {
  /**
   * The walk is document-wide, so focus enters EVERY iframe on the page.
   * Abstaining unconditionally meant one unrelated iframe — an embedded map, a
   * payment widget — made every behaviour assertion on the page INCONCLUSIVE,
   * however far it sat from the thing under test. Both assertions above pass
   * with an iframe present elsewhere in this fixture, which is the regression
   * guard.
   */
  it('abstains when the iframe is inside the region under test', async () => {
    const o = await run('tab-order-matches-dom', '#framed');
    expect(o.status).toBe('inconclusive');
    expect(o.reason).toMatch(/iframe/);
  });
});
