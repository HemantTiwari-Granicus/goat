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
import { summarise, formatReport } from './calibration-report.mjs';
import {
  createStandardGates,
  verify,
} from '../dist/index.js';
import { releaseOutput, writeReleaseResult } from '../../../scripts/release-contract.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const corpus = join(here, '../../act-corpus/data');
const OUTPUT = releaseOutput({
  defaultFile: join(corpus, 'derived/calibration-full.json'),
  fileName: 'calibration-full.json',
});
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

/**
 * One case, in a browser context of its own.
 *
 * **The isolation is the fix for D11, and "one page per worker" was the defect.**
 *
 * The mechanism, **measured in a browser rather than read off the markup** — the
 * latter is how three separate rounds each recorded a different wrong cause:
 * loading all 27 meta-refresh fixtures and recording every main-frame navigation
 * actually attempted shows only **6 navigate at all, and every one is
 * off-origin. The corpus contains no same-origin refresh, no empty URL, and
 * nothing that self-refreshes.** Four fire at ~5 ms, so they can only ever
 * interrupt their own `page.goto`. The two that outlive their case are
 * `0c9b0abdee64` and `bcf969320f87` — both `content="30; URL='https://w3.org'"`,
 * firing at exactly 30 s, which at ~4.5 s per case is roughly **six cases
 * later**.
 *
 * The delay is the whole mechanism, and blocking off-origin requests never
 * addressed it: `route.abort()` stops a navigation *completing*, not *starting*,
 * and Playwright rejects a pending `goto` the moment another navigation begins.
 * So the victim was whichever unrelated case happened to be loading — which is
 * why casualties scattered across `b4f0c3` viewport fixtures containing no
 * refresh at all, and why the count swung 9, 14, 0, 0 across runs. The
 * `page.goto('about:blank')` disarm worked whenever it won that race.
 *
 * A context per case makes it structurally impossible rather than
 * probabilistically unlikely: a refresh timer belongs to a document, a document
 * to a page, and the page is closed before the next case exists — so a
 * 30-second timer has nothing left to interrupt.
 *
 * Two policies still apply *within* a case:
 *
 *  1. **No off-origin request.** Six fixtures point a refresh off-origin.
 *     Blocking preserves what is under test: `bc659a` and `b4f0c3` assert about
 *     the meta element's *markup*, which axe reads from the DOM.
 *  2. **No main-frame navigation this script did not ask for.** Otherwise a
 *     refresh interrupts its own `page.goto`. The permission is consumed by the
 *     first main-frame navigation request, so a document that arms one finds
 *     none left.
 */
async function runCase(tc) {
  const url = `${ORIGIN}/cases/${tc.testcaseId}.html`;
  const compiled = compileFromRule({
    actRuleId: tc.ruleId,
    ticket: { key: tc.testcaseId, url: tc.url, title: tc.ruleName, body: '' },
    substrate: { kind: 'component', harnessUrl: url, component: tc.ruleId, fixture: 'act' },
  });
  if (!compiled.ok) return { ...base(tc), verdict: 'REFUSED', reasons: [compiled.reason] };

  const context = await browser.newContext();
  try {
    const page = await context.newPage();
    page.setDefaultTimeout(15_000);

    let expectNavigation = false;
    await page.route('**/*', (route) => {
      const request = route.request();
      if (!request.url().startsWith(ORIGIN)) return route.abort();
      if (request.isNavigationRequest() && request.frame() === page.mainFrame()) {
        if (!expectNavigation) return route.abort();
        expectNavigation = false;
      }
      return route.continue();
    });

    /** The only way this script navigates the main frame. */
    const go = async (target, waitUntil) => {
      expectNavigation = true;
      try {
        return await page.goto(target, { waitUntil, timeout: 15_000 });
      } finally {
        expectNavigation = false;
      }
    };

    /**
     * `route.abort()` stops a refresh from *completing*, but the navigation
     * still *starts* — and Playwright rejects a pending `goto` the moment
     * another navigation begins, aborted or not. Each armed timer can therefore
     * interrupt one attempt, and can only arm again on a load that the route
     * refuses, so a bounded retry converges.
     */
    const gotoCase = async (target) => {
      let last;
      for (let attempt = 0; attempt < 3; attempt++) {
        try {
          return await go(target, attempt === 0 ? 'load' : 'commit');
        } catch (err) {
          last = err;
        }
      }
      throw last;
    };

    const session = { page, engine: 'chromium', supportsCdp: true, close: async () => {} };
    // G6 reloads between assertions. It must go through `go()` too, or the route
    // refuses the reset and the gate abstains on every behaviour assertion.
    const reset = async () => {
      await go(url, 'load');
    };

    try {
      await gotoCase(url);
      const result = await verify({
        spec: compiled.spec,
        // Static corpus fixtures; nothing is ever patched here. Declared, because
        // an undeclared run with an unmeasured regression abstains rather than
        // PASSes — without this the 123 `passed` cases would all read
        // INCONCLUSIVE and the confirm direction would be unmeasurable.
        run: 'unpatched',
        gates: createStandardGates(session, { reset }),
      });
      return {
        ...base(tc),
        verdict: result.verdict,
        reasons: result.reasons.slice(0, 3),
        statuses: result.target.map((t) => `${t.assertionId}:${t.status}`),
      };
    } catch (err) {
      // 300, not 120. Playwright's navigation error is
      // `Navigation to "A" is interrupted by another navigation to "B"`, and 120
      // characters truncate it just before B — which is the only part that says
      // WHICH document interrupted. An unscoreable case is now a first-class
      // output, so its cause has to survive into the report.
      return { ...base(tc), verdict: 'ERROR', reasons: [String(err.message).slice(0, 300)] };
    }
  } finally {
    await context.close();
  }
}

async function worker() {
  for (;;) {
    const tc = queue.shift();
    if (!tc) break;
    results.push(await runCase(tc));
    if (++done % 50 === 0) console.log(`  ${done}/${inScope.length}`);
  }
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
// Two things made this file churn on every run while the *report* over it stayed byte-identical,
// and both are properties of the harness rather than of the oracle:
//
//   1. `results` is pushed in COMPLETION order by six concurrent workers, so 319 entries came out
//      in a different order each run. Sorted by testcase id, which is stable and unique.
//   2. Seven ERROR reasons quote a Playwright navigation message containing the harness origin,
//      whose port is ephemeral. The port identifies nothing — every case is served by this same
//      server — so it is replaced by a fixed token. WHICH document interrupted still survives,
//      which is the whole reason the message is kept at 300 characters.
//
// Sorting is not cosmetic. The advice this churn produced was "keep derived/calibration-full.json
// out of commits", and a file nobody may commit cannot be diffed against the previous run — which
// is exactly the check that this project says caught D11 after eleven rounds missed it.
const stable = [...results]
  .sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0))
  .map((r) =>
    r.reasons === undefined
      ? r
      : { ...r, reasons: r.reasons.map((x) => String(x).split(ORIGIN).join('http://harness')) },
  );
writeFileSync(OUTPUT.outputFile, JSON.stringify(stable, null, 1));
writeReleaseResult({
  outputDir: OUTPUT.outputDir,
  instrument: 'calibrate-full',
  cases: stable.map((result) => ({
    id: `${result.ruleId}:${result.id}`,
    outcome: `${result.expected}:${result.verdict}`,
    required: true,
    measured: result.verdict !== 'ERROR' && result.verdict !== 'REFUSED',
    // The safety denominator is the ACT cases whose maintainers say failed.
    // A PASS there is a false PASS even if other case classes are expected to
    // remain false failures or inconclusive.
    falsePass: result.expected === 'failed' && result.verdict === 'PASS',
  })),
});

// ---------- report ----------
//
// Bucketing lives in `calibration-report.mjs` so it can be tested without a
// browser. It was inline here, and inline it carried D11: an ERRORed case stayed
// in `failed`/`passed` while leaving the numerator, so a harness failure was
// reported as an oracle miss — `correctly FAILed 88/106` where the truth was
// `89/103` — and it silently held the false-PASS denominator open over cases
// nobody measured.
for (const line of formatReport(summarise(results, testcases.length))) console.log(line);
console.log(
  `\nwrote ${OUTPUT.outputFile}`,
);
