/**
 * Phase 4's exit criterion, executed.
 *
 * ROADMAP §Phase 4: *"each codemod flips a real ticket's baseline FAIL to PASS"*.
 * This runs that check against the **W3C ACT corpus** rather than against
 * fixtures written next to the transform, because a fixture authored by whoever
 * wrote the transform tests the author's understanding of the rule, not the
 * rule. Every case here is markup the ACT rule's own maintainers labelled
 * `failed`.
 *
 * For each transform:
 *
 *   1. take every corpus case the rule labels `failed`
 *   2. verify it unpatched — the oracle must agree it FAILs, or the case proves
 *      nothing and is reported as UNREPRODUCED rather than quietly skipped
 *   3. run the transform over the case's source text
 *   4. verify the patched text — the oracle must now say PASS
 *
 * The gates doing the verifying are the shipped ones, and the spec comes from
 * Gate 0's existing template for that rule. Nothing in this script knows what
 * the transform did; it only knows what the oracle said before and after, which
 * is the only way round that can catch a transform that reports success without
 * fixing anything — the D9 shape.
 *
 * A case that the oracle cannot decide is INCONCLUSIVE and counts as a failure
 * of this check, not a pass. Silence is not agreement.
 */

import { readFileSync, writeFileSync, mkdirSync, rmSync } from 'node:fs';
import { join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { readFile } from 'node:fs/promises';
import { chromium } from 'playwright';
import { compileFromRule } from '@wcag-bot/gate0';
import { withSpecId } from '@wcag-bot/assertion-spec';
import { TRANSFORMS } from '@wcag-bot/codemod';
import {
  createRulesGate,
  createAriaSnapshotGate,
  createCdpAxTreeGate,
  createContrastGate,
  createBehaviorGate,
  createDomGate,
  verify,
} from '@wcag-bot/a11y-verify';

const here = dirname(fileURLToPath(import.meta.url));
const corpus = join(here, '../../packages/act-corpus/data');
const { testcases } = JSON.parse(readFileSync(join(corpus, 'raw/testcases.json'), 'utf8'));

/**
 * The five transforms added in Phase 4 batch 2, each with the ACT rule whose
 * Gate 0 template verifies it and the params a caller supplies.
 *
 * `set-html-lang` is the only one taking a param, and that is the point of its
 * design: the language is configuration, never inferred from the page.
 */
const CASES = [
  { codemod: 'allow-viewport-zoom', rule: 'b4f0c3', params: {}, sc: '1.4.4' },
  { codemod: 'set-html-lang', rule: 'b5c3f8', params: { lang: 'en' }, sc: '3.1.1' },
  { codemod: 'hide-focusable-from-aria-hidden', rule: '6cfa84', params: {}, sc: '4.1.2' },
  { codemod: 'strip-invalid-role', rule: '674b10', params: {}, sc: '1.3.1' },
  { codemod: 'strip-undefined-aria-attrs', rule: '5f99a7', params: {}, sc: '4.1.2' },
];

const PATCHED_DIR = join(corpus, 'cases-patched');
rmSync(PATCHED_DIR, { recursive: true, force: true });
mkdirSync(PATCHED_DIR, { recursive: true });

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.gif': 'image/gif', '.mp3': 'audio/mpeg', '.vtt': 'text/vtt',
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

const browser = await chromium.launch();

/**
 * A second, independent question for a removal fix: **is the defect actually gone?**
 *
 * Measured, not assumed: when a transform removes the only element a rule
 * applied to, axe has nothing left to evaluate and the assertion comes back
 * `inapplicable`, so the run reads INCONCLUSIVE. That is the oracle behaving
 * correctly — "there was nothing to check" is not "I checked and it passed", and
 * this project has repeatedly refused to blur those. But it also cannot tell a
 * successful removal apart from a transform that deleted the element, or the
 * page, outright.
 *
 * So the transform's own `attributeChanges` are turned into a `dom` assertion
 * and handed to G8, whose `count` semantics are exactly right here: *"Absence is
 * a FAIL, never inapplicable."* The transform says what it removed; the browser
 * is asked whether it is really gone. That is the repo's own rule — a writer
 * that reports success must say what it wrote — with the claim then checked.
 */
function removalSpec(attributeChanges, url, scope) {
  const removals = attributeChanges.filter((c) => c.op === 'remove' || c.op === 'modify');
  if (removals.length === 0) return null;
  const seen = new Set();
  const assertions = [];
  for (const c of removals) {
    // `[name="value"]` when a value was recorded, so a *different* element
    // legitimately carrying the same attribute does not make this fail.
    const selector = c.value === '' ? `[${c.name}]` : `[${c.name}="${cssEscape(c.value)}"]`;
    if (seen.has(selector)) continue;
    seen.add(selector);
    assertions.push({ kind: 'dom', id: `removed-${c.name}-${seen.size}`, selector, expect: { count: 0 } });
  }
  return withSpecId({
    specVersion: 1,
    ticket: { key: 'PHASE4-REMOVAL', url: 'https://example.com/phase4', title: 'the removed attribute is gone', body: '' },
    criterion: { wcagSc: '4.1.2', level: 'A', actRuleId: 'phase4-removal-check' },
    substrate: { kind: 'page', url },
    target: { selector: 'html' },
    assertions,
    // Borrowed from the rule's own compiled spec rather than hand-written: the
    // write boundary is not what this check is about, and inventing a second
    // shape for it is how the two drift.
    scope,
  });
}

const cssEscape = (v) => String(v).replace(/["\\]/g, '\\$&');

/** One verification of one URL, in a context of its own — D11's isolation rule. */
async function verifyAt(url, spec, gatesFor) {
  const context = await browser.newContext();
  const page = await context.newPage();
  // Same two policies calibration applies: nothing off-origin, and no
  // navigation this script did not ask for.
  await page.route('**/*', (route) => {
    const target = route.request().url();
    if (target.startsWith(ORIGIN)) return route.continue();
    return route.abort();
  });
  try {
    await page.goto(url, { waitUntil: 'load' });
    const session = { page, engine: 'chromium', supportsCdp: true, close: async () => {} };
    const gates = gatesFor === 'dom'
      ? [createDomGate(session)]
      : [
          createRulesGate(session),
          createAriaSnapshotGate(session),
          createCdpAxTreeGate(session),
          createContrastGate(session),
          createBehaviorGate(session, { reset: async () => { await page.goto(url, { waitUntil: 'load' }); } }),
        ];
    return await verify({ spec, run: 'unpatched', gates });
  } finally {
    await context.close();
  }
}

const w = (s, n) => String(s).padEnd(n);
const RULE = 118;
console.log('='.repeat(RULE));
console.log('PHASE 4 — NEW TRANSFORMS AGAINST THE W3C ACT CORPUS (baseline FAIL must become PASS)');
console.log('='.repeat(RULE));

const report = [];
let totalCases = 0;
let totalFixed = 0;

for (const { codemod, rule, params, sc } of CASES) {
  const transform = TRANSFORMS[codemod];
  if (!transform) throw new Error(`no transform named ${codemod}`);

  const failing = testcases.filter((tc) => tc.ruleId === rule && tc.expected === 'failed');
  console.log(`\n${codemod}  —  ACT ${rule}, WCAG ${sc},  ${failing.length} failing case(s)`);
  console.log('-'.repeat(RULE));
  console.log(`  ${w('CASE', 16)}${w('BEFORE', 16)}${w('AFTER', 16)}${w('VERDICT', 20)}WHAT THE TRANSFORM DID`);

  for (const tc of failing) {
    totalCases++;
    const id = tc.testcaseId;
    const source = readFileSync(join(corpus, 'cases', `${id}.html`), 'utf8');

    const compiled = compileFromRule({
      actRuleId: rule,
      ticket: { key: `ACT-${rule}`, url: `https://www.w3.org/WAI/standards-guidelines/act/rules/${rule}/`, title: tc.ruleName, body: '' },
      substrate: { kind: 'page', url: `${ORIGIN}/cases/${id}.html` },
    });
    if (!compiled.ok) {
      report.push({ codemod, id, outcome: 'NO-TEMPLATE' });
      console.log(`  ${w(id.slice(0, 12), 16)}${w('-', 16)}${w('-', 16)}${w('NO-TEMPLATE', 20)}${compiled.reason.slice(0, 40)}`);
      continue;
    }

    const before = await verifyAt(`${ORIGIN}/cases/${id}.html`, compiled.spec);
    // The corpus says this markup fails. If our oracle disagrees, the case
    // cannot demonstrate a fix — report it rather than counting it either way.
    if (before.verdict !== 'FAIL') {
      report.push({ codemod, id, outcome: 'UNREPRODUCED', before: before.verdict });
      console.log(`  ${w(id.slice(0, 12), 16)}${w(before.verdict, 16)}${w('-', 16)}${w('UNREPRODUCED', 20)}oracle did not reproduce the corpus failure`);
      continue;
    }

    const result = transform({ files: [{ path: `cases/${id}.html`, text: source }], params, houseStyle: { quote: '"', indent: '\t', semicolons: true } });
    if (!result.ok) {
      report.push({ codemod, id, outcome: 'REFUSED', kind: result.kind });
      console.log(`  ${w(id.slice(0, 12), 16)}${w('FAIL', 16)}${w('-', 16)}${w(`REFUSED ${result.kind}`, 20)}${result.reason.slice(0, 46)}`);
      continue;
    }

    const patched = result.edits[0];
    const patchedSpec = compileFromRule({
      actRuleId: rule,
      ticket: { key: `ACT-${rule}`, url: `https://www.w3.org/WAI/standards-guidelines/act/rules/${rule}/`, title: tc.ruleName, body: '' },
      substrate: { kind: 'page', url: `${ORIGIN}/cases-patched/${id}.html` },
    });
    writeFileSync(join(PATCHED_DIR, `${id}.html`), patched.after);

    const after = await verifyAt(`${ORIGIN}/cases-patched/${id}.html`, patchedSpec.spec);

    // PASS is the plain result. `inapplicable` is upgraded to FIXED only when a
    // second, independent check confirms the defect is physically gone — see
    // `removalSpec`. Anything else stays NOT-FIXED.
    let outcome = after.verdict === 'PASS' ? 'FIXED' : 'NOT-FIXED';
    let confirmation = '';
    const wentInapplicable =
      after.verdict === 'INCONCLUSIVE' && after.target.every((t) => t.status === 'inapplicable');
    if (wentInapplicable) {
      const spec = removalSpec(result.attributeChanges, `${ORIGIN}/cases-patched/${id}.html`, patchedSpec.spec.scope);
      if (spec) {
        const gone = await verifyAt(`${ORIGIN}/cases-patched/${id}.html`, spec, 'dom');
        if (gone.verdict === 'PASS') {
          outcome = 'FIXED-RULE-INAPPLICABLE';
          confirmation = ' (G8 confirms the attribute is gone)';
        }
      }
    }

    const fixed = outcome.startsWith('FIXED');
    if (fixed) totalFixed++;
    report.push({ codemod, id, outcome, before: before.verdict, after: after.verdict });
    console.log(
      `  ${w(id.slice(0, 12), 16)}${w(before.verdict, 16)}${w(after.verdict, 16)}${w(outcome, 26)}${(result.changes[0] ?? '').slice(0, 40)}${confirmation}`,
    );
  }
}

await browser.close();
server.close();

console.log('\n' + '='.repeat(RULE));
const refused = report.filter((r) => r.outcome === 'REFUSED');
const notFixed = report.filter((r) => r.outcome === "NOT-FIXED");
const unreproduced = report.filter((r) => r.outcome === 'UNREPRODUCED');
console.log(`${totalFixed}/${totalCases} real ACT failures fixed and confirmed PASS by the oracle`);
console.log(`  refused ${refused.length} · not fixed ${notFixed.length} · unreproduced ${unreproduced.length}`);
for (const r of [...notFixed, ...refused]) {
  console.log(`  ${r.codemod} ${r.id.slice(0, 12)} — ${r.outcome}${r.kind ? ` (${r.kind})` : ''}${r.after ? ` after=${r.after}` : ''}`);
}

writeFileSync(join(here, 'results.json'), JSON.stringify(report, null, 2));
console.log('\nwrote eval/phase4/results.json');
// No wall-clock and no ephemeral port in the artifact, for the reason recorded
// in eval/phase5/run.mjs: a file that churns cannot be diffed against last run.
process.exit(notFixed.length + refused.length + unreproduced.length === 0 ? 0 : 1);
