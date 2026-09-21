// Read-only measurement of the live DataView Playground story: which checkbox
// inputs exist, what accessible name each exposes, and which <th> elements carry
// a scope attribute. Run from the bot repo root against a Storybook serving the
// MOS-1909 target worktree:
//   node docs/history/evidence/2026-09-10-m1-live/MOS-1909/probe-selector-contract.mjs --port 10003
import { chromium } from '/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1909-m1-live-2026-09-10/node_modules/.pnpm/playwright@1.62.1/node_modules/playwright/index.mjs';

const argv = process.argv.slice(2);
const portFlag = argv.indexOf('--port');
const port = portFlag === -1 ? 10003 : Number(argv[portFlag + 1]);
if (!Number.isInteger(port) || port <= 0) throw new Error('--port must be a positive integer');
const story = 'components-dataview--playground';
const url = `http://127.0.0.1:${port}/iframe.html?id=${story}&viewMode=story`;

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
await page.goto(url, { waitUntil: 'networkidle' });
// Storybook injects a hidden args table (`table.sb-argstableBlock[aria-hidden]`)
// that a bare `table` locator resolves to first; the DataView table is the one
// that is not aria-hidden. The DataView loads rows through a simulated 500ms DB
// delay, so wait for a visible body row of that table.
const DATA_TABLE = 'table:not([aria-hidden="true"])';
await page.locator(`${DATA_TABLE} tbody tr`).first().waitFor({ timeout: 60_000 });

const result = await page.evaluate(() => {
  const nameOf = (el) => {
    const label = el.getAttribute('aria-label');
    if (label !== null) return { source: 'aria-label', value: label };
    const by = el.getAttribute('aria-labelledby');
    if (by !== null) {
      const text = by.split(/\s+/).map((id) => document.getElementById(id)?.textContent ?? '').join(' ').trim();
      return { source: 'aria-labelledby', value: text };
    }
    if (el.id) {
      const forLabel = document.querySelector(`label[for="${CSS.escape(el.id)}"]`);
      if (forLabel) return { source: 'label[for]', value: forLabel.textContent?.trim() ?? '' };
    }
    const wrap = el.closest('label');
    if (wrap) return { source: 'wrapping label', value: wrap.textContent?.trim() ?? '' };
    return { source: 'none', value: '' };
  };
  const checkboxes = [...document.querySelectorAll('table:not([aria-hidden="true"]) input[type="checkbox"]')].map((el, i) => ({
    index: i,
    id: el.id || null,
    inHeader: el.closest('thead') !== null,
    cellClass: el.closest('th,td')?.className ?? null,
    name: nameOf(el),
  }));
  const ths = [...document.querySelectorAll('table:not([aria-hidden="true"]) thead th')].map((el, i) => ({
    index: i,
    className: el.className,
    scope: el.getAttribute('scope'),
    text: el.textContent?.trim().slice(0, 40) ?? '',
  }));
  const allCheckboxes = document.querySelectorAll('input[type="checkbox"]').length;
  return {
    url: location.href,
    tables: document.querySelectorAll('table').length,
    hiddenArgsTables: document.querySelectorAll('table[aria-hidden="true"]').length,
    checkboxesInTable: checkboxes.length,
    checkboxesOnPage: allCheckboxes,
    checkboxes,
    thCount: ths.length,
    thWithScope: ths.filter((t) => t.scope !== null).length,
    ths,
  };
});
await browser.close();
process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
