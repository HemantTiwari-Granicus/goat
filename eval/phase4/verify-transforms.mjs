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
import { releaseOutput, writeReleaseResult } from '../../scripts/release-contract.mjs';

const here = dirname(fileURLToPath(import.meta.url));
const OUTPUT = releaseOutput({ defaultFile: join(here, 'results.json') });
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
  // Batch 3. `set-html-lang` appears twice on purpose: b5c3f8 is "no lang" and
  // bf051a is "a lang naming no language", and one transform answers both.
  { codemod: 'remove-meta-refresh', rule: 'bc659a', params: {}, sc: '2.2.1' },
  { codemod: 'drop-broken-headers-attr', rule: 'a25f45', params: {}, sc: '1.3.1' },
  { codemod: 'set-html-lang', rule: 'bf051a', params: { lang: 'en' }, sc: '3.1.1' },
  { codemod: 'strip-aria-not-permitted', rule: '5c01ea', params: {}, sc: '4.1.2' },
  {
    codemod: 'restore-focus-indicator',
    rule: 'oj04fd',
    params: {},
    sc: '2.4.7',
    // The suppression is in a linked stylesheet, not the page. Handing the
    // transform only the HTML would produce a correct refusal on a fixable case.
    assets: ['test-assets/focus-visible-oj04fd/styles.css'],
  },
  {
    codemod: 'wire-existing-label',
    rule: 'e086e5',
    params: {},
    sc: '4.1.2',
    // A SPLIT rule, and the only one here where refusing is the correct answer
    // for most cases. Half of unnamed fields have label text already in the DOM
    // and merely miswired; the other half have none, and naming those means
    // writing the label. Listing the expected refusals here is what stops this
    // harness from rewarding a transform that "fixes" them by inventing text —
    // an unexpected REFUSED still fails, and so does an unexpected FIX.
    mustRefuse: {
      '41595c4b33d1b0f57d8acddf80fcdb3f45e50259': 'no label text exists anywhere — <input disabled />',
      '84e492b81cec73eb4b9996290cc34fb01a911d0c': 'aria-label is whitespace, and no other text to reuse',
      'ac208d5116efc2a0fb06d2a414cd8a600a5b3723': 'aria-labelledby resolves, but to an EMPTY element',
      'a9ff16fec8b977eb20b51b2150574b06bb81a177': 'textbox content is the VALUE, not a label',
      '2531f5fa4a4c2f8f357de91cc8a54e244fd1e3d1': 'a <div> before an <input> is proximity, not association',
    },
  },
  { codemod: 'strengthen-text-contrast', rule: 'afw4f7', params: {}, sc: '1.4.3' },
];

/**
 * Cases the ORACLE cannot decide at baseline, declared in advance with the
 * measured reason.
 *
 * Every one of these was already INCONCLUSIVE in the calibration snapshot taken
 * before any transform in this batch existed — they are part of the standing
 * 14/106 abstentions, not damage done here. Declaring them is what keeps this
 * honest in both directions: a listed case cannot silently count as a fix, and
 * a NEW abstention still fails the run rather than being absorbed as noise.
 *
 * The `e086e5` three are one finding, not three: Gate 0's template for that rule
 * has applicability `input…, select, textarea`, which does not match
 * `[role="textbox"]` — so a custom-role widget never matches and the assertion
 * is inapplicable. That is a real coverage gap in the TEMPLATE, and it is the
 * same element class `wire-existing-label` exists to repair. Widening the
 * selector would change what calibration measures, so it needs its own measured
 * round rather than a quiet edit here.
 */
const ORACLE_ABSTAINS = {
  '237081473ffc97a08ded45307d2b2c99660c1380': 'aria-hidden-focus returns `incomplete`; axe could not determine it',
  '1547b7ef694cffb1d6c097c593fedcc5c4a9a18a': 'Gate 0 e086e5 applicability excludes [role=textbox]',
  '5891d23a51ac07d7b85d2b469f970637d45a6382': 'Gate 0 e086e5 applicability excludes [role=textbox]',
  'a9ff16fec8b977eb20b51b2150574b06bb81a177': 'Gate 0 e086e5 applicability excludes [role=textbox]',
  // Six of afw4f7's eight failures put text over something whose effective
  // colour is a RENDERED property — a gradient, a photograph, alpha, an
  // element opacity, a shadow root, an offset background image. The contrast
  // gate abstains on every one, and `strengthen-text-contrast` refuses them for
  // the same reason. Two cases remain decidable, and both are solid-on-solid.
  '76cfbf9680b3ecc83029d8eefc6e037bd5075fab': 'contrast gate abstains — gradient background',
  '11ec274fc1fdac1792436368e7ad1b25bfa50370': 'contrast gate abstains — background photograph',
  '732a994857350f2e945ddd88e8767819a29e720f': 'contrast gate abstains — rgba() text colour',
  '71886cad36622fb466cf3177a341ade74322f0fe': 'contrast gate abstains — opacity on the element',
  '6f8fa71c663ca8e52324a3dddbd4a2d60140dba1': 'contrast gate abstains — text inside a shadow root',
  'e1094dcd0697b11e6228556c7c4da9703786e3d2': 'contrast gate abstains — offset background image',
};

const PATCHED_DIR = join(corpus, 'cases-patched');
rmSync(PATCHED_DIR, { recursive: true, force: true });
mkdirSync(join(PATCHED_DIR, 'cases'), { recursive: true });

const MIME = {
  '.html': 'text/html', '.js': 'text/javascript', '.css': 'text/css',
  '.svg': 'image/svg+xml', '.png': 'image/png', '.jpg': 'image/jpeg',
  '.gif': 'image/gif', '.mp3': 'audio/mpeg', '.vtt': 'text/vtt',
};
const serve = (roots) =>
  createServer(async (req, res) => {
    const path = decodeURIComponent((req.url ?? '/').split('?')[0]).replace(/^\//, '');
    for (const root of roots) {
      try {
        const body = await readFile(join(root, path));
        res.writeHead(200, { 'content-type': MIME[extname(path)] ?? 'application/octet-stream' });
        return res.end(body);
      } catch {
        /* try the next root */
      }
    }
    res.writeHead(404).end('not found');
  });

const server = serve([corpus]);
// The patched origin OVERLAYS the corpus: a file the transform rewrote is served
// from `cases-patched/`, everything else falls through to the original. Needed
// because `restore-focus-indicator` edits a `<link>`ed stylesheet, and the page
// requests it by an absolute path — so without an overlay the patched page would
// silently load the ORIGINAL css and the fix would appear not to work.
const patchedServer = serve([PATCHED_DIR, corpus]);
await new Promise((r) => server.listen(0, '127.0.0.1', r));
await new Promise((r) => patchedServer.listen(0, '127.0.0.1', r));
const ORIGIN = `http://127.0.0.1:${server.address().port}`;
const PATCHED_ORIGIN = `http://127.0.0.1:${patchedServer.address().port}`;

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
  // navigation this script did not ask for. "Origin" is whichever server this
  // URL came from — the patched run must be allowed to load its own assets.
  const allowed = url.startsWith(PATCHED_ORIGIN) ? PATCHED_ORIGIN : ORIGIN;
  await page.route('**/*', (route) => {
    const target = route.request().url();
    if (target.startsWith(allowed)) return route.continue();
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

for (const { codemod, rule, params, sc, assets, mustRefuse } of CASES) {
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
      const known = ORACLE_ABSTAINS[id];
      report.push({ codemod, id, outcome: known ? 'ORACLE-ABSTAINS' : 'UNREPRODUCED', before: before.verdict });
      console.log(
        `  ${w(id.slice(0, 12), 16)}${w(before.verdict, 16)}${w('-', 16)}${w(known ? 'ORACLE-ABSTAINS' : 'UNREPRODUCED', 26)}${(known ?? 'NEW: oracle did not reproduce the corpus failure').slice(0, 44)}`,
      );
      continue;
    }

    // Linked assets the transform must be able to see. `restore-focus-indicator`
    // is the reason: its defect lives in a stylesheet the page `<link>`s, and a
    // transform handed only the HTML would correctly refuse a fixable case.
    const files = [{ path: `cases/${id}.html`, text: source }];
    for (const asset of assets ?? []) {
      try {
        files.push({ path: asset, text: readFileSync(join(corpus, asset), 'utf8') });
      } catch {
        console.log(`  ! asset ${asset} not readable — the transform will see only the page`);
      }
    }

    const expectedRefusal = mustRefuse?.[id];
    const result = transform({ files, params, houseStyle: { quote: '"', indent: '\t', semicolons: true } });

    if (!result.ok) {
      // A refusal is only a success when it was DECLARED in advance. Accepting
      // any refusal as "working as intended" would make this harness unable to
      // fail, which is the shape of a vacuous test.
      const right = expectedRefusal !== undefined;
      if (right) totalFixed++;
      report.push({ codemod, id, outcome: right ? 'CORRECTLY-REFUSED' : 'REFUSED', kind: result.kind, before: before.verdict });
      console.log(
        `  ${w(id.slice(0, 12), 16)}${w('FAIL', 16)}${w('-', 16)}${w(right ? 'CORRECTLY-REFUSED' : `REFUSED ${result.kind}`, 26)}${(right ? expectedRefusal : result.reason).slice(0, 44)}`,
      );
      continue;
    }

    if (expectedRefusal !== undefined) {
      report.push({ codemod, id, outcome: 'SHOULD-HAVE-REFUSED', kind: 'fixed-a-case-that-needs-a-human' });
      console.log(
        `  ${w(id.slice(0, 12), 16)}${w('FAIL', 16)}${w('-', 16)}${w('SHOULD-HAVE-REFUSED', 26)}${expectedRefusal.slice(0, 44)}`,
      );
      continue;
    }

    const patchedUrl = `${PATCHED_ORIGIN}/cases/${id}.html`;
    const patchedSpec = compileFromRule({
      actRuleId: rule,
      ticket: { key: `ACT-${rule}`, url: `https://www.w3.org/WAI/standards-guidelines/act/rules/${rule}/`, title: tc.ruleName, body: '' },
      substrate: { kind: 'page', url: patchedUrl },
    });

    // Every edited file is written at its own path under the overlay, so a
    // patched stylesheet is found by the same URL the page already requests.
    // The unpatched HTML is written too, so a CSS-only fix still has a page.
    writeFileSync(join(PATCHED_DIR, `cases/${id}.html`), source);
    for (const e of result.edits) {
      mkdirSync(dirname(join(PATCHED_DIR, e.path)), { recursive: true });
      writeFileSync(join(PATCHED_DIR, e.path), e.after);
    }

    const after = await verifyAt(patchedUrl, patchedSpec.spec);

    // PASS is the plain result. `inapplicable` is upgraded to FIXED only when a
    // second, independent check confirms the defect is physically gone — see
    // `removalSpec`. Anything else stays NOT-FIXED.
    let outcome = after.verdict === 'PASS' ? 'FIXED' : 'NOT-FIXED';
    let confirmation = '';
    const wentInapplicable =
      after.verdict === 'INCONCLUSIVE' && after.target.every((t) => t.status === 'inapplicable');
    if (wentInapplicable) {
      const spec = removalSpec(result.attributeChanges, patchedUrl, patchedSpec.spec.scope);
      if (spec) {
        const gone = await verifyAt(patchedUrl, spec, 'dom');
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
patchedServer.close();

console.log('\n' + '='.repeat(RULE));
const refused = report.filter((r) => r.outcome === 'REFUSED');
const wrongFix = report.filter((r) => r.outcome === 'SHOULD-HAVE-REFUSED');
const correctlyRefused = report.filter((r) => r.outcome === 'CORRECTLY-REFUSED');
const notFixed = report.filter((r) => r.outcome === "NOT-FIXED");
const unreproduced = report.filter((r) => r.outcome === 'UNREPRODUCED');
const abstained = report.filter((r) => r.outcome === 'ORACLE-ABSTAINS');
console.log(`${totalFixed}/${totalCases - abstained.length} decidable ACT failures handled correctly (of ${totalCases} total)`);
console.log(`  ${totalFixed - correctlyRefused.length} fixed and confirmed by the oracle · ${correctlyRefused.length} correctly refused (a human must write the text)`);
console.log(`  wrongly refused ${refused.length} · wrongly fixed ${wrongFix.length} · not fixed ${notFixed.length} · NEW unreproduced ${unreproduced.length}`);
console.log(`  ${abstained.length} case(s) the oracle already could not decide before this work — declared, not counted either way`);
for (const r of [...notFixed, ...refused, ...wrongFix]) {
  console.log(`  ${r.codemod} ${r.id.slice(0, 12)} — ${r.outcome}${r.kind ? ` (${r.kind})` : ''}${r.after ? ` after=${r.after}` : ''}`);
}

writeFileSync(OUTPUT.outputFile, JSON.stringify(report, null, 2));
writeReleaseResult({
  outputDir: OUTPUT.outputDir,
  instrument: 'phase4',
  cases: report.map((result) => ({
    // A transform and an ACT case form the identity.  Do not reduce this to an
    // aggregate: the same corpus case can legitimately be exercised by more
    // than one transform in a future qualification round.
    id: `${result.codemod}:${result.id}`,
    outcome: result.outcome,
    required: true,
    measured: result.before !== undefined,
    falsePass: false,
    details: {
      // Refusal and abstention rows retain their observed baseline, so release
      // validation cannot bless them solely by outcome label.
      before: result.before ?? null,
      after: result.after ?? null,
    },
  })),
});
console.log(`\nwrote ${OUTPUT.outputFile}`);
// No wall-clock and no ephemeral port in the artifact, for the reason recorded
// in eval/phase5/run.mjs: a file that churns cannot be diffed against last run.
process.exit(notFixed.length + refused.length + wrongFix.length + unreproduced.length === 0 ? 0 : 1);
