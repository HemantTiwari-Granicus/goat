import { readFileSync, writeFileSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { PlaywrightSubstrate, applySetup, scanForRegression, substrateUrl } from '../../../../../packages/a11y-verify/dist/index.js';

const dir = dirname(fileURLToPath(import.meta.url));
const arm = process.argv[2];
if (arm !== 'base' && arm !== 'candidate') throw new Error('expected base or candidate');
const spec = JSON.parse(readFileSync(resolve(dir, 'spec.json'), 'utf8'));
const substrate = new PlaywrightSubstrate();
try {
  const session = await substrate.open(spec);
  try {
    await session.page.goto(substrateUrl(spec), { waitUntil: 'load' });
    await applySetup(session.page, spec.substrate.setup);
    const scan = await scanForRegression(session, spec.target.selector);
    writeFileSync(resolve(dir, `${arm}-regression-scan.json`), `${JSON.stringify(scan, null, 2)}\n`);
    console.log(`${arm}: findings=${scan.findings.length}, incomplete=${scan.incomplete.length}, scopeMatched=${scan.scopeMatched}, totalElements=${scan.totalElements}`);
  } finally {
    await session.close();
  }
} finally {
  await substrate.dispose();
}
