import { chromium } from '/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1906-goat-2026-09-28/node_modules/.pnpm/playwright@1.62.1/node_modules/playwright/index.mjs';

const url = 'http://localhost:10113/iframe.html?id=components-checkboxlist--playground&viewMode=story';
const root = 'label[data-testid=label-test-id]:has(input[value=dog])';
const text = `${root} > span:last-child > span[data-checkbox-visible-label]`;
const browser = await chromium.launch({ headless: true });
try {
  const page = await browser.newPage();
  await page.goto(url);
  await page.locator(text).waitFor();
  const before = {
    checked: await page.locator(`${root} input[type=checkbox]`).isChecked(),
    selection: await page.locator('body').innerText().then(value => value.match(/checked:\s*(\[[^\]]*\])/i)?.[1] ?? null),
  };
  await page.locator(text).click();
  const after = {
    checked: await page.locator(`${root} input[type=checkbox]`).isChecked(),
    selection: await page.locator('body').innerText().then(value => value.match(/checked:\s*(\[[^\]]*\])/i)?.[1] ?? null),
  };
  const passed = before.checked === false && before.selection === '[]' && after.checked === true && Boolean(after.selection?.includes('"dog"'));
  process.stdout.write(JSON.stringify({ url, selector: text, before, after, passed }, null, 2) + '\n');
  if (!passed) process.exitCode = 1;
} finally {
  await browser.close();
}
