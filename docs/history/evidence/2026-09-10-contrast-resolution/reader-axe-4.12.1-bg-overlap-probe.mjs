/**
 * Narrow, local calibration for axe-core 4.12.1 `color-contrast` bgOverlap.
 *
 * It deliberately uses a static page, not Mosaic, and runs in both the top
 * document and a same-origin iframe to distinguish an axe stack ambiguity from
 * Storybook's iframe delivery. It writes no product files and opens only the
 * local server on port 10022.
 */
import { createServer } from 'node:http';
import { mkdirSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
// This evidence directory is not a workspace package. Bind to the lockfile's
// installed Playwright package without adding a dependency or rebuilding it.
const require = createRequire(import.meta.url);
const { chromium } = require('../../../../node_modules/.pnpm/playwright@1.62.1/node_modules/playwright');

const here = dirname(fileURLToPath(import.meta.url));
const port = 10022;
const resultPath = join(here, 'reader-axe-4.12.1-bg-overlap-probe-result.json');
const engines = {
  axe412: join(process.cwd(), 'node_modules/.pnpm/axe-core@4.12.1/node_modules/axe-core/axe.min.js'),
  axe413: join(process.cwd(), 'node_modules/.pnpm/axe-core@4.13.0/node_modules/axe-core/axe.min.js'),
};

const controls = `
  <style>
    body { margin: 24px; color: #101112; background: #fff; font: 16px sans-serif; }
    .case { position: relative; margin: 12px 0; padding: 8px; background: #fff; }
    input { width: 300px; height: 38px; padding: 2px 8px; font: 16px sans-serif; border: 1px solid #777; }
    #opaque, #wrapped-opaque { color: #101112; background: #fff; }
    #low-contrast { color: #777; background: #fff; }
    .z-wrapper { position: relative; z-index: 1; display: flex; }
    #wrapped-transparent { color: #101112; background: transparent; }
    .cover-case { position: relative; }
    .cover { position: absolute; inset: 8px; background: rgba(255,255,255,.9); pointer-events: none; }
    #covered { color: #101112; background: transparent; }
    .nested { position: relative; z-index: 1; width: 320px; height: 48px; }
    .nested > div { position: absolute; }
    .nested .transform { transform: translate3d(0, 0, 0); }
    .nested .opacity { opacity: .99; }
    .nested span { display: inline-block; padding: 8px; font: 16px sans-serif; }
    #nested-transform-fail, #nested-opacity-fail { color: #000; background: #111; }
    #nested-transform-pass, #nested-opacity-pass { color: #000; background: #fff; }
    .outlined { position: relative; width: 320px; height: 46px; }
    .outlined input { position: absolute; inset: 0; box-sizing: border-box; }
    .outlined fieldset { position: absolute; inset: 0; margin: 0; border: 2px solid #777; border-radius: 4px; pointer-events: none; }
    .outlined legend { padding: 0 4px; font: 12px sans-serif; }
    #outline-good, #outline-solid, #outline-partial, #outline-gradient { color: #101112; background-color: #fff; }
    #outline-low { color: #777; background-color: #fff; }
    .solid fieldset { background: rgba(255,255,255,.92); }
    .partial::after { content: ''; position: absolute; z-index: 2; left: 0; top: 0; width: 120px; height: 100%; background: rgba(255,255,255,.92); pointer-events: none; }
    .cross::before { content: ''; position: absolute; z-index: 2; left: 0; right: 0; top: 20px; height: 4px; background: rgba(255,255,255,.96); pointer-events: none; }
    #outline-gradient { background-image: linear-gradient(90deg, #fff 0%, #ddd 100%); }
  </style>
  <div class="case"><input id="opaque" aria-label="opaque" value="bad"></div>
  <div class="case"><div class="z-wrapper"><input id="wrapped-transparent" aria-label="wrapped transparent" value="bad"></div></div>
  <div class="case"><div class="z-wrapper"><input id="wrapped-opaque" aria-label="wrapped opaque" value="bad"></div></div>
  <div class="case"><input id="low-contrast" aria-label="low contrast" value="bad"></div>
  <div class="case cover-case"><input id="covered" aria-label="covered" value="bad"><span class="cover"></span></div>
  <div class="case"><div class="nested"><div><div class="transform"><span id="nested-transform-fail">low contrast</span><span id="nested-transform-pass">good contrast</span></div></div></div></div>
  <div class="case"><div class="nested"><div><div class="opacity"><span id="nested-opacity-fail">low contrast</span><span id="nested-opacity-pass">good contrast</span></div></div></div></div>
  <div class="case"><div class="outlined"><input id="outline-good" aria-label="outline good" value="bad"><fieldset><legend>Email</legend></fieldset></div></div>
  <div class="case"><div class="outlined"><input id="outline-low" aria-label="outline low" value="bad"><fieldset><legend>Email</legend></fieldset></div></div>
  <div class="case"><div class="outlined solid"><input id="outline-solid" aria-label="outline solid" value="bad"><fieldset><legend>Email</legend></fieldset></div></div>
  <div class="case"><div class="outlined partial"><input id="outline-partial" aria-label="outline partial" value="bad"><fieldset><legend>Email</legend></fieldset></div></div>
  <div class="case"><div class="outlined cross"><input id="outline-cross" aria-label="outline painted border across text" value="bad"><fieldset><legend>Email</legend></fieldset></div></div>
  <div class="case"><div class="outlined"><input id="outline-gradient" aria-label="outline gradient" value="bad"><fieldset><legend>Email</legend></fieldset></div></div>
`;

const html = `<!doctype html><meta charset="utf-8"><title>axe bgOverlap probe</title>${controls}<iframe id="same-origin-frame" src="/frame" style="width:700px;height:1000px;border:0"></iframe>`;

const server = createServer((request, response) => {
  if (request.url === '/frame') {
    response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
    response.end(`<!doctype html><meta charset="utf-8"><title>frame</title>${controls}`);
    return;
  }
  if (request.url !== '/') {
    response.writeHead(404).end();
    return;
  }
  response.writeHead(200, { 'content-type': 'text/html; charset=utf-8', 'cache-control': 'no-store' });
  response.end(html);
});

function selectorFor(element) {
  if (!element) return null;
  if (element.id) return `#${element.id}`;
  return element.tagName.toLowerCase() + (element.className ? `.${String(element.className).replaceAll(' ', '.')}` : '');
}

async function inspect(frame, id) {
  const axeResult = await frame.evaluate(async (targetId) => {
    const target = `#${targetId}`;
    return window.axe.run(target, { runOnly: { type: 'rule', values: ['color-contrast'] } });
  }, id);
  return frame.evaluate((targetId) => {
    const node = document.getElementById(targetId);
    const color = window.axe.commons.color;
    const dom = window.axe.commons.dom;
    // `axe.run` tears down its virtual tree. Rebuild that exact public axe
    // inspection substrate before asking its exported stack helpers.
    window.axe.setup(document);
    const stack = dom.getTextElementStack(node).map((row) => row.map((element) => ({
      id: element.id || null,
      tag: element.tagName.toLowerCase(),
      className: element.className || null,
    })));
    color.incompleteData.clear();
    const backgroundStack = color.getBackgroundStack(node);
    const bgReason = color.incompleteData.get('bgColor') || null;
    color.incompleteData.clear();
    const rect = node.getBoundingClientRect();
    const center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    const atCenter = document.elementsFromPoint(center.x, center.y).slice(0, 8).map((element) => ({
      id: element.id || null,
      tag: element.tagName.toLowerCase(),
      className: element.className || null,
    }));
    const pseudo = [':before', ':after'].map((name) => {
      const style = getComputedStyle(node, name);
      return { name, content: style.content, display: style.display, position: style.position, background: style.backgroundColor };
    });
    const output = {
      textElementStack: stack,
      backgroundStack: backgroundStack?.map((element) => ({ id: element.id || null, tag: element.tagName.toLowerCase(), className: element.className || null })) ?? null,
      bgReason,
      atCenter,
      pseudo,
      node: { id: node.id, value: node.value, style: { color: getComputedStyle(node).color, backgroundColor: getComputedStyle(node).backgroundColor } },
    };
    window.axe.teardown();
    return output;
  }, id).then((inspection) => ({
    axe: {
      passes: axeResult.passes.map((r) => r.id),
      violations: axeResult.violations.map((r) => ({ id: r.id, nodes: r.nodes.map((n) => n.target) })),
      incomplete: axeResult.incomplete.map((r) => ({ id: r.id, nodes: r.nodes.map((n) => ({ target: n.target, data: n.any.map((a) => a.data) })) })),
    },
    inspection,
  }));
}

async function inspectAll(frame, ids) {
  const rows = [];
  // axe maintains one running evaluation per frame.
  for (const id of ids) rows.push([id, await inspect(frame, id)]);
  return Object.fromEntries(rows);
}

async function inspectEngine(frame, path, ids) {
  await frame.addScriptTag({ path });
  return { version: await frame.evaluate(() => window.axe.version), cases: await inspectAll(frame, ids) };
}

async function inspectEngines(frame, ids) {
  const rows = [];
  for (const [name, path] of Object.entries(engines)) rows.push([name, await inspectEngine(frame, path, ids)]);
  return Object.fromEntries(rows);
}

try {
  await new Promise((resolve) => server.listen(port, '127.0.0.1', resolve));
  const browser = await chromium.launch();
  const page = await browser.newPage({ viewport: { width: 900, height: 700 } });
  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'networkidle' });
  const iframe = page.frames().find((frame) => frame !== page.mainFrame());
  if (!iframe) throw new Error('same-origin calibration iframe did not load');
  const ids = [
    'opaque', 'wrapped-transparent', 'wrapped-opaque', 'low-contrast', 'covered',
    'nested-transform-fail', 'nested-transform-pass', 'nested-opacity-fail', 'nested-opacity-pass',
    'outline-good', 'outline-low', 'outline-solid', 'outline-partial', 'outline-cross', 'outline-gradient',
  ];
  const result = {
    schema: 'wcag.reader.axe-bg-overlap-probe/v1',
    port,
    contexts: {
      top: await inspectEngines(page, ids),
      sameOriginIframe: await inspectEngines(iframe, ids),
    },
  };
  mkdirSync(here, { recursive: true });
  writeFileSync(resultPath, `${JSON.stringify(result, null, 2)}\n`);
  console.log(resultPath);
  await browser.close();
} finally {
  await new Promise((resolve, reject) => server.close((error) => error ? reject(error) : resolve()));
}
