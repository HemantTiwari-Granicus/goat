import { chromium } from '/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1910-codex-calibration-2026-09-10/node_modules/.pnpm/playwright@1.62.1/node_modules/playwright/index.mjs';

const url = 'http://127.0.0.1:10004/iframe.html?id=components-form--validators&viewMode=story';
const orderedFields = 'form input:not([aria-hidden="true"])';
const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
await page.goto(url, { waitUntil: 'networkidle' });
await page.locator('#required-input').fill('ok');
await page.locator('#email-input').fill('bad');
await page.locator('form button[aria-label="Save"]').focus();
await page.keyboard.press('Enter');
await page.waitForTimeout(1800);

const result = await page.evaluate((fieldsSelector) => {
  const form = document.querySelector('form');
  const fields = [...document.querySelectorAll(fieldsSelector)];
  const rows = form === null ? [] : [...form.querySelectorAll('[aria-invalid="true"]')].map((element) => {
    const style = getComputedStyle(element);
    const rect = element.getBoundingClientRect();
    return {
      tag: element.tagName.toLowerCase(),
      id: element.id || null,
      role: element.getAttribute('role'),
      type: element.getAttribute('type'),
      className: element.getAttribute('class'),
      disabled: 'disabled' in element ? Boolean(element.disabled) : false,
      ariaDisabled: element.getAttribute('aria-disabled'),
      ariaHidden: element.getAttribute('aria-hidden'),
      visibleByGate: !element.hidden && element.getAttribute('aria-hidden') !== 'true' &&
        style.display !== 'none' && style.visibility !== 'hidden' && rect.width > 0 && rect.height > 0,
      inOrderedFields: fields.includes(element),
      outerHTML: element.outerHTML.slice(0, 500),
    };
  });
  return {
    url: location.href,
    orderedFields: fieldsSelector,
    orderedFieldIds: fields.map((element) => element.id),
    activeElement: document.activeElement?.id || document.activeElement?.getAttribute('aria-label') || document.activeElement?.tagName,
    invalidDescendants: rows,
    omittedEligibleByCurrentGate: rows.filter((row) => row.visibleByGate && !row.disabled && row.ariaDisabled !== 'true' && !row.inOrderedFields),
  };
}, orderedFields);

await browser.close();
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
