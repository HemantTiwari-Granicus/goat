import { collapseNodes } from '../dist/gates/collapse.js';

const S = ['pass', 'fail', 'inconclusive', 'inapplicable'];
const mk = (status, i) => ({
  assertionId: 'orig',
  status,
  expected: 'E',
  actual: `A${i}`,
  reason: `r-${status}-${i}`,
  nodes: [{ selector: `n${i}-${status}` }],
});

// Expected semantics, stated independently of the implementation:
//   any fail            -> fail
//   else any undecided  -> inconclusive   (inconclusive OR inapplicable)
//   else                -> pass
const expected = (list) =>
  list.some((s) => s === 'fail')
    ? 'fail'
    : list.some((s) => s === 'inconclusive' || s === 'inapplicable')
      ? 'inconclusive'
      : 'pass';

let checked = 0;
let wrong = 0;
const report = [];

// every combination of length 1..4
const combos = [];
const gen = (acc, n) => {
  if (acc.length === n) {
    combos.push([...acc]);
    return;
  }
  for (const s of S) gen([...acc, s], n);
};
for (let n = 1; n <= 4; n++) gen([], n);

for (const combo of combos) {
  const out = collapseNodes('A1', combo.map(mk));
  const want = expected(combo);
  checked++;
  const ok = out.status === want && out.assertionId === 'A1';
  if (!ok) {
    wrong++;
    report.push(`  [${combo.join(',')}] -> got ${out.status}, expected ${want}`);
  }
  // Evidence must be retained for every non-passing node.
  const nonPassing = combo.filter((s) => s !== 'pass').length;
  if (combo.length > 1 && (out.nodes?.length ?? 0) !== nonPassing) {
    wrong++;
    report.push(`  [${combo.join(',')}] -> ${out.nodes?.length ?? 0} node(s) of evidence, expected ${nonPassing}`);
  }
}

console.log(`collapseNodes: ${checked} combinations of length 1..4 checked, ${wrong} wrong`);
if (report.length) console.log(report.join('\n'));

console.log('\n-- masking check: does a lone failing node ever survive as non-fail? --');
for (let n = 1; n <= 6; n++) {
  for (let pos = 0; pos < n; pos++) {
    for (const filler of ['pass', 'inconclusive', 'inapplicable']) {
      const combo = Array.from({ length: n }, (_, i) => (i === pos ? 'fail' : filler));
      const out = collapseNodes('A1', combo.map(mk));
      if (out.status !== 'fail') console.log(`  MASKED: [${combo.join(',')}] -> ${out.status}`);
    }
  }
}
console.log('  (no output above = no masking found)');

console.log('\n-- single-node passthrough --');
for (const s of S) {
  const out = collapseNodes('A1', [mk(s, 0)]);
  console.log(`  [${s}] -> status=${out.status} id=${out.assertionId} reason=${JSON.stringify(out.reason)} nodes=${out.nodes?.length}`);
}

console.log('\n-- empty --');
console.log(' ', JSON.stringify(collapseNodes('A1', [])));

console.log('\n-- diagnosis quality on a mixed set --');
console.log(' ', JSON.stringify(collapseNodes('A1', [mk('fail', 0), mk('pass', 1), mk('inconclusive', 2), mk('inapplicable', 3)]), null, 2));

console.log('\n-- a status outside the union (JS callers are not type-checked) --');
console.log(' ', JSON.stringify(collapseNodes('A1', [mk('FAIL', 0), mk('pass', 1)])));
console.log(' ', JSON.stringify(collapseNodes('A1', [mk('failed', 0), mk('pass', 1)])));
console.log(' ', JSON.stringify(collapseNodes('A1', [mk(undefined, 0), mk('pass', 1)])));
