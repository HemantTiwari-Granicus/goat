#!/usr/bin/env node
import { createHash } from 'node:crypto';
import { spawn } from 'node:child_process';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import playwright from '../../../../packages/a11y-verify/node_modules/playwright/index.js';

const { chromium } = playwright;
const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../../../..');
const TARGET = '/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1910-codex-calibration-2026-09-10';
const PORT = 10024;
const STORY = `http://127.0.0.1:${PORT}/iframe.html?id=components-form--validators&viewMode=story`;
const axePath = resolve(REPO, 'node_modules/.pnpm/axe-core@4.13.0/node_modules/axe-core/axe.js');
const axeSource = readFileSync(axePath, 'utf8');
const axeSha256 = createHash('sha256').update(axeSource).digest('hex');

const controls = `<!doctype html><html><head><style>
html,body { margin:0; background:#eee; }
.box { position:relative; z-index:1; width:300px; height:44px; margin:12px; }
.box input { box-sizing:border-box; width:300px; height:44px; padding:10px 14px; border:0; color:#000; background:transparent; font:16px/20px sans-serif; }
.box fieldset { box-sizing:border-box; position:absolute; inset:0; margin:0; padding:0; border:0; pointer-events:none; }
.good fieldset { background:#fff; }
.bad fieldset { background:#111; }
.gradient fieldset { background:linear-gradient(90deg,#fff,#111); }
.cross fieldset { background:#fff; }
.cross fieldset::after { content:""; position:absolute; left:10px; top:8px; width:80px; height:26px; background:#d10000; }
</style></head><body>
<div class="box good"><input id="outlined-good" value="good contrast"><fieldset aria-hidden="true"></fieldset></div>
<div class="box bad"><input id="outlined-bad" value="low contrast"><fieldset aria-hidden="true"></fieldset></div>
<div class="box gradient"><input id="outlined-gradient" value="gradient"><fieldset aria-hidden="true"></fieldset></div>
<div class="box cross"><input id="outlined-cross" value="painted across text"><fieldset aria-hidden="true"></fieldset></div>
</body></html>`;

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
async function waitForServer(child) {
  for (let attempt = 0; attempt < 90; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`storybook exited early: ${child.exitCode}`);
    try { if ((await fetch(STORY)).ok) return; } catch {}
    await sleep(1_000);
  }
  throw new Error('storybook did not become ready');
}

async function settle(page) {
  await page.evaluate(async () => {
    await document.fonts.ready;
    await new Promise((resolveFrame) => requestAnimationFrame(() => requestAnimationFrame(resolveFrame)));
  });
}

async function decodedRaster(page) {
  const png = await page.screenshot({ animations: 'allow' });
  const decoded = await page.evaluate(async (dataUrl) => {
    const image = new Image();
    image.src = dataUrl;
    await image.decode();
    const canvas = document.createElement('canvas');
    canvas.width = image.naturalWidth;
    canvas.height = image.naturalHeight;
    const context = canvas.getContext('2d', { willReadFrequently: true });
    context.drawImage(image, 0, 0);
    const pixels = context.getImageData(0, 0, canvas.width, canvas.height).data;
    let binary = '';
    for (let offset = 0; offset < pixels.length; offset += 0x8000) {
      binary += String.fromCharCode(...pixels.subarray(offset, offset + 0x8000));
    }
    return {
      width: canvas.width,
      height: canvas.height,
      rgbaBase64: btoa(binary),
    };
  }, `data:image/png;base64,${png.toString('base64')}`);
  const pixels = Buffer.from(decoded.rgbaBase64, 'base64');
  return {
    width: decoded.width,
    height: decoded.height,
    rgbaBytes: pixels.length,
    sha256: createHash('sha256').update(pixels).digest('hex'),
  };
}

async function axeNode(page, selector) {
  return page.evaluate(async (target) => {
    const scan = await axe.run(document, { runOnly: { type: 'rule', values: ['color-contrast'] } });
    for (const category of ['violations', 'incomplete', 'passes']) {
      const rule = scan[category].find((entry) => entry.id === 'color-contrast');
      const node = rule?.nodes.find((entry) => entry.target.some((part) => part.includes(target)));
      if (node) return { category, node };
    }
    return { category: 'not-reported', node: null };
  }, selector);
}

async function probe(page, selector) {
  await page.addScriptTag({ content: axeSource });
  await settle(page);
  const state = await page.evaluate((targetSelector) => {
    const target = document.querySelector(targetSelector);
    if (!(target instanceof HTMLElement)) throw new Error(`missing target ${targetSelector}`);
    axe.teardown();
    axe.setup();
    const stack = axe.commons.dom.getElementStack(target);
    const describe = (element) => {
      if (!(element instanceof Element)) return null;
      if (element.id) return `#${CSS.escape(element.id)}`;
      return element.tagName.toLowerCase() + (element.classList.length ? `.${[...element.classList].join('.')}` : '');
    };
    const describedStack = stack.map(describe);
    const describedUaStack = document.elementsFromPoint(
      target.getBoundingClientRect().x + target.getBoundingClientRect().width / 2,
      target.getBoundingClientRect().y + target.getBoundingClientRect().height / 2,
    ).map(describe);
    const describedOverlay = describe(stack[0]);
    const describedActive = describe(document.activeElement);
    axe.teardown();
    const overlay = stack[0];
    const style = overlay instanceof Element ? getComputedStyle(overlay) : null;
    const active = document.activeElement;
    return {
      stack: describedStack,
      uaStack: describedUaStack,
      nominated: describedOverlay,
      sameParent: overlay instanceof Element && overlay.parentElement === target.parentElement,
      followsTarget: overlay instanceof Element && target.nextElementSibling === overlay,
      nominatedStyle: style ? {
        backgroundColor: style.backgroundColor,
        backgroundImage: style.backgroundImage,
        boxShadow: style.boxShadow,
        opacity: style.opacity,
        pointerEvents: style.pointerEvents,
      } : null,
      targetValue: target instanceof HTMLInputElement ? target.value : null,
      active: describedActive,
      selection: target instanceof HTMLInputElement ? { start: target.selectionStart, end: target.selectionEnd } : null,
      viewport: { width: innerWidth, height: innerHeight, dpr: devicePixelRatio, scrollX, scrollY },
      animations: document.getAnimations().map((animation) => animation.playState),
      fonts: document.fonts.status,
    };
  }, selector);
  const originalResult = await axeNode(page, selector);
  const originalA = await decodedRaster(page);
  await settle(page);
  const originalB = await decodedRaster(page);

  let probeResult = null;
  let probeRaster = null;
  let restoredRaster = null;
  let mutationError = null;
  if (state.sameParent && state.followsTarget) {
    try {
      await page.evaluate((targetSelector) => {
        const target = document.querySelector(targetSelector);
        const overlay = target?.nextElementSibling;
        if (!target?.parentElement || !overlay) throw new Error('nominated sibling disappeared');
        overlay.setAttribute('data-same-raster-probe', 'overlay');
        target.parentElement.insertBefore(overlay, target);
      }, selector);
      await settle(page);
      probeRaster = await decodedRaster(page);
      probeResult = await axeNode(page, selector);
    } catch (error) {
      mutationError = error instanceof Error ? error.stack : String(error);
    } finally {
      await page.evaluate((targetSelector) => {
        const target = document.querySelector(targetSelector);
        const overlay = target?.parentElement?.querySelector('[data-same-raster-probe="overlay"]');
        if (!target?.parentElement || !overlay) throw new Error('cannot restore nominated sibling');
        overlay.removeAttribute('data-same-raster-probe');
        target.parentElement.insertBefore(overlay, target.nextSibling);
      }, selector);
      await settle(page);
      restoredRaster = await decodedRaster(page);
    }
  }
  return {
    selector,
    state,
    originalResult,
    probeResult,
    rasters: { originalA, originalB, probe: probeRaster, restored: restoredRaster },
    exactStableOriginal: originalA.sha256 === originalB.sha256,
    exactSameProbe: probeRaster?.sha256 === originalA.sha256,
    exactRestored: restoredRaster?.sha256 === originalA.sha256,
    mutationError,
  };
}

const storybook = spawn(
  'pnpm', ['--filter', '@simpleview/sv-mosaic-storybook', 'exec', 'storybook', 'dev', '-p', String(PORT), '--ci', '--no-open'],
  { cwd: TARGET, stdio: ['ignore', 'pipe', 'pipe'] },
);
let storybookLog = '';
storybook.stdout.on('data', (chunk) => { storybookLog += String(chunk); });
storybook.stderr.on('data', (chunk) => { storybookLog += String(chunk); });
const browser = await chromium.launch({ headless: true });
const observations = [];
try {
  await waitForServer(storybook);
  for (const selector of ['#outlined-good', '#outlined-bad', '#outlined-gradient', '#outlined-cross']) {
    const page = await browser.newPage();
    try {
      await page.setContent(controls);
      observations.push({ surface: 'isolated-control', ...(await probe(page, selector)) });
    } finally { await page.close(); }
  }
  const page = await browser.newPage();
  try {
    await page.goto(STORY, { waitUntil: 'load' });
    await page.locator('#required-input').fill('ok');
    await page.locator('#email-input').fill('bad');
    await page.locator('form button[aria-label="Save"]').focus();
    observations.push({ surface: 'mosaic-email', ...(await probe(page, '#email-input')) });
  } finally { await page.close(); }
} finally {
  await browser.close();
  if (storybook.exitCode === null) {
    storybook.kill('SIGTERM');
    await new Promise((resolveExit) => storybook.once('exit', resolveExit));
  }
}

writeFileSync(resolve(HERE, 'same-raster-reorder-probe.json'), `${JSON.stringify({
  schema: 'wcag-bot.same-raster-reorder-probe/v1',
  runAt: new Date().toISOString(),
  axe: { version: '4.13.0', path: axePath, sha256: axeSha256 },
  target: { repo: TARGET, head: 'e10c23e44689e1bc4ca47f35518df485ec8df584', story: STORY },
  observations,
  limitation: 'Calibration only. A secondary result is applicable only when decoded full-viewport pixels are exact across repeated original, reordered probe, and restored states. Any difference remains incomplete.',
  storybookLogTail: storybookLog.slice(-4000),
}, null, 2)}\n`);
