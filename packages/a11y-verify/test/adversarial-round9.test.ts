import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import {
  withSpecId,
  BehaviorScenarioSchema,
  type AssertionSpec,
  type Assertion,
  type BehaviorScenario,
} from '@wcag-bot/assertion-spec';
import {
  PlaywrightSubstrate,
  createBehaviorGate,
  createDomGate,
  verify,
  type PageSession,
} from '../src/index.js';

/**
 * Round 9 — the params bag.
 *
 * `runScenario` built `need(key) = typeof params[key] === 'string' ? … :
 * undefined` and nearly every scenario did `need('x') ?? scope`, where
 * `scope = params.within ?? spec.target.selector`. **A param name the scenario
 * did not read was therefore dropped in silence and the assertion retargeted to
 * the spec's target selector.** Nothing failed. Nothing abstained.
 *
 * This is CLAUDE.md's `matchExpectation` defect — "an `expect` with no
 * recognised key asserted nothing and returned PASS" — reopened for `params`.
 * That one was fixed for `expect` keys and never swept into `params`.
 *
 * The executed proof is first, the class second. `escape-closes` reads `target`
 * and never read `dialog` — exactly the name Gate 0's
 * `pattern:dialog-focus-management` emitted and the name `eval/phase2/run.mjs`
 * has always passed.
 *
 * Deliberately written against the PRE-FIX public API (`BehaviorScenarioSchema`,
 * `verify`, the gates) and nothing added by the fix, so the file can be run
 * against the old build to show it failing. A regression test that cannot be
 * executed before the change proves only that it compiles after it.
 */

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, 'fixtures/round9.html')).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

const specFor = (assertions: Assertion[], selector = 'body'): AssertionSpec =>
  withSpecId({
    specVersion: 1,
    ticket: { key: 'R9', url: 'https://t.example.com/R9', title: 'r9', body: '' },
    criterion: { wcagSc: '2.1.1', level: 'A' },
    substrate: { kind: 'component', harnessUrl: FIXTURE, component: 'C', fixture: 'default' },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });

const reset = async () => {
  await session.page.goto(FIXTURE, { waitUntil: 'load' });
};

const run = async (a: Assertion, selector = 'body') => {
  await reset();
  const r = await verify({
    spec: specFor([a], selector),
    gates: [createBehaviorGate(session, { reset })],
  });
  const o = r.target.find((x) => x.assertionId === a.id);
  if (!o) throw new Error(`no outcome for ${a.id}; verdict=${r.verdict}`);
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

describe('the executed false-PASS: escape-closes retargeting to the spec target', () => {
  /**
   * The ground truth the gate contradicted. Recorded first, so the assertion
   * below is measured against the page rather than against a belief about it.
   */
  it('confirms Escape closes the drawer and leaves the dialog on screen', async () => {
    await reset();
    await session.page.keyboard.press('Escape');
    await session.page.waitForTimeout(150);
    // Rendered visibility, not computed `display` — a descendant of a
    // `display:none` ancestor still reports its own `display`, which is why the
    // first version of this fixture (dialog nested inside the drawer) proved
    // nothing: both readings agreed. The portal is what separates them.
    expect(await session.page.locator('#outer').isVisible()).toBe(false);
    expect(await session.page.locator('#dlg').isVisible()).toBe(true);
  });

  it('abstains instead of reporting that Escape dismissed a dialog still open', async () => {
    // Verbatim the shape Gate 0 emitted and the eval harness passed: the spec's
    // target is the enclosing section, and the dialog is named through a param
    // this scenario does not read. Before the fix this was `pass` — "Escape
    // dismissed the element in place" — about a dialog the user is still in.
    const o = await run(
      { kind: 'behavior', id: 'esc', scenario: 'escape-closes', params: { dialog: '#dlg' } },
      '#outer',
    );
    expect(o.status).toBe('inconclusive');
    expect(o.reason).toMatch(/'dialog'/);
    expect(o.reason).toMatch(/not read by the 'escape-closes' scenario/);
    // The abstention must name what the scenario DOES read, or it hands a
    // triager a dead end.
    expect(o.reason).toMatch(/within, target/);
  });

  it('still decides the same page correctly when the param the scenario reads is used', async () => {
    // The fix must not work by making everything abstain. Named properly, the
    // dialog is still open after Escape, and that is a FAIL.
    const o = await run(
      { kind: 'behavior', id: 'esc', scenario: 'escape-closes', params: { target: '#dlg' } },
      '#outer',
    );
    expect(o.status).toBe('fail');
    expect(o.actual).toMatch(/still visible after Escape/);
  });

  it('keeps the documented scope fallback when NO param is supplied', async () => {
    // `params: {}` genuinely means "the target", and #outer genuinely does go
    // away on Escape. Removing the fallback would have been a different bug.
    const o = await run({ kind: 'behavior', id: 'esc', scenario: 'escape-closes' }, '#outer');
    expect(o.status).toBe('pass');
  });
});

/**
 * The params each scenario reads, written here independently of the
 * implementation. If the gate and this table disagree, one of them is wrong and
 * the disagreement must be visible rather than absorbed.
 */
const EXPECTED_PARAMS: Readonly<Record<BehaviorScenario, readonly string[]>> = {
  'tab-order-matches-dom': ['within'],
  'focus-visible-at-every-stop': ['within'],
  'no-keyboard-trap': ['within'],
  'focus-trapped-in-dialog': ['within', 'dialog'],
  'escape-closes': ['within', 'target'],
  'focus-returns-to-invoker': ['within', 'invoker', 'target'],
  'expanded-state-flips': ['within', 'trigger', 'region'],
  'single-tabbable-in-composite': ['within', 'composite'],
  'arrow-keys-traverse-composite': ['within', 'composite', 'key'],
  'arrow-key-stays-within-composite': ['within', 'composite', 'key'],
  // The one scenario the file already built correctly: both elements named
  // outright, no scope fallback, and therefore no `within`.
  'focus-moves-into-region-on-open': ['trigger', 'region', 'ready', 'destination'],
  'activation-moves-focus-to-target': ['within', 'link', 'target', 'bypasses'],
  'section-navigation-to-collapsible-section': [
    'navControl', 'section', 'panel', 'destination', 'firstField', 'collapse', 'initialState',
  ],
  'section-navigation-to-static-section': ['navControl', 'section', 'panel', 'destination', 'firstField'],
  'escape-cancels-dialog-preserving-state': ['invoker', 'dialog', 'data', 'navigation'],
  'pointer-activation-reaches-target': ['within', 'item'],
  'failed-submit-focuses-first-error': ['form', 'submit', 'errorTarget', 'orderedFields'],
  // Same shape as focus-moves-into-region-on-open: the group is named outright.
  'focus-exposes-description': ['actions'],
  'escape-navigates-parent': ['invoker', 'childInvoker', 'panel', 'parentMarker', 'childMarker', 'destination', 'parentText', 'childText', 'destinationText'],
};

describe('the class: every scenario refuses a param name it does not read', () => {
  const SCENARIOS = BehaviorScenarioSchema.options as readonly BehaviorScenario[];

  it('covers every scenario in the IR', () => {
    // A scenario added to the IR without an entry would take the old silent
    // path, so the set is pinned rather than trusted.
    expect([...SCENARIOS].sort()).toEqual(Object.keys(EXPECTED_PARAMS).sort());
    expect(SCENARIOS).toHaveLength(19);
  });

  it.each(SCENARIOS)(
    '%s abstains and names both the unread param and the ones it reads',
    async (scenario) => {
      const o = await run(
        { kind: 'behavior', id: 'x', scenario, params: { nonesuch: '#dlg' } },
        '#outer',
      );
      expect(o.status).toBe('inconclusive');
      expect(o.reason).toMatch(/'nonesuch'/);
      for (const p of EXPECTED_PARAMS[scenario]) {
        expect(o.reason, `${scenario} must list ${p}`).toContain(p);
      }
    },
    30_000,
  );

  it('does not accept `within` on the one scenario that never consults the scope', async () => {
    // Declaring `within` there would re-introduce exactly the lie being fixed:
    // a param supplied, accepted, and then ignored.
    const o = await run(
      {
        kind: 'behavior',
        id: 'opens',
        scenario: 'focus-moves-into-region-on-open',
        params: { trigger: '#dlg-ok', region: '#dlg', within: '#outer' },
      },
      '#outer',
    );
    expect(o.status).toBe('inconclusive');
    expect(o.reason).toMatch(/'within'/);
  });
});

describe('a declared param carrying an unusable value is refused, not treated as absent', () => {
  /**
   * The same silent retarget by a different route. `typeof params[key] ===
   * 'string'` was the only test, so a number, a null or a whitespace selector
   * read as "not supplied" and fell through to `?? scope`.
   */
  it('abstains on a non-string composite instead of certifying the spec target', async () => {
    // Before the fix: `composite: 5` read as absent, the scenario fell back to
    // the scope — #good-composite, whose arrows work perfectly — and returned
    // PASS for a widget nobody asked about.
    const o = await run(
      {
        kind: 'behavior',
        id: 'traverse',
        scenario: 'arrow-keys-traverse-composite',
        params: { composite: 5 },
      },
      '#good-composite',
    );
    expect(o.status).toBe('inconclusive');
    expect(o.reason).toMatch(/params\.composite must be a string, got number/);
  });

  it('abstains on a whitespace-only selector', async () => {
    // `z.string().min(1)` accepts `' '` while every consumer treats it as
    // absent — the round-7 validator/consumer disagreement, in the params bag.
    const o = await run(
      {
        kind: 'behavior',
        id: 'traverse',
        scenario: 'arrow-keys-traverse-composite',
        params: { composite: '   ' },
      },
      '#good-composite',
    );
    expect(o.status).toBe('inconclusive');
    expect(o.reason).toMatch(/whitespace-only/);
  });

  it('abstains on a misspelled arrow-key param rather than silently testing ArrowDown', async () => {
    // `need('key') ?? 'ArrowDown'` has the same shape as the selector
    // fallbacks: `keys` is dropped and the gate drives a key nobody asked for.
    // On the horizontal toolbar that means asserting the WRONG AXIS and
    // reporting the result as though it were the requested one.
    const o = await run(
      {
        kind: 'behavior',
        id: 'traverse',
        scenario: 'arrow-keys-traverse-composite',
        params: { composite: '#toolbar', keys: 'ArrowRight' },
      },
      '#toolbar',
    );
    expect(o.status).toBe('inconclusive');
    expect(o.reason).toMatch(/'keys'/);
  });

  it('abstains on a key it cannot reverse rather than pressing it blind', async () => {
    const o = await run(
      {
        kind: 'behavior',
        id: 'traverse',
        scenario: 'arrow-keys-traverse-composite',
        params: { composite: '#toolbar', key: 'Home' },
      },
      '#toolbar',
    );
    expect(o.status).toBe('inconclusive');
    expect(o.reason).toMatch(/ArrowDown, ArrowUp, ArrowRight, ArrowLeft/);
  });
});

describe('the reverse key follows the axis actually being driven', () => {
  /**
   * `back = key === 'ArrowDown' ? 'ArrowUp' : 'ArrowDown'` walked a horizontal
   * toolbar back along the vertical axis. The widget ignores ArrowDown, so
   * focus stayed put and the round-trip check reported "traversal is not
   * reversible" — a confident FAIL on correct markup, which in a loop sends the
   * fixer to rewrite working code.
   */
  it('passes a correct ArrowRight/ArrowLeft toolbar', async () => {
    const o = await run(
      {
        kind: 'behavior',
        id: 'traverse',
        scenario: 'arrow-keys-traverse-composite',
        params: { composite: '#toolbar', key: 'ArrowRight' },
      },
      '#toolbar',
    );
    expect(o.status).toBe('pass');
    expect(o.actual).toMatch(/ArrowLeft returned to/);
  });

  it('still fails the toolbar on an axis it does not implement', async () => {
    // The pair is the point: the reverse key must be right, and the forward key
    // must still be able to fail.
    const o = await run(
      {
        kind: 'behavior',
        id: 'traverse',
        scenario: 'arrow-keys-traverse-composite',
        params: { composite: '#toolbar', key: 'ArrowDown' },
      },
      '#toolbar',
    );
    expect(o.status).toBe('fail');
  });
});

describe('G8: a misspelled dom expectation key is rejected, not stripped', () => {
  /**
   * Swept from the same class. `AxExpectationSchema` is `.strict()` because a
   * non-strict `z.object` STRIPS unknown keys — `{ role, checked }` validated
   * as `{ role }` and the second assertion vanished. The `dom` expectation,
   * written afterwards, did not inherit it.
   */
  it('refuses an expectation whose second key was misspelled', async () => {
    await reset();
    await expect(
      verify({
        spec: specFor(
          [
            {
              kind: 'dom',
              id: 'd',
              selector: '#dlg',
              // A plausible typo travelling with a good key — how the
              // misspelling occurs in practice, and the case a `.refine` over
              // key COUNT cannot see.
              expect: { attributeAbsent: ['aria-label'], attributePresnt: { role: 'dialog' } },
            } as unknown as Assertion,
          ],
          '#outer',
        ),
        gates: [createDomGate(session)],
      }),
    ).rejects.toThrow(/attributePresnt/);
  });

  it('still accepts the spelling the gate reads', async () => {
    await reset();
    const r = await verify({
      spec: specFor(
        [
          {
            kind: 'dom',
            id: 'd',
            selector: '#dlg',
            expect: { attributePresent: { role: 'dialog' } },
          },
        ],
        '#outer',
      ),
      gates: [createDomGate(session)],
    });
    expect(r.target[0]?.status).toBe('pass');
  });
});
