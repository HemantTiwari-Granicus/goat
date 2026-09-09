/**
 * The pointer reset: it must prevent the :hover contamination of UNIQUE-CASES
 * 1.1 / learning.md §4 WITHOUT being a page mutation performed by a gate that
 * declares itself read-only.
 *
 * The defect this pins (measured 2026-09-09): the reset used to live inside
 * `scanWithAxe`, which G1 runs. G1 declares `mutatesPage: false`, and `verify()`
 * runs every read-only gate FIRST — so the reset was the first thing to touch
 * the page, and its `mouse.move` was visible to every later gate. On a page with
 * something reactive at the corner, "read-only" G1 fired a `mouseover` and
 * mutated the DOM.
 *
 * The fix relocates the reset to the substrate's ready-to-be-read routine
 * (`applySetup`), which both `PlaywrightSubstrate.open()` and every `reset()`
 * closure call. So: G1 no longer moves the pointer (it is genuinely read-only),
 * and the pointer is still parked neutral before anything reads the page.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { withSpecId, type AssertionSpec } from '@wcag-bot/assertion-spec';
import { scanWithAxe } from '../src/gates/rules.js';
import { applySetup } from '../src/substrate/playwright.js';
import type { PageSession } from '../src/substrate/playwright.js';

const here = dirname(fileURLToPath(import.meta.url));
const CORNER_FIXTURE = pathToFileURL(join(here, 'fixtures/corner-hover.html')).href;

function specFor(url: string): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: { key: 'PTR-1', url: 'https://t.example.com/PTR-1', title: 'pointer reset', body: '' },
    criterion: { wcagSc: '1.4.1', level: 'A' },
    substrate: { kind: 'component', harnessUrl: url, component: 'corner-hover', fixture: 'default' },
    target: { selector: 'body' },
    assertions: [{ kind: 'rule', id: 'r1', engine: 'axe', ruleId: 'link-in-text-block' }],
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 1, maxLinesChanged: 10 },
  });
}

/** Wrap `page.mouse.move` so a test can see every move a routine issues. */
function spyMoves(page: Page): { moves: Array<{ x: number; y: number }>; restore: () => void } {
  const moves: Array<{ x: number; y: number }> = [];
  const original = page.mouse.move.bind(page.mouse);
  page.mouse.move = async (x: number, y: number, options?: Parameters<Page['mouse']['move']>[2]) => {
    moves.push({ x, y });
    return original(x, y, options);
  };
  return { moves, restore: () => { page.mouse.move = original; } };
}

const snapshot = (page: Page): Promise<string> =>
  page.evaluate(() =>
    JSON.stringify({
      html: document.documentElement.outerHTML,
      active: document.activeElement
        ? `${document.activeElement.tagName}#${document.activeElement.id}`
        : null,
      scroll: [window.scrollX, window.scrollY],
    }),
  );

describe('G1 is read-only: scanWithAxe does not move the pointer', () => {
  let browser: Browser;
  let context: BrowserContext;
  let page: Page;
  let session: PageSession;

  beforeAll(async () => {
    browser = await chromium.launch();
    context = await browser.newContext();
    page = await context.newPage();
    session = { page, engine: 'chromium', supportsCdp: true, close: async () => {} };
  });

  afterAll(async () => {
    await context?.close();
    await browser?.close();
  });

  it('leaves a page with a reactive corner byte-identical', async () => {
    await page.goto(CORNER_FIXTURE, { waitUntil: 'load' });
    // A prior interaction left the pointer over a control, away from the corner.
    await page.mouse.move(300, 400);
    const before = await snapshot(page);

    await scanWithAxe(session, specFor(CORNER_FIXTURE));

    const after = await snapshot(page);
    // On the defect, scanWithAxe moved the pointer to (0,0), entered #corner and
    // fired its `mouseover`, flipping #flag — so `after` differed from `before`.
    expect(after, 'scanWithAxe (G1) declares read-only but changed the page').toBe(before);
  });

  it('issues no pointer move at all', async () => {
    await page.goto(CORNER_FIXTURE, { waitUntil: 'load' });
    const spy = spyMoves(page);
    try {
      await scanWithAxe(session, specFor(CORNER_FIXTURE));
    } finally {
      spy.restore();
    }
    expect(spy.moves, `scanWithAxe moved the pointer: ${JSON.stringify(spy.moves)}`).toEqual([]);
  });
});

describe('the substrate reset still prevents :hover contamination', () => {
  let browser: Browser;
  let context: BrowserContext;
  let page: Page;

  beforeAll(async () => {
    browser = await chromium.launch();
    context = await browser.newContext();
    page = await context.newPage();
  });

  afterAll(async () => {
    await context?.close();
    await browser?.close();
  });

  it('applySetup parks the pointer in the (0,0) corner', async () => {
    await page.goto(CORNER_FIXTURE, { waitUntil: 'load' });
    const spy = spyMoves(page);
    try {
      await applySetup(page, []);
    } finally {
      spy.restore();
    }
    expect(
      spy.moves.some((m) => m.x === 0 && m.y === 0),
      `applySetup did not reset the pointer to (0,0): ${JSON.stringify(spy.moves)}`,
    ).toBe(true);
  });

  it('clears a leftover :hover so the resting styles are what a scan reads', async () => {
    // (0,0) here is the empty body margin — a truly neutral corner. The link
    // sits in a text block, the UNIQUE-CASES 1.1 shape.
    await page.setContent(
      '<html><body style="margin:40px"><p>text <a href="#x" ' +
        'style="text-decoration:underline">a link</a> here</p></body></html>',
    );
    await page.locator('a').hover();
    expect(await page.evaluate(() => !!document.querySelector('a:hover')), 'pre-condition: link is hovered').toBe(true);

    await applySetup(page, []);

    expect(
      await page.evaluate(() => !!document.querySelector('a:hover')),
      'the leftover :hover survived the substrate reset',
    ).toBe(false);
  });
});
