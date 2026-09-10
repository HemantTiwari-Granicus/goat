/**
 * Phase 0c — calibrate the oracle against the ACT corpus.
 *
 * docs/build.md makes this the hard gate on everything downstream: **false-PASS < 1%
 * on cases labelled `failed`**. False-PASS is the only error class that reaches
 * production; a false-FAIL only costs an escalation.
 *
 * Verdict mapping follows G1's contract exactly, including that an unresolved
 * `incomplete` is NOT a pass — gradient contrast lands there, and treating it as
 * clean is how those ship green having never been checked.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import {
  AXE_ENGINE,
  assertPinnedAxeResult,
  createPinnedAxeBuilder,
} from '../dist/axe-engine.js';

const here = dirname(fileURLToPath(import.meta.url));
const corpus = join(here, '../../act-corpus/data');
const { testcases } = JSON.parse(readFileSync(join(corpus, 'raw/testcases.json'), 'utf8'));

const CONCURRENCY = 6;
const browser = await chromium.launch();
const results = [];
let done = 0;

async function worker() {
  const context = await browser.newContext();
  const page = await context.newPage();
  page.setDefaultTimeout(15_000);

  for (;;) {
    const tc = queue.shift();
    if (!tc) break;
    const file = pathToFileURL(join(corpus, 'cases', `${tc.testcaseId}.html`)).href;
    let verdict = 'ERROR';
    let violations = [];
    let incomplete = [];

    try {
      await page.goto(file, { waitUntil: 'load', timeout: 15_000 });
      const r = await createPinnedAxeBuilder(page).options({ ancestry: true }).analyze();
      assertPinnedAxeResult(r);
      violations = r.violations.map((v) => v.id);
      incomplete = r.incomplete.map((v) => v.id);
      verdict = violations.length > 0 ? 'FAIL' : incomplete.length > 0 ? 'INCONCLUSIVE' : 'PASS';
    } catch (err) {
      verdict = 'ERROR';
      violations = [`__error__:${String(err.message).slice(0, 80)}`];
    }

    results.push({
      id: tc.testcaseId,
      ruleId: tc.ruleId,
      ruleName: tc.ruleName,
      expected: tc.expected,
      axeEngine: AXE_ENGINE,
      verdict,
      violations,
      incomplete,
    });
    if (++done % 100 === 0) console.log(`  ${done}/${testcases.length}`);
  }
  await context.close();
}

const queue = [...testcases];
await Promise.all(Array.from({ length: CONCURRENCY }, worker));
await browser.close();

writeFileSync(join(corpus, 'derived/calibration.json'), JSON.stringify(results, null, 1));

// ---------- report ----------
const by = (pred) => results.filter(pred);
const failedCases = by((r) => r.expected === 'failed');
const passedCases = by((r) => r.expected === 'passed');
const inapplicable = by((r) => r.expected === 'inapplicable');

// A case known to FAIL that we call clean is the error class that reaches production.
const falsePass = failedCases.filter((r) => r.verdict === 'PASS');
const falseFail = passedCases.filter((r) => r.verdict === 'FAIL');
const errors = by((r) => r.verdict === 'ERROR');

/**
 * Which ACT rules does this engine demonstrably discriminate on? No published
 * axe→ACT mapping exists, so derive it: a rule counts as implemented when the
 * engine flags at least one of its `failed` cases and leaves at least one of its
 * `passed` cases clean. Claiming coverage of a rule we never detect would make
 * the headline number meaningless.
 */
const rules = [...new Set(results.map((r) => r.ruleId))];
const discriminating = rules.filter((id) => {
  const f = results.filter((r) => r.ruleId === id && r.expected === 'failed');
  const p = results.filter((r) => r.ruleId === id && r.expected === 'passed');
  return f.some((r) => r.verdict !== 'PASS') && (p.length === 0 || p.some((r) => r.verdict === 'PASS'));
});

const inScopeFailed = failedCases.filter((r) => discriminating.includes(r.ruleId));
const inScopeFalsePass = inScopeFailed.filter((r) => r.verdict === 'PASS');

const pct = (n, d) => (d === 0 ? '—' : `${((n / d) * 100).toFixed(1)}%`);

console.log('\n================ PHASE 0c — ACT CALIBRATION ================');
console.log(`cases: ${results.length}  (failed ${failedCases.length}, passed ${passedCases.length}, inapplicable ${inapplicable.length})`);
console.log(`load errors: ${errors.length}`);
console.log('\n--- headline: false-PASS on `failed` cases ---');
console.log(`  ALL 91 rules          : ${falsePass.length}/${failedCases.length}  = ${pct(falsePass.length, failedCases.length)}`);
console.log(`  rules we implement    : ${inScopeFalsePass.length}/${inScopeFailed.length}  = ${pct(inScopeFalsePass.length, inScopeFailed.length)}   <-- GATE: must be < 1%`);
console.log(`\n  discriminating rules  : ${discriminating.length}/${rules.length}`);
console.log('\n--- other error classes (cheap) ---');
console.log(`  false-FAIL on \`passed\`: ${falseFail.length}/${passedCases.length} = ${pct(falseFail.length, passedCases.length)}`);
console.log(`  inapplicable not clean: ${inapplicable.filter((r) => r.verdict === 'FAIL').length}/${inapplicable.length}`);

const missedByRule = {};
for (const r of falsePass) missedByRule[r.ruleId] = (missedByRule[r.ruleId] ?? 0) + 1;
const worst = Object.entries(missedByRule).sort((a, b) => b[1] - a[1]).slice(0, 15);
console.log('\n--- rules with the most undetected failures ---');
for (const [ruleId, n] of worst) {
  const name = results.find((r) => r.ruleId === ruleId)?.ruleName ?? '';
  const impl = discriminating.includes(ruleId) ? 'IMPLEMENTED' : 'not implemented';
  console.log(`  ${ruleId}  ${String(n).padStart(3)} missed  [${impl}]  ${name.slice(0, 58)}`);
}
console.log('\nwrote derived/calibration.json');
