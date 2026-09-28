import {
  assertionsOfKind,
  behaviorParamsFor,
  checkBehaviorParams,
  REVERSE_ARROW_KEY,
  type AssertionSpec,
  type BehaviorScenario,
} from '@wcag-bot/assertion-spec';
import type { Locator, Page } from 'playwright';
import type { Gate, GateContext, GateResult, AssertionOutcome } from '../types.js';
import type { PageSession } from '../substrate/playwright.js';
import { readAccessibleNodes } from '../ax/read.js';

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
 *  3. **A param name a scenario does not read is a refusal, not a shrug.** Every
 *     scenario declares its params in `BEHAVIOR_SCENARIO_PARAMS`; anything else
 *     abstains here, before the page is touched. Previously `need('x') ?? scope`
 *     dropped the unrecognised name in silence and retargeted the assertion to
 *     the spec's target selector. Measured on the ordinary MUI shape — a drawer
 *     as the target, its confirm dialog portalled to `body` — where Escape
 *     closes the drawer and leaves the dialog up: `escape-closes` was handed
 *     `params.dialog`, read `params.target`, watched the DRAWER vanish, and
 *     returned PASS. Same shape as the `matchExpectation` false-PASS, in a
 *     different bag of keys.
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
  /**
   * The walk ended because a node already seen was focused again, not because
   * focus left the document (`document.body`/nothing). A repeat like that is
   * not proof the tab ring closed — it only proves focus stopped reaching NEW
   * nodes. On Firefox, focus never leaves the document's last tab stop, so
   * the very next press re-observes it. On WebKit, Tab reaches only a subset
   * of the real tab order, so the walk wraps back into that subset well
   * before the rest of the document has been covered. Both look identical to
   * a closed ring from in here, and either way `stops` is only a prefix.
   *
   * A caller that genuinely wants to know about a closed cycle — a keyboard
   * trap is a real, on-page, decided answer, not an engine artefact — reads
   * this walk only to rule out the OTHER unusable states (opaque, truncated,
   * empty) and then re-walks itself with its own cycle detection; see
   * `no-keyboard-trap`'s use of `walkUnusable`'s `tolerateStall` and its own
   * `tabOutOfScope` below.
   */
  readonly stalled: boolean;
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
          await runScenario(session, assertion.id, assertion.scenario, scope, params, opts.reset),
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
  session: PageSession,
  id: string,
  scenario: BehaviorScenario,
  scope: string,
  params: Record<string, unknown>,
  reset: () => Promise<void>,
): Promise<AssertionOutcome> {
  const page = session.page;
  // Refuse before touching the page. A name this scenario does not read used to
  // be dropped in silence, and the assertion then evaluated against `scope` —
  // a different element, and normally a wider one. Nothing failed, nothing
  // abstained; the gate reported a confident PASS about something it had not
  // been asked to look at.
  const unusable = checkBehaviorParams(scenario, params);
  if (unusable) return undecided(id, unusable);

  // Reading an undeclared key is a defect in THIS file, not in the spec: the
  // table is the contract both Gate 0 and this switch are held to, so a scenario
  // that reads a name it did not declare must fail loudly rather than quietly
  // resolve to `undefined` and fall back to the scope. `verify()` isolates the
  // throw into a gate-level `inconclusive`, so it can never become a PASS.
  const declared = new Set(behaviorParamsFor(scenario).map((p) => p.name));
  const need = (key: string): string | undefined => {
    if (!declared.has(key)) {
      throw new Error(
        `behaviour scenario '${scenario}' read params.${key}, which it does not declare in ` +
          `BEHAVIOR_SCENARIO_PARAMS — add it there or the compiler cannot emit it`,
      );
    }
    // `checkBehaviorParams` has already rejected a declared param carrying a
    // non-string or blank value, so this is a presence test, not a type filter.
    return typeof params[key] === 'string' ? (params[key] as string) : undefined;
  };

  switch (scenario) {
    case 'tab-order-matches-dom': {
      const walk = await collectTabStops(page, scope);
      const blocked = await walkUnusable(page, id, walk, scope);
      if (blocked) return blocked;

      // Order is a relationship between at least two stops. With one, the
      // filters below always come back empty — not because order holds, but
      // because there is no pair to check — and this used to report a
      // confident PASS ("1 tab stops follow both DOM and visual order") that
      // asserted nothing. Same shape as `arrow-keys-traverse-composite`'s
      // `items < 2` refusal below: one stop cannot demonstrate order, and
      // zero cannot demonstrate anything (zero is already handled above, by
      // `walkUnusable`'s "no focusable elements" check).
      if (walk.stops.length < 2) {
        return undecided(
          id,
          `${scope} has ${walk.stops.length} in-scope tab stop(s); order needs at least 2 to ` +
            `compare — one element has no "before" to be out of order with`,
        );
      }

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
      const blocked = await walkUnusable(page, id, walk, scope);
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
      // This scenario's own question is "does focus ever leave?", answered
      // below by `tabOutOfScope`'s cycle detection — not by whether THIS
      // pre-check walk happened to end in a repeat. A real on-page trap (the
      // dialog fixture's `preventDefault` cycle, for instance) produces
      // exactly that repeat, and it is the evidence this scenario exists to
      // find, not a reason to abstain before looking.
      const blocked = await walkUnusable(page, id, walk, scope, { tolerateStall: true });
      if (blocked) return blocked;

      const outcome = await tabOutOfScope(page, scope);
      switch (outcome) {
        case 'escaped':
          return passed(id, 'focus can leave the region by keyboard');
        case 'trapped': {
          // Review flagged that this and `focus-trapped-in-dialog` return
          // OPPOSITE verdicts on a correct APG modal, and proposed exempting a
          // modal with an Escape exit per SC 2.1.2's note.
          //
          // Deliberately NOT done. The two scenarios ask different questions —
          // "can focus leave?" and "is focus contained?" — and a spec asserting
          // both on one modal is an authoring error, not a gate defect. Making
          // `no-keyboard-trap` pass modals would silently redefine what it
          // asserts, and this project's decision is that a proven cycle is a
          // trap for this scenario. What was genuinely wrong is that the
          // message gave no way to resolve the tension, so it now names it.
          const modal = await isModalDialog(page, scope);
          return failed(
            id,
            'focus can leave the region',
            `focus cycled back to an element already visited inside ${scope} without escaping` +
              (modal
                ? ` — note ${scope} is a modal dialog, where a focus cycle is intended. If that ` +
                  `is the case, assert focus-trapped-in-dialog instead of no-keyboard-trap; ` +
                  `SC 2.1.2 permits a modal cycle when a non-Tab exit exists.`
                : ''),
          );
        }
        case 'budget-exhausted':
          return undecided(
            id,
            `focus had not left ${scope} after ${MAX_TAB_STOPS} presses and no cycle was ` +
              `observed — the region may simply be larger than the budget`,
          );
        case 'engine-ignored-tab':
          // Previously a confident FAIL on correct markup. Measured on Firefox
          // 1538 headless: focus never leaves the document's LAST tab stop, so
          // every scope containing it — which for a component harness is the
          // component itself — reported a cycle and failed.
          return undecided(
            id,
            `Tab reached the page and focus did not move, while ${session.engine} reported ` +
              `nothing that would explain it: the page did not cancel the key and focus never ` +
              `left the element. A trap has to hold focus by doing one or the other, so this ` +
              `is the engine declining to act on Tab, not evidence about ${scope}.`,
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
        case 'engine-ignored-tab':
          // The dangerous direction, and the one calibration cannot see because
          // calibration runs on Chromium. Measured on Firefox: `#clean-last` —
          // three plain buttons, no script, no trap of any kind — returned
          // `trapped`, and this case turned that into "focus cycled within the
          // dialog without escaping". A false PASS certifying containment that
          // does not exist.
          return undecided(
            id,
            `focus did not move on Tab and ${session.engine} reported nothing that would ` +
              `explain it — the page neither cancelled the key nor took focus back. A Tab the ` +
              `engine ignored looks identical to perfect containment, so ${dialog} holding ` +
              `focus is not established.`,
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

      // "Gone because we navigated" is not "dismissed" — but a FRAGMENT change
      // is not a navigation. A route-based modal (React Router, Next.js) that
      // dismisses via `location.hash` or `history.back()` was reported as
      // having navigated, and the message even named the clean URL it was
      // already on as the destination, because the fragment had been popped.
      const sameDocument = (a: string, b: string) => a.split('#')[0] === b.split('#')[0];
      if (!sameDocument(page.url(), urlBefore)) {
        return failed(id, `${target} is dismissed in place`, `Escape navigated to ${page.url()}`);
      }
      return (await waitForDismissed(page, target))
        ? passed(id, 'Escape dismissed the element in place')
        : failed(id, `${target} is dismissed by Escape`, 'still visible after Escape');
    }

    case 'focus-returns-to-invoker': {
      const invoker = need('invoker');
      // Unreachable — `checkBehaviorParams` refuses a missing required param
      // with the same wording. Kept for type narrowing and as a second line of
      // defence, because a `undefined` spliced into a selector produces the
      // string "undefined", which matches nothing and reads as a working spec.
      if (!invoker) return undecided(id, 'scenario requires params.invoker');
      const target = need('target') ?? scope;

      // Shared setup may already have opened the modal for trap/Escape checks.
      // Its backdrop blocks the invoker, so establish the closed state first.
      if (await isVisible(page, target)) {
        await page.keyboard.press('Escape');
        if (!(await waitForDismissed(page, target))) {
          return failed(id, `${target} closes before testing reopen and focus return`, 'still open after Escape');
        }
      }

      const clickErr = await tryClick(page, invoker);
      if (clickErr) return undecided(id, `could not click ${invoker} (${clickErr})`);
      await settle(page);
      if (!(await isVisible(page, target))) {
        return undecided(id, `${target} did not open, so focus return cannot be observed`);
      }

      // Focus must actually MOVE INTO the target first. Without this, a dialog
      // that opens without moving focus and ignores Escape passes trivially:
      // focus never left the invoker, so it is trivially "back" on it.
      // `document.querySelector` returns null inside a shadow root and
      // `document.activeElement` retargets to the host, while the
      // `page.locator(invoker).click()` above pierces happily. The result was
      // an assertion that could NEVER pass when the invoker or dialog lives in
      // a component — and the gate printed its own evidence as the failure
      // reason ("focus is on button (inside a shadow root)"). The piercing
      // helpers were already defined; this path just never used them.
      const enteredTarget = await isInside(page, target);
      if (!enteredTarget) {
        return failed(
          id,
          `focus moves into ${target} when it opens`,
          `focus never entered it (${await describeActiveElement(page)})`,
        );
      }

      await page.keyboard.press('Escape');
      await settle(page);
      if (!(await waitForDismissed(page, target))) {
        return failed(id, `${target} closes so focus can return`, 'still open after Escape');
      }

      const restored = await isFocused(page, invoker);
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

      const VALID = new Set(['true', 'false']);
      if (!VALID.has(initial)) {
        return failed(
          id,
          'aria-expanded starts as either "true" or "false"',
          `started as ${JSON.stringify(initial)}, which is not a valid token`,
        );
      }

      // aria-controls is authoritative when present. params.region is only a
      // fallback for disclosure patterns that omit aria-controls; otherwise an
      // unrelated visible element could hide a broken declared relationship.
      const explicitRegion = need('region');
      const controls = await locator.getAttribute('aria-controls');
      const relationship: RegionRelationship | undefined =
        controls !== null
          ? { kind: 'controls', ids: controls.trim().split(/\s+/).filter(Boolean) }
          : explicitRegion
            ? { kind: 'selector', selector: explicitRegion }
            : undefined;
      const initialRegions = relationship
        ? await observeRegions(page, locator, relationship)
        : undefined;
      if (initialRegions && !initialRegions.ok) return undecided(id, initialRegions.reason);

      const expandClickErr = await tryClick(page, trigger);
      if (expandClickErr) return undecided(id, `could not click ${trigger} (${expandClickErr})`);
      await settle(page);

      if (!relationship) {
        const next = await locator.getAttribute('aria-expanded');
        if (next === null || !VALID.has(next)) {
          return failed(
            id,
            'aria-expanded flips between "true" and "false"',
            `became ${JSON.stringify(next)}, which is not a valid token — the browser ` +
              `drops it, so no state is exposed`,
          );
        }
        if (next === initial) {
          return failed(id, 'aria-expanded flips on activation', `stayed ${JSON.stringify(next)}`);
        }
        return undecided(
          id,
          `${trigger} flipped aria-expanded, but no valid aria-controls or explicit params.region ` +
            'identifies a region whose visibility can be checked',
        );
      }

      // Rendering often trails the state update. Poll the actual predicate to
      // a fixed deadline instead of treating one 150ms sample as final. This is
      // long enough for ordinary disclosure transitions and delayed rendering,
      // while keeping the behavioral check bounded.
      const final = await waitForExpandedAgreement(page, locator, relationship, initial);
      const next = final.expanded;

      // Any-change-is-a-pass accepted `"false" -> "undefined"` (React stringifying
      // an undefined prop). The browser drops the invalid token entirely, so the
      // state disappears from the accessibility tree and nothing is announced.
      if (next === null || !VALID.has(next)) {
        return failed(
          id,
          'aria-expanded flips between "true" and "false"',
          `became ${JSON.stringify(next)}, which is not a valid token — the browser ` +
            `drops it, so no state is exposed`,
        );
      }
      if (next === initial) {
        return failed(id, 'aria-expanded flips on activation', `stayed ${JSON.stringify(next)}`);
      }

      // The attribute must agree with what actually happened.
      //
      // Any change between two valid tokens used to pass, so a disclosure that
      // OPENS while announcing `true -> false` was certified — the exact
      // inversion `announces()` exists to prevent, in a different gate. Worse
      // for the fix loop: a stub that flips the attribute and expands nothing
      // (`onClick={() => setExpanded(true)}` with the panel never wired up) is
      // a one-line change the oracle would have signed off.
      //
      const finalRegions = final.regions;
      if (!finalRegions.ok) return undecided(id, finalRegions.reason);
      const saysExpanded = next === 'true';
      const mismatch = visibilityMismatch(finalRegions, saysExpanded);
      if (mismatch) {
        return failed(
          id,
          `aria-expanded="${next}" matches every controlled region`,
          `${mismatch} but aria-expanded says "${next}"`,
          [trigger, ...finalRegions.labels],
        );
      }
      if (initialRegions?.ok) {
        const initialMismatch = visibilityMismatch(initialRegions, initial === 'true');
        if (initialMismatch) {
          return failed(
            id,
            `aria-expanded="${initial}" matches the initial visibility of ${describeRegions(initialRegions)}`,
            `${initialMismatch} before activation while aria-expanded said "${initial}"`,
            [trigger, ...initialRegions.labels],
          );
        }
      }
      return passed(
        id,
        `aria-expanded flipped ${initial} → ${next} and every region ` +
          `(${finalRegions.labels.join(', ')}) is ${saysExpanded ? 'shown' : 'hidden'} to match`,
      );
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
      // The reverse of the key actually pressed. `key === 'ArrowDown' ?
      // 'ArrowUp' : 'ArrowDown'` walked a horizontal toolbar forward with
      // ArrowRight and back with ArrowDown — a different axis — so the
      // round-trip check below could not pass on correct markup. The map is
      // also what makes an unrecognised key value refusable rather than
      // silently treated as ArrowDown.
      const back = REVERSE_ARROW_KEY[key] ?? 'ArrowUp';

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
      // Unreachable, as above: both are declared `required`. This scenario is
      // the one the rest of the file was rewritten to look like — it names both
      // of its elements outright and takes no scope fallback at all.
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

      const ready = need('ready');
      const destination = need('destination');
      if (ready) {
        try {
          await page.locator(ready).waitFor({ state: 'visible', timeout: 5_000 });
          await page.evaluate(() => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(() => resolve(null)))));
        } catch {
          return undecided(id, `opening readiness marker ${ready} was not uniquely visible; destination focus was not observed`);
        }
      }

      if (!(await isVisible(page, region))) {
        return failed(
          id,
          `activating ${trigger} opens ${region} and moves focus into it`,
          `${region} did not become visible`,
          [trigger, region],
        );
      }
      if (destination) {
        const observed = await page.evaluate(({ region, destination }) => {
          const regions = document.querySelectorAll(region);
          const targets = document.querySelectorAll(destination);
          if (regions.length !== 1 || targets.length !== 1 || !regions[0]!.contains(targets[0]!)) return null;
          return document.activeElement === targets[0];
        }, { region, destination }).catch(() => null);
        if (observed === null) return undecided(id, `destination ${destination} must identify exactly one element inside the unique region ${region}`);
        return observed
          ? passed(id, `focus moved to exact destination ${destination}`)
          : failed(id, `focus moves to ${destination} after opening`, await describeActiveElement(page), [region, destination]);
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

    case 'escape-navigates-parent': {
      const invoker = need('invoker');
      const childInvoker = need('childInvoker');
      const panel = need('panel');
      const parentMarker = need('parentMarker');
      const childMarker = need('childMarker');
      const destination = need('destination');
      const parentText = need('parentText');
      const childText = need('childText');
      const destinationText = need('destinationText');
      if (!invoker || !childInvoker || !panel || !parentMarker || !childMarker || !destination || !parentText || !childText || !destinationText)
        return undecided(id, 'escape parent navigation requires selectors and text identities');
      const normalizeText = (value: string) => value.replace(/\s+/g, ' ').trim();
      if (![parentText, childText, destinationText].every((value) => normalizeText(value) !== ''))
        return undecided(id, 'escape parent navigation requires nonblank literal text identities');
      if (normalizeText(parentText) === normalizeText(childText))
        return undecided(id, 'parentText and childText must identify different navigation states');

      // The selected flyout may be conditionally mounted.  Only the closed
      // state invoker exists before this scenario opens it; resolve every
      // other selector in the state in which it is actually observable.
      const one = async (selector: string, phase: string): Promise<string | undefined> => {
        const count = await page.locator(selector).count().catch(() => -1);
        return count === 1 ? undefined : `${phase}: ${selector} matched ${count} elements; the navigation observation is not unique`;
      };
      const invokerProblem = await one(invoker, 'closed state');
      if (invokerProblem) return undecided(id, invokerProblem);
      const contained = async (child: string) => page.locator(panel).evaluate(
        (root, selector) => {
          const node = document.querySelector(selector as string);
          return node !== null && root.contains(node);
        },
        child,
      ).catch(() => false);
      const sameNode = async (a: string, b: string) => page.evaluate(
        ([left, right]: [string, string]) => document.querySelector(left) === document.querySelector(right), [a, b] as [string, string],
      ).catch(() => false);
      const hasText = async (selector: string, expected: string) => normalizeText(await page.locator(selector).textContent().catch(() => null) ?? '') === normalizeText(expected);

      const attempt = async (round: number): Promise<AssertionOutcome> => {
        const closedPanelCount = await page.locator(panel).count().catch(() => -1);
        if (closedPanelCount > 1) return undecided(id, `round ${round}: closed state: ${panel} matched ${closedPanelCount} elements`);
        if (closedPanelCount === 1 && await isVisible(page, panel)) return undecided(id, `round ${round}: ${panel} was already visible; reset did not establish a closed panel`);
        if (await tryClick(page, invoker)) return undecided(id, `round ${round}: could not activate ${invoker}`);
        await settle(page);
        for (const selector of [panel, childInvoker, parentMarker]) {
          const problem = await one(selector, `round ${round}: parent state`);
          if (problem) return undecided(id, problem);
        }
        if ((await sameNode(panel, childInvoker)) || (await sameNode(panel, parentMarker)))
          return undecided(id, `round ${round}: panel and parent controls must name distinct elements`);
        if (!(await isVisible(page, panel))) return undecided(id, `round ${round}: ${invoker} did not establish the selected panel`);
        if (!(await isVisible(page, childInvoker)) || !(await isVisible(page, parentMarker)) ||
          !(await contained(childInvoker)) || !(await contained(parentMarker)) || !(await hasText(parentMarker, parentText)))
          return undecided(id, `round ${round}: parent controls were not visibly contained by the declared panel`);
        if (await tryClick(page, childInvoker)) return undecided(id, `round ${round}: could not activate ${childInvoker}`);
        await settle(page);
        for (const selector of [panel, childMarker]) {
          const problem = await one(selector, `round ${round}: child state`);
          if (problem) return undecided(id, problem);
        }
        if ((await sameNode(panel, childMarker)) || (await sameNode(childInvoker, childMarker)))
          return undecided(id, `round ${round}: panel and child marker must name distinct elements`);
        const markerReused = await sameNode(parentMarker, childMarker);
        if (!(await isVisible(page, childMarker)) || !(await contained(childMarker)) || !(await isInside(page, panel)) || !(await hasText(childMarker, childText)))
          return undecided(id, `round ${round}: child level or its focus was not established before Escape`);

        await page.keyboard.press('Escape');
        await settle(page);
        for (const selector of [panel, parentMarker, destination]) {
          const count = await page.locator(selector).count().catch(() => -1);
          // These controls were established in the preceding phases.  Their
          // disappearance after Escape is the whole-dismiss behavior this
          // contract rejects; multiple nodes remain an ambiguous observation.
          if (count === 0) return failed(
            id,
            `Escape keeps ${panel} open and restores the declared parent controls`,
            `round ${round}: ${selector} disappeared after Escape`,
            [panel, parentMarker, destination],
          );
          if (count !== 1) return undecided(id, `round ${round}: returned parent state: ${selector} matched ${count} elements; the navigation observation is not unique`);
        }
        if ((await sameNode(panel, parentMarker)) || (await sameNode(panel, destination)))
          return undecided(id, `round ${round}: panel and returned parent controls must name distinct elements`);
        const panelVisible = await isVisible(page, panel);
        const parentVisible = await isVisible(page, parentMarker);
        const childVisible = await isVisible(page, childMarker);
        const exactDestination = await isFocused(page, destination);
        const parentContained = await contained(parentMarker);
        const destinationContained = await contained(destination);
        const parentTextReturned = await hasText(parentMarker, parentText);
        const childTextGone = !(await hasText(parentMarker, childText));
        const destinationTextMatches = await hasText(destination, destinationText);
        const childStateGone = markerReused ? childTextGone : !childVisible;
        if (panelVisible && parentVisible && parentContained && parentTextReturned && childStateGone && destinationContained && exactDestination && destinationTextMatches)
          return passed(id, `round ${round}: Escape returned to the declared parent panel and focused ${destination}`);
        return failed(
          id,
          `Escape keeps ${panel} open, returns the immediate parent marker, hides the child marker, and focuses ${destination}`,
          `round ${round}: panel=${panelVisible}, parent=${parentVisible}/${parentContained}, child=${childVisible}, destination=${exactDestination}/${destinationContained} (${await describeActiveElement(page)})`,
          [panel, parentMarker, childMarker, destination],
        );
      };

      const first = await attempt(1);
      if (first.status !== 'pass') return first;
      try {
        await reset();
      } catch (error) {
        return undecided(id, `could not reset before stale-state repeat (${error instanceof Error ? error.message : String(error)})`);
      }
      const second = await attempt(2);
      return second.status === 'pass'
        ? passed(id, 'Escape returned from the child to the declared parent in two independently reset runs')
        : second;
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

    case 'section-navigation-to-collapsible-section': {
      const navControl = need('navControl');
      const section = need('section');
      const panel = need('panel');
      const destination = need('destination');
      const firstField = need('firstField');
      const collapse = need('collapse');
      const initialState = need('initialState');
      if (!navControl || !section || !panel || !destination || !firstField || !collapse || !initialState) {
        return undecided(id, 'scenario requires every section-navigation selector');
      }
      return verifySectionNavigation(
        session,
        id,
        {
          navControl,
          section,
          panel,
          destination,
          firstField,
          collapse,
          initialState: initialState as 'collapsed' | 'expanded',
          collapsible: true,
        },
        reset,
      );
    }

    case 'section-navigation-to-static-section': {
      const navControl = need('navControl');
      const section = need('section');
      const panel = need('panel');
      const destination = need('destination');
      const firstField = need('firstField');
      if (!navControl || !section || !panel || !destination || !firstField) {
        return undecided(id, 'scenario requires every section-navigation selector');
      }
      return verifySectionNavigation(
        session,
        id,
        { navControl, section, panel, destination, firstField, collapsible: false },
        reset,
      );
    }

    case 'escape-cancels-dialog-preserving-state': {
      const invoker = need('invoker');
      const dialog = need('dialog');
      const data = need('data');
      const navigation = need('navigation');
      if (!invoker || !dialog || !data || !navigation) {
        return undecided(id, 'scenario requires invoker, dialog, data and navigation selectors');
      }
      return verifyDialogCancellation(session, id, { invoker, dialog, data, navigation }, reset);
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

    case 'failed-submit-focuses-first-error': {
      const form = need('form');
      const submit = need('submit');
      const errorTarget = need('errorTarget');
      const orderedFields = need('orderedFields');
      if (!form || !submit || !errorTarget || !orderedFields) {
        return undecided(
          id,
          'scenario requires params.form, params.submit, params.errorTarget, and params.orderedFields',
        );
      }

      // A ticket's known first-error sequence is data, not something this gate
      // infers from labels, geometry, or selector strings. All four selectors
      // must resolve uniquely in one open root; a match across a shadow boundary
      // or another form could otherwise make a correct nearby control PASS.
      const contract = await inspectFailedSubmitContract(page, form, submit, errorTarget, orderedFields);
      if (!contract.ok) return undecided(id, contract.reason);
      if (contract.targetWasFocused) {
        return undecided(
          id,
          `${errorTarget} was already focused before the submit control was established; refusing stale setup as submit-result evidence`,
        );
      }

      try {
        await page.locator(submit).focus({ timeout: 5_000 });
      } catch (error) {
        return undecided(
          id,
          `could not focus ${submit}: ${error instanceof Error ? error.message.split('\n')[0] : String(error)}`,
        );
      }
      if (!(await isFocused(page, submit))) {
        return undecided(id, `could not establish exact keyboard focus on ${submit}`);
      }

      const urlBefore = page.url();
      await page.keyboard.press('Enter');
      const observed = await waitForFailedSubmitFocus(page, form, submit, errorTarget, orderedFields);
      if (page.url() !== urlBefore) {
        return failed(
          id,
          `Enter on ${submit} keeps the failed form available for error focus`,
          `the page navigated to ${page.url()} before the failed-submit focus result could be observed`,
          [form, submit],
        );
      }
      if (observed.ok) {
        return passed(
          id,
          `${contract.targetWasInvalid ? `${errorTarget} was already marked invalid before activation; ` : ''}` +
            `Enter produced a trusted activation on ${submit} and kept exact focus on the first visible invalid field ${errorTarget}`,
        );
      }
      if (observed.inconclusive) return undecided(id, observed.reason);
      return failed(
        id,
        `a failed Enter submit focuses the first visible invalid field ${errorTarget}`,
        observed.reason,
        [form, submit, errorTarget, orderedFields],
      );
    }

    case 'focus-exposes-description': {
      // DMSMVR-5139: tabbing through page actions must expose tooltip content.
      // Decided from the CDP accessible description of the focused node —
      // Playwright's AriaNode carries no description, so a snapshot route would
      // pass this vacuously. Attribute presence alone is also wrong: Apex's
      // Link.tsx spreads aria-describedby while the Tooltip is conditional, so
      // 16/16 landing-page links pointed at an id that did not exist.
      const actions = need('actions');
      if (!actions) return undecided(id, `scenario requires params.actions`);

      if (!session.supportsCdp) {
        return undecided(
          id,
          `accessible description requires CDP, which is Chromium-only; this run used ${session.engine}`,
        );
      }

      const actionsMatches = await page.locator(actions).count();
      if (actionsMatches === 0) {
        return undecided(id, `${actions} matched no element`);
      }
      if (actionsMatches > 1) {
        // The per-action selectors are built as `${actions} > <path>`, so a
        // group selector matching more than one group makes them ambiguous
        // too: `isFocused` accepts ANY match and `readCdpDescription` reads
        // the FIRST, which can be a structurally identical element in a
        // different group. That is a false PASS built from another element's
        // description, so refuse the ambiguity rather than pick a group.
        return undecided(
          id,
          `${actions} matched ${actionsMatches} elements; the group selector must identify exactly one group, or an action's description could be read from a different one`,
        );
      }

      const focusables = await listFocusableInGroup(page, actions);
      if (focusables.length === 0) {
        return undecided(id, `${actions} contains no keyboard-focusable action`);
      }

      // Measured on Chromium (2026-08-14): both locator.focus() and a real Tab
      // set :focus-visible=true; a mouse click does not. A tooltip wired only to
      // :focus-visible therefore behaves the same under either keyboard-shaped
      // delivery. This walk still Tabs after the first stop so the scenario
      // matches the ticket's "tabbing through the page actions".
      for (let i = 0; i < focusables.length; i++) {
        const target = focusables[i]!;
        if (target.selector === null) {
          // A focusable action the enumerator cannot address. Abstaining is the
          // only safe answer: continuing would report a verdict for the group
          // while ignoring one of its actions.
          return undecided(
            id,
            `${target.label} in ${actions} sits behind a shadow boundary and cannot be addressed from the group, so its accessible description was never observed`,
          );
        }
        if (i === 0) {
          await page.locator(target.selector).first().focus().catch(() => undefined);
        } else {
          await page.keyboard.press('Tab');
        }
        await settle(page);

        if (!(await isFocused(page, target.selector))) {
          // Tab order can insert stops the enumerator skipped (e.g. hidden
          // controls that later became focusable). Fall back to direct focus —
          // measured equivalent to Tab for :focus-visible — before abstaining.
          await page.locator(target.selector).first().focus().catch(() => undefined);
          await settle(page);
          if (!(await isFocused(page, target.selector))) {
            return undecided(
              id,
              `${target.label} could not be focused, so its accessible description was never observed`,
            );
          }
        }

        const description = await readCdpDescription(session, target.selector);
        if (description === undefined) {
          return undecided(
            id,
            `could not read the CDP accessible description of ${target.label}`,
          );
        }
        if (description.trim() === '') {
          return failed(
            id,
            `every keyboard-focusable action in ${actions} exposes a non-empty accessible description on focus`,
            `${target.label} has an empty accessible description on focus`,
            [target.selector],
          );
        }
      }

      return passed(
        id,
        `${focusables.length} action(s) in ${actions} expose a non-empty accessible description on keyboard focus`,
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
async function walkUnusable(
  page: Page,
  id: string,
  walk: TabWalk,
  scope: string,
  opts: {
    /**
     * `no-keyboard-trap` re-walks with its own cycle detection (`tabOutOfScope`)
     * and asks a different question than order/visibility do: "does focus
     * ever leave?" A repeat is exactly the evidence a real trap looks like,
     * so this call site tolerates `walk.stalled` rather than aborting on it —
     * the pre-check here is only for opaque/truncated/empty, not for whether
     * THIS walk happened to end in a repeat.
     */
    tolerateStall?: boolean;
  } = {},
): Promise<AssertionOutcome | undefined> {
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
  if (walk.stalled && !opts.tolerateStall) {
    // A repeat is not a genuine ring closure — see `TabWalk.stalled`. Treating
    // it as "done" reported a confident verdict over a prefix: on Firefox
    // because focus got stuck on the last real stop, on WebKit because Tab
    // reaches only a subset of the elements a correct walk would find.
    return undecided(
      id,
      `the tab walk ended because focus stopped advancing to a new node, not because it left ` +
        `the document — a node already seen was focused again. The stops collected so far are ` +
        `a prefix of the real tab ring, not the whole of it`,
    );
  }
  if (walk.stops.length === 0) {
    // "Nothing focusable" and "this engine will not TAB to it" are different
    // facts, and only the first is about the markup.
    //
    // WebKit reaches neither buttons nor most controls by Tab unless macOS
    // "Full Keyboard Access" is enabled, which Playwright does not expose.
    // Measured on a page of three plain buttons: Chromium walks all three,
    // WebKit yields `iframe -> BODY -> iframe -> BODY`. Reporting "no focusable
    // elements inside #good" there is a confident lie about correct markup, and
    // it would send a fixer to add tabindex that is not missing.
    const programmaticallyFocusable = await page
      .locator(scope)
      .first()
      .evaluate((root) => {
        // Pierce: the elements in question are routinely inside a shadow root,
        // and a non-piercing sweep found none — so this branch never fired and
        // the misleading "no focusable elements" message survived anyway.
        const flatten = (n: Element): Element[] => {
          const out: Element[] = [];
          for (const d of Array.from(n.querySelectorAll('*'))) {
            out.push(d);
            if (d.shadowRoot) out.push(...flatten(d.shadowRoot as unknown as Element));
          }
          return out;
        };
        const els = [root, ...flatten(root)] as HTMLElement[];
        let n = 0;
        for (const el of els) {
          if (typeof el.focus !== 'function') continue;
          el.focus();
          let a: Element | null = document.activeElement;
          while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement;
          if (a === el) n++;
        }
        return n;
      })
      .catch(() => 0);

    return programmaticallyFocusable > 0
      ? undecided(
          id,
          `${programmaticallyFocusable} element(s) inside ${scope} can take focus ` +
            `programmatically, but the Tab key reached none of them. This engine's default ` +
            `tab order excludes them (WebKit does this unless macOS Full Keyboard Access is ` +
            `on), so keyboard behaviour cannot be measured here — it is not evidence the ` +
            `markup is wrong.`,
        )
      : undecided(id, `no focusable elements inside ${scope}`);
  }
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
  const framesSkipped = new Set<string>();
  let truncated = true;
  let opaqueRegion: TabWalk['opaqueRegion'];
  let stalled = false;

  for (let i = 0; i < MAX_TAB_STOPS; i++) {
    await page.keyboard.press('Tab');
    const observed = await page.evaluate((sel) => {
      // Resolve focus THROUGH shadow boundaries.
      //
      // `document.activeElement` retargets to the host, so every stop inside a
      // shadow root collapsed onto one node and the walk aborted thinking it
      // had cycled. It reported `opaque: 'shadow-root'` and the caller
      // abstained — correct while nothing here could see inside, and now
      // needlessly blind: G6's other helpers were taught to pierce in rounds 6
      // and 8, and the first adopter's surface is a component library, so
      // abstaining on web components abstains on the actual target.
      //
      // An IFRAME still abstains. Its focus genuinely is not observable from
      // this document, and pretending otherwise is the fiction the original
      // guard existed to prevent.
      const deepActive = (): HTMLElement | null => {
        let a = document.activeElement as HTMLElement | null;
        while (a?.shadowRoot?.activeElement) a = a.shadowRoot.activeElement as HTMLElement;
        return a;
      };
      const el = deepActive();
      if (!el || el === document.body) return { done: true as const };
      if (el.tagName === 'IFRAME') {
        // Stamp it, so the caller can tell "stepped past" from "stuck on".
        const st = el as unknown as Record<string, string | undefined>;
        st['__a11yFrameStamp'] ??= `f${Math.random().toString(36).slice(2, 8)}`;
        // Only abstain when the iframe is inside the region under test.
        //
        // The walk is document-wide, so focus enters EVERY iframe on the page.
        // Abstaining unconditionally meant one unrelated iframe — an embedded
        // map, a payment widget, an ad — made every behaviour assertion on the
        // page INCONCLUSIVE, however far it was from the thing being verified.
        // Outside the scope there is nothing to learn from it, so step past.
        const scopeRoot = document.querySelector(sel);
        const inside = !!scopeRoot && (scopeRoot === el || scopeRoot.contains(el));
        return inside
          ? { done: false as const, opaque: 'iframe' as const }
          : { done: false as const, skip: true as const, frame: st['__a11yFrameStamp']! };
      }

      // Identity is the element itself, not a rendered descriptor: three plain
      // <button>s all describe as "button". A WeakMap-backed stamp survives DOM
      // mutation, which a positional index does not.
      const KEY = '__a11yWalkId';
      const store = window as unknown as Record<string, number>;
      store[KEY] = (store[KEY] ?? 0) + 1;
      const stamped = el as unknown as Record<string, string | undefined>;
      stamped['__a11yStamp'] ??= `n${store[KEY]}`;
      const identity = stamped['__a11yStamp']!;

      // Containment, walking up through shadow hosts: an element inside the
      // scope's shadow tree is inside the scope.
      const deepQuery = (q: string): Element[] => {
        const out = new Set<Element>();
        const visit = (r: Document | ShadowRoot) => {
          try {
            for (const n of Array.from(r.querySelectorAll(q))) out.add(n);
          } catch {
            return;
          }
          for (const n of Array.from(r.querySelectorAll('*'))) {
            if (n.shadowRoot) visit(n.shadowRoot);
          }
        };
        visit(document);
        return Array.from(out);
      };
      const roots = deepQuery(sel);
      const contains = roots.some((r) => {
        let n: Node | null = el;
        while (n) {
          if (n === r) return true;
          const rt = n.getRootNode();
          n = rt instanceof ShadowRoot ? rt.host : (n as Element).parentElement;
        }
        return false;
      });
      if (!roots.length || !contains) {
        return { done: false as const, identity, inScope: false as const };
      }

      // Flattened tree order, including shadow content — otherwise every stop
      // inside a shadow root shares the host's index and DOM-order comparison
      // becomes meaningless.
      const flatten = (r: Document | ShadowRoot): Element[] => {
        const out: Element[] = [];
        for (const n of Array.from(r.querySelectorAll('*'))) {
          out.push(n);
          if (n.shadowRoot) out.push(...flatten(n.shadowRoot));
        }
        return out;
      };
      const all = flatten(document);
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
          offset: cs.outlineStyle !== 'none' && parseFloat(cs.outlineWidth) > 0 ? cs.outlineOffset : '0px',
          shadow: cs.boxShadow === 'none' ? '' : cs.boxShadow,
          border: `${cs.borderWidth}:${cs.borderColor}`,
          bg: cs.backgroundColor,
          // Identity transforms may change font rasterization on Linux, but
          // do not provide a focus indicator. Keep real transforms eligible.
          transform: cs.transform === 'none' || new DOMMatrixReadOnly(cs.transform).isIdentity ? 'none' : cs.transform,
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
        // Ancestors THROUGH the shadow host: a ring drawn by the component's
        // own `:host(:focus-within)` rule lives outside the shadow tree.
        const up = (n: HTMLElement): HTMLElement | null => {
          if (n.parentElement) return n.parentElement;
          const r = n.getRootNode();
          return r instanceof ShadowRoot ? (r.host as HTMLElement) : null;
        };
        let p = up(node);
        for (let i = 0; i < 2 && p; i++, p = up(p)) out.push(p);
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
        // Visual reading order, in DOCUMENT coordinates and in the page's own
        // direction.
        //
        // `getBoundingClientRect()` is viewport-relative, and each Tab scrolls
        // the next stop into view — so on any page taller than the viewport
        // every stop was measured against a different origin and a correctly
        // ordered page reported a visual break. Adding the scroll offset makes
        // the key stable regardless of where the viewport happens to be.
        //
        // And reading order is not always left-to-right: three inline links in
        // `dir="rtl"` render rightmost-first, tab order correctly follows, and
        // a hard-coded LTR key scored every stop as a break.
        visualOrderKey:
          Math.round(rect.top + window.scrollY) * 10_000 +
          (getComputedStyle(document.documentElement).direction === 'rtl'
            ? Math.round(document.documentElement.scrollWidth - (rect.right + window.scrollX))
            : Math.round(rect.left + window.scrollX)),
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
    // An out-of-scope iframe: nothing observable, nothing lost — step past it.
    //
    // Bounded, because stepping past is not always possible. On Firefox focus
    // enters an iframe and NEVER leaves from the parent document's point of
    // view: measured as `iframe -> iframe -> iframe …` to the budget, which
    // then reported "the walk hit its 200-press budget" — true, and the wrong
    // diagnosis. Seeing the same frame twice means we are stuck on it, and the
    // honest answer is the abstention the iframe guard already exists to give.
    if ('skip' in observed && observed.skip) {
      const f = observed.frame;
      if (framesSkipped.has(f)) {
        opaqueRegion = 'iframe';
        truncated = false;
        break;
      }
      framesSkipped.add(f);
      continue;
    }
    if (observed.done) {
      truncated = false;
      break;
    }
    if (seen.has(observed.identity)) {
      // The budget did not run out — `truncated` stays accurate — but this is
      // not a genuine closure either. See `TabWalk.stalled`.
      truncated = false;
      stalled = true;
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

  return { stops, truncated, opaqueRegion, stalled };
}

type TrapOutcome =
  | 'escaped'
  | 'trapped'
  | 'budget-exhausted'
  | 'could-not-enter'
  /**
   * Tab arrived, the page did nothing with it, and focus still did not move —
   * so the stall is the engine's and nothing about the markup can be read off
   * it. Measured, not inferred; see `tabStalled` below for the truth table.
   */
  | 'engine-ignored-tab';

/** Where focus is, plus what the page did with the Tab press that put it there. */
interface Sample {
  readonly inside: boolean;
  readonly body?: boolean;
  /** Identity of the focused node, set only when it is inside the scope. */
  readonly identity?: string;
  /** Identity of the focused node wherever it is — `BODY`/`NONE` off-content. */
  readonly position: string;
  /** Running total of Tab keydowns seen on the document. */
  readonly tabCount: number;
  /** The page cancelled the most recent of them. */
  readonly tabPrevented: boolean;
  /** Running total of `focusout` events seen on the document. */
  readonly focusOut: number;
}

/**
 * Did the engine simply decline to act on Tab?
 *
 * "Focus did not move" has four causes and only three of them are about the
 * markup. Measured on all three engines, one Tab press from the named state:
 *
 * | case                              | Tab seen | prevented | focusout | moved |
 * |-----------------------------------|---------|-----------|----------|-------|
 * | clean page, mid-document          | yes     | no        | 1        | yes   |
 * | trap: `preventDefault` + refocus  | yes     | **yes**   | 1        | yes   |
 * | trap: `preventDefault` only       | yes     | **yes**   | 0        | no    |
 * | trap: `blur` -> refocus           | yes     | no        | **1**    | no    |
 * | **Firefox on the last tab stop**  | yes     | **no**    | **0**    | no    |
 *
 * The last row is the only one where focus stayed put with nothing the page did
 * to explain it: it did not cancel the key, and focus never left, so no handler
 * of the page's ever ran. A page cannot hold focus invisibly — holding it means
 * either cancelling the key or letting it go and taking it back, and both are
 * observable. What is left is the engine, and the honest answer is that keyboard
 * behaviour cannot be measured here.
 *
 * An undelivered press joins that row rather than deciding: a page CAN swallow
 * the event before this probe sees it (a capture listener on `window` calling
 * `stopPropagation`), and an unobservable cause is exactly what must not be
 * turned into a verdict. Both directions of the guess are wrong — for
 * `no-keyboard-trap` it invents a FAIL on clean markup, for
 * `focus-trapped-in-dialog` a PASS on a dialog with no containment at all.
 *
 * Both readings are DELTAS against the state before the press. `reset()` reloads
 * between assertions and that clears the probe, but nothing guarantees a reload
 * between presses — so a `lastTab` left over from an earlier, cancelled press
 * would otherwise be read as this press being cancelled, and the abstention
 * would collapse back into the false verdict it exists to prevent.
 */
function tabStalled(state: Sample, prior: { tabCount: number; focusOut: number }): boolean {
  const delivered = state.tabCount > prior.tabCount;
  if (delivered && state.tabPrevented) return false;
  if (state.focusOut > prior.focusOut) return false;
  return true;
}

/**
 * A passive record of what the page did with the last Tab press.
 *
 * Installed rather than inferred because "focus did not move" has three causes
 * that demand three different verdicts, and only the page can tell them apart:
 * it either cancelled the key, or let focus go and yanked it back, or did
 * nothing at all. The listeners never call `preventDefault` and never move
 * focus, so they cannot change the behaviour they measure; the gate already
 * declares `mutatesPage`, and `opts.reset()` reloads between assertions, which
 * is what clears them.
 */
async function installTabProbe(page: Page): Promise<void> {
  await page.evaluate(() => {
    const w = window as unknown as Record<string, unknown>;
    if (w['__a11yTabProbe']) return;
    const probe = { lastTab: null as KeyboardEvent | null, tabCount: 0, focusOut: 0 };
    w['__a11yTabProbe'] = probe;
    // Capture phase on `document`, so the record is taken before the page's own
    // handlers run. `defaultPrevented` is read later, once dispatch is over.
    document.addEventListener(
      'keydown',
      (e) => {
        if ((e as KeyboardEvent).key !== 'Tab') return;
        probe.tabCount++;
        probe.lastTab = e as KeyboardEvent;
      },
      true,
    );
    document.addEventListener('focusout', () => {
      probe.focusOut++;
    }, true);
  });
}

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
  // Is the scope the document itself? Then landing on `body` means focus has
  // genuinely left all content — it is not "in transit" between stops of an
  // inner region. Distinguishing these is what keeps the native-`<dialog>` fix
  // below from inverting `no-keyboard-trap` on a whole-page scope, which is
  // exactly what it did: two ACT `80af7b` cases that correctly PASSed became
  // false-FAILs, caught by calibration rather than by any unit test.
  const scopeIsDocument = await page
    .locator(scope)
    .first()
    .evaluate((el) => el === document.body || el === document.documentElement)
    .catch(() => false);

  await installTabProbe(page);

  const visited = new Set<string>();
  /**
   * Where focus is now, relative to the scope, with a stable per-node identity —
   * plus what the page did with the last Tab press.
   *
   * The probe readings are taken in the SAME round trip as the position on
   * purpose. This loop runs up to `MAX_TAB_STOPS` times, so reading them
   * separately would triple its cost; folded in here they are free, and the
   * `focusOut` counter is read as a running total whose delta across one press
   * is what matters.
   */
  const sample = (): Promise<Sample> =>
    page.evaluate(
      new Function('sel', `${PIERCE_HELPERS}
        // \`document.activeElement\` RETARGETS to the shadow host, so every tab
        // stop inside a shadow root looked like the SAME node — and the second
        // one read as a closed cycle, i.e. 'trapped', i.e. a PASS for
        // \`focus-trapped-in-dialog\` on a dialog with no trap whatsoever.
        // Measured against a real tab walk that left the dialog entirely.
        //
        // \`collectTabStops\` has an equivalent guard; this walk never got one,
        // and \`focus-trapped-in-dialog\` is the one scenario that does not run
        // \`collectTabStops\` first, so the false-PASS was unprotected.
        const probe = window['__a11yTabProbe'] || { lastTab: null, tabCount: 0, focusOut: 0 };
        const ev = {
          tabCount: probe.tabCount,
          tabPrevented: !!(probe.lastTab && probe.lastTab.defaultPrevented),
          focusOut: probe.focusOut,
        };
        const el = __deepActive();
        // A position for EVERY landing, including \`body\` and nothing-focused.
        // Movement has to be decidable outside the scope too: focus parked on
        // \`body\` is skipped rather than returned, so without this the stall
        // there is invisible.
        const stamp = function (n) {
          n['__a11yTrapStamp'] = n['__a11yTrapStamp'] || ('t' + Math.random().toString(36).slice(2));
          return n['__a11yTrapStamp'];
        };
        const position = !el ? 'NONE' : el === document.body ? 'BODY' : stamp(el);
        const root = __deepQuery(sel)[0];
        if (!el || el === document.body)
          return { inside: false, body: true, position: position, tabCount: ev.tabCount, tabPrevented: ev.tabPrevented, focusOut: ev.focusOut };
        if (!root)
          return { inside: false, body: false, position: position, tabCount: ev.tabCount, tabPrevented: ev.tabPrevented, focusOut: ev.focusOut };
        const contains = root === el || root.contains(el) ||
          (root.shadowRoot && root.shadowRoot.contains(el)) ||
          (function () {
            // Walk up through shadow hosts: an element inside the dialog's
            // shadow tree is inside the dialog.
            let n = el;
            while (n) {
              if (n === root) return true;
              const r = n.getRootNode();
              n = r instanceof ShadowRoot ? r.host : (n.parentElement || null);
            }
            return false;
          })();
        if (!contains)
          return { inside: false, body: false, position: position, tabCount: ev.tabCount, tabPrevented: ev.tabPrevented, focusOut: ev.focusOut };
        return { inside: true, identity: position, position: position, tabCount: ev.tabCount, tabPrevented: ev.tabPrevented, focusOut: ev.focusOut };
      `) as (sel: string) => Sample,
      scope,
    ) as Promise<Sample>;

  let prev = await sample();

  for (let i = 0; i < MAX_TAB_STOPS; i++) {
    const priorPosition = prev.position;
    const prior = { tabCount: prev.tabCount, focusOut: prev.focusOut };

    await page.keyboard.press('Tab');
    let state = await sample();
    prev = state;

    // Focus did not move. Before this can mean anything about the markup, the
    // engine has to be ruled out — see `tabStalled`.
    if (state.position === priorPosition) {
      let stalled = tabStalled(state, prior);
      if (stalled) {
        // One more look, from the same baseline. A trap that re-focuses on a
        // timer (`onblur="setTimeout(() => this.focus(), 10)"`, a real ACT
        // corpus pattern) fires its `focusout` after the sample that follows
        // the press — and that late event is the whole difference between a
        // genuine trap and a broken engine.
        await page.waitForTimeout(60);
        const settled = await sample();
        prev = settled;
        stalled = settled.position === priorPosition && tabStalled(settled, prior);
        if (stalled) return 'engine-ignored-tab';
        state = settled;
      }
    }

    // Chromium's native `<dialog>.showModal()` focus cycle passes THROUGH
    // `document.body` at its wrap point. Treating body as outside reported the
    // most correct possible implementation as escaped. Within an inner region,
    // body is not "outside" — it is "nowhere yet"; keep tabbing and let a real
    // landing decide.
    //
    // But when the scope IS the document, body is precisely where focus goes
    // when it leaves the content, so skipping it there turns "escaped" into a
    // cycle and inverts the verdict.
    if (!state.inside && state.body && !scopeIsDocument) continue;

    if (!state.inside) {
      // A trap can reassert itself asynchronously — `onblur="setTimeout(() =>
      // this.focus(), 10)"` is a real pattern in the ACT corpus. Sampling focus
      // immediately after Tab catches it briefly outside and reports "escaped",
      // which is a PASS on a genuine trap. Only pay the settle cost here, on the
      // one transition where it can change the answer.
      await page.waitForTimeout(60);
      const settled = await sample();
      prev = settled;
      if (!settled.inside) return 'escaped';

      // Focus was pulled BACK inside. **That is an observation, not a
      // non-event**, and discarding it is what made this case flip run to run
      // (D11's residual). The old code re-sampled only a boolean and then
      // `continue`d, so a trap that reasserts itself asynchronously stamped
      // nothing into `visited` — every iteration burned a press and recorded
      // no node, and 200 of them reported `budget-exhausted`, i.e. INCONCLUSIVE
      // on a genuine trap. Whether that happened at all depended on whether the
      // sample immediately after Tab caught focus mid-transit on `body`, which
      // is a race against the trap's own timer.
      //
      // Re-sampling the full state instead means the node focus landed back on
      // is subject to the same cycle detection as any other stop — which is
      // exactly what it is. Same family as the three early returns in
      // `evaluateExpectation`: an abstention that throws away evidence it had
      // already collected.
      state = settled;
    }
    const identity = state.identity;
    if (identity === undefined) continue;
    if (visited.has(identity)) return 'trapped';
    visited.add(identity);
  }
  return 'budget-exhausted';
}

/** Count real tab stops by attempting focus, including the root itself. */
async function countTabbable(page: Page, selector: string): Promise<number> {
  return page.evaluate(
    new Function('sel', `${PIERCE_HELPERS}
      const root = __deepQuery(sel)[0];
      if (!root) return -1;

      // Descendants must be collected THROUGH shadow boundaries.
      // \`root.querySelectorAll('*')\` stops at the first one, so a composite
      // whose items live in a shadow root reported "exactly one tab stop" —
      // certifying a roving tabindex that was entirely absent. Measured: 1
      // counted where a real tab walk found 3.
      const collect = (node) => {
        const out = [];
        for (const el of node.querySelectorAll('*')) {
          out.push(el);
          if (el.shadowRoot) out.push(...collect(el.shadowRoot));
        }
        return out;
      };

      // Re-read the candidate set on every pass.
      //
      // The list used to be snapshotted once, before any focus was attempted —
      // but the focus sweep itself is what opens a combobox popup, so a
      // composite that GROWS tab stops on focus was counted at 1 while a real
      // walk found 4. The gate created the state and then declined to look at
      // it. Iterate to a fixed point instead, bounded so a widget that adds a
      // stop on every focus cannot spin.
      const counted = new Set();
      for (let pass = 0; pass < 5; pass++) {
        const before = counted.size;
        // The root counts: an aria-activedescendant composite puts the single
        // tab stop on the container, and querying only descendants reports zero.
        for (const el of [root, ...collect(root)]) {
          if (counted.has(el)) continue;
          if (el.getAttribute && el.getAttribute('tabindex') === '-1') continue;
          if (!el.focus) continue;
          el.focus();
          const active = __deepActive();
          if (active === el) counted.add(el);
        }
        if (counted.size === before) break;
      }
      return counted.size;
    `) as (sel: string) => number,
    selector,
  );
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
  // Same shadow blindness as `countTabbable`: this could not place focus inside
  // a composite whose items live in a shadow root, so every composite scenario
  // abstained on web components.
  return page.evaluate(
    new Function('sel', `${PIERCE_HELPERS}
      const root = __deepQuery(sel)[0];
      if (!root) return false;
      const collect = (node) => {
        const out = [];
        for (const el of node.querySelectorAll('*')) {
          out.push(el);
          if (el.shadowRoot) out.push(...collect(el.shadowRoot));
        }
        return out;
      };
      for (const el of [root, ...collect(root)]) {
        if (!el.focus) continue;
        el.focus();
        if (__deepActive() === el) return true;
      }
      return false;
    `) as (sel: string) => boolean,
    composite,
  );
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
    // Wide enough to contain the ring. `outline-offset` pushes the ring away
    // from the border box, and a 6px clip missed anything held further out —
    // both screenshots came back identical and a plainly visible 3px ring was
    // reported as no focus change. Note the asymmetry that makes a too-small
    // clip pure poison: this confirmation can only turn the style prefilter's
    // `true` into `false`, so it can only ever manufacture false-FAILs.
    const PAD = 24;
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


/**
 * Does Escape provide the non-Tab exit SC 2.1.2 accepts?
 *
 * Read-only with respect to the verdict: it only ever converts a `trapped`
 * cycle into a pass for `no-keyboard-trap`, and the caller resets afterwards.
 */
/** Purely diagnostic: shapes the FAIL message, never the verdict. */
async function isModalDialog(page: Page, scope: string): Promise<boolean> {
  return page
    .locator(scope)
    .first()
    .evaluate((el) => {
      const role = el.getAttribute('role');
      return (
        el.tagName.toLowerCase() === 'dialog' ||
        el.getAttribute('aria-modal') === 'true' ||
        role === 'dialog' ||
        role === 'alertdialog'
      );
    })
    .catch(() => false);
}

/**
 * Wait for a dismissal to finish, rather than sampling once and calling it.
 *
 * `settle()` waits 150ms and one rAF; Playwright counts `opacity: 0` as
 * visible. A dialog that fades out over 300ms — MUI's default is ~195-225ms,
 * and Apex is MUI — was therefore scored as "Escape did nothing" on a correct
 * dismissal. Poll to the deadline instead of guessing a single sampling point.
 */
async function waitForDismissed(page: Page, selector: string, timeoutMs = 1500): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    const gone = await page
      .locator(selector)
      .first()
      .isHidden()
      .catch(() => true);
    if (gone) return true;
    if (Date.now() >= deadline) return false;
    await page.waitForTimeout(50);
  }
}

/**
 * Click a locator, distinguishing "the page did nothing" from "this gate could
 * not click".
 *
 * An unwrapped `.click()` threw out of the whole gate: `verify()`'s isolation
 * turned G6 inconclusive with ZERO assertion outcomes, so one obscured trigger
 * destroyed every other assertion in the spec — including unrelated ones that
 * had already been measured. At the production 30s default that also cost the
 * full timeout. `focus-moves-into-region-on-open` grew this guard in a later
 * round; it was never swept back into the two original scenarios that click.
 */
async function tryClick(page: Page, selector: string): Promise<string | undefined> {
  try {
    await page.locator(selector).first().click({ timeout: 5_000 });
    return undefined;
  } catch (err) {
    return err instanceof Error ? err.message.split('\n')[0] : String(err);
  }
}

/** Let handlers, transitions and layout settle before sampling. */
async function settle(page: Page): Promise<void> {
  await page.waitForTimeout(150);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => r(null))));
}

/**
 * Scenario contracts own an observable deadline rather than assuming that a
 * single animation frame (or a framework's transition duration) is the point
 * at which an interaction is complete.  The ordinary `settle` helper remains
 * useful for older, local probes; composed section and cancellation scenarios
 * use the waiters below because their result depends on rendered state.
 */
const SCENARIO_OBSERVATION_TIMEOUT_MS = 1_500;

async function waitForFocus(
  page: Page,
  selector: string,
  timeoutMs = SCENARIO_OBSERVATION_TIMEOUT_MS,
): Promise<boolean> {
  const deadline = Date.now() + timeoutMs;
  for (;;) {
    if (await isFocused(page, selector)) return true;
    if (Date.now() >= deadline) return false;
    await page.waitForTimeout(50);
  }
}

async function pressTabAndWaitForFocusChange(
  page: Page,
  timeoutMs = SCENARIO_OBSERVATION_TIMEOUT_MS,
): Promise<boolean> {
  const before = await page.evaluateHandle(() => document.activeElement).catch(() => undefined);
  if (!before) return false;
  const deadline = Date.now() + timeoutMs;
  try {
    await page.keyboard.press('Tab');
    for (;;) {
      const changed = await page.evaluate((prior) => document.activeElement !== prior, before).catch(() => false);
      if (changed) return true;
      if (Date.now() >= deadline) return false;
      await page.waitForTimeout(50);
    }
  } finally {
    await before.dispose();
  }
}

async function isVisible(page: Page, selector: string): Promise<boolean> {
  return page
    .locator(selector)
    .first()
    .isVisible()
    .catch(() => false);
}

type SectionNavigationContract = {
  readonly navControl: string;
  readonly section: string;
  readonly panel: string;
  readonly destination: string;
  readonly firstField: string;
  readonly collapse?: string;
  readonly initialState?: 'collapsed' | 'expanded';
  readonly collapsible: boolean;
};

type DialogCancellationContract = {
  readonly invoker: string;
  readonly dialog: string;
  readonly data: string;
  readonly navigation: string;
};

type ContractProblem = { readonly status: 'fail' | 'inconclusive'; readonly message: string };

/**
 * The composed section scenario deliberately owns the relationship between a
 * navigation control, a section and its fields. The generic open-region and
 * expanded-state checks remain generic: neither can tell which of two Forms a
 * section link reached, or whether Tab then skips to the next section.
 */
async function verifySectionNavigation(
  session: PageSession,
  id: string,
  contract: SectionNavigationContract,
  reset: () => Promise<void>,
): Promise<AssertionOutcome> {
  const initial = await inspectSectionContract(session, contract);
  if (initial) return sectionProblem(id, contract, initial);

  const nav = await readAccessibleSingle(session, contract.navControl);
  if ('problem' in nav) return sectionProblem(id, contract, nav.problem);
  if (!['button', 'link'].includes(nav.node.role) || nav.node.name.trim() === '') {
    return failed(
      id,
      `${contract.navControl} is a named button or link navigation control`,
      `accessible role/name was ${JSON.stringify(nav.node.role)} / ${JSON.stringify(nav.node.name)}`,
      [contract.navControl],
    );
  }

  const methods: ('click' | 'Enter' | 'Space')[] = ['click', 'Enter'];
  // Space is a keyboard activation requirement for button semantics. Links
  // intentionally receive Enter only; Space scrolls a normal link's page.
  if (nav.node.role === 'button') methods.push('Space');
  for (const method of methods) {
    try {
      await reset();
    } catch (err) {
      return undecided(id, `could not reset before ${method} navigation (${shortError(err)})`);
    }
    const before = await inspectSectionContract(session, contract);
    if (before) return sectionProblem(id, contract, before);
    const activation = await activateSectionNav(session.page, contract.navControl, method);
    if (activation) return undecided(id, activation);
    const landed = await assertSectionLanding(session.page, contract);
    if (landed) return sectionProblem(id, contract, landed);

    // A dynamic section can replace its heading/panel after the first visit.
    // Exercise the same control again against the new rendered nodes; a stale
    // reference that happened to receive the first focus cannot satisfy this.
    const repeated = await tryClick(session.page, contract.navControl);
    if (repeated) return undecided(id, `could not repeat navigation (${repeated})`);
    const repeatedLanding = await waitForSectionDestination(session.page, contract);
    if (repeatedLanding) return sectionProblem(id, contract, repeatedLanding);
  }

  if (contract.collapsible && contract.collapse) {
    try {
      await reset();
    } catch (err) {
      return undecided(id, `could not reset before collapse keyboard checks (${shortError(err)})`);
    }
    const open = await activateSectionNav(session.page, contract.navControl, 'Enter');
    if (open) return undecided(id, open);
    const opened = await waitForCollapseState(session.page, contract, true);
    if (opened) return sectionProblem(id, contract, opened);
    const collapse = session.page.locator(contract.collapse).first();
    await collapse.focus().catch(() => undefined);
    if (!(await isFocused(session.page, contract.collapse))) {
      return undecided(id, `${contract.collapse} could not receive focus for its Enter/Space check`);
    }
    await session.page.keyboard.press('Enter');
    const closed = await waitForCollapseState(session.page, contract, false);
    if (closed) return sectionProblem(id, contract, closed);
    await session.page.keyboard.press('Space');
    const reopened = await waitForCollapseState(session.page, contract, true);
    if (reopened) return sectionProblem(id, contract, reopened);
  }

  return passed(
    id,
    `${methods.join(', ')} navigation reached ${contract.destination}; Tab reached ${contract.firstField}` +
      (contract.collapsible ? ' and the collapse control exposed both states' : ''),
  );
}

function sectionProblem(id: string, contract: SectionNavigationContract, problem: ContractProblem): AssertionOutcome {
  return problem.status === 'inconclusive'
    ? undecided(id, problem.message)
    : failed(id, 'a complete section-navigation relationship', problem.message, [
        contract.navControl,
        contract.section,
        contract.panel,
        contract.destination,
        contract.firstField,
        ...(contract.collapse ? [contract.collapse] : []),
      ]);
}

async function inspectSectionContract(
  session: PageSession,
  contract: SectionNavigationContract,
): Promise<ContractProblem | undefined> {
  const page = session.page;
  for (const selector of [
    contract.navControl,
    contract.section,
    contract.panel,
    contract.destination,
    contract.firstField,
    ...(contract.collapse ? [contract.collapse] : []),
  ]) {
    const count = await page.locator(selector).count().catch(() => -1);
    if (count < 0) return { status: 'inconclusive', message: `could not query ${selector}` };
    if (count !== 1) {
      return {
        status: count === 0 ? 'inconclusive' : 'fail',
        message:
          count === 0
            ? `${selector} matched no element`
            : `${selector} matched ${count} elements; the declared section relationship is not unique`,
      };
    }
  }

  const structure = await page
    .locator(contract.section)
    .first()
    .evaluate(
      (section, selectors) => {
        const panel = document.querySelector(selectors.panel);
        const destination = document.querySelector(selectors.destination);
        const field = document.querySelector(selectors.firstField);
        if (!panel || !destination || !field) return null;
        return {
          panelInSection: section === panel || section.contains(panel),
          destinationInSection: section === destination || section.contains(destination),
          fieldInPanel: panel === field || panel.contains(field),
          collapseInSection: !selectors.collapse || !!section.querySelector(selectors.collapse),
          fieldEligible:
            field instanceof HTMLInputElement || field instanceof HTMLTextAreaElement ||
            field instanceof HTMLSelectElement || field.getAttribute('contenteditable') === 'true',
          destinationTag: destination.tagName.toLowerCase(),
          destinationInsideButton: !!destination.closest('button, [role="button"]'),
        };
      },
      {
        panel: contract.panel,
        destination: contract.destination,
        firstField: contract.firstField,
        collapse: contract.collapse,
      },
    )
    .catch(() => null);
  if (!structure) {
    return { status: 'inconclusive', message: 'could not inspect the section’s rendered DOM relationship' };
  }
  if (!structure.panelInSection || !structure.destinationInSection || !structure.fieldInPanel || !structure.collapseInSection) {
    return { status: 'fail', message: 'panel, destination and first field do not belong to the declared target section' };
  }
  if (!structure.fieldEligible) {
    return { status: 'fail', message: `${contract.firstField} is not an eligible form field in the target panel` };
  }
  // This is a rendered-DOM rule, deliberately before the AX read. A heading
  // nested inside a button can be flattened or retargeted differently by AX
  // implementations, but the invalid interactive nesting is deterministic.
  if (/^h[1-6]$/.test(structure.destinationTag) && structure.destinationInsideButton) {
    return { status: 'fail', message: 'a focusable heading nested inside a button cannot be a section destination' };
  }

  const destination = await readAccessibleSingle(session, contract.destination);
  if ('problem' in destination) return destination.problem;
  if (contract.collapsible && contract.collapse) {
    const collapse = await readAccessibleSingle(session, contract.collapse);
    if ('problem' in collapse) return collapse.problem;
    const isCollapseDestination = await sameElement(page, contract.destination, contract.collapse);
    const independentHeading = destination.node.role === 'heading' && !structure.destinationInsideButton;
    if (!isCollapseDestination && !independentHeading) {
      return {
        status: 'fail',
        message:
          'destination must be the declared collapse button or an independent accessible heading; a heading nested in a button is invalid',
      };
    }
    if (collapse.node.role !== 'button') {
      return { status: 'fail', message: `${contract.collapse} is not exposed as a button` };
    }
    if (destination.node.name.trim() === '' || collapse.node.name.trim() === '') {
      return { status: 'fail', message: 'destination and collapse button need non-empty accessible names' };
    }
    const initial = await page.locator(contract.collapse).first().getAttribute('aria-expanded');
    if (initial !== 'true' && initial !== 'false') {
      return { status: 'fail', message: `${contract.collapse} must expose aria-expanded="true" or "false"` };
    }
    const state = await assertCollapseState(page, contract, initial === 'true');
    if (state) return state;
    if (contract.initialState && (initial === 'true' ? 'expanded' : 'collapsed') !== contract.initialState) {
      return {
        status: 'fail',
        message: `${contract.collapse} started ${initial === 'true' ? 'expanded' : 'collapsed'}, expected ${contract.initialState}`,
      };
    }
  } else {
    if (destination.node.role !== 'heading' || structure.destinationInsideButton) {
      return { status: 'fail', message: 'a non-collapsible section requires an independent accessible heading destination' };
    }
    if (!(await isVisible(page, contract.panel))) {
      return { status: 'fail', message: `${contract.panel} is hidden although this section is declared non-collapsible` };
    }
  }
  return undefined;
}

async function activateSectionNav(page: Page, selector: string, method: 'click' | 'Enter' | 'Space'): Promise<string | undefined> {
  if (method === 'click') {
    const err = await tryClick(page, selector);
    if (err) return `could not click ${selector} (${err})`;
  } else {
    await page.locator(selector).first().focus().catch(() => undefined);
    if (!(await isFocused(page, selector))) return `${selector} could not receive focus for ${method}`;
    await page.keyboard.press(method);
  }
  return undefined;
}

async function assertSectionLanding(page: Page, contract: SectionNavigationContract): Promise<ContractProblem | undefined> {
  const destination = await waitForSectionDestination(page, contract);
  if (destination) return destination;
  for (let press = 0; press < 12; press++) {
    if (!(await pressTabAndWaitForFocusChange(page))) {
      return { status: 'fail', message: 'Tab did not move focus to another element' };
    }
    if (await isFocused(page, contract.firstField)) return undefined;
    if (await activeElementIsEligibleField(page)) {
      return {
        status: 'fail',
        message: `Tab reached an eligible field before declared first field ${contract.firstField}`,
      };
    }
    // A separate heading can precede its sibling collapse button in a section
    // header. Both are legitimate non-field stops before panel content; only
    // leaving the declared section proves the field was skipped.
    if (!(await isInside(page, contract.panel)) && !(await isInside(page, contract.section))) {
      return { status: 'fail', message: `Tab skipped ${contract.firstField} and left ${contract.section}` };
    }
  }
  return { status: 'inconclusive', message: `Tab did not reach ${contract.firstField} within the bounded traversal` };
}

async function activeElementIsEligibleField(page: Page): Promise<boolean> {
  return page
    .evaluate(() => {
      const active = document.activeElement;
      return active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement ||
        active instanceof HTMLSelectElement || active?.getAttribute('contenteditable') === 'true';
    })
    .catch(() => false);
}

async function waitForSectionDestination(
  page: Page,
  contract: SectionNavigationContract,
): Promise<ContractProblem | undefined> {
  const deadline = Date.now() + SCENARIO_OBSERVATION_TIMEOUT_MS;
  let last: ContractProblem | undefined;
  for (;;) {
    last = await assertSectionDestination(page, contract);
    if (!last) return undefined;
    if (Date.now() >= deadline) return last;
    await page.waitForTimeout(50);
  }
}

async function assertSectionDestination(page: Page, contract: SectionNavigationContract): Promise<ContractProblem | undefined> {
  if (!(await isVisible(page, contract.panel))) {
    return { status: 'fail', message: `${contract.panel} was not visible after navigation` };
  }
  if (contract.collapsible) {
    const state = await assertCollapseState(page, contract, true);
    if (state) return state;
  }
  if (!(await isFocused(page, contract.destination))) {
    return { status: 'fail', message: `focus did not land on ${contract.destination} after navigation (${await describeActiveElement(page)})` };
  }
  return undefined;
}

async function assertCollapseState(
  page: Page,
  contract: SectionNavigationContract,
  expectedOpen: boolean,
): Promise<ContractProblem | undefined> {
  const collapse = contract.collapse;
  if (!collapse) return { status: 'inconclusive', message: 'no collapse selector was supplied' };
  const locator = page.locator(collapse).first();
  const expanded = await locator.getAttribute('aria-expanded').catch(() => null);
  if (expanded !== String(expectedOpen)) {
    return { status: 'fail', message: `${collapse} reported aria-expanded=${JSON.stringify(expanded)}, expected ${JSON.stringify(String(expectedOpen))}` };
  }
  const controls = await locator.getAttribute('aria-controls').catch(() => null);
  const panelId = await page.locator(contract.panel).first().getAttribute('id').catch(() => null);
  if (!panelId || !controls || controls.trim().split(/\s+/).length !== 1 || controls.trim() !== panelId) {
    return { status: 'fail', message: `${collapse} must uniquely aria-controls the declared panel ${contract.panel}` };
  }
  const resolved = await locator
    .evaluate((element, id) => {
      const root = element.getRootNode() as Document | ShadowRoot;
      const all = root.querySelectorAll(`[id="${CSS.escape(id)}"]`);
      return { count: all.length };
    }, panelId)
    .catch(() => null);
  // The page-context identity comparison above cannot safely use a selector
  // across a shadow boundary. Count within the collapse root is the scoped ID
  // guarantee; locator equality supplies the remaining identity check.
  if (!resolved) {
    return { status: 'inconclusive', message: `${collapse} aria-controls target ${JSON.stringify(panelId)} could not be resolved in its root` };
  }
  if (resolved.count !== 1) {
    return { status: 'fail', message: `${collapse} aria-controls target ${JSON.stringify(panelId)} resolved to ${resolved.count} elements in its root, not one scoped panel` };
  }
  const same = await sameElementByIdInRoot(page, collapse, contract.panel, panelId);
  if (!same) return { status: 'fail', message: `${collapse} aria-controls resolves to a different panel than ${contract.panel}` };
  const visible = await isVisible(page, contract.panel);
  if (visible !== expectedOpen) {
    return { status: 'fail', message: `${contract.panel} was ${visible ? 'visible' : 'hidden'} while aria-expanded was ${JSON.stringify(expanded)}` };
  }
  return undefined;
}

async function waitForCollapseState(
  page: Page,
  contract: SectionNavigationContract,
  expectedOpen: boolean,
): Promise<ContractProblem | undefined> {
  const deadline = Date.now() + SCENARIO_OBSERVATION_TIMEOUT_MS;
  let last: ContractProblem | undefined;
  for (;;) {
    last = await assertCollapseState(page, contract, expectedOpen);
    if (!last) return undefined;
    if (Date.now() >= deadline) return last;
    await page.waitForTimeout(50);
  }
}

async function sameElement(page: Page, left: string, right: string): Promise<boolean> {
  const a = await page.locator(left).elementHandle();
  const b = await page.locator(right).elementHandle();
  try {
    return !!a && !!b && (await a.evaluate((el, other) => el === other, b));
  } catch {
    return false;
  } finally {
    await a?.dispose();
    await b?.dispose();
  }
}

async function sameElementByIdInRoot(page: Page, trigger: string, panel: string, id: string): Promise<boolean> {
  const panelHandle = await page.locator(panel).elementHandle();
  try {
    return !!panelHandle && (await page.locator(trigger).first().evaluate((el, args) => {
      const root = el.getRootNode() as Document | ShadowRoot;
      return root.querySelector(`[id="${CSS.escape(args.id)}"]`) === args.panel;
    }, { id, panel: panelHandle }));
  } catch {
    return false;
  } finally {
    await panelHandle?.dispose();
  }
}

async function readAccessibleSingle(
  session: PageSession,
  selector: string,
): Promise<{ readonly node: NonNullable<Awaited<ReturnType<typeof readAccessibleNodes>>['nodes'][number]['node']> } | { readonly problem: ContractProblem }> {
  const result = await readAccessibleNodes(session, selector);
  if (result.matched !== 1) {
    return { problem: { status: 'inconclusive', message: `${selector} matched ${result.matched} accessible-node candidate(s)` } };
  }
  const read = result.nodes[0];
  if (!read || read.retargeted || !read.node) {
    return { problem: { status: 'inconclusive', message: `${selector} could not be read as its own accessible node` } };
  }
  return { node: read.node };
}

async function verifyDialogCancellation(
  session: PageSession,
  id: string,
  contract: DialogCancellationContract,
  reset: () => Promise<void>,
): Promise<AssertionOutcome> {
  try {
    await reset();
  } catch (err) {
    return undecided(id, `could not reset before dialog cancellation (${shortError(err)})`);
  }
  for (const selector of [contract.invoker, contract.data, contract.navigation]) {
    const count = await session.page.locator(selector).count().catch(() => -1);
    if (count !== 1) return undecided(id, `${selector} matched ${count < 0 ? 'an unobservable number of' : count} elements`);
  }
  const initialDialogCount = await session.page.locator(contract.dialog).count().catch(() => -1);
  if (initialDialogCount < 0) return undecided(id, `could not query ${contract.dialog} before opening it`);
  if (initialDialogCount > 1) {
    return failed(id, `${contract.dialog} has one dialog instance when opened`, `found ${initialDialogCount} dialog candidates before opening`, [contract.dialog]);
  }
  if (initialDialogCount === 1 && (await isVisible(session.page, contract.dialog))) {
    return failed(id, `${contract.dialog} starts closed before cancellation is measured`, 'dialog was already visible before its declared invoker was activated', [contract.dialog]);
  }
  const dataBefore = await observableSnapshot(session.page, contract.data);
  const navigationBefore = await observableSnapshot(session.page, contract.navigation);
  if (dataBefore === undefined || navigationBefore === undefined) {
    return undecided(id, 'the declared data or navigation state could not be observed before opening the dialog');
  }
  const urlBefore = session.page.url();
  const open = await tryClick(session.page, contract.invoker);
  if (open) return undecided(id, `could not click ${contract.invoker} (${open})`);
  const opened = await waitForDialogOpened(session.page, contract.dialog);
  if (opened) return dialogProblem(id, contract, opened);
  if (!(await waitForFocusInside(session.page, contract.dialog))) {
    return failed(id, `opening ${contract.dialog} moves focus into it`, await describeActiveElement(session.page), [contract.dialog]);
  }
  await session.page.keyboard.press('Escape');
  if (!(await waitForDismissed(session.page, contract.dialog))) {
    return failed(id, `${contract.dialog} closes on Escape`, 'dialog remained visible after Escape', [contract.dialog]);
  }
  if (session.page.url() !== urlBefore) {
    return failed(id, 'Escape cancellation preserves the exact URL', `URL changed from ${urlBefore} to ${session.page.url()}`);
  }
  const dataAfter = await observableSnapshot(session.page, contract.data);
  const navigationAfter = await observableSnapshot(session.page, contract.navigation);
  if (dataAfter === undefined || navigationAfter === undefined) {
    return undecided(id, 'the declared data or navigation state could not be observed after Escape');
  }
  if (dataAfter !== dataBefore) return failed(id, 'Escape cancellation preserves observable data', 'declared data state changed', [contract.data]);
  if (navigationAfter !== navigationBefore) return failed(id, 'Escape cancellation preserves observable navigation', 'declared navigation state changed', [contract.navigation]);
  if (!(await waitForFocus(session.page, contract.invoker))) {
    return failed(id, `focus returns to ${contract.invoker} after cancellation`, await describeActiveElement(session.page), [contract.invoker]);
  }
  const reopen = await tryClick(session.page, contract.invoker);
  if (reopen) return undecided(id, `could not reopen ${contract.dialog} (${reopen})`);
  const reopened = await waitForDialogOpened(session.page, contract.dialog);
  if (reopened) return dialogProblem(id, contract, reopened);
  if (!(await waitForFocusInside(session.page, contract.dialog))) {
    return failed(id, 'the dialog reopens with focus inside it after cancellation', await describeActiveElement(session.page), [contract.dialog]);
  }
  const dataReopened = await observableSnapshot(session.page, contract.data);
  if (dataReopened !== dataBefore) return failed(id, 'reopening preserves cancelled data', 'declared data state changed on reopen', [contract.data]);
  await session.page.keyboard.press('Escape');
  if (!(await waitForDismissed(session.page, contract.dialog)) || !(await waitForFocus(session.page, contract.invoker))) {
    return failed(id, 'the reopened dialog cancels and restores focus again', await describeActiveElement(session.page), [contract.dialog, contract.invoker]);
  }
  if (session.page.url() !== urlBefore) {
    return failed(id, 'the reopened dialog cancellation preserves the exact URL', `URL changed from ${urlBefore} to ${session.page.url()}`);
  }
  const dataAfterSecondCancel = await observableSnapshot(session.page, contract.data);
  const navigationAfterSecondCancel = await observableSnapshot(session.page, contract.navigation);
  if (dataAfterSecondCancel === undefined || navigationAfterSecondCancel === undefined) {
    return undecided(id, 'the declared data or navigation state could not be observed after the reopened dialog was cancelled');
  }
  if (dataAfterSecondCancel !== dataBefore) {
    return failed(id, 'the reopened dialog cancellation preserves observable data', 'declared data state changed after the second Escape', [contract.data]);
  }
  if (navigationAfterSecondCancel !== navigationBefore) {
    return failed(id, 'the reopened dialog cancellation preserves observable navigation', 'declared navigation state changed after the second Escape', [contract.navigation]);
  }
  return passed(id, 'Escape cancelled the dialog, preserved data and navigation, restored focus, and reopened safely');
}

function dialogProblem(
  id: string,
  contract: DialogCancellationContract,
  problem: ContractProblem,
): AssertionOutcome {
  return problem.status === 'inconclusive'
    ? undecided(id, problem.message)
    : failed(id, `${contract.invoker} opens exactly one visible ${contract.dialog}`, problem.message, [contract.invoker, contract.dialog]);
}

async function waitForDialogOpened(page: Page, selector: string): Promise<ContractProblem | undefined> {
  const deadline = Date.now() + SCENARIO_OBSERVATION_TIMEOUT_MS;
  let count = -1;
  for (;;) {
    count = await page.locator(selector).count().catch(() => -1);
    if (count < 0) return { status: 'inconclusive', message: `could not query ${selector} after its invoker was activated` };
    if (count > 1) return { status: 'fail', message: `${selector} matched ${count} visible-or-hidden dialog candidates after opening` };
    if (count === 1 && (await isVisible(page, selector))) return undefined;
    if (Date.now() >= deadline) {
      return { status: 'fail', message: count === 0 ? `${selector} was never mounted by its invoker` : `${selector} did not become visible` };
    }
    await page.waitForTimeout(50);
  }
}

async function waitForFocusInside(page: Page, selector: string): Promise<boolean> {
  const deadline = Date.now() + SCENARIO_OBSERVATION_TIMEOUT_MS;
  for (;;) {
    if (await isInside(page, selector)) return true;
    if (Date.now() >= deadline) return false;
    await page.waitForTimeout(50);
  }
}

async function observableSnapshot(page: Page, selector: string): Promise<string | undefined> {
  return page
    .locator(selector)
    .first()
    .evaluate((element) => {
      if (element instanceof HTMLInputElement) return JSON.stringify({ type: 'input', value: element.value, checked: element.checked });
      if (element instanceof HTMLTextAreaElement) return JSON.stringify({ type: 'textarea', value: element.value });
      if (element instanceof HTMLSelectElement) {
        return JSON.stringify({
          type: 'select',
          value: element.value,
          selectedIndex: element.selectedIndex,
          selectedValues: Array.from(element.selectedOptions, (option) => option.value),
        });
      }
      const descendants = Array.from(element.querySelectorAll('input, textarea, select, [contenteditable="true"]')).map((control) => {
        if (control instanceof HTMLInputElement) return { type: 'input', value: control.value, checked: control.checked };
        if (control instanceof HTMLTextAreaElement) return { type: 'textarea', value: control.value };
        if (control instanceof HTMLSelectElement) {
          return {
            type: 'select',
            value: control.value,
            selectedIndex: control.selectedIndex,
            selectedValues: Array.from(control.selectedOptions, (option) => option.value),
          };
        }
        return { type: 'contenteditable', text: control.textContent ?? '' };
      });
      const navigationStates = [element, ...Array.from(element.querySelectorAll('*'))]
        .filter((node) => node.hasAttribute('href') || node.hasAttribute('aria-current') || node.hasAttribute('aria-selected'))
        .map((node) => ({
          type: node.tagName.toLowerCase(),
          href: node.getAttribute('href'),
          ariaCurrent: node.getAttribute('aria-current'),
          ariaSelected: node.getAttribute('aria-selected'),
        }));
      return JSON.stringify({ type: element.tagName.toLowerCase(), text: element.textContent ?? '', descendants, navigationStates });
    })
    .catch(() => undefined);
}

function shortError(err: unknown): string {
  return err instanceof Error ? (err.message.split('\n')[0] ?? err.message) : String(err);
}

type FailedSubmitContract =
  | { readonly ok: true; readonly targetWasFocused: boolean; readonly targetWasInvalid: boolean }
  | { readonly ok: false; readonly reason: string };

interface FailedSubmitSnapshot {
  readonly activationObserved: boolean;
  readonly targetFocused: boolean;
  readonly targetInvalid: boolean;
  readonly targetEligible: boolean;
  readonly unlistedEarlierInvalid: boolean;
  readonly firstInvalid: 'none' | 'not-observable' | 'target' | 'other';
}

/**
 * Validate the deliberately narrow MOS-1910 substrate contract before it is
 * changed. The normal Playwright locator pierces open roots, which is helpful
 * for interaction but unsafe for a relationship among a form, its submitter,
 * and a field: matches in different roots can describe unrelated controls.
 */
async function inspectFailedSubmitContract(
  page: Page,
  form: string,
  submit: string,
  errorTarget: string,
  orderedFields: string,
): Promise<FailedSubmitContract> {
  return page
    .evaluate(
      new Function('args', `${PIERCE_HELPERS}
        const [formSel, submitSel, targetSel, fieldsSel] = args;
        const one = (selector, name) => {
          const found = __deepQuery(selector);
          if (found.length !== 1) return { error: name + ' selector ' + JSON.stringify(selector) +
            ' matched ' + found.length + ' elements; it must identify exactly one' };
          return { value: found[0] };
        };
        const form = one(formSel, 'params.form');
        const submit = one(submitSel, 'params.submit');
        const target = one(targetSel, 'params.errorTarget');
        if (form.error || submit.error || target.error) return { ok: false, reason: (form.error || submit.error || target.error) };
        if (form.value.tagName !== 'FORM') return { ok: false, reason: formSel + ' is not a native <form>; this scenario only observes Enter submission of native forms' };
        const fields = __deepQuery(fieldsSel);
        if (!fields.length) return { ok: false, reason: 'params.orderedFields ' + JSON.stringify(fieldsSel) + ' matched no fields' };
        const root = form.value.getRootNode();
        if (submit.value.getRootNode() !== root || target.value.getRootNode() !== root ||
            fields.some((field) => field.getRootNode() !== root)) {
          return { ok: false, reason: 'form, submit, errorTarget, and orderedFields must resolve in one open root; closed or cross-root form relationships are unsupported' };
        }
        if (!(form.value.contains(submit.value) || submit.value.form === form.value)) {
          return { ok: false, reason: submitSel + ' is not associated with ' + formSel };
        }
        if (fields.some((field) => !form.value.contains(field))) {
          return { ok: false, reason: 'every params.orderedFields match must be a descendant of ' + formSel + '; external form-associated controls are unsupported' };
        }
        if (!fields.includes(target.value)) {
          return { ok: false, reason: targetSel + ' is not one of the explicit params.orderedFields matches' };
        }
        const marker = {
          control: submit.value,
          trustedClickObserved: false,
        };
        window.__wcagFailedSubmitActivation = marker;
        submit.value.addEventListener('click', (event) => {
          if (event.currentTarget === submit.value && event.isTrusted) marker.trustedClickObserved = true;
        }, { capture: true, once: true });
        return {
          ok: true,
          targetWasFocused: __deepActive() === target.value,
          targetWasInvalid: target.value.getAttribute('aria-invalid') === 'true',
        };
      `) as (args: readonly [string, string, string, string]) => FailedSubmitContract,
      [form, submit, errorTarget, orderedFields] as const,
    )
    .catch((error) => ({
      ok: false as const,
      reason: `failed-submit selector contract could not be inspected: ${
        error instanceof Error ? error.message.split('\n')[0] : String(error)
      }`,
    }));
}

/**
 * Read only browser-observable state. `aria-invalid="true"` is intentional:
 * constraint validity alone is often already false before a form has attempted
 * submission. The exact trusted activation marker supplies action evidence;
 * the result labels a preexisting invalid target instead of claiming Enter
 * newly exposed it. Error summaries, text, and speech belong to separate claims.
 */
async function observeFailedSubmit(
  page: Page,
  form: string,
  submit: string,
  errorTarget: string,
  orderedFields: string,
): Promise<FailedSubmitSnapshot | { readonly error: string }> {
  return page
    .evaluate(
      new Function('args', `${PIERCE_HELPERS}
        const [formSel, submitSel, targetSel, fieldsSel] = args;
        const form = __deepQuery(formSel)[0];
        const submit = __deepQuery(submitSel)[0];
        const target = __deepQuery(targetSel)[0];
        const fields = __deepQuery(fieldsSel);
        if (!form || !submit || !target || !fields.length) return { error: 'one or more failed-submit selectors no longer resolved after Enter' };
        const visible = (el) => {
          const style = getComputedStyle(el);
          const rect = el.getBoundingClientRect();
          return !el.hidden && el.getAttribute('aria-hidden') !== 'true' && style.display !== 'none' &&
            style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0;
        };
        const eligible = (el) => visible(el) && !el.disabled && el.getAttribute('aria-disabled') !== 'true';
        const invalid = (el) => el.getAttribute('aria-invalid') === 'true';
        const invalidFields = fields.filter((field) => eligible(field) && invalid(field));
        const allInvalid = Array.from(form.querySelectorAll('[aria-invalid="true"]')).filter(eligible);
        const first = invalidFields[0];
        const activation = window.__wcagFailedSubmitActivation;
        return {
          activationObserved: Boolean(activation && activation.control === submit && activation.trustedClickObserved),
          targetFocused: __deepActive() === target,
          targetInvalid: invalid(target),
          targetEligible: eligible(target),
          // Only an omitted invalid element BEFORE the nominated target can
          // falsify "target is first". Later composite fields may expose
          // aria-invalid on a role=group wrapper rather than the input-shaped
          // controls in orderedFields; rejecting those makes a correct earlier
          // target impossible to prove without broadening the selector to
          // unrelated representations. An omitted earlier control still fails.
          unlistedEarlierInvalid: allInvalid.some((field) =>
            !fields.includes(field) && !field.contains(target) &&
            Boolean(field.compareDocumentPosition(target) & Node.DOCUMENT_POSITION_FOLLOWING)),
          firstInvalid: first === undefined ? 'none' : first === target ? 'target' : 'other',
        };
      `) as (args: readonly [string, string, string, string]) => FailedSubmitSnapshot | { readonly error: string },
      [form, submit, errorTarget, orderedFields] as const,
    )
    .catch((error) => ({
      error: `failed-submit state could not be observed: ${
        error instanceof Error ? error.message.split('\n')[0] : String(error)
      }`,
    }));
}

async function waitForFailedSubmitFocus(
  page: Page,
  form: string,
  submit: string,
  errorTarget: string,
  orderedFields: string,
  timeoutMs = 1_500,
): Promise<
  | { readonly ok: true }
  | { readonly ok: false; readonly reason: string; readonly inconclusive?: boolean }
> {
  const deadline = Date.now() + timeoutMs;
  let last: FailedSubmitSnapshot | { readonly error: string } = await observeFailedSubmit(
    page,
    form,
    submit,
    errorTarget,
    orderedFields,
  );
  for (;;) {
    if ('error' in last) return { ok: false, reason: last.error };
    const correct =
      last.activationObserved && !last.unlistedEarlierInvalid && last.targetFocused &&
      last.targetInvalid && last.targetEligible && last.firstInvalid === 'target';
    if (correct) {
      // A target that receives focus for one frame and then returns it to the
      // submitter is not a usable result. Keep the predicate true through a
      // bounded second sample; a requestAnimationFrame focus still passes.
      await page.waitForTimeout(125);
      const stable = await observeFailedSubmit(page, form, submit, errorTarget, orderedFields);
      if (!('error' in stable) && stable.activationObserved && !stable.unlistedEarlierInvalid &&
          stable.targetFocused && stable.targetInvalid && stable.targetEligible &&
          stable.firstInvalid === 'target') {
        return { ok: true };
      }
      last = stable;
    }
    if (Date.now() >= deadline) break;
    await page.waitForTimeout(50);
    last = await observeFailedSubmit(page, form, submit, errorTarget, orderedFields);
  }
  if ('error' in last) return { ok: false, reason: last.error };
  if (!last.activationObserved) {
    return { ok: false, reason: `Enter did not produce a trusted activation on the exact control ${submit}; stale invalid state or unrelated focus movement is not submit-result evidence` };
  }
  if (last.unlistedEarlierInvalid) {
    return {
      ok: false,
      inconclusive: true,
      reason: 'the form contains a visible eligible aria-invalid="true" descendant before the target that is omitted by params.orderedFields; the supplied ordering is insufficient to prove which invalid field is first',
    };
  }
  if (last.firstInvalid === 'none') {
    return { ok: false, reason: 'after activation no visible eligible aria-invalid="true" field was observed, so no failed-submit error focus was established' };
  }
  if (!last.targetEligible) {
    return { ok: false, reason: `${errorTarget} is hidden, suppressed, or disabled after validation and cannot be the eligible focus target` };
  }
  if (!last.targetInvalid) {
    return { ok: false, reason: `${errorTarget} was not observed with aria-invalid="true" after activation` };
  }
  if (last.firstInvalid === 'other') {
    return { ok: false, reason: `${errorTarget} is invalid but is not the first visible eligible invalid field in params.orderedFields` };
  }
  return {
    ok: false,
    reason: last.targetFocused
      ? `${errorTarget} was focused but the failed-submit invalid-field state was not established`
      : `${errorTarget} was invalid after activation, but exact focus did not remain on it`,
  };
}

type RegionRelationship =
  | { readonly kind: 'controls'; readonly ids: readonly string[] }
  | { readonly kind: 'selector'; readonly selector: string };

type RegionObservation =
  | {
      readonly ok: true;
      readonly labels: readonly string[];
      readonly visible: readonly boolean[];
    }
  | { readonly ok: false; readonly reason: string };

async function observeRegions(
  page: Page,
  trigger: Locator,
  relationship: RegionRelationship,
): Promise<RegionObservation> {
  if (relationship.kind === 'selector') {
    const { selector } = relationship;
    try {
      const locator = page.locator(selector);
      const count = await locator.count();
      if (count !== 1) {
        return {
          ok: false,
          reason:
            count === 0
              ? `${selector} did not match a fallback region`
              : `${selector} matched ${count} regions; params.region must identify exactly one`,
        };
      }
      return { ok: true, labels: [selector], visible: [await locator.isVisible()] };
    } catch (err) {
      return {
        ok: false,
        reason:
          `${selector} could not be observed as a fallback region: ` +
          (err instanceof Error ? err.message.split('\n')[0] : String(err)),
      };
    }
  }

  if (relationship.ids.length === 0) {
    return { ok: false, reason: 'aria-controls is present but contains no ID references' };
  }

  const labels: string[] = [];
  const visible: boolean[] = [];
  try {
    for (const controlledId of relationship.ids) {
      const label = `[id="${controlledId.replace(/["\\]/g, '\\$&')}"]`;
      const count = await trigger.evaluate((element, idref) => {
        const root = element.getRootNode() as Document | ShadowRoot;
        return root.querySelectorAll(`[id="${CSS.escape(idref)}"]`).length;
      }, controlledId);
      if (count !== 1) {
        return {
          ok: false,
          reason:
            count === 0
              ? `aria-controls target ${JSON.stringify(controlledId)} did not resolve in the trigger's root`
              : `aria-controls target ${JSON.stringify(controlledId)} resolved to ${count} elements in the trigger's root`,
        };
      }

      const handle = await trigger.evaluateHandle((element, idref) => {
        const root = element.getRootNode() as Document | ShadowRoot;
        return root.querySelector(`[id="${CSS.escape(idref)}"]`);
      }, controlledId);
      try {
        const target = handle.asElement();
        if (!target) {
          return {
            ok: false,
            reason: `aria-controls target ${JSON.stringify(controlledId)} could not be observed`,
          };
        }
        labels.push(label);
        visible.push(await target.isVisible());
      } finally {
        await handle.dispose();
      }
    }
    return { ok: true, labels, visible };
  } catch (err) {
    return {
      ok: false,
      reason:
        `aria-controls targets could not be observed in the trigger's root: ` +
        (err instanceof Error ? err.message.split('\n')[0] : String(err)),
    };
  }
}

function visibilityMismatch(observation: Extract<RegionObservation, { readonly ok: true }>, expected: boolean): string | undefined {
  const index = observation.visible.findIndex((value) => value !== expected);
  if (index < 0) return undefined;
  return `${observation.labels[index]} is ${observation.visible[index] ? 'visible' : 'not visible'}`;
}

function describeRegions(observation: Extract<RegionObservation, { readonly ok: true }>): string {
  return observation.labels.length === 1
    ? observation.labels[0]!
    : `all controlled regions (${observation.labels.join(', ')})`;
}

async function waitForExpandedAgreement(
  page: Page,
  trigger: Locator,
  relationship: RegionRelationship,
  initial: string,
  timeoutMs = 1_500,
): Promise<{ readonly expanded: string | null; readonly regions: RegionObservation }> {
  const deadline = Date.now() + timeoutMs;
  let expanded = await trigger.getAttribute('aria-expanded');
  let regions = await observeRegions(page, trigger, relationship);

  for (;;) {
    if (
      expanded !== initial &&
      (expanded === 'true' || expanded === 'false') &&
      regions.ok &&
      !visibilityMismatch(regions, expanded === 'true')
    ) {
      return { expanded, regions };
    }
    if (Date.now() >= deadline) return { expanded, regions };
    await page.waitForTimeout(50);
    expanded = await trigger.getAttribute('aria-expanded');
    regions = await observeRegions(page, trigger, relationship);
  }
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

interface FocusableInGroup {
  /**
   * `null` when the element is focusable but cannot be addressed by a CSS
   * selector rooted at the group — it sits behind a shadow boundary. The
   * caller must abstain rather than skip it: dropping a focusable action
   * silently would let a group PASS while containing an action nobody looked
   * at, which is a false PASS.
   */
  readonly selector: string | null;
  readonly label: string;
}

/**
 * Keyboard-focusable elements inside a group, in document order, identified by a
 * stable selector a later Tab walk can re-target.
 *
 * Focusability is established by attempting focus (same rule as countTabbable):
 * a selector heuristic would admit `<input type="hidden">` and then abstain or
 * fail for the wrong reason.
 */
async function listFocusableInGroup(page: Page, group: string): Promise<FocusableInGroup[]> {
  return page.evaluate(
    new Function('sel', `${PIERCE_HELPERS}
      const root = __deepQuery(sel)[0];
      if (!root) return [];

      const collect = (node) => {
        const out = [];
        for (const el of node.querySelectorAll('*')) {
          out.push(el);
          if (el.shadowRoot) out.push(...collect(el.shadowRoot));
        }
        return out;
      };

      const found = [];
      const seen = new Set();
      for (const el of [root, ...collect(root)]) {
        if (seen.has(el)) continue;
        if (el.getAttribute && el.getAttribute('tabindex') === '-1') continue;
        if (!el.focus) continue;
        el.focus();
        const active = __deepActive();
        if (active !== el) continue;
        seen.add(el);

        let selector;
        if (el.id) {
          selector = '#' + CSS.escape(el.id);
        } else {
          // Fall back to a :nth-child path down from the group.
          //
          // This MUST be valid CSS. The previous fallback emitted Playwright's
          // own '>> nth=' engine syntax, which only the Playwright side
          // understands: isFocused() and readCdpDescription() re-evaluate the
          // selector in the page with querySelectorAll, where it throws
          // SyntaxError and is swallowed by a catch. The measured effect was
          // that every focusable element WITHOUT a DOM id abstained with
          // "could not be focused" even while genuinely focused — so this
          // scenario could only ever decide id-bearing markup, which the
          // fixtures all are and real component output almost never is.
          // It was also wrong for shadow content, where indexOf returned -1
          // and produced 'nth=-1'.
          const path = [];
          let node = el;
          while (node && node !== root) {
            const parent = node.parentElement;
            // No parentElement means a shadow boundary (or a detached node);
            // a path from the light-DOM group cannot address it.
            if (!parent) break;
            const index = Array.prototype.indexOf.call(parent.children, node) + 1;
            path.unshift(node.tagName.toLowerCase() + ':nth-child(' + index + ')');
            node = parent;
          }
          if (node !== root) {
            // Not addressable from the group root (a shadow boundary). Report
            // it with a null selector so the caller ABSTAINS. Emitting a
            // best-guess selector could resolve to a different element, and
            // silently skipping it would let the group PASS with an action
            // nobody measured — the previous code abstained here, and turning
            // an abstention into a PASS is the one direction that is never safe.
            selector = null;
          } else {
            selector = path.length ? sel + ' > ' + path.join(' > ') : sel;
          }
        }

        const name =
          el.getAttribute('aria-label') ||
          el.getAttribute('name') ||
          (el.id ? '#' + el.id : null) ||
          el.tagName.toLowerCase();
        found.push({ selector, label: String(name) });
      }
      return found;
    `) as (sel: string) => FocusableInGroup[],
    group,
  );
}

/**
 * CDP accessible description of the element `selector` matches, or `undefined`
 * when this gate could not look. An absent description is returned as `''` so
 * the caller can FAIL rather than abstain — a dangling aria-describedby is
 * exactly that case.
 */
async function readCdpDescription(
  session: PageSession,
  selector: string,
): Promise<string | undefined> {
  const result = await readAccessibleNodes(session, selector, { preferCdp: true });
  if (result.matched === 0) return undefined;
  if (result.route !== 'cdp-ax-tree' || result.downgradeReason) return undefined;
  const read = result.nodes[0];
  if (!read || read.retargeted || !read.node) return undefined;
  return read.node.description ?? '';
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
