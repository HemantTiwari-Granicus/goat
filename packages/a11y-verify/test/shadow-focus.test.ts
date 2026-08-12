import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { withSpecId, type AssertionSpec, type Assertion } from '@wcag-bot/assertion-spec';
import {
  PlaywrightSubstrate,
  createCdpAxTreeGate,
  createBehaviorGate,
  verify,
  type PageSession,
} from '../src/index.js';

/**
 * Two long-standing open defects, closed 2026-08-12.
 *
 * Both were false-FAILs rather than false-PASSes, which is why they survived
 * five review rounds: the safety column never moved. Both are still expensive —
 * each sends a fixer to change code that is already correct.
 */

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, 'fixtures/shadow-focus.html')).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

function specFor(assertions: Assertion[], selector = 'body'): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: { key: 'SF-1', url: 'https://t.example.com/SF-1', title: 'sf', body: '' },
    criterion: { wcagSc: '4.1.2', level: 'A' },
    substrate: { kind: 'component', harnessUrl: FIXTURE, component: 'C', fixture: 'default' },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });
}

const reset = async () => {
  await session.page.goto(FIXTURE, { waitUntil: 'load' });
};

const run = async (a: Assertion, gate: 'cdp' | 'behavior') => {
  await reset();
  const g = gate === 'cdp' ? createCdpAxTreeGate(session) : createBehaviorGate(session, { reset });
  const r = await verify({ spec: specFor([a]), gates: [g] });
  const o = r.target.find((x) => x.assertionId === a.id);
  if (!o) throw new Error(`no outcome for ${a.id}`);
  return o;
};

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open(specFor([]));
  await reset();
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

describe('G2b pierces shadow roots', () => {
  /**
   * `DOM.querySelectorAll` stops at every shadow boundary while Playwright's
   * locator does not, so this gate used to report "no element matched" for an
   * element that plainly exists. Safe in direction — but a confident lie that
   * sends a fixer hunting for a missing element in the wrong file.
   */
  it('resolves and evaluates an element inside a shadow root', async () => {
    const o = await run(
      { kind: 'ax-node', id: 'v', selector: '#shadow-slider', expect: { value: '70 percent' } },
      'cdp',
    );
    expect(o.status).toBe('pass');
  });

  it('still fails a wrong expectation there — it resolves, it does not wave through', async () => {
    const o = await run(
      { kind: 'ax-node', id: 'v', selector: '#shadow-slider', expect: { value: '99 percent' } },
      'cdp',
    );
    expect(o.status).toBe('fail');
  });

  it('reports a genuinely absent element as absent, not as a shadow-root miss', async () => {
    const o = await run(
      { kind: 'ax-node', id: 'v', selector: '#not-anywhere', expect: { value: '1' } },
      'cdp',
    );
    expect(o.status).toBe('inapplicable');
  });
});

describe('focus visibility sees rings drawn off the focused element', () => {
  const focusVisible = (within: string): Assertion => ({
    kind: 'behavior',
    id: 'fv',
    scenario: 'focus-visible-at-every-stop',
    params: { within },
  });

  it('detects a ring drawn on a CHILD of the focused element', async () => {
    // Sampling only the focused element reported this as no visible focus.
    expect((await run(focusVisible('#ring-on-child'), 'behavior')).status).toBe('pass');
  });

  it('detects a ring drawn on an ANCESTOR via :focus-within', async () => {
    expect((await run(focusVisible('.wrap'), 'behavior')).status).toBe('pass');
  });

  it('still fails an element with no focus indicator anywhere', async () => {
    // The widened sample must not become "something on the page changed".
    const o = await run(focusVisible('#no-ring'), 'behavior');
    expect(o.status).toBe('fail');
    expect(o.actual).toMatch(/no perceptible focus change/);
  });
});

describe('focus-moves-into-region-on-open distinguishes a failed click from a failed component', () => {
  it('abstains when the trigger cannot be clicked, rather than blaming the page', async () => {
    await reset();
    // Cover the trigger so the click cannot land. Previously the click error
    // was swallowed and the outcome became "the region did not become
    // visible" — a component defect reported for a harness problem.
    await session.page.evaluate(() => {
      const o = document.createElement('div');
      o.style.cssText = 'position:fixed;inset:0;z-index:99999;background:#fff';
      document.body.appendChild(o);
    });
    const r = await verify({
      spec: specFor([
        {
          kind: 'behavior',
          id: 'opens',
          scenario: 'focus-moves-into-region-on-open',
          params: { trigger: '#ring-on-child', region: '.wrap' },
        },
      ]),
      // No reset here: the reset would remove the overlay before the run.
      gates: [createBehaviorGate(session, { reset: async () => {} })],
    });
    const o = r.target[0]!;
    expect(o.status).toBe('inconclusive');
    expect(o.reason).toMatch(/could not click/);
    // The gate waits out its own 5s click timeout before abstaining, so this
    // test needs more room than vitest's default.
  }, 20_000);
});
