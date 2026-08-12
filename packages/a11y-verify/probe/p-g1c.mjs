import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { withSpecId } from '@wcag-bot/assertion-spec';
import { PlaywrightSubstrate, createRulesGate, verify } from '../dist/index.js';

const F = pathToFileURL(join(process.cwd(), 'probe/fx-g1b.html')).href;
const spec = (assertions, selector) =>
  withSpecId({
    specVersion: 1,
    ticket: { key: 'G1-3', url: 'https://t.example.com/G1-3', title: 'g', body: '' },
    criterion: { wcagSc: '1.1.1', level: 'A' },
    substrate: { kind: 'component', harnessUrl: F, component: 'C', fixture: 'default' },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['app/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });

const sub = new PlaywrightSubstrate();
const s = await sub.open(spec([], 'body'));
await s.page.goto(F, { waitUntil: 'load' });
await s.page.waitForTimeout(400);

console.log('GROUND TRUTH — markup inside the sandboxed frame that axe could not enter:');
console.log('   <img src="…" >          (NO alt attribute — image-alt violation)');
console.log('   <button></button>       (no accessible name — button-name violation)');
console.log('GROUND TRUTH — markup in the parent document:');
console.log('   <img src="…" alt="ok">  (passes image-alt)\n');

const t0 = Date.now();
const r = await verify({
  spec: spec([{ kind: 'rule', id: 'imageAlt', engine: 'axe', ruleId: 'image-alt' }], '#frame'),
  gates: [createRulesGate(s)],
});
console.log(`G1 verdict for  rule: image-alt  over #frame  -> ${r.verdict}   (${Date.now() - t0}ms)`);
console.log('  assertion :', JSON.stringify(r.target[0]));
console.log('  gate detail:', JSON.stringify(r.gates.G1?.detail));
console.log('  reasons   :', JSON.stringify(r.reasons));

await s.close();
await sub.dispose();
process.exit(0);
