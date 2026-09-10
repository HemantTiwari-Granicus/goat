import { chromium } from '/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1910-codex-calibration-2026-09-10/node_modules/.pnpm/playwright@1.62.1/node_modules/playwright/index.mjs';

const argv = process.argv.slice(2);
const portFlag = argv.indexOf('--port');
const port = portFlag === -1 ? 10003 : Number(argv[portFlag + 1]);
if (!Number.isInteger(port) || port <= 0) throw new Error('--port must be a positive integer');
const url = `http://127.0.0.1:${port}/iframe.html?id=components-form--validators&viewMode=story`;
const selectors = {
  form: 'form',
  submit: 'form button[aria-label="Save"]',
  orderedFields: 'form input:not([aria-hidden="true"])',
  required: '#required-input',
  email: '#email-input',
};

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
await page.goto(url, { waitUntil: 'networkidle' });
await page.locator(selectors.submit).waitFor();
const result = await page.evaluate((s) => {
  const count = (selector) => document.querySelectorAll(selector).length;
  return {
    url: location.href,
    selectors: {
      form: { selector: s.form, matches: count(s.form) },
      submit: { selector: s.submit, matches: count(s.submit) },
      orderedFields: {
        selector: s.orderedFields,
        matches: count(s.orderedFields),
        ids: [...document.querySelectorAll(s.orderedFields)].map((el) => el.id),
      },
      required: { selector: s.required, matches: count(s.required) },
      email: { selector: s.email, matches: count(s.email) },
    },
  };
}, selectors);
await browser.close();
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
