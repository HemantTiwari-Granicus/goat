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

      // `focusVisible` is already pixel-confirmed by the walk — a computed-style
      // change alone is not a focus indicator (`transform: translateZ(0)` under
      // `:focus-within` changes a string and paints nothing).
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

    case 'arrow-keys-traverse-composite': {
      const composite = need('composite') ?? scope;
      const key = need('key') ?? 'ArrowDown';
      const back = key === 'ArrowDown' ? 'ArrowUp' : 'ArrowDown';

      const items = await countItems(page, composite);
      if (items < 0) return undecided(id, `${composite} matched no element`);
      // One item cannot demonstrate traversal, and zero cannot demonstrate
      // anything. Reporting "focus did not move" as a FAIL here would blame the
      // component for a substrate that never populated.
      if (items < 2) {
        return undecided(
          id,
          `${composite} contains ${items} focusable item(s); traversal needs at least 2 — ` +
            `the substrate probably did not populate`,
        );
      }

      const entered = await enterComposite(page, composite);
      if (!entered) return undecided(id, `could not place focus inside ${composite}`);

      const before = await currentItem(page, composite);
      if (before === null) return undecided(id, `focus left ${composite} before the key was pressed`);

      await page.keyboard.press(key);
      await settle(page);
      const after = await currentItem(page, composite);

      if (after === null) {
        // Moved, but out of the composite: traversal and containment are
        // different properties and this is a failure of neither-in-isolation.
        return failed(
          id,
          `${key} moves focus to another item inside ${composite}`,
          `focus left the composite entirely (${await describeActiveElement(page)})`,
          [composite],
        );
      }
      if (after === before) {
        return failed(id, `${key} moves focus within ${composite}`, `focus stayed on ${before}`, [
          composite,
        ]);
      }

      // A one-way check passes on a composite that moves forward and then
      // strands the user, which is a keyboard trap wearing traversal's clothes.
      await page.keyboard.press(back);
      await settle(page);
      const returned = await currentItem(page, composite);
      if (returned === null) {
        return failed(
          id,
          `${back} moves focus back within ${composite}`,
          `focus left the composite on the reverse key`,
          [composite],
        );
      }
      if (returned !== before) {
        return failed(
          id,
          `${back} returns focus to ${before}`,
          `landed on ${returned} instead — traversal is not reversible`,
          [composite],
        );
      }
      return passed(id, `${key} moved ${before} → ${after}, ${back} returned to ${before}`);
    }

    case 'arrow-key-stays-within-composite': {
      const composite = need('composite') ?? scope;
      const key = need('key') ?? 'ArrowDown';

      const items = await countItems(page, composite);
      if (items < 0) return undecided(id, `${composite} matched no element`);
      if (items < 1) return undecided(id, `${composite} contains no focusable items`);

      const entered = await enterComposite(page, composite);
      if (!entered) return undecided(id, `could not place focus inside ${composite}`);

      // Walk to the boundary. Testing the boundary property anywhere else
      // measures nothing: interior items are supposed to move.
      let current = await currentItem(page, composite);
      if (current === null) return undecided(id, `focus left ${composite} before the walk began`);
      const seen = new Set<string>([current]);
      let moved = false;
      for (let i = 0; i < items + 2; i++) {
        await page.keyboard.press(key);
        await settle(page);
        const next = await currentItem(page, composite);
        if (next === null) {
          return failed(
            id,
            `${key} keeps focus inside ${composite}`,
            `focus escaped to ${await describeActiveElement(page)} after ${i + 1} press(es)`,
            [composite],
          );
        }
        if (next === current || seen.has(next)) {
          // A composite that ignores the key entirely also "keeps focus
          // inside" — vacuously. Reporting that as a held boundary was a
          // measured false-PASS: a nav with no arrow handling at all passed
          // this scenario, so deleting the keyboard support would have looked
          // like a fix. A boundary can only be observed after focus has
          // actually reached one.
          if (!moved) {
            return undecided(
              id,
              `${key} never moved focus inside ${composite}, so no boundary was reached — ` +
                `a composite that ignores the key is indistinguishable from one whose ` +
                `boundary holds. Use arrow-keys-traverse-composite to decide whether the ` +
                `key does anything at all.`,
            );
          }
          // Either the boundary held (no further move) or it wrapped to a
          // visited item. Both keep the user inside, which is the property.
          return passed(
            id,
            next === current
              ? `focus held at the boundary (${current}) after ${i + 1} press(es)`
              : `focus wrapped to ${next}, staying inside the composite`,
          );
        }
        moved = true;
        seen.add(next);
        current = next;
      }
      // Never reached a boundary within budget: the walk is a prefix, and a
      // prefix cannot establish what happens at the end.
      return undecided(
        id,
        `pressed ${key} ${items + 2} times without reaching a boundary in ${composite}`,
      );
    }

    case 'focus-moves-into-region-on-open': {
      const trigger = need('trigger');
      const region = need('region');
      if (!trigger || !region) {
        return undecided(id, `scenario requires both 'trigger' and 'region' params`);
      }

      if (await isInside(page, region)) {
        // Focus already inside before opening makes the post-condition vacuous:
        // it would hold no matter what the trigger did.
        return undecided(id, `focus was already inside ${region} before the trigger was activated`);
      }

      const t = page.locator(trigger).first();
      if ((await t.count()) === 0) return undecided(id, `${trigger} matched no element`);

      // A swallowed click failure became "the region did not become visible",
      // which blames the component for a harness problem — an obscured or
      // detached trigger is something this gate could not do, not something
      // the page got wrong.
      try {
        await t.click({ timeout: 5_000 });
      } catch (err) {
        return undecided(
          id,
          `could not click ${trigger} (${err instanceof Error ? err.message.split('\n')[0] : String(err)}), ` +
            `so what happens when it opens was never observed`,
        );
      }
      await settle(page);

      if (!(await isVisible(page, region))) {
        return failed(
          id,
          `activating ${trigger} opens ${region} and moves focus into it`,
          `${region} did not become visible`,
          [trigger, region],
        );
      }
      return (await isInside(page, region))
        ? passed(id, `focus moved into ${region} (${await describeActiveElement(page)})`)
        : failed(
            id,
            `focus moves into ${region} when it opens`,
            `${region} opened but ${await describeActiveElement(page)}`,
            [region],
          );
    }

    case 'activation-moves-focus-to-target': {
      const link = need('link') ?? scope;
      const explicit = need('target');

      const l = page.locator(link).first();
      if ((await l.count()) === 0) return undecided(id, `${link} matched no element`);

      // Resolve the target from href="#id" unless the spec names one. Deriving
      // it is what makes this check catch DMSMVR-4196: the flawed fix pointed
      // the link at a wrapper that was not the main content region.
      const target = explicit ?? (await hrefTarget(page, link));
      if (!target) return undecided(id, `could not resolve the target of ${link}`);
      if ((await page.locator(target).count()) === 0) {
        return failed(
          id,
          `${link} points at an element that exists`,
          `no element matches ${target}`,
          [link],
        );
      }
      if (await isInside(page, target)) {
        return undecided(id, `focus was already inside ${target} before activation`);
      }

      await l.focus().catch(() => undefined);
      if (!(await isFocused(page, link))) {
        return undecided(id, `${link} could not be focused, so activation cannot be observed`);
      }
      await page.keyboard.press('Enter');
      await settle(page);

      if (!(await isInside(page, target))) {
        return failed(
          id,
          `activating ${link} moves focus to ${target}`,
          `${await describeActiveElement(page)} — the link changed the URL without moving focus`,
          [link, target],
        );
      }

      // Landing on the target is necessary and not sufficient. DMSMVR-4196
      // shipped a fix where `id="main-content" tabindex="-1"` sat on a wrapper
      // that still contained the navigation: focus moved, the structural check
      // passed, and the next Tab went straight back into the nav the link
      // exists to bypass. SC 2.4.1 is about *bypassing* the repeated block, so
      // when the spec names it, the next tab stop is the property that decides.
      const bypassed = need('bypasses');
      if (!bypassed) {
        return passed(
          id,
          `focus moved to ${target} (${await describeActiveElement(page)}); ` +
            `no 'bypasses' param, so the block being skipped was not checked`,
        );
      }
      if ((await page.locator(bypassed).count()) === 0) {
        return undecided(id, `${bypassed} matched no element, so nothing was verified as bypassed`);
      }

      await page.keyboard.press('Tab');
      await settle(page);
      if (await isInside(page, bypassed)) {
        return failed(
          id,
          `after activating ${link}, the next tab stop is past ${bypassed}`,
          `focus returned into ${bypassed} (${await describeActiveElement(page)}) — ` +
            `the target is positioned before the block it is supposed to skip`,
          [link, target, bypassed],
        );
      }
      return passed(
        id,
        `focus moved to ${target} and the next tab stop was outside ${bypassed}`,
      );
    }

    case 'pointer-activation-reaches-target': {
      const item = need('item') ?? scope;
      const el = page.locator(item).first();
      if ((await el.count()) === 0) return undecided(id, `${item} matched no element`);
      if (!(await el.isVisible().catch(() => false))) {
        return undecided(id, `${item} is not visible, so a pointer cannot reach it`);
      }

      // DMSMVR-5071's shape: a blur/mousedown handler tears the overlay down
      // between mousedown and mouseup, so mouseup lands on nothing and the
      // click never reaches the item. Observed by driving the sequence in
      // stages rather than using a synthetic click(), which would dispatch to
      // the element regardless of what the page did in between.
      // Driving `page.mouse` skips the actionability work `locator.click()`
      // does for free, including scroll-into-view. Playwright reports an
      // element below the fold as visible, so the mouse landed on empty
      // viewport and the gate blamed the page: "no click event fired —
      // something consumed the pointer sequence", naming a cause that is false.
      await el.scrollIntoViewIfNeeded().catch(() => undefined);
      await settle(page);

      const box = await el.boundingBox();
      if (!box) return undecided(id, `${item} has no layout box`);
      const x = box.x + box.width / 2;
      const y = box.y + box.height / 2;
      const vp = page.viewportSize();
      if (vp && (x < 0 || y < 0 || x > vp.width || y > vp.height)) {
        return undecided(
          id,
          `${item} could not be brought into the viewport (centre at ${Math.round(x)},${Math.round(y)} ` +
            `for a ${vp.width}x${vp.height} viewport), so a pointer could not be aimed at it`,
        );
      }

      const attached = await page.evaluate(
        new Function('sel', `${PIERCE_HELPERS}
          window['__wcagClicked'] = false;
          const target = __deepQuery(sel)[0];
          if (!target) return false;
          target.addEventListener('click', () => { window['__wcagClicked'] = true; }, { once: true });
          return true;
        `) as (sel: string) => boolean,
        item,
      );
      if (!attached) {
        // Previously the listener silently failed to attach on a shadow-DOM
        // item and `__wcagClicked` could only ever be false — the assertion
        // was unpassable, reported as the page consuming the pointer.
        return undecided(id, `could not attach a click probe to ${item}`);
      }

      await page.mouse.move(x, y);
      await page.mouse.down();
      await settle(page);
      await page.mouse.up();
      await settle(page);

      const clicked = await page.evaluate(
        () => (window as unknown as Record<string, unknown>)['__wcagClicked'] === true,
      );
      if (clicked) return passed(id, `pointer activation reached ${item}`);

      const stillThere = await el.count().then((n) => n > 0).catch(() => false);
      return failed(
        id,
        `a mouse click on ${item} reaches it`,
        stillThere
          ? `no click event fired on ${item} — something consumed the pointer sequence`
          : `${item} was removed from the page between mousedown and mouseup`,
        [item],
      );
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

      // A focus ring is not always painted on the focused element. It is very
      // commonly drawn on a CHILD (an inner span in a button), or on an
      // ANCESTOR via `:focus-within`. Sampling only `el` reported both as "no
      // visible focus" — a false-FAIL that would send a fixer to add an
      // outline that is already there.
      //
      // Bounded deliberately: parent chain two levels up, and direct children
      // only. Walking the whole subtree makes every stop O(n) and the ring is
      // never further away than this in practice.
      //
      // This sample decides only that *something changed*, which is necessary
      // and not sufficient — `:focus-within { transform: translateZ(0) }`
      // changes a string and paints nothing. The verdict is confirmed against
      // pixels below; this pass exists to locate candidates cheaply and to
      // keep the `false` answer fast.
      const related = (node: HTMLElement): HTMLElement[] => {
        const out: HTMLElement[] = [node];
        let p = node.parentElement;
        for (let i = 0; i < 2 && p; i++, p = p.parentElement) out.push(p);
        out.push(...(Array.from(node.children).filter((c) => c instanceof HTMLElement) as HTMLElement[]));
        return out;
      };
      const nodes = related(el);
      const sampleAll = () => nodes.map((n) => sample(n));
      const anyPerceptible = (
        a: ReturnType<typeof sampleAll>,
        b: ReturnType<typeof sampleAll>,
      ) => a.some((s, i) => perceptible(s, b[i] ?? s));

      const focused = sampleAll();
      el.blur();
      const blurred = sampleAll();
      el.focus();

      return {
        done: false as const,
        identity,
        inScope: true as const,
        domIndex: all.indexOf(el),
        // Visual reading order: top to bottom, then left to right.
        visualOrderKey: Math.round(rect.top) * 10_000 + Math.round(rect.left),
        rect: { x: rect.left, y: rect.top, width: rect.width, height: rect.height },
        descriptor,
        focusVisible: anyPerceptible(focused, blurred),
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
      // A computed-style change is necessary and not sufficient: an ancestor
      // `:focus-within { transform: translateZ(0) }` changes a string and
      // paints nothing, which made every stop under it claim a focus ring
      // while the control's own style was byte-identical focused vs blurred.
      // Confirm with pixels while focus is still here; only claimed-visible
      // stops need it, since an identical style cannot become visible.
      const painted = observed.focusVisible
        ? await paintsOnFocusNow(page, observed.rect)
        : undefined;

      stops.push({
        descriptor: observed.descriptor,
        domIndex: observed.domIndex,
        visualIndex: observed.visualOrderKey,
        focusVisible: painted === undefined ? observed.focusVisible : painted,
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

/**
 * The composite's currently-active item, as a stable descriptor, or `null` if
 * the active item is not inside the composite.
 *
 * Handles both composite idioms. Roving tabindex moves `document.activeElement`;
 * an `aria-activedescendant` composite keeps DOM focus on the container and
 * moves an attribute instead. Sampling only `activeElement` reports "focus never
 * moved" on every correctly-built activedescendant widget — a false-FAIL that
 * would send a fixer to rewrite working code.
 */
async function currentItem(page: Page, composite: string): Promise<string | null> {
  return page.evaluate((sel) => {
    const root = document.querySelector<HTMLElement>(sel);
    if (!root) return null;
    const active = document.activeElement as HTMLElement | null;
    if (!active) return null;

    // Focus must be inside the composite before `aria-activedescendant` means
    // anything. Falling back to reading the attribute off `root` reported a
    // current item while focus sat on a sibling button, on `<body>`, or
    // nowhere — so the `next === null` escape detector in both composite
    // scenarios was unreachable on any activedescendant widget that leaves its
    // attribute set on the way out. That is exactly the DMSMVR-5192 defect
    // passing as a held boundary.
    const owner = root.contains(active) ? active : null;
    if (!owner) return null;
    const adId = owner.getAttribute('aria-activedescendant') ?? root.getAttribute('aria-activedescendant');
    if (adId) {
      const node = root.querySelector(`#${CSS.escape(adId)}`);
      // An activedescendant pointing at nothing is not an active item. Treating
      // the raw id as the descriptor would make a broken widget look like it
      // was traversing correctly.
      if (node) return `#${adId}`;
      return null;
    }
    if (!owner || owner === document.body) return null;

    const idx = Array.from(root.querySelectorAll<HTMLElement>('*')).indexOf(owner);
    return `${owner.tagName.toLowerCase()}${owner.id ? `#${owner.id}` : ''}@${idx}`;
  }, composite);
}

/** Focusable descendants, used to decide whether traversal is demonstrable. */
async function countItems(page: Page, composite: string): Promise<number> {
  return page.evaluate((sel) => {
    const root = document.querySelector<HTMLElement>(sel);
    if (!root) return -1;
    const FOCUSABLE =
      'a[href], button:not([disabled]), input:not([disabled]), select, textarea, [tabindex], [role="option"], [role="menuitem"], [role="tab"], [role="treeitem"]';
    return root.querySelectorAll(FOCUSABLE).length;
  }, composite);
}

/** Put focus on the composite's first item, by attempting it — never by selector heuristic. */
async function enterComposite(page: Page, composite: string): Promise<boolean> {
  return page.evaluate((sel) => {
    const root = document.querySelector<HTMLElement>(sel);
    if (!root) return false;
    const candidates = [root, ...Array.from(root.querySelectorAll<HTMLElement>('*'))];
    for (const el of candidates) {
      el.focus();
      if (document.activeElement === el) return true;
    }
    return false;
  }, composite);
}

/** Is the active element inside `selector` (or is it that element)? */
async function isInside(page: Page, selector: string): Promise<boolean> {
  return page
    .evaluate(
      new Function('sel', `${PIERCE_HELPERS}
        const roots = __deepQuery(sel);
        const active = __deepActive();
        if (!roots.length || !active || active === document.body) return false;
        return roots.some((r) => r === active || r.contains(active) ||
          (r.shadowRoot && r.shadowRoot.contains(active)));
      `) as (sel: string) => boolean,
      selector,
    )
    .catch(() => false);
}

async function isFocused(page: Page, selector: string): Promise<boolean> {
  return page
    .evaluate(
      new Function('sel', `${PIERCE_HELPERS}
        const els = __deepQuery(sel);
        const active = __deepActive();
        return els.some((el) => el === active);
      `) as (sel: string) => boolean,
      selector,
    )
    .catch(() => false);
}

/** Resolve an in-page link's target selector from its href fragment. */
async function hrefTarget(page: Page, link: string): Promise<string | undefined> {
  const id = await page
    .evaluate((sel) => {
      const el = document.querySelector<HTMLAnchorElement>(sel);
      const href = el?.getAttribute('href') ?? '';
      return href.startsWith('#') && href.length > 1 ? href.slice(1) : null;
    }, link)
    .catch(() => null);
  return id ? `#${id}` : undefined;
}

/**
 * Page-context helpers that cross shadow boundaries.
 *
 * `document.querySelector` and `document.activeElement` both stop at a shadow
 * boundary — the first returns null, the second retargets to the HOST. Every
 * G6 helper used them while the locators alongside did pierce, so a *correct*
 * web component was reported broken with a specific, wrong cause.
 */
const PIERCE_HELPERS = `
  const __deepQuery = (sel) => {
    const seen = new Set();
    const visit = (r) => {
      try { for (const el of r.querySelectorAll(sel)) seen.add(el); } catch { return; }
      for (const el of r.querySelectorAll('*')) if (el.shadowRoot) visit(el.shadowRoot);
    };
    visit(document);
    return Array.from(seen);
  };
  const __deepActive = () => {
    let a = document.activeElement;
    while (a && a.shadowRoot && a.shadowRoot.activeElement) a = a.shadowRoot.activeElement;
    return a;
  };
`;

/**
 * Does focusing this element change what is actually PAINTED in its box?
 *
 * Called from inside the tab walk, while focus is on the element: a stop's
 * `descriptor` is a display string (`a#e1 "one"`), not a selector, so there is
 * no way to re-find it afterwards. An earlier version tried, silently matched
 * nothing, and left the style prefilter's answer unchallenged.
 *
 * **Compares decoded pixels, not PNG bytes.** `buffer.equals()` on two
 * screenshots is not a pixel comparison — PNG is entropy-coded, so a single
 * changed pixel scrambles the whole stream. Measured: an ancestor
 * `transform: translateZ(0)` (which paints nothing, but promotes a compositing
 * layer and shifts text antialiasing) produced 92% differing bytes. Decoding
 * happens in the page, via the browser's own image decoder and a canvas, so
 * this needs no image dependency.
 *
 * The clip is padded — an outline is painted OUTSIDE the border box, and a
 * tight clip misses the single most common indicator there is.
 *
 * Returns `undefined` when the comparison could not be made, so the caller
 * keeps the prefilter's answer rather than this inventing one.
 */
async function paintsOnFocusNow(
  page: Page,
  rect: { x: number; y: number; width: number; height: number },
): Promise<boolean | undefined> {
  try {
    if (rect.width === 0 || rect.height === 0) return undefined;
    const vp = page.viewportSize();
    const PAD = 6;
    const x = Math.max(0, rect.x - PAD);
    const y = Math.max(0, rect.y - PAD);
    const width = Math.min(rect.width + PAD * 2, (vp?.width ?? 1280) - x);
    const height = Math.min(rect.height + PAD * 2, (vp?.height ?? 720) - y);
    if (width <= 0 || height <= 0) return undefined;
    const clip = { x, y, width, height };

    const focused = await page.screenshot({ clip });
    // Blur without losing the walk's position: the next Tab depends on where
    // focus is, so it is restored immediately.
    const blurred_ok = await page.evaluate(() => {
      const el = document.activeElement as HTMLElement | null;
      if (!el || el === document.body) return false;
      (window as unknown as Record<string, unknown>)['__wcagRefocus'] = el;
      el.blur();
      return true;
    });
    if (!blurred_ok) return undefined;
    const blurred = await page.screenshot({ clip });
    await page.evaluate(() => {
      const w = window as unknown as Record<string, unknown>;
      (w['__wcagRefocus'] as HTMLElement | undefined)?.focus();
      delete w['__wcagRefocus'];
    });

    const decided = await page.evaluate(
      async ([a, b]) => {
        const decode = async (b64: string) => {
          const bin = atob(b64);
          const bytes = new Uint8Array(bin.length);
          for (let i = 0; i < bin.length; i++) bytes[i] = bin.charCodeAt(i);
          const bmp = await createImageBitmap(new Blob([bytes], { type: 'image/png' }));
          const canvas = new OffscreenCanvas(bmp.width, bmp.height);
          const ctx = canvas.getContext('2d');
          if (!ctx) return null;
          ctx.drawImage(bmp, 0, 0);
          return ctx.getImageData(0, 0, bmp.width, bmp.height);
        };
        const [ia, ib] = await Promise.all([decode(a as string), decode(b as string)]);
        if (!ia || !ib || ia.width !== ib.width || ia.height !== ib.height) return null;

        // A per-channel delta this small is antialiasing, not an indicator.
        const CHANNEL = 12;
        let changed = 0;
        for (let i = 0; i < ia.data.length; i += 4) {
          if (
            Math.abs(ia.data[i]! - ib.data[i]!) > CHANNEL ||
            Math.abs(ia.data[i + 1]! - ib.data[i + 1]!) > CHANNEL ||
            Math.abs(ia.data[i + 2]! - ib.data[i + 2]!) > CHANNEL
          ) {
            changed++;
          }
        }
        const total = ia.data.length / 4;
        // A real indicator is not subtle: a 3px outline around a control covers
        // roughly a fifth of its padded box. 0.4% sits far below anything that
        // paints and far above compositing noise.
        return changed / total > 0.004;
      },
      [focused.toString('base64'), blurred.toString('base64')],
    );
    // `null` means the decode itself failed — abstain rather than guess.
    return decided === null ? undefined : decided;
  } catch {
    return undefined;
  }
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
  return page.evaluate(
    new Function(`${PIERCE_HELPERS}
      const el = __deepActive();
      if (!el || el === document.body) return 'focus is on <body>';
      const host = el.getRootNode() instanceof ShadowRoot ? ' (inside a shadow root)' : '';
      return 'focus is on ' + el.tagName.toLowerCase() + (el.id ? '#' + el.id : '') + host;
    `) as () => string,
  );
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
