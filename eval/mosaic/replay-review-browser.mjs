#!/usr/bin/env node
/** Browser replay of unchanged historical components; fixture code only mounts them. */
import assert from 'node:assert/strict';
import { createHash } from 'node:crypto';
import { execFileSync } from 'node:child_process';
import { createServer } from 'node:http';
import { createRequire } from 'node:module';
import { existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, symlinkSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { REVIEW_CASES } from './replay-review.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const root = resolve(here, '../..');
const require = createRequire(import.meta.url);
const vite = createRequire(require.resolve('vitest/package.json')).resolve('vite');
const { build } = createRequire(vite)('esbuild');
const { chromium, webkit } = createRequire(join(root, 'packages/a11y-verify/package.json'))('playwright');
const digest = bytes => createHash('sha256').update(bytes).digest('hex');
const git = (repo, args) => execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8', maxBuffer: 64 * 1024 * 1024 });

export const BROWSER_SCENARIOS = Object.freeze([
  { pr: 1000, scenario: 'selection', expected: { base: 'FAIL', reviewed: 'PASS', corrected: 'PASS' } },
  { pr: 1001, scenario: 'sections', expected: { base: 'FAIL', reviewed: 'FAIL', corrected: 'PASS' } },
  // The generic Dialog control is deliberately retained: it shows why caller
  // evidence is required when a callback argument can become destructive.
  { pr: 1002, scenario: 'dialog', expected: { base: 'FAIL', reviewed: 'PASS', corrected: 'PASS' } },
  { pr: 1002, scenario: 'form', expected: { base: 'FAIL', reviewed: 'FAIL', corrected: 'PASS' } },
  { pr: 1002, scenario: 'address', expected: { base: 'FAIL', reviewed: 'FAIL', corrected: 'PASS' } },
  { pr: 1002, scenario: 'coordinates', expected: { base: 'FAIL', reviewed: 'FAIL', corrected: 'PASS' } },
]);
const ENGINES = Object.freeze(['chromium', 'webkit']);
const PHASES = Object.freeze(['base', 'reviewed', 'corrected']);

export function verifyBrowserReplayMatrix(runs, { onlyPr, onlyPhase } = {}) {
  const expected = BROWSER_SCENARIOS
    .filter(cell => !onlyPr || cell.pr === onlyPr)
    .flatMap(cell => PHASES.filter(phase => !onlyPhase || phase === onlyPhase)
      .flatMap(phase => ENGINES.map(engine => ({ pr: cell.pr, phase, engine, scenario: cell.scenario, expected: cell.expected[phase] }))));
  const key = row => `${row.pr}/${row.phase}/${row.engine}/${row.scenario}`;
  const byKey = new Map();
  const duplicates = [];
  for (const row of runs) {
    const rowKey = key(row);
    if (byKey.has(rowKey)) duplicates.push(rowKey);
    else byKey.set(rowKey, row);
  }
  const missing = expected.filter(row => !byKey.has(key(row))).map(key);
  const unexpected = [...byKey.keys()].filter(rowKey => !expected.some(row => key(row) === rowKey));
  const mismatches = expected.flatMap(row => {
    const observed = byKey.get(key(row));
    return observed && (observed.verdict !== row.expected || observed.expected !== row.expected) ? [{ key: key(row), expected: row.expected, verdict: observed.verdict }] : [];
  });
  return { expected, missing, unexpected, duplicates, mismatches,
    complete: expected.length > 0 && missing.length === 0 && unexpected.length === 0 && duplicates.length === 0,
    matchesExpected: expected.length > 0 && missing.length === 0 && unexpected.length === 0 && duplicates.length === 0 && mismatches.length === 0 };
}

async function cancelTwice(page, scenario) {
  const invoker = scenario === 'address' || scenario === 'coordinates' ? page.getByRole('button', { name: 'Remove', exact: true }).first() : page.locator('#invoker');
  const before = await page.locator('#state').textContent();
  const routeBefore = await page.locator('#route').textContent();
  const fieldBefore = scenario === 'form' ? await page.getByRole('textbox', { name: 'Field A' }).inputValue() : null;
  const urlBefore = page.url();
  const observations = [];
  for (let cycle = 1; cycle <= 2; cycle++) {
    await invoker.click();
    await page.getByRole('dialog').waitFor({ state: 'visible' });
    await page.keyboard.press('Escape');
    await page.getByRole('dialog').waitFor({ state: 'hidden', timeout: 2500 });
    const state = await page.locator('#state').textContent();
    const route = await page.locator('#route').textContent();
    const focused = await invoker.evaluate(node => document.activeElement === node);
    assert.equal(state, before, 'Escape changed production caller data/navigation state');
    assert.equal(route, routeBefore, 'Escape changed declared production caller route state');
    assert.equal(page.url(), urlBefore, 'Escape changed navigation URL');
    assert.equal(focused, true, 'Escape did not restore invoker focus');
    if (scenario === 'form') assert.equal(await page.getByRole('textbox', { name: 'Field A' }).inputValue(), fieldBefore, 'Escape discarded edited form data');
    observations.push({ cycle, initial: { state: before, route: routeBefore }, action: 'open then Escape', observation: { state, route, focused, dialog: 'closed' } });
  }
  return observations;
}

async function sectionNavigation(page) {
  const observations = [];
  for (const [title, activation] of [['Section B', 'Enter'], ['Section A', 'Space'], ['Section B', 'Space']]) {
    const nav = page.getByTestId('section-wrapper').getByRole('button', { name: title, exact: true });
    await nav.focus();
    await page.keyboard.press(activation);
    const heading = page.getByRole('heading', { name: title, exact: true, level: 3 });
    assert.equal(await heading.evaluate(node => document.activeElement === node), true, 'section navigation did not focus its heading');
    assert.equal(await heading.evaluate(node => node.closest('button') === null), true, 'focusable heading is nested in a button');
    const toggle = page.getByRole('button', { name: `Collapse ${title}`, exact: true });
    assert.equal(await toggle.getAttribute('aria-expanded'), 'true', 'section did not expose expanded state');
    const field = page.getByRole('textbox', { name: title === 'Section B' ? 'Field B' : 'Field A', exact: true });
    await field.waitFor({ state: 'visible' });
    await page.keyboard.press('Tab');
    if (!(await field.evaluate(node => document.activeElement === node))) {
      assert.equal(await toggle.evaluate(node => document.activeElement === node), true, 'Tab escaped the target section before its first field');
      await page.keyboard.press('Tab');
    }
    assert.equal(await field.evaluate(node => document.activeElement === node), true, 'section first field is not reachable after its heading/toggle');
    observations.push({ title, activation, expanded: true, focusedHeading: true, firstFieldReached: true });
  }
  return observations;
}

async function selection(page) {
  const row = page.getByRole('row');
  const checkbox = page.getByRole('checkbox');
  const observations = [];
  for (const checked of [false, true, false]) {
    if (await checkbox.isChecked() !== checked) await checkbox.click();
    assert.equal(await row.getAttribute('aria-selected'), String(checked));
    observations.push({ checked, rowSelected: await row.getAttribute('aria-selected') });
  }
  return observations;
}

export async function runBrowserReplay({ targetRepo, outputDir, onlyPr, onlyPhase }) {
  if (onlyPhase && !PHASES.includes(onlyPhase)) throw new Error(`unknown browser replay phase: ${onlyPhase}`);
  if (onlyPr && !REVIEW_CASES.some(item => item.pr === onlyPr)) throw new Error(`unknown browser replay PR: ${onlyPr}`);
  targetRepo = realpathSync(targetRepo); outputDir = resolve(outputDir); mkdirSync(outputDir, { recursive: true });
  const scratch = realpathSync(mkdtempSync(join(tmpdir(), 'goat-review-browser-')));
  const fixture = join(here, 'replay-review-browser.fixture.tsx');
  const recipeIdentity = digest(Buffer.concat([readFileSync(fixture), readFileSync(fileURLToPath(import.meta.url))]));
  const runs = [];
  const installedLockfileSha256 = digest(readFileSync(join(targetRepo, 'pnpm-lock.yaml')));
  for (const item of REVIEW_CASES.filter(item => !onlyPr || item.pr === onlyPr)) {
    for (const phase of ['base', 'reviewed', 'corrected'].filter(phase => !onlyPhase || phase === onlyPhase)) {
      const checkout = join(scratch, `pr${item.pr}-${phase}`);
      git(targetRepo, ['worktree', 'add', '--detach', checkout, item[phase]]);
      let server;
      try {
        const lockfileSha256 = digest(git(targetRepo, ['show', `${item[phase]}:pnpm-lock.yaml`]));
        if (lockfileSha256 !== installedLockfileSha256) {
          throw new Error('historical and dependency-installation lockfiles differ; install matching dependencies before browser replay');
        }
        symlinkSync(join(targetRepo, 'node_modules'), join(checkout, 'node_modules'), 'dir');
        const modules = join(targetRepo, 'packages/mosaic/node_modules');
        symlinkSync(modules, join(checkout, 'packages/mosaic/node_modules'), 'dir');
        const bundled = await build({ stdin: { contents: readFileSync(fixture, 'utf8'), resolveDir: join(checkout, 'packages/mosaic'), loader: 'tsx' },
          absWorkingDir: join(checkout, 'packages/mosaic'), bundle: true, write: false, outfile: 'app.js', platform: 'browser', format: 'iife',
          alias: { '@root': join(checkout, 'packages/mosaic/src') }, define: { 'process.env.NODE_ENV': '"development"' },
          loader: { '.svg': 'dataurl', '.png': 'dataurl', '.woff': 'dataurl', '.woff2': 'dataurl' }, logLevel: 'silent' });
        const assets = new Map(bundled.outputFiles.map(file => [file.path.split('/').at(-1), file.contents]));
        const buildFingerprint = digest(Buffer.concat([...assets.values()].map(bytes => Buffer.from(bytes))));
        server = createServer((request, response) => {
          const name = new URL(request.url, 'http://localhost').pathname.slice(1);
          if (assets.has(name)) { response.setHeader('Content-Type', name.endsWith('.css') ? 'text/css' : 'text/javascript'); response.end(assets.get(name)); }
          else { response.setHeader('Content-Type', 'text/html'); response.end('<!doctype html><meta charset="utf-8"><link rel="stylesheet" href="/app.css"><div id="root"></div><script src="/app.js"></script>'); }
        });
        await new Promise(resolve => server.listen(0, '127.0.0.1', resolve));
        const origin = `http://127.0.0.1:${server.address().port}`;
        process.stdout.write(`pr${item.pr}-${phase} built ${buildFingerprint} ${origin}\n`);
        for (const [engine, provider] of [['chromium', chromium], ['webkit', webkit]]) {
          const browser = await provider.launch({ headless: true });
          try {
            for (const browserCase of BROWSER_SCENARIOS.filter(cell => cell.pr === item.pr)) {
              const { scenario } = browserCase;
              const page = await browser.newPage({ viewport: { width: 1280, height: 1000 } });
              const errors = [];
              page.on('pageerror', error => errors.push(error.message));
              await page.route('**/*', route => new URL(route.request().url()).origin === origin ? route.continue() : route.abort());
              const row = { pr: item.pr, ticket: item.ticket, phase, revision: item[phase], engine, browserVersion: browser.version(), scenario,
                sourceFingerprint: digest(git(checkout, ['ls-tree', '-r', 'HEAD', '--', 'packages/mosaic/src'])), recipeIdentity, buildFingerprint,
                lockfileSha256, installedLockfileSha256, startedAt: new Date().toISOString(), expected: browserCase.expected[phase], nativeReader: 'unmeasured' };
              try {
                await page.goto(`${origin}/?scenario=${scenario}`, { waitUntil: 'load' });
                await page.locator('#root > *').first().waitFor({ timeout: 10000 });
                if (errors.length) throw new Error(`fixture startup error: ${errors.join('; ')}`);
                row.observations = scenario === 'selection' ? await selection(page) : scenario === 'sections' ? await sectionNavigation(page) : await cancelTwice(page, scenario);
                row.verdict = 'PASS';
              } catch (error) {
                row.verdict = errors.length || /fixture startup|#root/.test(String(error)) ? 'INCONCLUSIVE' : 'FAIL';
                row.error = error.stack; row.pageErrors = errors;
              }
              row.finishedAt = new Date().toISOString();
              const stem = `pr${item.pr}-${phase}-${engine}-${scenario}`;
              row.screenshot = `${stem}.png`;
              await page.screenshot({ path: join(outputDir, row.screenshot), fullPage: true });
              row.html = `${stem}.html`;
              writeFileSync(join(outputDir, row.html), await page.content());
              runs.push(row);
              const matrix = verifyBrowserReplayMatrix(runs, { onlyPr, onlyPhase });
              writeFileSync(join(outputDir, 'browser-results.json'), `${JSON.stringify({ schemaVersion: 1, method: 'browser/actual-historical-components', matrix, runs }, null, 2)}\n`);
              process.stdout.write(`${stem} ${row.verdict}\n`);
              await page.close();
            }
          } finally { await browser.close(); }
        }
        git(checkout, ['diff', '--exit-code', 'HEAD', '--', 'packages/mosaic/src']);
      } finally {
        if (server) await new Promise(resolve => server.close(resolve));
        git(targetRepo, ['worktree', 'remove', '--force', checkout]);
      }
    }
  }
  return runs;
}

if (process.argv[1] && import.meta.url === pathToFileURL(resolve(process.argv[1])).href) {
  const args = Object.fromEntries(process.argv.slice(2).reduce((pairs, arg, i, all) => i % 2 ? pairs : [...pairs, [arg.replace(/^--/, ''), all[i + 1]]], []));
  if (!args['target-repo'] || !args.out) throw new Error('usage: --target-repo <repo> --out <dir> [--pr N] [--phase phase]');
  const runs = await runBrowserReplay({ targetRepo: args['target-repo'], outputDir: args.out, onlyPr: Number(args.pr) || undefined, onlyPhase: args.phase });
  const matrix = verifyBrowserReplayMatrix(runs, { onlyPr: Number(args.pr) || undefined, onlyPhase: args.phase });
  process.exitCode = runs.length && matrix.matchesExpected ? 0 : 1;
}
