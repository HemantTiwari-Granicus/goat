import { createRequire } from 'node:module';
import { readFileSync } from 'node:fs';
import { assertionsOfKind, type AssertionSpec, type SetupStep } from '@wcag-bot/assertion-spec';
import type { Page } from 'playwright';
import type { Gate, GateContext, GateResult, AssertionOutcome } from '../types.js';
import type { PageSession } from '../substrate/playwright.js';
import { applySetup } from '../substrate/playwright.js';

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

      for (const assertion of assertionsOfKind(ctx.spec, 'announcement')) {
        await opts.reset();
        // A load failure is infrastructure, not evidence: let it throw so the
        // gate runner reports INCONCLUSIVE rather than a spurious FAIL.
        await ensureLoaded(session.page);
        outcomes.push(
          await runAnnouncement(
            session.page,
            assertion.id,
            ctx.spec.target.selector,
            assertion.steps,
            assertion.expectPhrases,
          ),
        );
      }

      return {
        gate: 'G3',
        status: outcomes.some((o) => o.status === 'fail') ? 'fail' : 'pass',
        assertions: outcomes,
        durationMs: Date.now() - started,
      };
    },
  };
}

async function runAnnouncement(
  page: Page,
  id: string,
  container: string,
  steps: readonly SetupStep[],
  expectPhrases: readonly string[],
): Promise<AssertionOutcome> {
  const started = await page.evaluate(async (sel) => {
    const root = document.querySelector(sel);
    if (!root) return { ok: false as const, reason: `no element matched ${sel}` };
    const vsr = (window as unknown as { __vsr: { virtual: VirtualLike } }).__vsr;
    // Do NOT clear the log after start(): entering the container is itself an
    // announcement ("navigation, Primary"), and structural boundary
    // announcement is the main reason this gate exists. Clearing here discarded
    // the very evidence the assertion asks about.
    await vsr.virtual.start({ container: root, displayCursor: false });
    return { ok: true as const };
  }, container);

  if (!started.ok) {
    return { assertionId: id, status: 'fail', reason: started.reason, expected: expectPhrases };
  }

  try {
    // Steps drive the widget the same way the substrate driver does, so a
    // stateful announcement (a live region firing, a dialog opening) can be
    // reached rather than only the at-rest reading.
    await applySetup(page, steps);

    const walk = await page.evaluate(async () => {
      const vsr = (window as unknown as { __vsr: { virtual: VirtualLike } }).__vsr;
      // The virtual cursor WRAPS at the end of the container and keeps going, so
      // the library's own spokenPhraseLog accumulates laps. Reading it wholesale
      // makes any ordering assertion vacuous — every phrase eventually follows
      // every other one. Build the log from the walk itself, one entry per step,
      // stopping the moment a node repeats.
      const seen = new Set<string>();
      const log: string[] = [];
      let completed = false;
      // The container's own entry announcement precedes the first next().
      const entryNode = vsr.virtual.activeNode;
      const entry = await vsr.virtual.lastSpokenPhrase();
      if (entry) log.push(entry);

      for (let i = 0; i < 500; i++) {
        await vsr.virtual.next();
        const node = vsr.virtual.activeNode;
        if (!node) {
          completed = true;
          break;
        }
        const phrase = await vsr.virtual.lastSpokenPhrase();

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
        // the wrap is still detected.
        const stamped = node as unknown as Record<string, string | undefined>;
        stamped['__vsrStamp'] ??= `v${i}`;
        const identity = `${stamped['__vsrStamp']!}::${phrase}`;
        if (seen.has(identity)) {
          completed = true;
          break;
        }
        seen.add(identity);

        // The container's entry announcement and its first walked step are the
        // same utterance when the container IS the element under test. Logging
        // both invented a second piece of evidence that never happened, and
        // gave multi-phrase assertions a phantom line to match against.
        if (i === 0 && node === entryNode && phrase === entry) continue;
        log.push(phrase);
      }
      return { log, completed };
    });

    if (!walk.completed) {
      // A partial reading cannot support an ordering claim.
      return {
        assertionId: id,
        status: 'inconclusive',
        expected: expectPhrases,
        actual: walk.log,
        reason: 'the virtual cursor did not complete a full pass within its budget',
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

    return missing.length === 0
      ? {
          assertionId: id,
          status: 'pass',
          expected: expectPhrases,
          actual: log,
        }
      : {
          assertionId: id,
          status: 'fail',
          expected: expectPhrases,
          actual: log,
          reason: `not announced, or announced out of order: ${missing.map((m) => JSON.stringify(m)).join(', ')}`,
        };
  } finally {
    await page
      .evaluate(async () => {
        const vsr = (window as unknown as { __vsr: { virtual: VirtualLike } }).__vsr;
        await vsr.virtual.stop();
      })
      .catch(() => {});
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
  for (let i = from; i + want.length <= segs.length; i++) {
    if (want.every((w, k) => segs[i + k] === w)) return i;
  }
  return -1;
}

/** How many segments a phrase occupies, for advancing the cursor. */
function segmentSpan(phrase: string): number {
  return phrase.split(',').length;
}
