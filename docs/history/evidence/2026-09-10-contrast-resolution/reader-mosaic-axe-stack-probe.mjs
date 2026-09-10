/** Local, candidate-worktree diagnostic only. No host oracle or product edit. */
import { writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

const require = createRequire(import.meta.url);
const { chromium } = require('../../../../node_modules/.pnpm/playwright@1.62.1/node_modules/playwright');
const here = dirname(fileURLToPath(import.meta.url));
const resultPath = join(here, 'reader-mosaic-axe-stack-probe-result.json');
const storyUrl = 'http://127.0.0.1:10022/iframe.html?id=components-form--validators&viewMode=story';
const engines = {
  axe412: join(process.cwd(), 'node_modules/.pnpm/axe-core@4.12.1/node_modules/axe-core/axe.min.js'),
  axe413: join(process.cwd(), 'node_modules/.pnpm/axe-core@4.13.0/node_modules/axe-core/axe.min.js'),
};

function label(element) {
  if (!element) return null;
  return {
    id: element.id || null,
    tag: element.tagName.toLowerCase(),
    className: typeof element.className === 'string' ? element.className : null,
    ariaLabel: element.getAttribute('aria-label'),
  };
}

async function inspect(frame, enginePath) {
  await frame.addScriptTag({ path: enginePath });
  const axeResult = await frame.evaluate(async () => window.axe.run('#email-input', {
    runOnly: { type: 'rule', values: ['color-contrast'] },
  }));
  return frame.evaluate((result) => {
    const node = document.querySelector('#email-input');
    const { dom, color } = window.axe.commons;
    const label = (element) => !element ? null : ({
      id: element.id || null,
      tag: element.tagName.toLowerCase(),
      className: typeof element.className === 'string' ? element.className : null,
      ariaLabel: element.getAttribute('aria-label'),
    });
    const toLabels = (stack) => stack?.map((element) => label(element)) ?? null;
    window.axe.setup(document);
    const rect = node.getBoundingClientRect();
    const center = { x: rect.left + rect.width / 2, y: rect.top + rect.height / 2 };
    const textStacks = dom.getTextElementStack(node).map(toLabels);
    const elementStack = toLabels(dom.getElementStack(node));
    color.incompleteData.clear();
    const backgroundStack = toLabels(color.getBackgroundStack(node));
    const bgReason = color.incompleteData.get('bgColor') || null;
    color.incompleteData.clear();
    const ancestors = [];
    for (let current = node; current && current.nodeType === 1; current = current.parentElement) {
      const before = getComputedStyle(current, ':before');
      const after = getComputedStyle(current, ':after');
      ancestors.push({
        node: label(current),
        style: {
          display: getComputedStyle(current).display,
          position: getComputedStyle(current).position,
          zIndex: getComputedStyle(current).zIndex,
          opacity: getComputedStyle(current).opacity,
          transform: getComputedStyle(current).transform,
          backgroundColor: getComputedStyle(current).backgroundColor,
          backgroundImage: getComputedStyle(current).backgroundImage,
        },
        pseudo: [
          { name: ':before', content: before.content, display: before.display, position: before.position, backgroundColor: before.backgroundColor },
          { name: ':after', content: after.content, display: after.display, position: after.position, backgroundColor: after.backgroundColor },
        ],
      });
    }
    const output = {
      version: window.axe.version,
      axe: {
        passes: result.passes.map((rule) => rule.id),
        violations: result.violations.map((rule) => ({ id: rule.id, nodes: rule.nodes.map((entry) => ({ target: entry.target, any: entry.any.map((check) => check.data) })) })),
        incomplete: result.incomplete.map((rule) => ({ id: rule.id, nodes: rule.nodes.map((entry) => ({ target: entry.target, any: entry.any.map((check) => check.data) })) })),
      },
      node: { value: node.value, ariaInvalid: node.getAttribute('aria-invalid'), rect, active: document.activeElement === node },
      center,
      nativeStack: document.elementsFromPoint(center.x, center.y).slice(0, 12).map(label),
      textStacks,
      elementStack,
      backgroundStack,
      bgReason,
      ancestors,
    };
    window.axe.teardown();
    return output;
  }, axeResult);
}

const browser = await chromium.launch();
try {
  const page = await browser.newPage({ viewport: { width: 1400, height: 900 } });
  await page.goto(storyUrl, { waitUntil: 'networkidle' });
  await page.locator('#required-input').fill('ok');
  await page.locator('#email-input').fill('bad');
  await page.locator('form button[aria-label="Save"]').focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(300);
  const result = {
    schema: 'wcag.reader.mosaic-axe-stack-probe/v1',
    storyUrl,
    engines: {},
  };
  for (const [name, enginePath] of Object.entries(engines)) result.engines[name] = await inspect(page, enginePath);
  writeFileSync(resultPath, `${JSON.stringify(result, null, 2)}\n`);
  console.log(resultPath);
} finally {
  await browser.close();
}
