/**
 * Offline calibration instrument. Its AX, keyboard, and axe results are
 * browser/virtual evidence only; this script deliberately makes no Safari or
 * VoiceOver claim. Run from the repository root:
 *   node docs/history/evidence/2026-09-10-codex-calibration/run-virtual-controls.mjs
 */
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { execFileSync } from 'node:child_process';
import { writeFileSync } from 'node:fs';

const here = dirname(fileURLToPath(import.meta.url));
const repo = join(here, '..', '..', '..', '..');
const requireFromVerifier = createRequire(join(repo, 'packages/a11y-verify/package.json'));
const { chromium } = requireFromVerifier('playwright');
const axe = requireFromVerifier('axe-core');
const fixture = pathToFileURL(join(here, 'reader-control-matrix.html')).href;
const outPath = join(here, 'virtual-controls-observation.json');

const swVers = () => {
  try { return execFileSync('sw_vers', ['-productVersion'], { encoding: 'utf8' }).trim(); }
  catch { return 'unavailable'; }
};

const axeFor = async (page, selector) => page.evaluate(async (target) => {
  const result = await globalThis.axe.run(target);
  const ids = (entries) => [...new Set(entries.map((entry) => entry.id))].sort();
  return { violations: ids(result.violations), incomplete: ids(result.incomplete), inapplicable: ids(result.inapplicable) };
}, selector);

const tabOrder = async (page, markup) => {
  await page.setContent(`<!doctype html><body>${markup}</body>`);
  await page.locator('body').focus();
  const order = [];
  for (let i = 0; i < 3; i += 1) {
    await page.keyboard.press('Tab');
    order.push(await page.evaluate(() => document.activeElement?.id ?? document.activeElement?.tagName ?? null));
  }
  return order;
};

const browser = await chromium.launch({ headless: true });
const page = await browser.newPage();
try {
  await page.goto(fixture, { waitUntil: 'load' });
  await page.addScriptTag({ content: axe.source });
  const cdp = await page.context().newCDPSession(page);
  const tree = await cdp.send('Accessibility.getFullAXTree');
  const ax = (id) => tree.nodes
    .filter((node) => node.backendDOMNodeId)
    .map((node) => ({ role: node.role?.value, name: node.name?.value, backendDOMNodeId: node.backendDOMNodeId }))
    .filter((node) => ['Add item', 'Good details', 'Bad details'].includes(String(node.name)));

  const goodDisclosureBefore = await page.locator('#disclosure-good').getAttribute('aria-expanded');
  await page.locator('#disclosure-good').click();
  const goodDisclosureAfter = {
    expanded: await page.locator('#disclosure-good').getAttribute('aria-expanded'),
    panelHidden: await page.locator('#disclosure-good-panel').evaluate((node) => node.hidden),
  };
  await page.reload({ waitUntil: 'load' });
  await page.addScriptTag({ content: axe.source });
  await page.locator('#disclosure-bad').click();
  const badDisclosureAfter = {
    expanded: await page.locator('#disclosure-bad').getAttribute('aria-expanded'),
    panelHidden: await page.locator('#disclosure-bad-panel').evaluate((node) => node.hidden),
  };

  const sameTargetBaseline = '<button id="target"><span aria-hidden="true">+</span></button>';
  const sameTargetCandidate = '<button id="target" aria-label="Add item" style="color:#ccc;background:#fff">Add item</button>';
  const runWholePage = async (markup) => {
    await page.setContent(`<!doctype html><html lang="en"><body>${markup}</body></html>`);
    await page.addScriptTag({ content: axe.source });
    return axeFor(page, 'body');
  };

  const observation = {
    instrument: 'Chromium + CDP AX tree + keyboard + axe; not Safari or a real screen reader',
    capturedAt: new Date().toISOString(),
    runtime: {
      macOS: swVers(),
      browser: await browser.version(),
      locale: await page.evaluate(() => navigator.language),
      fixture,
    },
    expected: {
      labelGood: 'no button-name violation; AX name Add item',
      labelBad: 'button-name violation',
      orderGood: ['first', 'second', 'third'],
      orderBad: ['second', 'first', 'third'],
      disclosureGood: 'false to true and panel visible',
      disclosureBad: 'false to true while panel remains hidden',
      contrastGood: 'no color-contrast violation',
      contrastBad: 'color-contrast violation',
      contrastGradient: 'color-contrast incomplete',
      sameTarget: 'name repair still exposes newly introduced color-contrast regression',
    },
    observed: {
      axCandidates: ax(),
      labelGood: await axeFor(page, '#label-good'),
      labelBad: await axeFor(page, '#label-bad'),
      orderGood: await tabOrder(page, '<button id="first">one</button><button id="second">two</button><button id="third">three</button>'),
      orderBad: await tabOrder(page, '<button id="first" tabindex="2">one</button><button id="second" tabindex="1">two</button><button id="third">three</button>'),
      disclosureGood: { before: goodDisclosureBefore, after: goodDisclosureAfter },
      disclosureBad: badDisclosureAfter,
      contrastGood: await (async () => { await page.goto(fixture); await page.addScriptTag({ content: axe.source }); return axeFor(page, '#contrast-good'); })(),
      contrastBad: await axeFor(page, '#contrast-bad'),
      contrastGradient: await axeFor(page, '#contrast-gradient'),
      sameTargetBaseline: await runWholePage(sameTargetBaseline),
      sameTargetCandidate: await runWholePage(sameTargetCandidate),
    },
    limitations: [
      'This measures Chromium, not Safari/WebKit.',
      'AX tree and axe results are not a VoiceOver utterance.',
      'Axe incomplete is uncertainty, not a pass or a defect finding.',
      'The same-target comparison records raw rule states; production regression accounting remains separately gated.',
    ],
  };
  writeFileSync(outPath, `${JSON.stringify(observation, null, 2)}\n`);
  process.stdout.write(`${outPath}\n`);
} finally {
  await browser.close();
}
