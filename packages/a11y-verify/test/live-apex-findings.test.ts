/**
 * Defects found by running the bot against a LIVE Apex, not against fixtures.
 *
 * Both were invisible to 743 tests and to the full ACT corpus for the same
 * reason: every fixture in this repo is static HTML written to match exactly
 * one element, and a real SPA is neither.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { chromium, type Browser, type Page } from 'playwright';
import { applySetup } from '../src/substrate/playwright.js';

let browser: Browser;
let page: Page;

beforeAll(async () => {
  browser = await chromium.launch();
  page = await browser.newPage();
});

afterAll(async () => {
  await browser?.close();
});

describe('applySetup waitFor — a readiness probe asks "has this rendered", not "is this unique"', () => {
  it('waits for a selector that matches MANY elements', async () => {
    // The shape of every real page. Measured against live Apex, a strict
    // locator threw `strict mode violation` on 39 buttons and on 8 checkboxes,
    // so the runner could not reach step 5 at all.
    await page.setContent('<button>a</button><button>b</button><button>c</button>');
    await expect(
      applySetup(page, [{ do: 'waitFor', selector: 'button' }], 2_000),
    ).resolves.toBeUndefined();
  });

  it('still times out when the selector matches NOTHING', async () => {
    // The guard that keeps the relaxation honest: "at least one" must still be
    // able to fail, or waitFor would wave every spec through.
    await page.setContent('<div>no buttons here</div>');
    await expect(
      applySetup(page, [{ do: 'waitFor', selector: 'button' }], 750),
    ).rejects.toThrow();
  });

  it('waits for content that arrives LATE, which is the whole point', async () => {
    // Measured on Apex /inquiries/: at `waitUntil: 'load'` the document has 0
    // buttons and 0 form fields; at networkidle it has 39 and 9. Without this
    // step the oracle scans an empty shell and abstains — safe, and unable to
    // verify anything.
    await page.setContent(
      '<div id="app"></div><script>setTimeout(() => {' +
        'document.getElementById("app").innerHTML = "<button>x</button><button>y</button>";' +
        '}, 300)</script>',
    );
    await expect(
      applySetup(page, [{ do: 'waitFor', selector: '#app button' }], 5_000),
    ).resolves.toBeUndefined();
  });

  it('leaves click strict — an ambiguous ACTING selector is a real authoring error', async () => {
    // The asymmetry is deliberate. `click` operates on one element, so
    // ambiguity there must still raise rather than silently pick the first.
    await page.setContent('<button>a</button><button>b</button>');
    await expect(
      applySetup(page, [{ do: 'click', selector: 'button' }], 1_500),
    ).rejects.toThrow(/strict mode violation/);
  });
});
