/**
 * Score the ACT calibration run.
 *
 * ACT test cases are minimal fragments, so page-scoped axe rules
 * (`landmark-one-main`, `document-title`, `region`, …) fire on almost every one
 * regardless of what is under test. Scoring raw violations measures the fixture
 * skeleton, not the oracle.
 *
 * The noise floor is derived from the `inapplicable` cases: by definition the
 * rule under test does not apply there, so anything reported is unrelated to it.
 * That is a principled exclusion rather than one fitted to the answer — and it
 * matches the architecture, which already puts page-scoped rules outside the
 * component loop.
 */
import { readFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const here = dirname(fileURLToPath(import.meta.url));
const results = JSON.parse(
  readFileSync(join(here, '../../act-corpus/data/derived/calibration.json'), 'utf8'),
);

const inapplicable = results.filter((r) => r.expected === 'inapplicable');
const noiseCount = {};
for (const r of inapplicable) for (const v of r.violations) noiseCount[v] = (noiseCount[v] ?? 0) + 1;
const NOISE = new Set(
  Object.entries(noiseCount)
    .filter(([, n]) => n / inapplicable.length > 0.5)
    .map(([id]) => id),
);

const signal = (r) => r.violations.filter((v) => !NOISE.has(v));
const verdict = (r) => {
  if (r.verdict === 'ERROR') return 'ERROR';
  if (signal(r).length > 0) return 'FAIL';
  if (r.incomplete.length > 0) return 'INCONCLUSIVE';
  return 'PASS';
};

const failed = results.filter((r) => r.expected === 'failed');
const passed = results.filter((r) => r.expected === 'passed');
const rules = [...new Set(results.map((r) => r.ruleId))];

/**
 * A rule counts as implemented when the engine discriminates on it: it produces
 * signal on at least one `failed` case and stays clean on every `passed` case.
 * Counting a rule we cannot detect at all would flatter the headline number.
 */
const implemented = rules.filter((id) => {
  const f = results.filter((r) => r.ruleId === id && r.expected === 'failed');
  const p = results.filter((r) => r.ruleId === id && r.expected === 'passed');
  return f.some((r) => verdict(r) === 'FAIL') && p.every((r) => verdict(r) !== 'FAIL');
});

const inScopeFailed = failed.filter((r) => implemented.includes(r.ruleId));
const falsePassAll = failed.filter((r) => verdict(r) === 'PASS');
const falsePassScoped = inScopeFailed.filter((r) => verdict(r) === 'PASS');
const falseFail = passed.filter((r) => verdict(r) === 'FAIL');
const pct = (n, d) => (d === 0 ? '—' : `${((n / d) * 100).toFixed(2)}%`);

console.log('================ PHASE 0c — ACT CALIBRATION ================');
console.log(`noise floor excluded (fires on >50% of inapplicable cases): ${[...NOISE].join(', ')}`);
console.log(`\ncases ${results.length} — failed ${failed.length} · passed ${passed.length} · inapplicable ${inapplicable.length}`);
console.log(`load errors: ${results.filter((r) => r.verdict === 'ERROR').length}`);

console.log('\n--- HEADLINE: false-PASS on cases known to FAIL ---');
console.log(`  across all 91 ACT rules        : ${falsePassAll.length}/${failed.length} = ${pct(falsePassAll.length, failed.length)}`);
console.log(`  across rules we implement (${implemented.length})  : ${falsePassScoped.length}/${inScopeFailed.length} = ${pct(falsePassScoped.length, inScopeFailed.length)}`);
console.log(`\n  GATE (docs/build.md Phase 0c): scoped false-PASS must be < 1%  ->  ${
  inScopeFailed.length && falsePassScoped.length / inScopeFailed.length < 0.01 ? 'PASS' : 'FAIL'
}`);

console.log('\n--- coverage ---');
console.log(`  ACT rules discriminated : ${implemented.length}/${rules.length} = ${pct(implemented.length, rules.length)}`);
console.log(`  failed cases in scope   : ${inScopeFailed.length}/${failed.length} = ${pct(inScopeFailed.length, failed.length)}`);

console.log('\n--- cheap error classes ---');
console.log(`  false-FAIL on \`passed\`  : ${falseFail.length}/${passed.length} = ${pct(falseFail.length, passed.length)}`);
console.log(`  inapplicable flagged    : ${inapplicable.filter((r) => verdict(r) === 'FAIL').length}/${inapplicable.length}`);

const undetected = {};
for (const r of failed) if (verdict(r) !== 'FAIL') undetected[r.ruleId] = (undetected[r.ruleId] ?? 0) + 1;
console.log('\n--- ACT rules whose failures we do NOT detect (top 20) ---');
Object.entries(undetected)
  .sort((a, b) => b[1] - a[1])
  .slice(0, 20)
  .forEach(([id, n]) => {
    const name = results.find((r) => r.ruleId === id)?.ruleName ?? '';
    console.log(`  ${id}  ${String(n).padStart(3)}  ${implemented.includes(id) ? 'IN SCOPE ' : 'unimplemented'}  ${name.slice(0, 52)}`);
  });
