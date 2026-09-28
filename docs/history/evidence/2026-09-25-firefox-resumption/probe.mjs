import { spawn, execFileSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const require = createRequire(resolve(here, '../../../../packages/a11y-verify/package.json'));
const playwright = require('playwright');
const playwrightPackage = require('playwright/package.json');
const playwrightRequire = createRequire(require.resolve('playwright/package.json'));
const browsers = JSON.parse(readFileSync(resolve(dirname(playwrightRequire.resolve('playwright-core')), 'browsers.json'), 'utf8'));
const firefox = browsers.browsers.find(browser => browser.name === 'firefox');

if (process.argv[2] === 'child') {
  let browser;
  let context;
  try {
    browser = await playwright.firefox.launch({ headless: true, timeout: 25_000 });
    context = await browser.newContext();
    const page = await context.newPage();
    await page.setContent('<title>Firefox pinned smoke</title><main>ready</main>');
    console.log(JSON.stringify({ ok: true, title: await page.title(), browserType: browser.browserType().name(), browserVersion: browser.version() }));
  } catch (error) {
    console.error(error?.stack ?? String(error));
    process.exitCode = 1;
  } finally {
    await context?.close().catch(() => {});
    await browser?.close().catch(() => {});
  }
} else {
  const startedAt = new Date().toISOString();
  const started = Date.now();
  const child = spawn(process.execPath, [fileURLToPath(import.meta.url), 'child'], {
    cwd: resolve(here, '../../../../packages/a11y-verify'),
    detached: true,
    stdio: ['ignore', 'pipe', 'pipe'],
  });
  let stdout = '';
  let stderr = '';
  child.stdout.on('data', chunk => { stdout += chunk; });
  child.stderr.on('data', chunk => { stderr += chunk; });
  let timedOut = false;
  const timeout = setTimeout(() => {
    timedOut = true;
    try { process.kill(-child.pid, 'SIGTERM'); } catch {}
    setTimeout(() => { try { process.kill(-child.pid, 'SIGKILL'); } catch {} }, 1500).unref();
  }, 43_000);
  const outcome = await new Promise(resolve => child.on('close', (code, signal) => resolve({ code, signal })));
  clearTimeout(timeout);
  const result = {
    startedAt,
    finishedAt: new Date().toISOString(),
    elapsedMs: Date.now() - started,
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    playwrightVersion: playwrightPackage.version,
    pinnedFirefox: {
      revision: firefox.revision,
      browserVersion: firefox.browserVersion,
      executablePath: playwright.firefox.executablePath(),
    },
    desktopFirefoxVersion: execFileSync('/usr/libexec/PlistBuddy', ['-c', 'Print CFBundleShortVersionString', '/Applications/Firefox.app/Contents/Info.plist'], { encoding: 'utf8' }).trim(),
    executionContext: `${process.argv[2] === 'host' ? 'approved host execution' : 'Codex workspace-write sandbox'}; default Playwright launch, no executable override`,
    timedOut,
    ...outcome,
    stdout,
    stderr,
  };
  writeFileSync(resolve(here, 'probe.json'), JSON.stringify(result, null, 2) + '\n');
  writeFileSync(resolve(here, 'probe.log'), `STDOUT\n${stdout}\nSTDERR\n${stderr}`);
  console.log(JSON.stringify({ ok: outcome.code === 0 && !timedOut, timedOut, code: outcome.code, signal: outcome.signal, elapsedMs: result.elapsedMs, artifact: resolve(here, 'probe.json') }));
  if (outcome.code !== 0 || timedOut) process.exitCode = 1;
}
