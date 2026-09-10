import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright';
import { applySetup } from '../src/substrate/playwright.js';

describe('setup fill', () => {
  let browser: Browser;
  let page: Page;

  beforeAll(async () => {
    browser = await chromium.launch();
    page = await browser.newPage();
  });

  afterAll(async () => {
    await browser?.close();
  });

  it('fills the one exact editable control, including an empty string', async () => {
    await page.setContent('<input id="value" value="before">');
    await applySetup(page, [{ do: 'fill', selector: '#value', value: '' }]);
    expect(await page.locator('#value').inputValue()).toBe('');
  });

  it.each([
    ['missing', '<input id="present">', '#missing'],
    ['duplicate', '<input><input>', 'input'],
    ['hidden', '<input id="hidden" style="display:none">', '#hidden'],
    ['read-only', '<input id="readonly" readonly>', '#readonly'],
  ])('refuses a %s fill target rather than choosing a first match', async (_name, html, selector) => {
    await page.setContent(html);
    await expect(applySetup(page, [{ do: 'fill', selector, value: 'x' }], 200)).rejects.toThrow();
  });
});
