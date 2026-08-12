import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { withSpecId } from '@wcag-bot/assertion-spec';
import { PlaywrightSubstrate, createRulesGate, scanWithAxe, verify } from '../dist/index.js';

const F = pathToFileURL(join(process.cwd(), 'probe/fx-g1a.html')).href;
const spec = (assertions, selector) =>
  withSpecId({
    specVersion: 1,
    ticket: { key: 'G1-1', url: 'https://t.example.com/G1-1', title: 'g', body: '' },
    criterion: { wcagSc: '1.4.3', level: 'AA' },
    substrate: { kind: 'component', harnessUrl: F, component: 'C', fixture: 'default' },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['app/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });

const sub = new PlaywrightSubstrate();
const s = await sub.open(spec([], 'body'));
await s.page.goto(F, { waitUntil: 'load' });
await s.page.waitForTimeout(300);

const show = async (label, ruleId, selector) => {
  const r = await verify({
    spec: spec([{ kind: 'rule', id: 'r', engine: 'axe', ruleId }], selector),
    gates: [createRulesGate(s)],
  });
  const o = r.target[0];
  console.log(
    `${label.padEnd(44)} ${r.verdict.padEnd(12)} status=${String(o?.status).padEnd(12)} actual=${JSON.stringify(o?.actual)} reason=${JSON.stringify(o?.reason)} detail=${JSON.stringify(r.gates.G1?.detail)}`,
  );
};

const raw = await scanWithAxe(s, spec([], '#grad'));
console.log('raw scan of #grad:');
console.log('  violations:', JSON.stringify(raw.violations.map((v) => v.ruleId)));
console.log('  incomplete:', JSON.stringify(raw.incomplete.map((v) => v.ruleId)));
console.log('  passes includes color-contrast:', raw.passes.includes('color-contrast'));
console.log('');

console.log('=== 1. DETECT: gradient contrast must gate, not pass ===');
await show('#grad  color-contrast', 'color-contrast', '#grad');
console.log('\n=== 2. CONFIRM: flat background must flip to PASS ===');
await show('#fixed color-contrast', 'color-contrast', '#fixed');
console.log('\n=== 3. real violation ===');
await show('#viol  button-name', 'button-name', '#viol');
console.log('\n=== 4. rule that never ran on this subtree ===');
await show('#fixed button-name', 'button-name', '#fixed');
console.log('\n=== 5. rule axe ships DISABLED by default ===');
await show('#grad  color-contrast-enhanced', 'color-contrast-enhanced', '#grad');
console.log('\n=== 6. rule that does not exist ===');
await show('#grad  no-such-rule', 'no-such-rule', '#grad');

await s.close();
await sub.dispose();
