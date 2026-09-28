import { describe, it, expect, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { withSpecId, type AssertionSpec, type Assertion } from '@wcag-bot/assertion-spec';
import {
  PlaywrightSubstrate,
  createBehaviorGate,
  verify,
  type EngineName,
  type PageSession,
} from '../src/index.js';

/**
 * A0 — a Tab the engine ignored is not evidence about the markup.
 *
 * Firefox headless never moves focus off the document's LAST tab stop. The trap
 * walk saw focus land on a node it had already visited, called that a closed
 * cycle, and both scenarios that read the cycle produced a confident wrong
 * answer:
 *
 *  - `no-keyboard-trap` FAILED correct markup. Measured on three plain buttons
 *    with no script on the page.
 *  - `focus-trapped-in-dialog` PASSED a region with no containment whatsoever —
 *    a false PASS, the direction calibration exists to protect, and one
 *    calibration cannot see because calibration runs on Chromium.
 *
 * The recorded scope of this defect was wrong twice over, and both corrections
 * matter. It is not confined to `body` scope: it fires for ANY scope containing
 * the document's last tab stop, which for a component harness — where the
 * component is rendered with nothing after it — is the ordinary case. And the
 * key IS delivered; a `keydown` for Tab arrives at the page, not cancelled.
 * Firefox's focus manager simply declines to act on it, so "the engine did not
 * deliver the key" names the wrong mechanism.
 *
 * These tests are the standing guard, and they are deliberately expensive: the
 * conclusions are statements about engines, so they are measured on every
 * engine rather than asserted from one.
 */

const here = dirname(fileURLToPath(import.meta.url));
const fixture = (name: string) => pathToFileURL(join(here, 'fixtures', name)).href;

const CLEAN = fixture('engine-tab.html');
const TRAP = fixture('engine-tab-trap.html');
const REFOCUS = fixture('engine-tab-refocus.html');
const SUPPRESS = fixture('engine-tab-suppress.html');

const ENGINES: readonly EngineName[] = ['chromium', 'firefox', 'webkit'];

type Scenario = 'no-keyboard-trap' | 'focus-trapped-in-dialog';
type Verdict = 'PASS' | 'FAIL' | 'INCONCLUSIVE';

interface Cell {
  readonly key: string;
  readonly url: string;
  readonly selector: string;
  readonly scenario: Scenario;
}

const cell = (
  key: string,
  url: string,
  selector: string,
  scenario: Scenario = 'no-keyboard-trap',
): Cell => ({ key, url, selector, scenario });

/**
 * The 2x2 the ticket names — {clean, real-trap} x {inner scope, body} — plus the
 * three cells that carry the actual content.
 *
 * `clean/last` is the discriminator: an INNER scope holding the document's last
 * tab stop, which proves the stall is a property of that element rather than of
 * `body`. `refocus` and `suppress` are the controls that keep the fix honest —
 * both are genuine SC 2.1.2 failures where focus does not move, and a fix that
 * merely abstained on "focus did not move" would have stopped detecting them.
 */
const CELLS: readonly Cell[] = [
  cell('clean/mid', CLEAN, '#clean'),
  cell('clean/last', CLEAN, '#clean-last'),
  cell('clean/body', CLEAN, 'body'),
  cell('trap/inner', TRAP, '#trap'),
  cell('trap/body', TRAP, 'body'),
  cell('trap/refocus', REFOCUS, '#refocus-trap'),
  cell('trap/suppress', SUPPRESS, '#suppress-trap'),
  cell('contained?/clean', CLEAN, '#clean-last', 'focus-trapped-in-dialog'),
  cell('contained?/trap', TRAP, '#trap', 'focus-trapped-in-dialog'),
];

/**
 * Measured on this box, post-fix, playwright 1.62 / firefox 1538 / webkit 2336.
 *
 * Asserted exactly, including the three Firefox abstentions. A number that moves
 * here is a finding to investigate, not a test to relax: if Firefox starts
 * moving focus off the last tab stop these cells become PASS/FAIL, and that is
 * news about the engine the abstention messages name.
 */
const MEASURED: Record<EngineName, Record<string, Verdict>> = {
  chromium: {
    'clean/mid': 'PASS',
    'clean/last': 'PASS',
    'clean/body': 'PASS',
    'trap/inner': 'FAIL',
    'trap/body': 'FAIL',
    'trap/refocus': 'FAIL',
    'trap/suppress': 'FAIL',
    'contained?/clean': 'FAIL',
    'contained?/trap': 'PASS',
  },
  firefox: {
    'clean/mid': 'PASS',
    // Pre-fix: FAIL — a confident wrong verdict on three plain buttons.
    'clean/last': 'INCONCLUSIVE',
    // Pre-fix: FAIL.
    'clean/body': 'INCONCLUSIVE',
    'trap/inner': 'FAIL',
    'trap/body': 'FAIL',
    'trap/refocus': 'FAIL',
    'trap/suppress': 'FAIL',
    // Pre-fix: PASS — containment certified on a region with no trap at all.
    'contained?/clean': 'INCONCLUSIVE',
    'contained?/trap': 'PASS',
  },
  webkit: {
    'clean/mid': 'PASS',
    'clean/last': 'PASS',
    'clean/body': 'PASS',
    'trap/inner': 'FAIL',
    'trap/body': 'FAIL',
    'trap/refocus': 'FAIL',
    'trap/suppress': 'FAIL',
    'contained?/clean': 'FAIL',
    'contained?/trap': 'PASS',
  },
};

/** Cells whose markup is correct: no engine may report a trap in them. */
const CLEAN_CELLS = ['clean/mid', 'clean/last', 'clean/body'] as const;
/** Cells that are genuine SC 2.1.2 failures: every engine must still catch them. */
const TRAP_CELLS = ['trap/inner', 'trap/body', 'trap/refocus', 'trap/suppress'] as const;

function specFor(c: Cell): AssertionSpec {
  const assertion: Assertion =
    c.scenario === 'no-keyboard-trap'
      ? { kind: 'behavior', id: 'trap', scenario: c.scenario, params: { within: c.selector } }
      : { kind: 'behavior', id: 'trap', scenario: c.scenario, params: { dialog: c.selector } };
  return withSpecId({
    specVersion: 1,
    ticket: { key: 'A0-1', url: 'https://t.example.com/A0-1', title: 'engine tab delivery', body: '' },
    criterion: { wcagSc: '2.1.2', level: 'A' },
    substrate: { kind: 'component', harnessUrl: c.url, component: 'EngineTab', fixture: 'default' },
    target: { selector: c.selector },
    assertions: [assertion],
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });
}

const substrate = new PlaywrightSubstrate();
const sessions = new Map<EngineName, PageSession>();

/**
 * One session per engine, reused across cells.
 *
 * The behaviour gate navigates through `reset()` before every assertion, so a
 * session opened on one fixture measures another correctly — and a browser
 * launch per cell would multiply the cost of this file by nine.
 */
async function sessionFor(engine: EngineName, c: Cell): Promise<PageSession> {
  let session = sessions.get(engine);
  if (!session) {
    session = await substrate.open(specFor(c), { engine });
    sessions.set(engine, session);
  }
  return session;
}

async function measure(engine: EngineName, c: Cell): Promise<{ verdict: Verdict; detail: string }> {
  const spec = specFor(c);
  const session = await sessionFor(engine, c);
  const reset = async () => {
    await session.page.goto(c.url, { waitUntil: 'load' });
  };
  const r = await verify({ spec, run: 'unpatched', gates: [createBehaviorGate(session, { reset })] });
  return {
    verdict: r.verdict as Verdict,
    detail: String(r.target[0]?.actual ?? r.target[0]?.reason ?? ''),
  };
}

afterAll(async () => {
  await Promise.all([...sessions.values()].map((s) => s.close()));
  await substrate.dispose();
});

describe.each(ENGINES)('%s', (engine) => {
  /**
   * An engine that will not launch is reported, never skipped. Every
   * cross-engine claim in CLAUDE.md is a statement about all three, and a box
   * that silently measures two of them keeps making those claims on evidence it
   * did not collect.
   *
   * If this fails: `pnpm exec playwright install <engine>`.
   */
  it('launches', async () => {
    const s = await sessionFor(engine, CELLS[0]!);
    expect(s.page.context().browser()!.browserType().name()).toBe(engine);
  }, 180_000);

  it.each(CELLS.map((c) => [c.key, c] as const))(
    'measures %s exactly as recorded',
    async (key, c) => {
      const { verdict } = await measure(engine, c);
      expect(verdict).toBe(MEASURED[engine][key]);
    },
    120_000,
  );

  it.each(CLEAN_CELLS)('never reports a trap in correct markup: %s', async (key) => {
    const c = CELLS.find((x) => x.key === key)!;
    const { verdict, detail } = await measure(engine, c);
    // The product guarantee, independent of which engine is running: correct
    // markup either passes or admits it could not be measured. It never fails.
    expect(verdict, `${engine} ${key}: ${detail}`).not.toBe('FAIL');
  }, 120_000);

  it.each(TRAP_CELLS)('still catches a real keyboard trap: %s', async (key) => {
    const c = CELLS.find((x) => x.key === key)!;
    const { verdict, detail } = await measure(engine, c);
    // The other half, and the one an over-broad fix silently costs. `refocus`
    // and `suppress` both hold focus WITHOUT moving it, which is exactly what a
    // stalled engine looks like; they are separated by what the page did, not
    // by where focus ended up.
    expect(verdict, `${engine} ${key}: ${detail}`).toBe('FAIL');
  }, 120_000);

  it('never certifies containment that does not exist', async () => {
    const c = CELLS.find((x) => x.key === 'contained?/clean')!;
    const { verdict, detail } = await measure(engine, c);
    // `#clean-last` is three plain buttons and no script. Firefox PASSED this
    // pre-fix: a false PASS on the safety-critical direction, invisible to
    // calibration because calibration runs on Chromium.
    expect(verdict, `${engine} contained?/clean: ${detail}`).not.toBe('PASS');
  }, 120_000);

  it('names the engine when it abstains on a stalled Tab', async () => {
    const c = CELLS.find((x) => x.key === 'clean/last')!;
    const { verdict, detail } = await measure(engine, c);
    if (verdict !== 'INCONCLUSIVE') return; // engines that deliver Tab have nothing to say
    // A triager reading "INCONCLUSIVE" needs to know the cause was the engine
    // and not their markup, or the abstention just relocates the confusion.
    expect(detail).toContain(engine);
    expect(detail).toMatch(/did not move/);
  }, 120_000);
});
