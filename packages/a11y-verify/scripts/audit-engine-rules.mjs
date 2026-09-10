/**
 * Does the delegated axe rule actually DISCRIMINATE on the ACT rule it is
 * credited with?
 *
 * An `engineRule` template hands a rule to axe and reports whatever axe says.
 * That inherits axe's blind spots silently, and there are two ways to be blind:
 * the rule can be WRONG (fires on the wrong thing — a false-PASS, loud once
 * measured) or SILENT (never fires at all, so every case abstains). Silence
 * survives a false-PASS gate untouched while claiming coverage it does not have.
 *
 * For each template: load every ACT case for that rule and record what axe does
 * with that specific rule id — violation, incomplete, pass, inapplicable, or
 * never evaluated. A template whose rule never reaches `violation` on a case ACT
 * labels `failed` is not verifying anything.
 *
 * The fast standing guard is `test/engine-rules.test.ts`. This script is the
 * measurement behind it, and is slow (one page load + full axe run per case).
 */
import { readFileSync, writeFileSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { readFile } from 'node:fs/promises';
import { createServer } from 'node:http';
import { chromium } from 'playwright';
import { listTemplates } from '@wcag-bot/gate0';
import {
  AXE_ENGINE,
  assertPinnedAxeResult,
  createPinnedAxeBuilder,
} from '../dist/axe-engine.js';

const here = dirname(fileURLToPath(import.meta.url));
const corpus = join(here, '../../act-corpus/data');
const { testcases } = JSON.parse(readFileSync(join(corpus, 'raw/testcases.json'), 'utf8'));

// Read the mapping off the built registry, not off the source text: a regex over
// templates.ts is exactly the kind of drift this audit exists to catch.
const MAP = listTemplates().flatMap((t) =>
  t
    .build(t.applicability)
    .filter((a) => a.kind === 'rule' && a.engine === 'axe')
    .map((a) => ({ actRuleId: t.actRuleId, axeRuleId: a.ruleId })),
);
console.log(`${MAP.length} engineRule templates in the registry\n`);

const MIME = { '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css', '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg', '.gif': 'image/gif', '.mp3': 'audio/mpeg', '.mp4': 'video/mp4', '.vtt': 'text/vtt', '.json': 'application/json' };
const server = createServer(async (req, res) => {
  try {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0]);
    const body = await readFile(join(corpus, path.replace(/^\//, '')));
    res.writeHead(200, { 'content-type': MIME[extname(path)] ?? 'application/octet-stream' });
    res.end(body);
  } catch { res.writeHead(404).end('not found'); }
});
await new Promise((r) => server.listen(0, '127.0.0.1', r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;

const browser = await chromium.launch();
const out = [];

const queue = [];
for (const { actRuleId, axeRuleId } of MAP) {
  for (const tc of testcases.filter((t) => t.ruleId === actRuleId)) {
    queue.push({ actRuleId, axeRuleId, tc });
  }
}
console.log(`${queue.length} cases to probe\n`);

async function worker() {
  const ctx = await browser.newContext();
  // Same off-origin block as `calibrate-full.mjs` — a deferred `<meta refresh>`
  // armed by one case interrupts the `page.goto` of a later, unrelated one.
  await ctx.route('**/*', (route) =>
    route.request().url().startsWith(ORIGIN) ? route.continue() : route.abort(),
  );
  const page = await ctx.newPage();
  page.setDefaultTimeout(15_000);
  for (;;) {
    const item = queue.shift();
    if (!item) break;
    const { actRuleId, axeRuleId, tc } = item;
    const url = `${ORIGIN}/cases/${tc.testcaseId}.html`;
    let verdict = 'ERROR';
    try {
      await page.goto(url, { waitUntil: 'load', timeout: 15_000 })
        .catch(() => page.goto(url, { waitUntil: 'commit', timeout: 15_000 }));
      const r = await createPinnedAxeBuilder(page).options({ ancestry: true }).analyze();
      assertPinnedAxeResult(r);
      if (r.violations.some((v) => v.id === axeRuleId)) verdict = 'violation';
      else if (r.incomplete.some((v) => v.id === axeRuleId)) verdict = 'incomplete';
      else if (r.passes.some((v) => v.id === axeRuleId)) verdict = 'pass';
      else if (r.inapplicable.some((v) => v.id === axeRuleId)) verdict = 'inapplicable';
      else verdict = 'NOT-RUN';
    } catch (e) { verdict = `ERROR:${String(e.message).slice(0, 40)}`; }
    out.push({ actRuleId, axeRuleId, id: tc.testcaseId, expected: tc.expected, verdict });
  }
  await ctx.close();
}
await Promise.all(Array.from({ length: 6 }, worker));
await browser.close();
server.close();

const summary = MAP.map(({ actRuleId, axeRuleId }) => {
  const rows = out.filter((r) => r.actRuleId === actRuleId);
  const f = rows.filter((r) => r.expected === 'failed');
  const p = rows.filter((r) => r.expected === 'passed');
  const c = (a, v) => a.filter((r) => r.verdict === v).length;
  return {
    actRuleId,
    axeRuleId,
    failedCases: f.length,
    flagged: c(f, 'violation'),
    passedCases: p.length,
    overFired: c(p, 'violation'),
  };
});
writeFileSync(
  join(corpus, 'derived/engine-rule-audit.json'),
  JSON.stringify({ axeEngine: AXE_ENGINE, summary, cases: out }, null, 1),
);

console.log('actRule  axeRule                      failed-cases                passed-cases');
console.log('                                      viol/incompl/pass/notrun    pass/inappl/viol/notrun   DISCRIMINATES?');
for (const { actRuleId, axeRuleId } of MAP) {
  const rows = out.filter((r) => r.actRuleId === actRuleId);
  const f = rows.filter((r) => r.expected === 'failed');
  const p = rows.filter((r) => r.expected === 'passed');
  const c = (a, v) => a.filter((r) => r.verdict === v).length;
  const flagsAllFailures = f.length > 0 && c(f, 'violation') === f.length;
  const flagsNoPasses = c(p, 'violation') === 0;
  const verdict =
    f.length === 0 ? 'NO FAILING CASES' :
    c(f, 'violation') === 0 ? '*** NEVER FIRES ***' :
    !flagsAllFailures ? `partial ${c(f, 'violation')}/${f.length}` :
    !flagsNoPasses ? `over-fires on ${c(p, 'violation')} passing` : 'yes';
  console.log(
    actRuleId.padEnd(9) + axeRuleId.padEnd(29) +
    `${String(c(f,'violation')).padStart(2)}/${String(c(f,'incomplete')).padStart(2)}/${String(c(f,'pass')).padStart(2)}/${String(c(f,'NOT-RUN')).padStart(2)}` +
    '  (n=' + String(f.length).padStart(2) + ')      ' +
    `${String(c(p,'pass')).padStart(2)}/${String(c(p,'inapplicable')).padStart(2)}/${String(c(p,'violation')).padStart(2)}/${String(c(p,'NOT-RUN')).padStart(2)}` +
    '  (n=' + String(p.length).padStart(2) + ')   ' + verdict,
  );
}
