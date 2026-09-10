import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import {
  assertionsOfKind,
  hasBlankPhraseSegment,
  type AssertionSpec,
  type SetupStep,
} from '@wcag-bot/assertion-spec';
import type { ElementHandle, Page } from 'playwright';
import type { Gate, GateContext, GateResult, AssertionOutcome } from '../types.js';
import type { PageSession } from '../substrate/playwright.js';
import { applySetup } from '../substrate/playwright.js';
// Every match must satisfy the assertion, collapsed the same way G2a, G2b and G4
// collapse theirs — see the loop in `run` for why this gate now reads all of
// them instead of `elementHandles()[0]`.
import { collapseNodes } from './collapse.js';

/**
 * G3 — screen-reader simulator.
 *
 * Produces an ordered announcement log without running NVDA, JAWS or VoiceOver.
 * Only 17 of 395 ARIA-AT priority-1 assertions need this at all, and they reduce
 * to three behaviours: structural boundary announcement, reading-cursor
 * containment at a modal boundary, and live-region modelling.
 *
 * That small surface is deliberate insurance. `@guidepup/virtual-screen-reader`
 * has not shipped in over a year, and three behaviours is a reimplementation
 * rather than a rewrite if it goes unmaintained — so the dependency is confined
 * behind this gate and nothing else imports it.
 *
 * Note what this gate does and does not prove. The simulator is an independent
 * JS reimplementation of accname/ARIA semantics, not a recording of a real
 * screen reader. A green result is cross-implementation spec conformance, not
 * "NVDA said this".
 */

const require_ = createRequire(import.meta.url);

let cachedBundle: string | undefined;

/**
 * Load the simulator's browser build from node_modules and rewrite its ESM
 * export clause into a window assignment.
 *
 * Deliberately not fetched from a CDN, which is the only pattern the upstream
 * docs show: a network dependency inside the oracle makes verdicts irreproducible
 * and couples CI to a third-party host's uptime.
 */
function loadBundle(): string {
  if (cachedBundle) return cachedBundle;
  const entry = require_.resolve('@guidepup/virtual-screen-reader/browser.js');
  const source = readFileSync(entry, 'utf8');

  // The bundle ends with `export{Uo as Virtual,X$ as virtual}` — minified local
  // names, so the public identifiers are not bindings we can reference directly.
  // Parse the clause rather than hard-coding a minified name that changes on
  // every upstream release.
  const rewritten = source.replace(/export\s*\{([^}]*)\}\s*;?/g, (_m, clause: string) => {
    const pairs = clause
      .split(',')
      .map((part) => {
        const [local, exported] = part.split(/\s+as\s+/).map((x) => x.trim());
        if (!local) return undefined;
        return `${JSON.stringify(exported ?? local)}:${local}`;
      })
      .filter(Boolean);
    return `window.__vsr={${pairs.join(',')}};`;
  });

  if (!rewritten.includes('window.__vsr=')) {
    throw new Error(
      'virtual-screen-reader bundle shape changed: no export clause found to rewrite',
    );
  }
  cachedBundle = rewritten;
  return rewritten;
}

async function ensureLoaded(page: Page): Promise<void> {
  const present = await page.evaluate(() => '__vsr' in window);
  if (present) return;
  await page.addScriptTag({ content: loadBundle(), type: 'module' });
  await page.waitForFunction(() => '__vsr' in window, undefined, { timeout: 10_000 });
}

export interface SimulatorGateOptions {
  /** Restore the page between assertions — this gate drives the page. */
  readonly reset: () => Promise<void>;
  /**
   * Maximum public cursor advances per container. The production default is
   * deliberately generous; callers with a bounded fixture can lower it to
   * prove exhaustion without spending a full suite timeout on inert nodes.
   */
  readonly maxWalkSteps?: number;
}

export function createSimulatorGate(session: PageSession, opts: SimulatorGateOptions): Gate {
  return {
    id: 'G3',
    // Navigating the virtual cursor and triggering setup steps changes focus and
    // page state, so this must not run before a read-only gate.
    mutatesPage: true,

    appliesTo(spec: AssertionSpec) {
      return assertionsOfKind(spec, 'announcement').length > 0;
    },

    async run(ctx: GateContext): Promise<GateResult> {
      const started = Date.now();
      const outcomes: AssertionOutcome[] = [];
      const container = ctx.spec.target.selector;
      const requestedMaxWalkSteps = opts.maxWalkSteps;
      const maxWalkSteps =
        typeof requestedMaxWalkSteps === 'number' &&
        Number.isSafeInteger(requestedMaxWalkSteps) &&
        requestedMaxWalkSteps > 0
          ? requestedMaxWalkSteps
          : 500;

      for (const assertion of assertionsOfKind(ctx.spec, 'announcement')) {
        await opts.reset();
        // A load failure is infrastructure, not evidence: let it throw so the
        // gate runner reports INCONCLUSIVE rather than a spurious FAIL.
        await ensureLoaded(session.page);

        // EVERY match, not the first — the decision D4 left open, taken here.
        //
        // The virtual cursor reads one container, and this gate used to read
        // `elementHandles()[0]` and report the assertion's verdict from it. That
        // is D1's shape on a different gate: a selector matching three regions
        // where only the first announces correctly came back PASS, and the other
        // two were certified having never been read. G3 printing no count does
        // not change what the verdict claims — the assertion is about the
        // selector, and the selector matched three.
        //
        // So it is conjunctive, exactly as G2a, G2b and G4 are, and it collapses
        // through the same `collapseNodes`. A reset precedes every container
        // because this gate drives the page: `applySetup` clicks, and the
        // Walk identity is kept in the browser evaluation below. It is local to
        // this traversal, so a node seen while reading one container cannot
        // affect another container after the reset.
        const matched = await countContainers(session.page, container);
        if (matched < 0) {
          outcomes.push({
            assertionId: assertion.id,
            status: 'inconclusive',
            expected: assertion.expectPhrases,
            reason: `could not resolve the container selector ${container}`,
          });
          continue;
        }
        if (matched === 0) {
          // ABSTAIN, never fail. Every other gate treats a missing element as
          // "I could not look"; only this one called it a defect.
          outcomes.push({
            assertionId: assertion.id,
            status: 'inconclusive',
            expected: assertion.expectPhrases,
            reason:
              `${container} matched no element, so no announcement could be read. A missing ` +
              `container is not evidence of a defect.`,
          });
          continue;
        }

        const perContainer: AssertionOutcome[] = [];
        for (let index = 0; index < matched; index++) {
          if (index > 0) {
            await opts.reset();
            await ensureLoaded(session.page);
            // The reset re-renders, and a page that renders a different number
            // of containers the second time round means the index this loop is
            // about to read no longer denotes the same region. Abstain rather
            // than read whatever is now in that slot.
            const again = await countContainers(session.page, container);
            if (again !== matched) {
              perContainer.push({
                assertionId: assertion.id,
                status: 'inconclusive',
                expected: assertion.expectPhrases,
                reason:
                  `${container} matched ${matched} element(s) before the reset and ${again} ` +
                  `after it, so container ${index} is no longer the same region — this gate ` +
                  `cannot say which one it would have read`,
              });
              continue;
            }
          }
          perContainer.push(
            await runAnnouncement(
              session.page,
              assertion.id,
              container,
              assertion.steps,
              assertion.expectPhrases,
              index,
              matched,
              maxWalkSteps,
            ),
          );
        }
        outcomes.push(collapseNodes(assertion.id, perContainer));
      }

      return {
        gate: 'G3',
        // Deliberately the same `some(fail) ? 'fail' : 'pass'` every sibling gate
        // uses, even though an all-abstaining run now reaches it. Reporting
        // `inconclusive` here would route a stale selector into `computeVerdict`
        // step 1 — "gate G3 could not run … infrastructure failure — escalate
        // rather than retry" — which is the wrong diagnosis and would also
        // discard other gates' evidence. Step 4 already blocks the PASS and
        // names the real cause per assertion, so the abstention is not lost.
        status: outcomes.some((o) => o.status === 'fail') ? 'fail' : 'pass',
        assertions: outcomes,
        durationMs: Date.now() - started,
      };
    },
  };
}

/**
 * How many elements the container selector matches, or `-1` if the selector
 * could not be used at all.
 *
 * `-1` rather than `0`: "I could not run this selector" and "this selector
 * matches nothing" need different sentences, and collapsing them is how a
 * failure to look becomes a statement about the page. Playwright's locator
 * pierces open shadow roots, which `document.querySelectorAll` does not — the
 * false-FAIL D4 closed.
 */
async function countContainers(page: Page, container: string): Promise<number> {
  try {
    return await page.locator(container).count();
  } catch {
    return -1;
  }
}

async function runAnnouncement(
  page: Page,
  id: string,
  container: string,
  steps: readonly SetupStep[],
  expectPhrases: readonly string[],
  index: number,
  matched: number,
  maxWalkSteps: number,
): Promise<AssertionOutcome> {
  // ---- guard the phrases HERE, not only in the schema -------------------------
  //
  // `parseSpec` rejects a blank segment now, but the repo's own record is that
  // hand-built specs reach gates unvalidated — that is how `expect: { checked:
  // true }` passed against an unchecked element, and the lesson written down
  // from it is "guards belong in the gate, not in a validator that is not on
  // the path".
  //
  // The predicate is imported rather than restated: the schema saying `min(1)`
  // while this file normalised with `trim()` is precisely how `' '` became an
  // assertion that could not fail. Measured as a PASS against the announcement
  // "link, Ada, , Lovelace", whose empty middle segment the empty needle
  // matched.
  //
  // A malformed spec abstains rather than throwing: a caller error is "I could
  // not look", and a crash here would take down the gates that could still see.
  const blank = expectPhrases.filter(hasBlankPhraseSegment);
  if (blank.length > 0) {
    return {
      assertionId: id,
      status: 'inconclusive',
      expected: expectPhrases,
      reason:
        `expectPhrases contains ${blank.map((p) => JSON.stringify(p)).join(', ')}, which has a ` +
        `segment that is empty or whitespace-only. Announcements are matched as whole ` +
        `comma-delimited segments, so an empty segment matches an empty announcement segment ` +
        `and the assertion cannot fail.`,
    };
  }

  // ---- resolve the container, piercing shadow roots ---------------------------
  //
  // Was `document.querySelector`, which does not pierce. Combined with the FAIL
  // below, that made G3 the ONE gate reporting a defect because it could not
  // find the element — a confident false-FAIL on any web component, which is
  // the first adopter's surface, sending a fixer to rewrite correct code.
  //
  // Playwright's locator pierces open shadow roots properly. Re-running the
  // selector at each shadow root does not: `#host .thing`, the shape every real
  // spec uses, never matches when re-rooted inside the shadow tree — the
  // measured flaw in G2b's first attempt. G8 already uses the locator for this
  // reason; use it rather than reimplementing it.
  //
  // The caller has already counted the matches and resets between them; this
  // reads the one it was asked for. Reading `[0]` and reporting the assertion's
  // verdict from it is D1's shape on this gate — three regions where only the
  // first announces correctly came back PASS, the other two certified unread.
  let roots: ElementHandle<Node>[] | null;
  try {
    roots = await page.locator(container).elementHandles();
  } catch {
    // An unparseable or unusable selector is "I could not look" too.
    roots = null;
  }
  if (roots === null) {
    return {
      assertionId: id,
      status: 'inconclusive',
      expected: expectPhrases,
      reason: `could not resolve the container selector ${container}`,
    };
  }
  if (roots.length !== matched) {
    // The count moved between the caller's read and this one, so the index no
    // longer denotes the region the caller meant.
    await Promise.all(roots.map((h) => h.dispose().catch(() => {})));
    return {
      assertionId: id,
      status: 'inconclusive',
      expected: expectPhrases,
      reason:
        `${container} matched ${matched} element(s) when this assertion was planned and ` +
        `${roots.length} when it was read, so element ${index} is not known to be the same ` +
        `region — a moving target is "I could not look", not evidence`,
    };
  }
  const root = roots[index]!;

  try {
    await page.evaluate(async (node) => {
      const vsr = (window as unknown as { __vsr: { virtual: VirtualLike } }).__vsr;
      // Do NOT clear the log after start(): entering the container is itself an
      // announcement ("navigation, Primary"), and structural boundary
      // announcement is the main reason this gate exists. Clearing here discarded
      // the very evidence the assertion asks about.
      await vsr.virtual.start({ container: node, displayCursor: false });
    }, root);
    // Steps drive the widget the same way the substrate driver does, so a
    // stateful announcement (a live region firing, a dialog opening) can be
    // reached rather than only the at-rest reading.
    await applySetup(page, steps);

    const walk = await page.evaluate(async ([containerNode, walkBudget]) => {
      const vsr = (window as unknown as { __vsr: { virtual: VirtualLike } }).__vsr;
      // The virtual cursor WRAPS at the end of the container and keeps going, so
      // the library's own spokenPhraseLog accumulates laps. Reading it wholesale
      // makes any ordering assertion vacuous — every phrase eventually follows
      // every other one. Build the log from the walk itself, one entry per step,
      // stopping the moment the cursor returns to an already-read node event.
      // A node can legitimately appear more than once in a pass: structural
      // elements have distinct opening and closing announcements. The event is
      // therefore the node plus the utterance for that navigation phase. A
      // WeakMap keeps the node identity private to this walk; mutating a page
      // node with an expando leaks instrumentation into the page and can
      // collide with an application-owned property.
      const seenEvents = new WeakMap<Node, Set<string>>();
      const hasSeen = (node: Node, event: string): boolean => {
        let events = seenEvents.get(node);
        if (!events) {
          events = new Set<string>();
          seenEvents.set(node, events);
        }
        if (events.has(event)) return true;
        events.add(event);
        return false;
      };
      const log: string[] = [];
      let completed = false;
      let incompleteReason: string | undefined;

      // VSR rebuilds its private accessibility tree after DOM mutations. Its
      // public API exposes only the DOM node and utterance, so a tree rebuild
      // later in the walk can look exactly like a return to a prior cursor
      // event. Treat changes to the readable surface as incomplete instead of
      // guessing that the repeated event is a completed lap.
      //
      // Observe the container and every currently reachable open shadow root.
      // Newly reachable open roots are also a surface change. Closed roots are
      // not observable from page JavaScript, so this is deliberately not a
      // claim of closed-shadow coverage.
      let surfaceChanged = false;
      const observedRoots = new Set<Node>();
      const observer = new MutationObserver((records) => {
        if (records.length > 0) surfaceChanged = true;
      });
      const observeReachableRoots = (node: Node, initial: boolean): void => {
        if (observedRoots.has(node)) return;
        if (!initial) surfaceChanged = true;
        observedRoots.add(node);
        observer.observe(node, { subtree: true, childList: true, attributes: true, characterData: true });

        const parent = node as ParentNode;
        const elements: Element[] = [];
        if (node instanceof Element) elements.push(node);
        if ('querySelectorAll' in parent) elements.push(...Array.from(parent.querySelectorAll('*')));
        for (const element of elements) {
          if (element.shadowRoot) observeReachableRoots(element.shadowRoot, initial);
        }
      };
      const changedDuringWalk = (): boolean => {
        observeReachableRoots(containerNode, false);
        if (observer.takeRecords().length > 0) surfaceChanged = true;
        return surfaceChanged;
      };
      const stopForSurfaceChange = (): boolean => {
        if (!changedDuringWalk()) return false;
        incompleteReason =
          'the readable DOM changed while the virtual cursor was walking, so a complete pass could not be established';
        return true;
      };
      const completeIfSurfaceStable = (): void => {
        // Completion is a claim about the entire transcript. This synchronous
        // final drain must follow the last awaited VSR read; otherwise a
        // mutation that occurs while reading the final phrase can make a stale
        // repeated event look like a completed lap.
        if (!stopForSurfaceChange()) completed = true;
      };
      observeReachableRoots(containerNode, true);

      // The container's own entry announcement precedes the first next().
      const entryNode = vsr.virtual.activeNode;
      const entry = await vsr.virtual.lastSpokenPhrase();
      // Seed the entry event before walking. Without this, the first lap back
      // to the entry becomes new evidence and can make reversed-order phrases
      // pass. An empty phrase is still an event, even though it is not useful
      // assertion evidence.
      if (entryNode) hasSeen(entryNode, entry);
      if (entry) log.push(entry);
      let leftEntryNode = false;
      let resynchronisedEntry = false;

      try {
        for (let i = 0; i < walkBudget; i++) {
          await vsr.virtual.next();
          // Drain MutationObserver records after the navigation call and
          // before accepting a repeated event as wraparound. `next()` yields,
          // so delayed app work that rebuilds VSR's tree is visible here.
          if (stopForSurfaceChange()) break;
          const node = vsr.virtual.activeNode;
          if (!node) {
            completeIfSurfaceStable();
            break;
          }
          const phrase = await vsr.virtual.lastSpokenPhrase();
          // `lastSpokenPhrase()` also yields. Do not accept a repeated event
          // until this post-read drain establishes that no mutation raced it.
          if (stopForSurfaceChange()) break;

          // Identity is (node, announcement), NOT node alone.
          //
          // A structured element is visited twice — once opening ("paragraph"),
          // once closing ("end of paragraph") — on the SAME node. Keying on the
          // node alone made that second visit look like a wrap-around, so the
          // walk broke at the first nested block element and reported itself
          // COMPLETE. Measured: 5 of 11 announcements read on a landmark
          // fixture, with `completed: true`, which made the partial-walk guard
          // below unreachable. That is verbatim the failure G6 records at
          // `behavior.ts:19-21` ("reported PASS when the walk was truncated").
          //
          // A genuine lap repeats both the node and what was said about it, so
          // the wrap is still detected before its duplicate reaches the log.
          //
          // There is one lifecycle exception. Setup can focus the entry node and
          // mutate its accessibility state before this walk begins. VSR keeps its
          // prior internal accessibility record until next() rebuilds the tree.
          // If the updated record happens to speak the same phrase, its first
          // next() returns the same DOM node and utterance without moving around
          // the container. That is a re-synchronisation, not wraparound. The
          // public API exposes the DOM node and speech, but not VSR's internal
          // accessibility-record identity, so permit one such pre-departure
          // repeat. A second repeat before any departure is incomplete rather
          // than a fabricated completed pass.
          if (hasSeen(node, phrase)) {
            if (node === entryNode && !leftEntryNode) {
              if (resynchronisedEntry) {
                incompleteReason =
                  'the virtual cursor repeated its entry node before advancing, so its traversal state could not be established';
                break;
              }
              resynchronisedEntry = true;
              continue;
            }
            completeIfSurfaceStable();
            break;
          }

          if (node !== entryNode) leftEntryNode = true;

          log.push(phrase);
        }
      } finally {
        observer.disconnect();
      }
      return { log, completed, incompleteReason };
    }, [root, maxWalkSteps] as const);

    if (!walk.completed) {
      // A partial reading cannot support an ordering claim.
      return {
        assertionId: id,
        status: 'inconclusive',
        expected: expectPhrases,
        actual: walk.log,
        reason: walk.incompleteReason ?? 'the virtual cursor did not complete a full pass within its budget',
      };
    }
    const log = walk.log;

    // Order matters: a screen reader announcing name before role, or a boundary
    // after the item it contains, is a different experience even with the same
    // words present.
    // Order matters WITHIN a line as well as across lines.
    //
    // The cursor used to advance past the whole matched LINE, so two phrases
    // belonging to one announcement could never both match. That broke the
    // gate in both directions at once: the canonical ARIA-AT triple
    // (role + name + state) FAILed on completely correct markup, and each
    // phrase was pushed onto the NEXT element's announcement — so "Lettuce"
    // plus "checked" was satisfied by Lettuce's name and *Tomato's* state,
    // re-opening at log level the exact inversion `announces()` closed at line
    // level. On that fixture the false claim PASSed and the true one FAILed.
    const missing: string[] = [];
    let line = 0;
    let seg = 0;
    for (const phrase of expectPhrases) {
      let found = false;
      for (let i = line; i < log.length; i++) {
        const at = findSegments(log[i]!, phrase, i === line ? seg : 0);
        if (at === -1) continue;
        line = i;
        seg = at + segmentSpan(phrase);
        found = true;
        break;
      }
      if (!found) missing.push(phrase);
    }

    // Which region this outcome is about. With one match the selector IS the
    // region and the message stays exactly as it was; with several, a bare
    // "not announced" would leave a fixer with no way to know which of them.
    const where = matched === 1 ? container : `${container} >> nth=${index}`;

    return missing.length === 0
      ? {
          assertionId: id,
          status: 'pass',
          expected: expectPhrases,
          actual: log,
          nodes: [{ selector: where }],
        }
      : {
          assertionId: id,
          status: 'fail',
          expected: expectPhrases,
          actual: log,
          reason:
            (matched === 1 ? '' : `${where}: `) +
            `not announced, or announced out of order: ${missing.map((m) => JSON.stringify(m)).join(', ')}`,
          nodes: [{ selector: where }],
        };
  } finally {
    await page
      .evaluate(async () => {
        const vsr = (window as unknown as { __vsr: { virtual: VirtualLike } }).__vsr;
        await vsr.virtual.stop();
      })
      .catch(() => {});
    // Every handle, not just the one that was read: `elementHandles()` retains
    // all of them in the browser, and this gate runs once per assertion.
    await Promise.all(roots.map((h) => h.dispose().catch(() => {})));
  }
}

/** The slice of the simulator's API this gate uses. */
interface VirtualLike {
  start(opts: { container: Node; displayCursor?: boolean }): Promise<void>;
  stop(): Promise<void>;
  next(): Promise<void>;
  lastSpokenPhrase(): Promise<string>;
  spokenPhraseLog(): Promise<string[]>;
  /** The node the virtual cursor currently sits on; used to detect a full pass. */
  readonly activeNode: Node | null;
}

/**
 * Does this announcement convey `phrase`?
 *
 * Substring matching is unsafe here in the worst possible way: expecting
 * "checked" matched the announcement "checkbox, Lettuce, not checked", so a gate
 * whose entire purpose is verifying what a screen reader says passed an
 * assertion that a checkbox was checked against one announcing the opposite.
 *
 * Announcements are comma-delimited segments ("role, name, state"), so a phrase
 * must match the whole announcement or one whole segment of it.
 */
export function announces(line: string, phrase: string): boolean {
  return findSegments(line, phrase, 0) !== -1;
}

const normSeg = (s: string) => s.trim().toLowerCase().replace(/\s+/g, ' ');

/**
 * Where `phrase` starts in `line`, as a segment index at or after `from`, or -1.
 *
 * Matching is on whole comma-delimited segments — substring matching made
 * `"checked"` match `"…, not checked"`, so the gate for verifying what a screen
 * reader says passed the exact opposite of the truth.
 *
 * A phrase may span SEVERAL consecutive segments. Requiring it to be exactly
 * one made any accessible name containing a comma unverifiable unless it was
 * the entire announcement: `"Smith, John"` in
 * `"link, Smith, John, current page"` did not match, and neither did
 * `"checked, mixed"`.
 */
function findSegments(line: string, phrase: string, from: number): number {
  const segs = line.split(',').map(normSeg);
  const want = phrase.split(',').map(normSeg);
  if (want.length === 0) return -1;
  // An empty needle segment matches an empty announcement segment, and real
  // announcements have those — `"link, Ada, , Lovelace"` is what
  // `${first}, ${middle}, ${last}` renders with no middle name. So `' '` was an
  // assertion that could not fail, and it PASSed.
  //
  // The schema and the gate both reject such a phrase before reaching here; this
  // is the third layer, and the one that also covers the exported `announces()`,
  // which anything may call. Whole-segment matching is untouched for every valid
  // phrase — the `"checked"` / `"…, not checked"` inversion stays closed.
  if (want.some((w) => w === '')) return -1;
  for (let i = from; i + want.length <= segs.length; i++) {
    if (want.every((w, k) => segs[i + k] === w)) return i;
  }
  return -1;
}

/** How many segments a phrase occupies, for advancing the cursor. */
function segmentSpan(phrase: string): number {
  return phrase.split(',').length;
}
