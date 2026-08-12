import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { withSpecId } from '@wcag-bot/assertion-spec';
import { PlaywrightSubstrate, createRulesGate, scanWithAxe, verify } from '../dist/index.js';

const F = pathToFileURL(join(process.cwd(), 'probe/fx-g1b.html')).href;
const spec = (assertions, selector) =>
  withSpecId({
    specVersion: 1,
    ticket: { key: 'G1-2', url: 'https://t.example.com/G1-2', title: 'g', body: '' },
    criterion: { wcagSc: '1.1.1', level: 'A' },
    substrate: { kind: 'component', harnessUrl: F, component: 'C', fixture: 'default' },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['app/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });

const cap = (p, ms, label) =>
  Promise.race([
    p,
    new Promise((_, rej) => setTimeout(() => rej(new Error(`TIMED OUT after ${ms}ms: ${label}`)), ms)),
  ]);

const sub = new PlaywrightSubstrate();
const s = await sub.open(spec([], 'body'));
await s.page.goto(F, { waitUntil: 'load' });
await s.page.waitForTimeout(500);

console.log('frames playwright sees:', s.page.frames().length);

const t0 = Date.now();
try {
  const scan = await cap(scanWithAxe(s, spec([], '#frame')), 120_000, 'scanWithAxe');
  console.log(`scan finished in ${Date.now() - t0}ms`);
  console.log('  violations:', JSON.stringify(scan.violations.map((v) => v.ruleId)));
  console.log('  incomplete:', JSON.stringify(scan.incomplete.map((v) => v.ruleId)));
  console.log('  passes includes image-alt   :', scan.passes.includes('image-alt'));
  console.log('  passes includes button-name :', scan.passes.includes('button-name'));
  console.log('  passes includes frame-tested:', scan.passes.includes('frame-tested'));

  for (const ruleId of ['image-alt', 'button-name']) {
    const r = await cap(
      verify({
        spec: spec([{ kind: 'rule', id: 'r', engine: 'axe', ruleId }], '#frame'),
        gates: [createRulesGate(s)],
      }),
      120_000,
      ruleId,
    );
    console.log(
      `  G1 ${ruleId.padEnd(12)} -> ${r.verdict.padEnd(12)} ${JSON.stringify(r.target[0]?.status)} ${JSON.stringify(r.target[0]?.reason ?? r.target[0]?.actual)}`,
    );
  }
} catch (e) {
  console.log(`scan did NOT finish (${Date.now() - t0}ms):`, String(e).slice(0, 200));
}

await s.close();
await sub.dispose();
process.exit(0);
