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
const versions = [
  { requested: '4.12.1', path: resolve(REPO, 'node_modules/.pnpm/axe-core@4.12.1/node_modules/axe-core/axe.js') },
  { requested: '4.13.0', path: resolve(REPO, 'node_modules/.pnpm/axe-core@4.13.0/node_modules/axe-core/axe.js') },
].map((entry) => ({
  ...entry,
  source: readFileSync(entry.path, 'utf8'),
  sha256: createHash('sha256').update(readFileSync(entry.path)).digest('hex'),
}));

const controls = `<!doctype html><html><body style="background:#fff">
  <div style="position:relative;z-index:1;width:200px;height:100px">
    <div style="position:absolute">
      <div style="transform:translate3d(0,0,0)">
        <span id="known-bad" style="background:#111;color:#000">low contrast</span>
        <span id="known-good" style="background:#fff;color:#000">good contrast</span>
      </div>
    </div>
  </div>
</body></html>`;

const sleep = (ms) => new Promise((resolveSleep) => setTimeout(resolveSleep, ms));
async function waitForServer(child) {
  for (let attempt = 0; attempt < 90; attempt += 1) {
    if (child.exitCode !== null) throw new Error(`storybook exited early: ${child.exitCode}`);
    try {
      const response = await fetch(STORY);
      if (response.ok) return;
    } catch {}
    await sleep(1_000);
  }
  throw new Error('storybook did not become ready');
}

async function inspect(page, version, selectors) {
  await page.addScriptTag({ content: version.source });
  return page.evaluate(async ({ selectors: wanted }) => {
    const describe = (element) => {
      if (!(element instanceof Element)) return null;
      if (element.id) return `#${CSS.escape(element.id)}`;
      return element.tagName.toLowerCase() + (element.classList.length ? `.${[...element.classList].join('.')}` : '');
    };
    const bySelector = {};
    axe.teardown();
    axe.setup();
    try {
      for (const selector of wanted) {
        const element = document.querySelector(selector);
        if (!element) throw new Error(`missing ${selector}`);
        const rect = element.getBoundingClientRect();
        bySelector[selector] = {
          rect: { x: rect.x, y: rect.y, width: rect.width, height: rect.height },
          axeStack: axe.commons.dom.getElementStack(element).map(describe),
          uaStack: document.elementsFromPoint(rect.x + rect.width / 2, rect.y + rect.height / 2).map(describe),
        };
      }
    } finally {
      axe.teardown();
    }
    const scan = await axe.run(document, { runOnly: { type: 'rule', values: ['color-contrast'] } });
    const find = (selector) => {
      for (const category of ['violations', 'incomplete', 'passes']) {
        const rule = scan[category].find((entry) => entry.id === 'color-contrast');
        const node = rule?.nodes.find((entry) => entry.target.some((target) => target.includes(selector)));
        if (node) return { category, target: node.target, checks: node.any };
      }
      return { category: 'not-reported' };
    };
    for (const selector of wanted) bySelector[selector].colorContrast = find(selector);
    return { axeVersion: axe.version, bySelector };
  }, { selectors });
}

async function inspectCdp(page, selectors) {
  const cdp = await page.context().newCDPSession(page);
  try {
    await cdp.send('DOM.enable');
    await cdp.send('CSS.enable');
    const { root } = await cdp.send('DOM.getDocument');
    const snapshot = await cdp.send('DOMSnapshot.captureSnapshot', {
      computedStyles: ['color', 'background-color', 'background-image', 'font-size', 'font-weight'],
      includePaintOrder: true,
      includeBlendedBackgroundColors: true,
      includeTextColorOpacities: true,
    });
    const result = {};
    for (const selector of selectors) {
      const { nodeId } = await cdp.send('DOM.querySelector', { nodeId: root.nodeId, selector });
      const { node } = await cdp.send('DOM.describeNode', { nodeId });
      const documentSnapshot = snapshot.documents[0];
      const domIndex = documentSnapshot.nodes.backendNodeId.indexOf(node.backendNodeId);
      const layoutIndex = documentSnapshot.layout.nodeIndex.indexOf(domIndex);
      const stringAt = (index) => index === undefined ? undefined : snapshot.strings[index];
      result[selector] = {
        background: await cdp.send('CSS.getBackgroundColors', { nodeId }),
        computed: (await cdp.send('CSS.getComputedStyleForNode', { nodeId })).computedStyle
          .filter(({ name }) => [
            'color', 'background-color', 'background-image', 'border-top-color', 'border-top-width',
            'box-shadow', 'filter', 'mix-blend-mode', 'opacity', 'pointer-events', 'position',
          ].includes(name)),
        snapshot: layoutIndex < 0 ? null : {
          paintOrder: documentSnapshot.layout.paintOrders?.[layoutIndex],
          blendedBackgroundColors: Array.isArray(documentSnapshot.layout.blendedBackgroundColors?.[layoutIndex])
            ? documentSnapshot.layout.blendedBackgroundColors[layoutIndex].map(stringAt)
            : documentSnapshot.layout.blendedBackgroundColors?.[layoutIndex],
          textColorOpacity: documentSnapshot.layout.textColorOpacities?.[layoutIndex],
          bounds: documentSnapshot.layout.bounds[layoutIndex],
          text: stringAt(documentSnapshot.layout.text[layoutIndex]),
        },
      };
    }
    return result;
  } finally {
    await cdp.detach();
  }
}

const storybook = spawn(
  'pnpm',
  ['--filter', '@simpleview/sv-mosaic-storybook', 'exec', 'storybook', 'dev', '-p', String(PORT), '--ci', '--no-open'],
  { cwd: TARGET, stdio: ['ignore', 'pipe', 'pipe'] },
);
let storybookLog = '';
storybook.stdout.on('data', (chunk) => { storybookLog += String(chunk); });
storybook.stderr.on('data', (chunk) => { storybookLog += String(chunk); });
const browser = await chromium.launch({ headless: true });
const observations = [];
try {
  await waitForServer(storybook);
  for (const version of versions) {
    const controlPage = await browser.newPage();
    try {
      await controlPage.setContent(controls);
      observations.push({
        requestedVersion: version.requested,
        sourcePath: version.path,
        sourceSha256: version.sha256,
        surface: 'isolated-controls',
        cdp: await inspectCdp(controlPage, ['#known-bad', '#known-good']),
        ...(await inspect(controlPage, version, ['#known-bad', '#known-good'])),
      });
    } finally {
      await controlPage.close();
    }

    const mosaicPage = await browser.newPage();
    try {
      await mosaicPage.goto(STORY, { waitUntil: 'load' });
      await mosaicPage.locator('#required-input').fill('ok');
      await mosaicPage.locator('#email-input').fill('bad');
      await mosaicPage.locator('form button[aria-label="Save"]').focus();
      const decorativePaint = await mosaicPage.evaluate(() => {
        const input = document.querySelector('#email-input');
        const outline = input?.parentElement?.querySelector('fieldset[aria-hidden="true"]');
        if (!(input instanceof HTMLElement) || !(outline instanceof HTMLElement)) return null;
        const describeStyle = (element, pseudo = null) => {
          const style = getComputedStyle(element, pseudo);
          return {
            backgroundColor: style.backgroundColor,
            backgroundImage: style.backgroundImage,
            borderTop: style.borderTop,
            borderRight: style.borderRight,
            borderBottom: style.borderBottom,
            borderLeft: style.borderLeft,
            boxShadow: style.boxShadow,
            content: style.content,
            filter: style.filter,
            mixBlendMode: style.mixBlendMode,
            opacity: style.opacity,
            pointerEvents: style.pointerEvents,
            position: style.position,
          };
        };
        const rect = (element) => {
          const r = element.getBoundingClientRect();
          return { x: r.x, y: r.y, width: r.width, height: r.height, top: r.top, right: r.right, bottom: r.bottom, left: r.left };
        };
        return {
          inputRect: rect(input),
          outlineRect: rect(outline),
          outlineHtml: outline.outerHTML,
          outlineStyle: describeStyle(outline),
          outlineBefore: describeStyle(outline, '::before'),
          outlineAfter: describeStyle(outline, '::after'),
          descendants: [...outline.querySelectorAll('*')].map((element) => ({
            tag: element.tagName.toLowerCase(),
            html: element.outerHTML,
            rect: rect(element),
            style: describeStyle(element),
            before: describeStyle(element, '::before'),
            after: describeStyle(element, '::after'),
          })),
        };
      });
      if (version.requested === '4.13.0') {
        await mosaicPage.locator('#email-input').screenshot({ path: resolve(HERE, 'mosaic-email-input.png') });
      }
      observations.push({
        requestedVersion: version.requested,
        sourcePath: version.path,
        sourceSha256: version.sha256,
        surface: 'mosaic-email',
        story: STORY,
        decorativePaint,
        cdp: await inspectCdp(mosaicPage, ['#email-input']),
        ...(await inspect(mosaicPage, version, ['#email-input'])),
      });
    } finally {
      await mosaicPage.close();
    }
  }
} finally {
  await browser.close();
  if (storybook.exitCode === null) {
    storybook.kill('SIGTERM');
    await new Promise((resolveExit) => storybook.once('exit', resolveExit));
  }
}

writeFileSync(resolve(HERE, 'axe-version-calibration.json'), `${JSON.stringify({
  schema: 'wcag-bot.axe-version-calibration/v1',
  runAt: new Date().toISOString(),
  target: TARGET,
  targetHead: 'e10c23e44689e1bc4ca47f35518df485ec8df584',
  observations,
  storybookLogTail: storybookLog.slice(-4000),
}, null, 2)}\n`);
