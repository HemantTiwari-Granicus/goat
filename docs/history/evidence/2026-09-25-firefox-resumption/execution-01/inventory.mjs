import { execFileSync } from 'node:child_process';
import { createHash } from 'node:crypto';
import { existsSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createRequire } from 'node:module';

const here = dirname(fileURLToPath(import.meta.url));
const goat = resolve(here, '../../../../..');
const mosaic = '/Users/Shared/sv-kubernetes/containers/sv-mosaic';
const command = (file, args, cwd = goat) => execFileSync(file, args, { cwd, encoding: 'utf8' }).trim();
const hash = (file) => existsSync(file) ? createHash('sha256').update(readFileSync(file)).digest('hex') : null;
const req = createRequire(resolve(goat, 'packages/a11y-verify/package.json'));
const pwReq = createRequire(req.resolve('playwright/package.json'));
const pw = req('playwright');
const browsers = JSON.parse(readFileSync(resolve(dirname(pwReq.resolve('playwright-core')), 'browsers.json'), 'utf8'));
const firefox = browsers.browsers.find(row => row.name === 'firefox');
const goatFiles = ['pnpm-lock.yaml', 'packages/a11y-verify/src/substrate/playwright.ts', 'packages/a11y-verify/test/adversarial-round12.test.ts', 'packages/a11y-verify/test/engine-tab-delivery.test.ts', 'scripts/release-check.mjs', 'package.json'];
const mosaicFiles = ['pnpm-lock.yaml', 'package.json', '.gitignore', '.ignore', 'draft-pr-accessibility-review.md'];
const envKeys = ['PLAYWRIGHT_BROWSERS_PATH', 'PLAYWRIGHT_SKIP_BROWSER_DOWNLOAD', 'PLAYWRIGHT_FIREFOX_EXECUTABLE_PATH', 'MOZ_DISABLE_CONTENT_SANDBOX', 'MOZ_DISABLE_GMP_SANDBOX', 'MOZ_HEADLESS', 'MOZ_LOG', 'MOZ_LOG_FILE', 'DYLD_INSERT_LIBRARIES', 'DYLD_LIBRARY_PATH', 'DISPLAY', 'TMPDIR'];
const result = {
  capturedAt: new Date().toISOString(),
  goat: {
    path: goat,
    branch: command('git', ['branch', '--show-current']),
    head: command('git', ['rev-parse', 'HEAD']),
    statusPorcelainV1: command('git', ['status', '--porcelain=v1', '-uall']),
    sha256: Object.fromEntries(goatFiles.map(path => [path, hash(resolve(goat, path))])),
  },
  mosaic: {
    path: mosaic,
    branch: command('git', ['branch', '--show-current'], mosaic),
    head: command('git', ['rev-parse', 'HEAD'], mosaic),
    statusPorcelainV1: command('git', ['status', '--porcelain=v1', '-uall'], mosaic),
    sha256: Object.fromEntries(mosaicFiles.map(path => [path, hash(resolve(mosaic, path))])),
  },
  runtime: {
    node: process.version,
    platform: process.platform,
    arch: process.arch,
    macOS: command('sw_vers', ['-productVersion']),
    macOSBuild: command('sw_vers', ['-buildVersion']),
    playwright: req('playwright/package.json').version,
    firefoxPin: firefox,
    firefoxExecutable: pw.firefox.executablePath(),
    firefoxExecutableSha256: hash(pw.firefox.executablePath()),
    desktopFirefox: command('/usr/libexec/PlistBuddy', ['-c', 'Print CFBundleShortVersionString', '/Applications/Firefox.app/Contents/Info.plist']),
    envOverrides: Object.fromEntries(envKeys.map(key => [key, key in process.env ? (key === 'TMPDIR' ? process.env[key] : 'set') : 'unset'])),
  },
};
writeFileSync(resolve(here, 'inventory.json'), JSON.stringify(result, null, 2) + '\n');
console.log(JSON.stringify({ capturedAt: result.capturedAt, goatHead: result.goat.head, mosaicHead: result.mosaic.head, artifact: resolve(here, 'inventory.json') }));
