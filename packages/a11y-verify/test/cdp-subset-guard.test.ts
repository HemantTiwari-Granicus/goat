import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { withSpecId, type AssertionSpec, type Assertion } from '@wcag-bot/assertion-spec';
import {
  PlaywrightSubstrate,
  createCdpAxTreeGate,
  verify,
  type PageSession,
} from '../src/index.js';

/**
 * D2 — G2b's subset guard failed open.
 *
 * Round 6 measured this gate resolving **1 of 2** nodes and reporting PASS while
 * claiming "every match satisfies", and added a guard: compare the number of
 * nodes resolved through CDP against the number Playwright's locator sees, and
 * abstain when they disagree. The count was read through `.catch(() => -1)`, and
 * `-1` made the guard's own `domCount > 0` test false — so a *failed* count
 * skipped the comparison entirely and the gate went on to evaluate whatever
 * subset it had. The error handling re-opened the defect the guard was written
 * to close, on web components, which are the first adopter's surface.
 *
 * The rule this pins: **a failed count is unknown — not zero, and not "skip the
 * check". Unknown abstains, with the cause named.**
 *
 * The fixture is the `#scope .thing` shape every real spec uses: `#panel .gauge`
 * matches two elements for Playwright and exactly one for a query re-rooted at
 * the shadow boundary, and the unreachable one holds a different value. So a
 * subset evaluation is a *false-PASS*, not a shortcut.
 */

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, 'fixtures/subset-guard.html')).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

function specFor(assertions: Assertion[]): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: { key: 'D2-1', url: 'https://t.example.com/D2-1', title: 'subset', body: '' },
    criterion: { wcagSc: '4.1.2', level: 'A' },
    substrate: { kind: 'component', harnessUrl: FIXTURE, component: 'Gauge', fixture: 'default' },
    target: { selector: '#panel' },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });
}

/**
 * Make `locator(...).count()` reject, and only that.
 *
 * The count is taken on the same `page` the CDP session is attached to, so the
 * realistic triggers — closing the page, navigating out from under the call —
 * would take the whole gate down as an infrastructure failure and prove nothing
 * about this guard. Rejecting at the exact call site isolates it. The message is
 * one Playwright really produces.
 */
const COUNT_ERROR = 'Execution context was destroyed, most likely because of a navigation';

async function withBrokenCount<T>(fn: () => Promise<T>): Promise<T> {
  const page = session.page as unknown as { locator: (...args: unknown[]) => unknown };
  const original = page.locator;
  page.locator = function patched(this: unknown, ...args: unknown[]): unknown {
    const real = (original as (...a: unknown[]) => object).apply(this, args);
    return new Proxy(real, {
      get(target, prop) {
        if (prop === 'count') return () => Promise.reject(new Error(COUNT_ERROR));
        const value = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  };
  try {
    return await fn();
  } finally {
    page.locator = original;
  }
}

/**
 * Take the piercing query away, leaving the non-piercing `DOM.querySelectorAll`
 * the resolver falls back to.
 *
 * The fallback branch had no test at all, which is how a silent downgrade to a
 * weaker instrument stays invisible: on a page with no shadow DOM it returns the
 * same nodes, so nothing ever looks different.
 */
const PIERCING_ERROR = 'Runtime.evaluate is not available on this target';

async function withoutPiercing<T>(fn: () => Promise<T>): Promise<T> {
  const context = session.page.context() as unknown as {
    newCDPSession: (...args: unknown[]) => Promise<{ send: (m: string, p?: unknown) => unknown }>;
  };
  const original = context.newCDPSession;
  context.newCDPSession = async function patched(this: unknown, ...args: unknown[]) {
    const client = await original.apply(this, args);
    return new Proxy(client, {
      get(target, prop) {
        if (prop === 'send') {
          return (method: string, params?: unknown) =>
            method === 'Runtime.evaluate'
              ? Promise.reject(new Error(PIERCING_ERROR))
              : target.send(method, params);
        }
        const value = Reflect.get(target, prop, target);
        return typeof value === 'function' ? value.bind(target) : value;
      },
    });
  };
  try {
    return await fn();
  } finally {
    context.newCDPSession = original;
  }
}

const reset = async () => {
  await session.page.goto(FIXTURE, { waitUntil: 'load' });
};

const run = async (assertion: Assertion) => {
  await reset();
  // `run: 'unpatched'` deliberately: without a declaration a would-be PASS
  // abstains at step 7 for an unrelated reason, and the pre-fix behaviour this
  // test exists to catch would look like a safe INCONCLUSIVE. Declaring it makes
  // the old build report a real PASS verdict.
  const result = await verify({
    spec: specFor([assertion]),
    gates: [createCdpAxTreeGate(session)],
    run: 'unpatched',
  });
  const outcome = result.target.find((o) => o.assertionId === assertion.id);
  if (!outcome) throw new Error(`no outcome for ${assertion.id}`);
  return { outcome, result };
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

describe('G2b abstains when it cannot establish that it resolved every match', () => {
  /** The satisfied node is the resolvable one; the unreachable one reads "20 percent". */
  const valueOfTheResolvableNode: Assertion = {
    kind: 'ax-node',
    id: 'gaugeValue',
    selector: '#panel .gauge',
    expect: { value: '70 percent' },
  };

  it('the fixture really is a subset: the locator sees 2 where the resolver reaches 1', async () => {
    await reset();
    expect(await session.page.locator('#panel .gauge').count()).toBe(2);
  });

  /**
   * D2 itself. Before the fix this returned `pass`, and the verdict was PASS:
   * one of the two matching gauges was never looked at, and it holds "20
   * percent".
   */
  it('abstains — not passes — when the DOM count could not be taken', async () => {
    const { outcome, result } = await withBrokenCount(() => run(valueOfTheResolvableNode));

    expect(outcome.status).toBe('inconclusive');
    expect(result.verdict).toBe('INCONCLUSIVE');
  });

  /** The abstention has to name the cause, or a triager cannot act on it. */
  it('names the failed count as the cause, not a shadow boundary', async () => {
    const { outcome } = await withBrokenCount(() => run(valueOfTheResolvableNode));

    expect(outcome.reason).toMatch(/could not count the elements matching #panel \.gauge/);
    expect(outcome.reason).toContain(COUNT_ERROR);
    expect(outcome.reason).toMatch(/unknown size/);
  });

  /**
   * A broken count must not be able to manufacture a FAIL either. `-1` was one
   * comparison away from `nodeIds.length !== domCount` being true for every
   * assertion on the page.
   */
  it('does not turn a failed count into a FAIL', async () => {
    const { outcome } = await withBrokenCount(() =>
      run({ ...valueOfTheResolvableNode, expect: { value: '99 percent' } }),
    );
    expect(outcome.status).toBe('inconclusive');
  });

  /**
   * Round 6's guard, which had no test of its own — the reason its silent
   * disablement survived. With the count working, the same spec on the same
   * fixture abstains.
   */
  it('still abstains on a working count when it resolved a subset', async () => {
    const { outcome, result } = await run(valueOfTheResolvableNode);

    expect(outcome.status).toBe('inconclusive');
    expect(outcome.reason).toMatch(/resolved 1 of 2 element\(s\)/);
    expect(result.verdict).toBe('INCONCLUSIVE');
  });

  /**
   * The same fail-open one clause along: `nodeIds.length > 0` skipped the
   * comparison whenever the resolver came back empty, and the branch below
   * reported `no element matched` — a confident claim of absence about a page
   * that does match. The selector here is one Playwright resolves and
   * `document.querySelectorAll` throws on, so the resolver reaches nothing.
   */
  const unreachableByCss: Assertion = {
    kind: 'ax-node',
    id: 'gaugeValue',
    selector: '#panel .gauge:has-text("70")',
    expect: { value: '70 percent' },
  };

  it('does not report absence when it resolved none of the matches', async () => {
    const { outcome } = await run(unreachableByCss);

    expect(outcome.status).toBe('inconclusive');
    expect(outcome.reason).toMatch(/resolved 0 of 1 element\(s\)/);
    expect(outcome.reason).not.toMatch(/no element matched/);
  });

  /**
   * And with `mustExist` the old path was worse than a lost check: a failure to
   * resolve became a FAIL asserting the element is missing, which sends a fixer
   * to add markup that is already there.
   */
  it('does not FAIL a mustExist assertion for an element it merely could not reach', async () => {
    const { outcome, result } = await run({ ...unreachableByCss, mustExist: true });

    expect(outcome.status).toBe('inconclusive');
    expect(result.verdict).toBe('INCONCLUSIVE');
  });

  /**
   * The resolver falls back to the non-piercing CDP query when the piercing one
   * cannot run. That is the D5 shape inside this gate — a weaker instrument
   * substituted silently — and the count comparison is what keeps it safe: the
   * fallback misses the shadow-DOM gauge, disagrees with the locator, and
   * abstains. What it must not do is blame a boundary it never reached.
   */
  it('names the fallback instrument when the piercing query could not run', async () => {
    const { outcome, result } = await withoutPiercing(() => run(valueOfTheResolvableNode));

    expect(outcome.status).toBe('inconclusive');
    expect(result.verdict).toBe('INCONCLUSIVE');
    expect(outcome.reason).toMatch(/resolved 1 of 2 element\(s\)/);
    expect(outcome.reason).toContain(PIERCING_ERROR);
    expect(outcome.reason).toMatch(/fell back to DOM\.querySelectorAll/);
  });

  /**
   * The guard must not swallow the ordinary case: a selector that genuinely
   * matches nothing is still `inapplicable`, and one that resolves cleanly is
   * still decided. Otherwise "abstain when unsure" degenerates into abstaining
   * always, which is the same as not verifying.
   */
  it('still reports a genuinely absent element as absent', async () => {
    const { outcome } = await run({
      kind: 'ax-node',
      id: 'gaugeValue',
      selector: '#nothing-here',
      expect: { value: '1' },
    });
    expect(outcome.status).toBe('inapplicable');
  });

  it('still decides an assertion whose matches it resolves completely', async () => {
    const pass = await run({
      kind: 'ax-node',
      id: 'gaugeValue',
      selector: '#panel > .gauge',
      expect: { value: '70 percent' },
    });
    expect(pass.outcome.status).toBe('pass');
    expect(pass.result.verdict).toBe('PASS');

    const fail = await run({
      kind: 'ax-node',
      id: 'gaugeValue',
      selector: '#panel > .gauge',
      expect: { value: '99 percent' },
    });
    expect(fail.outcome.status).toBe('fail');
  });
});
