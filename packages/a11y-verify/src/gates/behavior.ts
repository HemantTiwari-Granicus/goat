import { assertionsOfKind, type AssertionSpec, type BehaviorScenario } from '@wcag-bot/assertion-spec';
import type { Page } from 'playwright';
import type { Gate, GateContext, GateResult, AssertionOutcome } from '../types.js';
import type { PageSession } from '../substrate/playwright.js';

/**
 * G6 — keyboard and focus behaviour.
 *
 * Where keyboard and screen-reader users actually get stuck, and where rule
 * engines are blind: axe sees that a dialog exists, not that Escape fails to
 * close it or that focus never returns to the button that opened it.
 *
 * Two invariants, both learned the hard way:
 *
 *  1. **Abstain rather than guess.** Every "I could not observe this" path must
 *     return `inconclusive`. Earlier versions of this gate reported PASS when the
 *     walk was truncated, when it failed to focus anything, and when a budget ran
 *     out — three different ways of calling "I did not look" a pass.
 *  2. **This gate mutates the page**, so it declares `mutatesPage` and resets
 *     between assertions. Without both, the verdict depends on assertion order
 *     and the gate can create the state a later gate is asked to verify.
 */

interface FocusStop {
  readonly descriptor: string;
  readonly domIndex: number;
  readonly visualIndex: number;
  readonly focusVisible: boolean;
}

interface TabWalk {
  readonly stops: readonly FocusStop[];
  /** The budget ran out before the walk finished — results cover only a prefix. */
  readonly truncated: boolean;
  /** Focus entered a shadow root or iframe, where this gate cannot see. */
  readonly opaqueRegion: 'shadow-root' | 'iframe' | undefined;
}

const MAX_TAB_STOPS = 200;

export interface BehaviorGateOptions {
  /**
   * Restore the page to its post-setup state. Required: without it, assertion N's
   * clicks and key presses change assertion N+1's result, and the verdict becomes
   * a function of the order the spec happened to list its assertions in.
   */
  readonly reset: () => Promise<void>;
}

export function createBehaviorGate(session: PageSession, opts: BehaviorGateOptions): Gate {
  return {
    id: 'G6',
    mutatesPage: true,

    appliesTo(spec: AssertionSpec) {
      return assertionsOfKind(spec, 'behavior').length > 0;
    },

    async run(ctx: GateContext): Promise<GateResult> {
      const started = Date.now();
      const outcomes: AssertionOutcome[] = [];

      for (const assertion of assertionsOfKind(ctx.spec, 'behavior')) {
        await opts.reset();
        const params = (assertion.params ?? {}) as Record<string, unknown>;
        const scope =
          typeof params['within'] === 'string' ? params['within'] : ctx.spec.target.selector;
        outcomes.push(
          await runScenario(session.page, assertion.id, assertion.scenario, scope, params),
        );
      }

      return {
        gate: 'G6',
        status: outcomes.some((o) => o.status === 'fail') ? 'fail' : 'pass',
        assertions: outcomes,
        durationMs: Date.now() - started,
      };
    },
  };
}

async function runScenario(
  page: Page,
  id: string,
  scenario: BehaviorScenario,
  scope: string,
  params: Record<string, unknown>,
): Promise<AssertionOutcome> {
  const need = (key: string): string | undefined =>
    typeof params[key] === 'string' ? (params[key] as string) : undefined;

  switch (scenario) {
    case 'tab-order-matches-dom': {
      const walk = await collectTabStops(page, scope);
      const blocked = walkUnusable(id, walk, scope);
      if (blocked) return blocked;

      // SC 2.4.3 is about order preserving meaning, so compare against BOTH DOM
      // order and visual order. Checking DOM order alone passes the canonical
      // failure — `flex-direction: row-reverse`, where tab order is 1,2,3 and
      // the user sees 3,2,1.
      const domBreaks = walk.stops.filter((s, i) => i > 0 && s.domIndex < walk.stops[i - 1]!.domIndex);
      const visualBreaks = walk.stops.filter(
        (s, i) => i > 0 && s.visualIndex < walk.stops[i - 1]!.visualIndex,
      );
      if (domBreaks.length === 0 && visualBreaks.length === 0) {
        return passed(id, `${walk.stops.length} tab stops follow both DOM and visual order`);
      }
      const which = domBreaks.length > 0 ? 'DOM' : 'visual (CSS reordering)';
      const breaks = domBreaks.length > 0 ? domBreaks : visualBreaks;
      return failed(
        id,
        'tab order preserves DOM and visual order',
        `${breaks.length} stop(s) break ${which} order`,
        breaks.map((s) => s.descriptor),
      );
    }

    case 'focus-visible-at-every-stop': {
      const walk = await collectTabStops(page, scope);
      const blocked = walkUnusable(id, walk, scope);
      if (blocked) return blocked;

      const invisible = walk.stops.filter((s) => !s.focusVisible);
      return invisible.length === 0
        ? passed(id, `${walk.stops.length} tab stops change appearance on focus`)
        : failed(
            id,
            'every tab stop has a visible focus indicator',
            `${invisible.length} of ${walk.stops.length} stop(s) show no perceptible focus change`,
            invisible.map((s) => s.descriptor),
          );
    }

    case 'no-keyboard-trap': {
      const walk = await collectTabStops(page, scope);
      const blocked = walkUnusable(id, walk, scope);
      if (blocked) return blocked;

      const outcome = await tabOutOfScope(page, scope);
      switch (outcome) {
        case 'escaped':
          return passed(id, 'focus can leave the region by keyboard');
        case 'trapped':
          return failed(
            id,
            'focus can leave the region',
            `focus cycled back to an element already visited inside ${scope} without escaping`,
          );
        case 'budget-exhausted':
          return undecided(
            id,
            `focus had not left ${scope} after ${MAX_TAB_STOPS} presses and no cycle was ` +
              `observed — the region may simply be larger than the budget`,
          );
        case 'could-not-enter':
          // Previously returned "can leave" — i.e. a PASS. A region we failed to
          // focus into tells us nothing about whether it traps.
          return undecided(id, `could not place focus inside ${scope}, so a trap cannot be ruled out`);
      }
      break;
    }

    case 'focus-trapped-in-dialog': {
      const dialog = need('dialog') ?? scope;
      if (!(await isVisible(page, dialog))) {
        return undecided(id, `${dialog} is not visible, so containment cannot be observed`);
      }
      const outcome = await tabOutOfScope(page, dialog);
      switch (outcome) {
        case 'escaped':
          return failed(id, `focus stays within ${dialog}`, 'focus left the dialog while it was open');
        case 'trapped':
          // A proven cycle: focus returned to a node already visited without
          // ever leaving. For a modal that is the correct behaviour.
          return passed(id, 'focus cycled within the dialog without escaping');
        case 'budget-exhausted':
          // Not proof of containment. A large modal with no trap handler also
          // exhausts the budget, and calling that a pass is unearned.
          return undecided(
            id,
            `focus had not left ${dialog} after ${MAX_TAB_STOPS} presses, but no cycle was ` +
              `observed, so containment is not established`,
          );
        case 'could-not-enter':
          return undecided(id, `could not place focus inside ${dialog}`);
      }
      break;
    }

    case 'escape-closes': {
      const target = need('target') ?? scope;
      if (!(await isVisible(page, target))) {
        return undecided(id, `${target} is not visible, so Escape has nothing to dismiss`);
      }
      const urlBefore = page.url();
      await page.keyboard.press('Escape');
      await settle(page);

      // "Gone because we navigated" is not "dismissed".
      if (page.url() !== urlBefore) {
        return failed(id, `${target} is dismissed in place`, `Escape navigated to ${page.url()}`);
      }
      return (await isVisible(page, target))
        ? failed(id, `${target} is dismissed by Escape`, 'still visible after Escape')
        : passed(id, 'Escape dismissed the element in place');
    }

    case 'focus-returns-to-invoker': {
      const invoker = need('invoker');
      if (!invoker) return undecided(id, 'scenario requires params.invoker');
      const target = need('target') ?? scope;

      await page.locator(invoker).first().click();
      await settle(page);
      if (!(await isVisible(page, target))) {
        return undecided(id, `${target} did not open, so focus return cannot be observed`);
      }

      // Focus must actually MOVE INTO the target first. Without this, a dialog
      // that opens without moving focus and ignores Escape passes trivially:
      // focus never left the invoker, so it is trivially "back" on it.
      const enteredTarget = await page.evaluate((sel) => {
        const root = document.querySelector(sel);
        const el = document.activeElement;
        return !!root && !!el && root.contains(el);
      }, target);
      if (!enteredTarget) {
        return failed(
          id,
          `focus moves into ${target} when it opens`,
          `focus never entered it (${await describeActiveElement(page)})`,
        );
      }

      await page.keyboard.press('Escape');
      await settle(page);
      if (await isVisible(page, target)) {
        return failed(id, `${target} closes so focus can return`, 'still open after Escape');
      }

      const restored = await page.evaluate((sel) => {
        const el = document.querySelector(sel);
        return el !== null && el === document.activeElement;
      }, invoker);
      return restored
        ? passed(id, 'focus moved into the dialog and returned to the invoker')
        : failed(id, `focus returns to ${invoker} after dismissal`, await describeActiveElement(page));
    }

    case 'expanded-state-flips': {
      const trigger = need('trigger') ?? scope;
      const locator = page.locator(trigger).first();
      const initial = await locator.getAttribute('aria-expanded');
      if (initial === null) {
        return failed(id, `${trigger} exposes aria-expanded`, 'attribute is absent');
      }
      await locator.click();
      await settle(page);
      const next = await locator.getAttribute('aria-expanded');

      // Any-change-is-a-pass accepted `"false" -> "undefined"` (React stringifying
      // an undefined prop). The browser drops the invalid token entirely, so the
      // state disappears from the accessibility tree and nothing is announced.
      const VALID = new Set(['true', 'false']);
      if (next === null || !VALID.has(next)) {
        return failed(
          id,
          'aria-expanded flips between "true" and "false"',
          `became ${JSON.stringify(next)}, which is not a valid token — the browser ` +
            `drops it, so no state is exposed`,
        );
      }
      return next !== initial
        ? passed(id, `aria-expanded flipped ${initial} → ${next}`)
        : failed(id, 'aria-expanded flips on activation', `stayed ${JSON.stringify(next)}`);
    }

    case 'single-tabbable-in-composite': {
      const composite = need('composite') ?? scope;
      const count = await countTabbable(page, composite);
      if (count < 0) return undecided(id, `${composite} matched no element`);
      return count === 1
        ? passed(id, 'composite exposes exactly one tab stop')
        : failed(id, 'exactly one tabbable element in the composite', `${count} found`);
    }

    default: {
      // A scenario added to the IR without an implementation abstains rather
      // than passing by omission.
      const unreachable: never = scenario;
      return undecided(id, `scenario ${String(unreachable)} is not implemented`);
    }
  }
  return undecided(id, 'scenario produced no outcome');
}

/** Reasons a completed walk cannot support a verdict. */
function walkUnusable(id: string, walk: TabWalk, scope: string): AssertionOutcome | undefined {
  if (walk.opaqueRegion) {
    return undecided(
      id,
      `focus entered a ${walk.opaqueRegion}, whose contents this gate cannot inspect — ` +
        `the walk is incomplete`,
    );
  }
  if (walk.truncated) {
    // Reporting "3 stops follow DOM order" after visiting 3 of 8 is a pass on a
    // prefix, indistinguishable from a pass on the whole.
    return undecided(
      id,
      `the tab walk hit its ${MAX_TAB_STOPS}-press budget before completing, so ` +
        `some stops were never examined`,
    );
  }
  if (walk.stops.length === 0) return undecided(id, `no focusable elements inside ${scope}`);
  return undefined;
}

/**
 * Tab through the whole document, recording the stops inside `scope`.
 *
 * Walks the document rather than the scope because tab order is not contiguous:
 * a positive `tabindex` is visited before everything else regardless of where it
 * sits, so requiring contiguity aborts on the very markup this check exists to
 * catch.
 */
async function collectTabStops(page: Page, scope: string): Promise<TabWalk> {
  await page.evaluate(() => (document.activeElement as HTMLElement | null)?.blur());

  const stops: FocusStop[] = [];
  const seen = new Set<string>();
  let truncated = true;
  let opaqueRegion: TabWalk['opaqueRegion'];

  for (let i = 0; i < MAX_TAB_STOPS; i++) {
    await page.keyboard.press('Tab');
    const observed = await page.evaluate((sel) => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return { done: true as const };

      // Focus inside a shadow root reports the HOST as activeElement, so every
      // inner stop collapses onto one node and the walk aborts thinking it
      // cycled. Focus inside an iframe is invisible from here entirely. Both are
      // reported so the caller abstains instead of measuring a fiction.
      if (el.shadowRoot?.activeElement) return { done: false as const, opaque: 'shadow-root' as const };
      if (el.tagName === 'IFRAME') return { done: false as const, opaque: 'iframe' as const };

      // Identity is the element itself, not a rendered descriptor: three plain
      // <button>s all describe as "button". A WeakMap-backed stamp survives DOM
      // mutation, which a positional index does not.
      const KEY = '__a11yWalkId';
      const store = window as unknown as Record<string, number>;
      store[KEY] = (store[KEY] ?? 0) + 1;
      const stamped = el as unknown as Record<string, string | undefined>;
      stamped['__a11yStamp'] ??= `n${store[KEY]}`;
      const identity = stamped['__a11yStamp']!;

      const root = document.querySelector(sel);
      if (!root || !root.contains(el)) return { done: false as const, identity, inScope: false as const };

      const all = Array.from(document.querySelectorAll('*'));
      const rect = el.getBoundingClientRect();
      const label = (el.textContent ?? '').trim().slice(0, 20);
      const descriptor =
        el.tagName.toLowerCase() +
        (el.id ? `#${el.id}` : '') +
        (typeof el.className === 'string' && el.className.trim()
          ? `.${el.className.trim().split(/\s+/).join('.')}`
          : '') +
        (label ? ` "${label}"` : '');

      // Perceptibility, not merely difference. A 1/255 colour shift and a
      // `0px solid transparent` outline are both "changes" and both invisible.
      const sample = (e: HTMLElement) => {
        const cs = getComputedStyle(e);
        const after = getComputedStyle(e, '::after');
        return {
          outline:
            cs.outlineStyle !== 'none' &&
            parseFloat(cs.outlineWidth) > 0 &&
            !/rgba\(.*,\s*0\)/.test(cs.outlineColor)
              ? `${cs.outlineStyle}:${cs.outlineWidth}:${cs.outlineColor}`
              : '',
          offset: cs.outlineOffset,
          shadow: cs.boxShadow === 'none' ? '' : cs.boxShadow,
          border: `${cs.borderWidth}:${cs.borderColor}`,
          bg: cs.backgroundColor,
          transform: cs.transform,
          filter: cs.filter,
          // A ring drawn on a pseudo-element is invisible to a property sample
          // of the element itself.
          afterContent: `${after.content}:${after.backgroundColor}:${after.boxShadow}`,
        };
      };
      const perceptible = (a: ReturnType<typeof sample>, b: ReturnType<typeof sample>) => {
        const channels = (c: string) => (c.match(/[\d.]+/g) ?? []).map(Number);
        for (const k of Object.keys(a) as (keyof typeof a)[]) {
          if (a[k] === b[k]) continue;
          if (k === 'bg' || k === 'border') {
            const [x, y] = [channels(a[k]), channels(b[k])];
            // Ignore sub-perceptual colour deltas.
            if (x.length === y.length && x.every((v, j) => Math.abs(v - (y[j] ?? 0)) <= 2)) continue;
          }
          return true;
        }
        return false;
      };

      const focused = sample(el);
      el.blur();
      const blurred = sample(el);
      el.focus();

      return {
        done: false as const,
        identity,
        inScope: true as const,
        domIndex: all.indexOf(el),
        // Visual reading order: top to bottom, then left to right.
        visualOrderKey: Math.round(rect.top) * 10_000 + Math.round(rect.left),
        descriptor,
        focusVisible: perceptible(focused, blurred),
      };
    }, scope);

    if ('opaque' in observed && observed.opaque) {
      opaqueRegion = observed.opaque;
      truncated = false;
      break;
    }
    if (observed.done) {
      truncated = false;
      break;
    }
    if (seen.has(observed.identity)) {
      truncated = false;
      break;
    }
    seen.add(observed.identity);

    if (observed.inScope) {
      stops.push({
        descriptor: observed.descriptor,
        domIndex: observed.domIndex,
        visualIndex: observed.visualOrderKey,
        focusVisible: observed.focusVisible,
      });
    }
  }

  return { stops, truncated, opaqueRegion };
}

type TrapOutcome = 'escaped' | 'trapped' | 'budget-exhausted' | 'could-not-enter';

/**
 * Try to place focus inside `scope`, then see whether Tab can leave it.
 *
 * Focusability is established by attempting focus and checking it took, not by a
 * selector heuristic. A heuristic both misses real stops (`contenteditable`,
 * `summary`, `audio[controls]`) and admits unfocusable ones — notably
 * `<input type="hidden">`, which is present in most real dialogs, matched the
 * old query, silently failed to focus, and made the whole check report "not
 * trapped".
 */
async function tabOutOfScope(page: Page, scope: string): Promise<TrapOutcome> {
  const entered = await page.evaluate((sel) => {
    const root = document.querySelector(sel);
    if (!root) return false;
    for (const el of Array.from(root.querySelectorAll<HTMLElement>('*'))) {
      el.focus();
      if (document.activeElement === el) return true;
    }
    return false;
  }, scope);

  if (!entered) return 'could-not-enter';

  // Distinguish a proven trap from an unfinished walk. Returning to a node
  // already visited inside the scope is a closed cycle — focus provably cannot
  // get out. Merely running out of budget proves nothing: a 70-field modal with
  // no trap handler at all exhausts any fixed budget and used to report as
  // trapped, which for `focus-trapped-in-dialog` meant a PASS.
  const visited = new Set<string>();
  for (let i = 0; i < MAX_TAB_STOPS; i++) {
    await page.keyboard.press('Tab');
    const state = await page.evaluate((sel) => {
      const el = document.activeElement as HTMLElement | null;
      const root = document.querySelector(sel);
      if (!el || el === document.body) return { inside: false as const };
      if (!root || !root.contains(el)) return { inside: false as const };
      const stamped = el as unknown as Record<string, string | undefined>;
      stamped['__a11yTrapStamp'] ??= `t${Math.random().toString(36).slice(2)}`;
      return { inside: true as const, identity: stamped['__a11yTrapStamp']! };
    }, scope);

    if (!state.inside) {
      // A trap can reassert itself asynchronously — `onblur="setTimeout(() =>
      // this.focus(), 10)"` is a real pattern in the ACT corpus. Sampling focus
      // immediately after Tab catches it briefly outside and reports "escaped",
      // which is a PASS on a genuine trap. Only pay the settle cost here, on the
      // one transition where it can change the answer.
      await page.waitForTimeout(60);
      const stillOut = await page.evaluate((sel) => {
        const el = document.activeElement;
        const root = document.querySelector(sel);
        if (!el || el === document.body) return true;
        return root ? !root.contains(el) : true;
      }, scope);
      if (stillOut) return 'escaped';
      continue;
    }
    if (visited.has(state.identity)) return 'trapped';
    visited.add(state.identity);
  }
  return 'budget-exhausted';
}

/** Count real tab stops by attempting focus, including the root itself. */
async function countTabbable(page: Page, selector: string): Promise<number> {
  return page.evaluate((sel) => {
    const root = document.querySelector<HTMLElement>(sel);
    if (!root) return -1;
    // The root counts: an aria-activedescendant composite puts the single tab
    // stop on the container, and querying only descendants reports zero.
    const candidates = [root, ...Array.from(root.querySelectorAll<HTMLElement>('*'))];
    let n = 0;
    for (const el of candidates) {
      if (el.getAttribute('tabindex') === '-1') continue;
      el.focus();
      if (document.activeElement === el) n++;
    }
    return n;
  }, selector);
}

/** Let handlers, transitions and layout settle before sampling. */
async function settle(page: Page): Promise<void> {
  await page.waitForTimeout(150);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
}

async function isVisible(page: Page, selector: string): Promise<boolean> {
  return page
    .locator(selector)
    .first()
    .isVisible()
    .catch(() => false);
}

async function describeActiveElement(page: Page): Promise<string> {
  return page.evaluate(() => {
    const el = document.activeElement as HTMLElement | null;
    if (!el || el === document.body) return 'focus is on <body>';
    return `focus is on ${el.tagName.toLowerCase()}${el.id ? `#${el.id}` : ''}`;
  });
}

const passed = (assertionId: string, actual: string): AssertionOutcome => ({
  assertionId,
  status: 'pass',
  actual,
});

const failed = (
  assertionId: string,
  expected: string,
  actual: string,
  nodes: string[] = [],
): AssertionOutcome => ({
  assertionId,
  status: 'fail',
  expected,
  actual,
  nodes: nodes.map((selector) => ({ selector })),
});

const undecided = (assertionId: string, reason: string): AssertionOutcome => ({
  assertionId,
  status: 'inconclusive',
  reason,
});
