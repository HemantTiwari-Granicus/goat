/**
 * Phase 0c, second attempt — calibrate the ORACLE, not just axe.
 *
 * The first run measured G1 alone, because the other gates need an
 * `AssertionSpec` per case and Gate 0 did not exist. It does now, so each ACT
 * case is compiled into a real spec and run through the full stack.
 *
 * Scope is bounded by Gate 0's template registry: a rule with no template is
 * one the gates cannot decide, and Gate 0 refuses it rather than inventing a
 * check. Those cases are reported as coverage, never scored as passes.
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { chromium } from 'playwright';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { extname } from 'node:path';
import { compileFromRule, hasTemplate } from '@wcag-bot/gate0';
import {
  createRulesGate,
  createAriaSnapshotGate,
  createCdpAxTreeGate,
  createBehaviorGate,
  createContrastGate,
  verify,
} from '../dist/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const corpus = join(here, '../../act-corpus/data');
const { testcases } = JSON.parse(readFileSync(join(corpus, 'raw/testcases.json'), 'utf8'));

const inScope = testcases.filter((tc) => hasTemplate(tc.ruleId));
console.log(`corpus ${testcases.length} · Gate 0 can compile ${inScope.length}`);

// Serve the corpus so `/test-assets/...` resolves. Under file:// those 404
// silently, so the trap script or focus stylesheet under test never loads and
// the page is measured in a state the corpus never intended.
const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.gif': 'image/gif', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4',
  '.vtt': 'text/vtt', '.json': 'application/json',
};
const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
    const body = await readFile(join(corpus, path.replace(/^\//, '')));
    res.writeHead(200, { 'content-type': MIME[extname(path)] ?? 'application/octet-stream' });
    res.end(body);
  } catch {
    res.writeHead(404).end('not found');
  }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
console.log(`serving corpus at ${ORIGIN}`);

const browser = await chromium.launch();
const results = [];
let done = 0;

async function worker() {
  const context = await browser.newContext();

  // Block every off-origin request.
  //
  // Seven corpus fixtures carry `<meta http-equiv="refresh">` pointing at
  // w3.org, some with a DELAY (`72000;`, `+5;`, `-00.12 foo`). A worker reuses
  // one page across cases, so a deferred refresh armed by one case fires while
  // a LATER, unrelated case is loading and interrupts its `page.goto`. That is
  // why the 33 navigation errors were scattered across rules with no navigation
  // of their own — a plain `<input role="searchbox">` case was collateral.
  //
  // Blocking preserves what is under test: `bc659a` and `b4f0c3` are assertions
  // about the meta element's markup, which axe reads from the DOM. The corpus
  // serves every legitimate asset from ORIGIN, so nothing else is affected.
  await context.route('**/*', (route) =>
    route.request().url().startsWith(ORIGIN) ? route.continue() : route.abort(),
  );

  const page = await context.newPage();
  page.setDefaultTimeout(15_000);

  for (;;) {
    const tc = queue.shift();
    if (!tc) break;
    const url = `${ORIGIN}/cases/${tc.testcaseId}.html`;

    // Disarm anything the PREVIOUS case left pending before navigating.
    //
    // Blocking off-origin requests stops refreshes that point off-origin; a
    // same-origin or relative `<meta http-equiv="refresh" content="1;...">`
    // still fires, and because a worker reuses one page it lands in a later,
    // unrelated case's `page.goto` — which then reports "interrupted by".
    // A meta-refresh timer belongs to its document, so replacing the document
    // cancels it. Measured: 14 cases errored this way, 4 of them in the
    // `failed` bucket, which silently dropped the correctly-FAILed count from
    // 92 to 88 and looked like an oracle regression.
    await page.goto('about:blank', { waitUntil: 'commit' }).catch(() => undefined);

    const compiled = compileFromRule({
      actRuleId: tc.ruleId,
      ticket: { key: tc.testcaseId, url: tc.url, title: tc.ruleName, body: '' },
      substrate: { kind: 'component', harnessUrl: url, component: tc.ruleId, fixture: 'act' },
    });
    if (!compiled.ok) {
      results.push({ ...base(tc), verdict: 'REFUSED', reasons: [compiled.reason] });
      done++;
      continue;
    }

    const session = {
      page,
      engine: 'chromium',
      supportsCdp: true,
      close: async () => {},
    };
    const reset = async () => {
      await page.goto(url, { waitUntil: 'load', timeout: 15_000 });
    };

    try {
      // `meta refresh` / `meta viewport` fixtures navigate away during load.
      // Discarding those cases would silently drop them from the denominator —
      // 10 of them were `failed` cases, so the headline would flatter itself.
      await page
        .goto(url, { waitUntil: 'load', timeout: 15_000 })
        .catch(() => page.goto(url, { waitUntil: 'commit', timeout: 15_000 }));
      const result = await verify({
        spec: compiled.spec,
        // Static corpus fixtures; nothing is ever patched here. Declared, because
        // an undeclared run with an unmeasured regression abstains rather than
        // PASSes — without this the 123 `passed` cases would all read
        // INCONCLUSIVE and the confirm direction would be unmeasurable.
        run: 'unpatched',
        gates: [
          createRulesGate(session),
          createAriaSnapshotGate(session),
          createCdpAxTreeGate(session),
          createContrastGate(session),
          createBehaviorGate(session, { reset }),
        ],
      });
      results.push({
        ...base(tc),
        verdict: result.verdict,
        reasons: result.reasons.slice(0, 3),
        statuses: result.target.map((t) => `${t.assertionId}:${t.status}`),
      });
    } catch (err) {
      results.push({ ...base(tc), verdict: 'ERROR', reasons: [String(err.message).slice(0, 120)] });
    }
    if (++done % 50 === 0) console.log(`  ${done}/${inScope.length}`);
  }
  await context.close();
}

const base = (tc) => ({
  id: tc.testcaseId,
  ruleId: tc.ruleId,
  ruleName: tc.ruleName,
  expected: tc.expected,
});

const queue = [...inScope];
await Promise.all(Array.from({ length: 6 }, worker));
await browser.close();
server.close();
writeFileSync(join(corpus, 'derived/calibration-full.json'), JSON.stringify(results, null, 1));

// ---------- report ----------
const scored = results.filter((r) => r.verdict !== 'REFUSED');
const failed = scored.filter((r) => r.expected === 'failed');
const passed = scored.filter((r) => r.expected === 'passed');
const inapplicable = scored.filter((r) => r.expected === 'inapplicable');

// The only error class that reaches production.
const falsePass = failed.filter((r) => r.verdict === 'PASS');
const falseFail = passed.filter((r) => r.verdict === 'FAIL');
const abstained = failed.filter((r) => r.verdict === 'INCONCLUSIVE');
const errors = scored.filter((r) => r.verdict === 'ERROR');
const pct = (n, d) => (d === 0 ? '—' : `${((n / d) * 100).toFixed(2)}%`);

console.log('\n========== PHASE 0c — FULL ORACLE CALIBRATION ==========');
console.log(`Gate 0 compiled ${scored.length}/${testcases.length} cases (${pct(scored.length, testcases.length)} of corpus)`);
console.log(`  failed ${failed.length} · passed ${passed.length} · inapplicable ${inapplicable.length} · errors ${errors.length}`);

console.log('\n--- GATE: false-PASS on cases known to FAIL ---');
console.log(`  ${falsePass.length}/${failed.length} = ${pct(falsePass.length, failed.length)}   (must be < 1%)`);
console.log(`  -> ${failed.length && falsePass.length / failed.length < 0.01 ? 'PASS' : 'FAIL'}`);

console.log('\n--- other classes ---');
console.log(`  correctly FAILed        : ${failed.filter((r) => r.verdict === 'FAIL').length}/${failed.length} = ${pct(failed.filter((r) => r.verdict === 'FAIL').length, failed.length)}`);
console.log(`  abstained on a failure  : ${abstained.length}/${failed.length} = ${pct(abstained.length, failed.length)}  (safe, costs an escalation)`);
console.log(`  false-FAIL on \`passed\`  : ${falseFail.length}/${passed.length} = ${pct(falseFail.length, passed.length)}`);
console.log(`  correctly PASSed        : ${passed.filter((r) => r.verdict === 'PASS').length}/${passed.length} = ${pct(passed.filter((r) => r.verdict === 'PASS').length, passed.length)}`);

if (falsePass.length) {
  console.log('\n--- FALSE PASSES (each one is a defect) ---');
  const byRule = {};
  for (const r of falsePass) (byRule[r.ruleId] ??= []).push(r.id);
  for (const [ruleId, ids] of Object.entries(byRule).sort((a, b) => b[1].length - a[1].length)) {
    const name = results.find((r) => r.ruleId === ruleId)?.ruleName ?? '';
    console.log(`  ${ruleId}  ${String(ids.length).padStart(3)}  ${name.slice(0, 55)}`);
  }
}
console.log('\nwrote derived/calibration-full.json');
