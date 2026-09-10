/**
 * Native browser keyboard calibration with an explicit, observed focus reset.
 * It is browser evidence, never reader evidence. Run from repository root:
 *   node docs/history/evidence/2026-09-10-codex-calibration/run-keyboard-focus-controls.mjs
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..', '..', '..');
const requireFromVerifier = createRequire(join(repo, 'packages/a11y-verify/package.json'));
const { chromium, firefox, webkit } = requireFromVerifier('playwright');
const fixture = pathToFileURL(join(here, 'keyboard-focus-controls.html')).href;
const outPath = join(here, 'keyboard-focus-observation.json');

const macOS = () => {
  try { return execFileSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim(); }
  catch { return 'unavailable'; }
};

const activeId = (page) => page.evaluate(() => document.activeElement?.id ?? document.activeElement?.tagName ?? null);

async function freshPage(browser) {
  const page = await browser.newPage();
  await page.goto(fixture, { waitUntil: 'load' });
  return page;
}

async function resetFocus(page, selector) {
  await page.locator(selector).focus();
  const active = await activeId(page);
  if (active !== selector.slice(1)) {
    throw new Error(`explicit focus reset failed: requested ${selector}, active ${String(active)}`);
  }
  return active;
}

async function runEngine({ label, type, headless }) {
  let browser;
  try {
    browser = await type.launch({ headless });
    const version = browser.version();

    const tabPage = await freshPage(browser);
    const tabStart = await resetFocus(tabPage, '#tab-start');
    await tabPage.keyboard.press('Tab');
    const tabOne = await activeId(tabPage);
    await tabPage.keyboard.press('Tab');
    const tabTwo = await activeId(tabPage);
    await tabPage.close();

    const submit = async (kind) => {
      const page = await freshPage(browser);
      const submitId = `#${kind}-submit`;
      const resultId = `#${kind}-result`;
      const before = await resetFocus(page, submitId);
      await page.keyboard.press('Enter');
      const observed = {
        before,
        after: await activeId(page),
        resultHidden: await page.locator(resultId).evaluate((node) => node.hidden),
        events: await page.evaluate(() => window.__keyboardCalibrationEvents),
      };
      await page.close();
      return observed;
    };

    const submitError = async (kind) => {
      const page = await freshPage(browser);
      const submitId = `#error-${kind}-submit`;
      const firstId = `#error-${kind}-first`;
      const secondId = `#error-${kind}-second`;
      const before = await resetFocus(page, submitId);
      await page.keyboard.press('Enter');
      const observed = {
        before,
        after: await activeId(page),
        firstInvalid: await page.locator(firstId).getAttribute('aria-invalid'),
        secondInvalid: await page.locator(secondId).getAttribute('aria-invalid'),
        firstMessageHidden: await page.locator(`${firstId}-message`).evaluate((node) => node.hidden),
        events: await page.evaluate(() => window.__keyboardCalibrationEvents),
      };
      await page.close();
      return observed;
    };

    return {
      label,
      available: true,
      browser: version,
      tab: { reset: tabStart, afterFirstTab: tabOne, afterSecondTab: tabTwo },
      submitGood: await submit('good'),
      submitBroken: await submit('bad'),
      errorFocusGood: await submitError('good'),
      errorFocusBroken: await submitError('bad'),
    };
  } catch (error) {
    return { label, available: false, error: error instanceof Error ? error.message : String(error) };
  } finally {
    await browser?.close();
  }
}

const engines = [
  { label: 'chromium-headless', type: chromium, headless: true },
  { label: 'firefox-headless', type: firefox, headless: true },
  { label: 'webkit-headless', type: webkit, headless: true },
  // This brief window is closed immediately. It establishes whether headless
  // delivery was masking the form transition, without using document focus.
  { label: 'chromium-headed', type: chromium, headless: false },
];

const observation = {
  instrument: 'native Playwright keyboard delivery after explicit element focus; not a screen reader',
  capturedAt: new Date().toISOString(),
  runtime: { macOS: macOS(), fixture },
  expected: {
    tab: { reset: 'tab-start', afterFirstTab: 'tab-one', afterSecondTab: 'tab-two' },
    submitGood: { before: 'good-submit', after: 'good-result', resultHidden: false },
    submitBroken: { before: 'bad-submit', after: 'bad-submit', resultHidden: false },
    errorFocusGood: {
      before: 'error-good-submit', after: 'error-good-first', firstInvalid: 'true', secondInvalid: 'true', firstMessageHidden: false,
    },
    errorFocusBroken: {
      before: 'error-bad-submit', after: 'error-bad-submit', firstInvalid: 'true', secondInvalid: 'true', firstMessageHidden: false,
    },
  },
  engines: [],
  limitations: [
    'This establishes a keyboard focus transition only after an explicit element focus reset.',
    'It does not calibrate entry to a document from browser chrome or body focus.',
    'It is not a Safari, VoiceOver, NVDA, JAWS, or QE observation.',
    'The broken control is intentionally wrong and must stay wrong as a negative control.',
  ],
};

for (const engine of engines) observation.engines.push(await runEngine(engine));
writeFileSync(outPath, `${JSON.stringify(observation, null, 2)}\n`);
process.stdout.write(`${outPath}\n`);
