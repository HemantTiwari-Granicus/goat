/**
 * UNIQUE-CASES §1.1 / LEARNING.md §4: G1 must reset the pointer before axe runs,
 * so a leftover :hover from a prior interaction cannot contaminate the scan.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { chromium, type Browser, type BrowserContext, type Page } from 'playwright';
import { withSpecId, type AssertionSpec } from '@wcag-bot/assertion-spec';
import { scanWithAxe } from '../src/gates/rules.js';
import type { PageSession } from '../src/substrate/playwright.js';

function minimalSpec(): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: { key: 'PTR-1', url: 'https://t.example.com/PTR-1', title: 'pointer reset', body: '' },
    criterion: { wcagSc: '1.4.1', level: 'A' },
    substrate: {
      kind: 'component',
      harnessUrl: 'about:blank',
      component: 'pointer-reset',
      fixture: 'default',
    },
    target: { selector: 'body' },
    assertions: [{ kind: 'rule', id: 'r1', engine: 'axe', ruleId: 'link-in-text-block' }],
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 1, maxLinesChanged: 10 },
  });
}

describe('G1 pointer reset before axe (hover contamination guard)', () => {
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

  it('moves the mouse to (0, 0) before analyze', async () => {
    await page.setContent('<html><body><p>a <a href="#x">link</a> here</p></body></html>');
    await page.locator('a').hover();

    const moves: Array<{ x: number; y: number }> = [];
    const originalMove = page.mouse.move.bind(page.mouse);
    page.mouse.move = async (x: number, y: number, options?: Parameters<Page['mouse']['move']>[2]) => {
      moves.push({ x, y });
      return originalMove(x, y, options);
    };

    const session: PageSession = {
      page,
      engine: 'chromium',
      supportsCdp: true,
      close: async () => {},
    };

    await scanWithAxe(session, minimalSpec());
    expect(moves.some((m) => m.x === 0 && m.y === 0)).toBe(true);
  });
});
