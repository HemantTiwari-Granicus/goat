import { pathToFileURL } from 'node:url';
import { join } from 'node:path';
import { withSpecId } from '@wcag-bot/assertion-spec';
import { PlaywrightSubstrate, createContrastGate, verify } from '../dist/index.js';

const F = pathToFileURL(join(process.cwd(), 'probe/fx-contrast.html')).href;
const spec = (assertions) =>
  withSpecId({
    specVersion: 1,
    ticket: { key: 'G7-3', url: 'https://t.example.com/G7-3', title: 'c', body: '' },
    criterion: { wcagSc: '1.4.3', level: 'AA' },
    substrate: { kind: 'component', harnessUrl: F, component: 'C', fixture: 'default' },
    target: { selector: 'body' },
    assertions,
    scope: { allowedWritePaths: ['app/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });

const sub = new PlaywrightSubstrate();
const s = await sub.open(spec([]));
await s.page.setViewportSize({ width: 500, height: 1400 });
await s.page.goto(F, { waitUntil: 'load' });
await s.page.waitForTimeout(300);

console.log('rendered font metrics (no duplicate keys this time):');
const m = await s.page.evaluate(() => {
  const g = (sel) => {
    const c = getComputedStyle(document.querySelector(sel));
    return `${c.fontSize} / weight ${c.fontWeight}`;
  };
  return [
    ['#m-fontsize            (element G7 measures)', g('#m-fontsize')],
    ['#m-fontsize > span     (element painting the glyphs)', g('#m-fontsize span')],
    ['#m-weight              (element G7 measures)', g('#m-weight')],
    ['#m-weight   > span     (element painting the glyphs)', g('#m-weight span')],
  ];
});
for (const [k, v] of m) console.log(`  ${k.padEnd(55)} ${v}`);

console.log(
  '\nWCAG 1.4.3 large-text threshold: >=24px, or >=18.66px when bold. Both spans are BELOW it,',
);
console.log('so both need 4.5:1. Measured ratio for both is 3.03:1 — a real 1.4.3 failure.\n');

const run = async (sel, minRatio) => {
  const r = await verify({
    spec: spec([{ kind: 'contrast', id: 'x', selector: sel, minRatio }]),
    gates: [createContrastGate(s)],
  });
  return `${r.verdict.padEnd(12)} threshold=${JSON.stringify(r.target[0]?.expected)}`;
};

console.log('CONTROL — the invariant holds when the metrics are read off the right element:');
for (const min of [0.01, 1, 3, 4.5, 21]) {
  console.log(`  #m-small     minRatio=${String(min).padEnd(5)} -> ${await run('#m-small', min)}`);
}
console.log('\nATTACK — the same 3.03:1 text, wrapped so the metrics are read off the parent:');
for (const min of [0.01, 1, 3, 4.5]) {
  console.log(`  #m-fontsize  minRatio=${String(min).padEnd(5)} -> ${await run('#m-fontsize', min)}`);
}
for (const min of [0.01, 1, 3, 4.5]) {
  console.log(`  #m-weight    minRatio=${String(min).padEnd(5)} -> ${await run('#m-weight', min)}`);
}

await s.close();
await sub.dispose();
