import { chromium } from '/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1910-codex-calibration-2026-09-10/node_modules/.pnpm/playwright@1.62.1/node_modules/playwright/index.mjs';

const base = 'http://127.0.0.1:10002/iframe.html?id=components-form--validators&viewMode=story';
const browser = await chromium.launch({ headless: true });
const output = {
  capturedAt: new Date().toISOString(),
  command: 'node docs/history/evidence/2026-09-10-codex-calibration/run-mosaic-baseline-fresh.mjs',
  worktree: '/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1910-codex-calibration-2026-09-10',
  sourceSha: 'd088069214f0b70e2fdd34b506132b81d180d401',
  story: 'components-form--validators',
  url: base,
  server: { port: 10002, pid: 82717 },
  browser: await browser.version(),
  cases: [],
};

async function openPage() {
  const page = await browser.newPage();
  await page.goto(base, { waitUntil: 'networkidle' });
  await page.getByRole('button', { name: 'Save', exact: true }).waitFor();
  return page;
}

async function state(page, target) {
  return page.evaluate((targetId) => ({
    active: {
      tag: document.activeElement?.tagName ?? null,
      id: document.activeElement?.id ?? null,
      text: document.activeElement?.textContent?.trim() ?? null,
      ariaLabel: document.activeElement?.getAttribute('aria-label') ?? null,
    },
    target: {
      id: targetId,
      ariaInvalid: document.getElementById(targetId)?.getAttribute('aria-invalid') ?? null,
    },
  }), target);
}

{
  const page = await openPage();
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await save.click();
  await page.waitForTimeout(500);
  output.cases.push({
    name: 'mouse-empty-required',
    setup: [],
    action: "click getByRole('button', { name: 'Save', exact: true })",
    expectedFirstError: "getByRole('textbox', { name: 'Required', exact: true })",
    observation: await state(page, 'required-input'),
  });
  await page.close();
}

{
  const page = await openPage();
  await page.getByRole('textbox', { name: 'Required', exact: true }).fill('ok');
  await page.getByRole('textbox', { name: 'Email', exact: true }).fill('bad');
  const save = page.getByRole('button', { name: 'Save', exact: true });
  await save.focus();
  await page.keyboard.press('Enter');
  await page.waitForTimeout(500);
  output.cases.push({
    name: 'keyboard-invalid-email',
    setup: [
      "fill getByRole('textbox', { name: 'Required', exact: true }) with ok",
      "fill getByRole('textbox', { name: 'Email', exact: true }) with bad",
    ],
    action: 'focus Save; press Enter',
    expectedFirstError: "getByRole('textbox', { name: 'Email', exact: true })",
    observation: await state(page, 'email-input'),
  });
  await page.close();
}

await browser.close();
process.stdout.write(`${JSON.stringify(output, null, 2)}\n`);
