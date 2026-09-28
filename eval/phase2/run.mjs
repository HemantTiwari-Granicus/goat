/**
 * Solve 10 real closed Apex accessibility tickets, end to end.
 *
 * Per ticket:
 *   1. COMPILE a spec from a key     (Gate 0's job)
 *   2. verify the BASELINE           — must FAIL, or the spec does not reproduce
 *                                      the ticket and the run is meaningless
 *   3. apply a deterministic fix     (no model)
 *   4. verify the FIXED page         — must PASS
 *   5. vacuity guard                 — the unfixed page must still FAIL the same
 *                                      assertion, proving the PASS was caused by
 *                                      the fix and not by a spec that asserts
 *                                      nothing
 *
 * A ticket only counts as SOLVED if all five hold. Anything else is reported as
 * what it actually was.
 *
 * Phase 3a: every spec here is now **compiled from a key** (`act:<ruleId>` or
 * `pattern:<name>`) rather than hand-written in this file. Same ten outcomes,
 * different provenance — which is the point. A hand-written spec proves the
 * gates can decide a ticket; it proves nothing about whether the compiler can
 * produce that spec, and the compiler is what an inference layer emits into.
 */
import { writeFileSync, mkdirSync, copyFileSync, rmSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { compileFromKey } from '@wcag-bot/gate0';
import { PlaywrightSubstrate, applySetup, createStandardGates, verify } from '@wcag-bot/a11y-verify';
import { applyPatch, checkPatchScope, createCodemodFixer } from '@wcag-bot/codemod';
import { releaseOutput, writeReleaseResult } from '../../scripts/release-contract.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUTPUT = releaseOutput({ defaultFile: join(HERE, 'results.json') });
const BASELINE = join(HERE, 'fixtures/tickets.html');
const WORK = join(HERE, '.work');
mkdirSync(WORK, { recursive: true });

/**
 * Each ticket gets its own staged repository, and the fixer works on **files**.
 *
 * The transforms used to take an HTML string and hand one back; PHASE5 §3 is
 * that they must read, transform, write and report a patch instead. Staging a
 * real tree is what makes that claim testable rather than asserted: the paths
 * below are Apex's own layout, so `allowedWritePaths: ['containers/**']` is
 * matched against a real relative path, `applyPatch` really writes, and the
 * verifier then loads the file the codemod wrote — not a string held in memory.
 *
 * `NutshellContent.ts` is staged and never patched. It is the Playwright page
 * object DMSMVR-4209's human fix had to rewrite in the same commit
 * (COMPLETENESS §4), and it is here so the co-change detector is exercised by
 * the run rather than only by its own unit tests.
 */
const SOURCE_REL = 'containers/react/src/fixtures/tickets.html';
const TESTUI_REL = 'containers/test-ui/src/pages/NutshellContent.ts';

function stageRepo(key) {
  const root = join(WORK, `repo-${key}`);
  rmSync(root, { recursive: true, force: true });
  mkdirSync(join(root, dirname(SOURCE_REL)), { recursive: true });
  mkdirSync(join(root, dirname(TESTUI_REL)), { recursive: true });
  copyFileSync(BASELINE, join(root, SOURCE_REL));
  copyFileSync(join(HERE, 'fixtures/NutshellContent.ts'), join(root, TESTUI_REL));
  return root;
}

/**
 * The ten tickets, each as a **compile key plus params** — what Phase 3b's
 * inference layer is being asked to produce from prose, and nothing more.
 *
 * `target` is the spec's target selector, kept separate from the key's params
 * because it is a different thing: the params name the elements the assertions
 * act on, the target names the subtree the non-regression gate watches. For
 * four tickets they differ (4195, 4196, 4584 scope to the enclosing section),
 * and PHASE3 §3 is explicit that resolving a prose phrase to a live selector
 * needs a running substrate and belongs to Phase 5. These are fixture ids.
 *
 * `fix: null` is a deliberate refusal by the FIXER — see the report at the end.
 * A key compiling for a ticket the fixer will refuse is correct: it produces a
 * reproduced baseline and an evidenced escalation instead of a shrug.
 */
const TICKETS = [
  {
    key: 'DMSMVR-4569', sc: '4.1.2', title: 'Notes "+" button has no label',
    target: '#t4569 button.add',
    compileKey: 'act:97a4e1',
    fix: { name: 'name-card-icon-buttons', params: { section: 't4569' } },
  },
  {
    key: 'DMSMVR-4913', sc: '4.1.2', title: 'Summary toolbar actions lack labels',
    target: '#t4913 button.action',
    compileKey: 'act:97a4e1',
    fix: { name: 'name-toolbar-actions', params: { section: 't4913' } },
  },
  {
    key: 'DMSMVR-4209', sc: '1.3.1', title: 'aria-label used as a test hook on wrappers',
    target: '#t4209 .nutshell > div',
    compileKey: 'pattern:generic-wrapper-has-no-aria-label',
    params: { selector: '#t4209 .nutshell > div', count: 2 },
    fix: { name: 'strip-generic-aria-label', params: { section: 't4209' } },
  },
  {
    key: 'DMSMVR-4196', sc: '2.4.1', title: 'No skip to main content link',
    target: '#t4196',
    compileKey: 'pattern:bypass-block-skip-link',
    params: { link: '#t4196 a.skip', bypasses: '#t4196-nav' },
    fix: { name: 'insert-skip-link', params: { nav: 't4196-nav', main: 't4196-main' } },
  },
  {
    key: 'DMSMVR-4195', sc: '2.4.3', title: 'Focus does not move into the search overlay',
    target: '#t4195',
    compileKey: 'pattern:focus-moves-into-region-on-open',
    params: { trigger: '#t4195-go', region: '#t4195-overlay' },
    fix: { name: 'focus-region-on-open', params: { trigger: 't4195-go', region: 't4195-overlay' } },
  },
  {
    key: 'DMSMVR-5055', sc: '2.1.1', title: 'Arrow keys do not navigate search results',
    target: '#t5055-results',
    compileKey: 'pattern:composite-arrow-traversal',
    params: { composite: '#t5055-results' },
    fix: { name: 'apply-roving-tabindex', params: { composite: 't5055-results' } },
  },
  {
    key: 'DMSMVR-5110', sc: '2.1.1', title: 'Arrow keys do not navigate main nav',
    target: '#t5110-nav',
    compileKey: 'pattern:composite-arrow-traversal',
    params: { composite: '#t5110-nav' },
    fix: { name: 'apply-roving-tabindex', params: { composite: 't5110-nav' } },
  },
  {
    key: 'DMSMVR-5192', sc: '2.4.3', title: 'ArrowDown on last nav item escapes the nav',
    target: '#t5192-nav',
    compileKey: 'pattern:composite-arrow-boundary',
    params: { composite: '#t5192-nav' },
    fix: { name: 'apply-roving-tabindex', params: { composite: 't5192-nav' } },
  },
  {
    key: 'DMSMVR-5071', sc: '2.1.1', title: 'Mouse click on result closes overlay first',
    target: '#t5071-result',
    compileKey: 'pattern:pointer-activation-reaches-target',
    params: { item: '#t5071-result' },
    fix: null,
    refusal: 'The fix is app-specific overlay state management — deciding *when* the overlay may tear down relative to the pointer sequence. No bounded pattern covers it, and a transform that guessed would be authoring logic, not applying a recipe.',
  },
  {
    key: 'DMSMVR-4584', sc: '2.4.3', title: 'Native browser dialog cannot be focus-managed',
    target: '#t4584',
    compileKey: 'pattern:dialog-focus-management',
    params: { within: '#t4584-dialog', dialog: '#t4584-dialog', invoker: '#t4584-open' },
    // The dialog starts hidden, and a hidden dialog cannot be observed to trap
    // focus or to close. Without this the baseline used to "reproduce" only
    // because `escape-closes` silently retargeted to the spec's target — the
    // enclosing `#t4584` section — and FAILed with "still visible after
    // Escape", which is true of any page section and of a correct dialog too.
    // A near-vacuous FAIL is not a reproduced ticket.
    //
    // Round 9 closed the retarget, so the baseline is now driven to the state
    // under test instead: open the dialog first, then assert the two properties
    // the ticket is actually about. Both FAIL on their own merits — focus walks
    // straight out of the open dialog, and Escape does not close it.
    setup: [{ do: 'click', selector: '#t4584-open' }],
    fix: null,
    refusal: 'The human fix replaces window.confirm with a new ConfirmDialog component across 14 files. That is a component being written, not a pattern being applied.',
  },
];

/**
 * The write boundary this run enforces at step 3b. Passed to Gate 0 rather than
 * taking its default, because the fixture stands in for Apex's own layout
 * (`containers/react/src/…`) and the boundary is being exercised, not assumed.
 */
const SCOPE = { allowedWritePaths: ['containers/**'], maxFilesChanged: 15, maxLinesChanged: 400 };

/** Gate 0, on the path. Returns the compiler's own result — refusals included. */
const compile = (t, url) =>
  compileFromKey({
    key: t.compileKey,
    ...(t.params ? { params: t.params } : {}),
    ticket: { key: t.key, url: `https://jira.granicus.com/browse/${t.key}`, title: t.title, body: '' },
    substrate: {
      kind: 'component',
      harnessUrl: url,
      component: t.key,
      fixture: 'default',
      // Mounting is not enough for a stateful defect. `setup` drives the
      // component to the state under test, and `check` replays it on every
      // reset — G6 reloads between assertions, so a setup applied only at open
      // time would hold for the first assertion and silently lapse for the rest.
      ...(t.setup ? { setup: t.setup } : {}),
    },
    targetSelector: t.target,
    scope: SCOPE,
  });

/**
 * The spec, or a hard stop. Called only after the loop has already compiled the
 * same key once, so a refusal here means the compiler is not deterministic —
 * which is a defect, not a ticket outcome, and must not be swallowed into one.
 */
function specFor(t, url) {
  const r = compile(t, url);
  if (!r.ok) throw new Error(`Gate 0 refused ${t.key} [${t.compileKey}]: ${r.reason}`);
  return r.spec;
}

const substrate = new PlaywrightSubstrate();
const session = await substrate.open(specFor(TICKETS[0], pathToFileURL(BASELINE).href));

/**
 * The declaration for step 4, which verifies a file the codemod just patched.
 *
 * `verify()` no longer lets an undeclared run PASS with an unmeasured
 * regression — that silence is exactly how a runner that forgets its baseline
 * used to get a clean PASS. This harness measures the CONFIRM direction only,
 * and it says so instead of staying quiet: the waiver is printed in the
 * verdict's reasons, where a reader of results.json will meet it.
 */
const FIXED_RUN = {
  patched: true,
  acceptUnmeasuredRegression:
    'phase-2 measures the confirm direction only; G5 regression coverage lives in ' +
    'packages/a11y-verify (regression-g5, adversarial-round10) and runs as step 11 of the ' +
    'phase-5 pipeline',
};

async function check(t, file, run) {
  const url = pathToFileURL(file).href;
  const spec = specFor(t, url);
  const reset = async () => {
    await session.page.goto(url, { waitUntil: 'load' });
    await applySetup(session.page, spec.substrate.setup);
  };
  await reset();
  const r = await verify({
    spec,
    run,
    gates: createStandardGates(session, { reset }),
  });
  return r;
}

/**
 * The fixer, injected. The runner never learns what a transform is made of — it
 * gets a patch (data) or a typed refusal (evidence), and decides.
 */
const fixer = createCodemodFixer();

const results = [];

for (const t of TICKETS) {
  const row = { key: t.key, title: t.title, compileKey: t.compileKey };

  // ---- 1. compile from the key ----------------------------------------------
  // A refusal is a reportable outcome, not a crash: aborting here would hide
  // the other nine results behind the first key that does not compile.
  const compiled = compile(t, pathToFileURL(BASELINE).href);
  if (!compiled.ok) {
    row.outcome = 'GATE0-REFUSED';
    row.detail = `${compiled.refusal.kind}: ${compiled.reason}`;
    results.push(row);
    continue;
  }
  const spec = compiled.spec;

  // The compiled criterion must agree with the one the ticket was filed under.
  // Cheap, and it catches a template silently reclassifying a whole class of
  // ticket — the sort of drift that is invisible in a PASS/FAIL column.
  if (spec.criterion.wcagSc !== t.sc) {
    row.outcome = 'CRITERION-MISMATCH';
    row.detail = `${t.compileKey} compiled SC ${spec.criterion.wcagSc}, ticket says ${t.sc}`;
    results.push(row);
    continue;
  }

  // ---- 2. baseline must FAIL -----------------------------------------------
  // A baseline run: nothing has been patched yet, and the declaration says so.
  const base = await check(t, BASELINE, 'unpatched');
  row.baseline = base.verdict;
  if (base.verdict !== 'FAIL') {
    row.outcome = 'BASELINE-DID-NOT-REPRODUCE';
    row.detail = base.target.map((o) => `${o.assertionId}:${o.status} ${o.actual ?? o.reason ?? ''}`).join(' | ');
    results.push(row);
    continue;
  }

  // ---- 3. fix ---------------------------------------------------------------
  if (!t.fix) {
    row.outcome = 'REFUSED';
    row.detail = t.refusal;
    results.push(row);
    continue;
  }
  const repoRoot = stageRepo(t.key);
  const outcome = await fixer.fix({
    spec,
    codemod: t.fix.name,
    params: t.fix.params,
    repoRoot,
    files: [SOURCE_REL],
  });
  if (!outcome.ok) {
    row.outcome = 'FIX-REFUSED';
    row.detail = `${outcome.kind}: ${outcome.reason}`;
    row.evidence = outcome.evidence;
    results.push(row);
    continue;
  }
  const patch = outcome.patch;
  row.changes = patch.changes;
  row.notes = patch.notes;
  row.testHooks = patch.testHookUsages;
  row.files = patch.files.map((f) => `${f.path} (+${f.linesAdded} -${f.linesRemoved})`);

  // ---- 3b. the write boundary, ON THE PATH -----------------------------------
  // Declared in every spec since the beginning and read by nothing until now.
  // A transform here once stripped an aria-label from a section its ticket
  // never mentioned and every gate stayed green, because the oracle only
  // inspects the subtree the assertions name. A boundary nothing checks is a
  // comment; this is the check — `checkPatchScope` is a two-line wrapper over
  // `checkScope`, deliberately not a reimplementation.
  //
  // The paths are the patch's own now, not a hand-written stand-in, so this
  // decides a real relative path against `allowedWritePaths: ['containers/**']`.
  const scopeCheck = checkPatchScope(spec.scope, patch);
  if (!scopeCheck.ok) {
    row.outcome = 'OUT-OF-SCOPE';
    row.detail = scopeCheck.reasons.join('; ');
    results.push(row);
    continue;
  }

  // ---- 3c. apply — a separate, explicit step ---------------------------------
  // Producing a patch and landing it are different decisions. `applyPatch`
  // re-runs the scope check itself (a boundary that trusts its caller is a
  // comment), resolves each path against the real root, and refuses if the file
  // on disk is no longer the one the transform read.
  const applied = await applyPatch(patch, { repoRoot, scope: spec.scope });
  if (!applied.ok) {
    row.outcome = 'PATCH-NOT-APPLIED';
    row.detail = `${applied.kind}: ${applied.reason}`;
    results.push(row);
    continue;
  }
  const file = join(repoRoot, SOURCE_REL);

  // ---- 4. fixed must PASS ---------------------------------------------------
  const after = await check(t, file, FIXED_RUN);
  row.after = after.verdict;
  if (after.verdict !== 'PASS') {
    row.outcome = 'FIX-DID-NOT-VERIFY';
    row.detail = after.target.map((o) => `${o.assertionId}:${o.status} ${o.actual ?? o.reason ?? ''}`).join(' | ');
    results.push(row);
    continue;
  }

  // ---- 5. vacuity guard -----------------------------------------------------
  // The same spec, against the untouched baseline, must still FAIL. Without
  // this a spec that asserts nothing passes step 4 and looks like a fix.
  // The vacuity guard re-verifies the UNTOUCHED baseline — an unpatched run.
  const guard = await check(t, BASELINE, 'unpatched');
  row.outcome = guard.verdict === 'FAIL' ? 'SOLVED' : 'VACUOUS-PASS';
  if (guard.verdict !== 'FAIL') row.detail = `guard re-run gave ${guard.verdict}`;
  results.push(row);
}

await session.close();
await substrate.dispose();

// ---- report -----------------------------------------------------------------
const w = (s, n) => String(s).padEnd(n);
const RULE = 146;
console.log('='.repeat(RULE));
console.log('SOLVING 10 REAL CLOSED APEX ACCESSIBILITY TICKETS — every spec compiled from a key');
console.log('='.repeat(RULE));
console.log(`${w('TICKET', 15)}${w('COMPILE KEY', 42)}${w('BASELINE', 10)}${w('FIXED', 8)}${w('OUTCOME', 26)}TITLE`);
console.log('-'.repeat(RULE));
for (const r of results) {
  console.log(
    `${w(r.key, 15)}${w(r.compileKey, 42)}${w(r.baseline ?? '-', 10)}${w(r.after ?? '-', 8)}` +
      `${w(r.outcome, 26)}${r.title}`,
  );
}

const solved = results.filter((r) => r.outcome === 'SOLVED');
const refused = results.filter((r) => r.outcome === 'REFUSED');
const other = results.filter((r) => !['SOLVED', 'REFUSED'].includes(r.outcome));

console.log('\n' + '='.repeat(RULE));
console.log(`SOLVED   ${solved.length}/${TICKETS.length}  — baseline FAIL → fix → PASS, vacuity-guarded`);
console.log(`REFUSED  ${refused.length}/${TICKETS.length}  — no PR, escalated with evidence`);
if (other.length) console.log(`OTHER    ${other.length}/${TICKETS.length}`);

console.log('\nWhat the fixer changed (files written by the codemod layer, then verified from disk):');
for (const r of solved) {
  console.log(`  ${r.key}  ${r.files.join(', ')}`);
  console.log(`    - ${r.changes.join('\n    - ')}`);
}

// Neither of these can change a verdict, and both can get a correct PR rejected.
const hooked = results.filter((r) => r.testHooks?.length);
if (hooked.length) {
  console.log('\nTest-selector co-changes REQUIRED (COMPLETENESS §4 — CI goes red without them):');
  for (const r of hooked) {
    for (const u of r.testHooks) {
      console.log(`  ${r.key}  ${u.path}:${u.line}  ${u.attribute}="${u.value}" via ${u.shape} [${u.impact}]`);
    }
  }
}

const styled = results.filter((r) => r.notes?.some((n) => n.startsWith('house style')));
if (styled.length) {
  console.log('\nHouse style, measured per patch (ROADMAP §5 — the gates cannot see this):');
  for (const r of styled) {
    for (const n of r.notes.filter((n) => n.startsWith('house style'))) console.log(`  ${r.key}  ${n}`);
  }
}

if (refused.length) {
  console.log('\nRefusals (each hands the ticket back rather than opening a PR):');
  for (const r of refused) console.log(`  ${r.key}: ${r.detail}`);
}
if (other.length) {
  console.log('\nNeither solved nor cleanly refused:');
  for (const r of other) console.log(`  ${r.key} [${r.outcome}]: ${r.detail}`);
}

writeFileSync(OUTPUT.outputFile, JSON.stringify(results, null, 2));
writeReleaseResult({
  outputDir: OUTPUT.outputDir,
  instrument: 'phase2',
  cases: results.map((result) => ({
    id: `${result.key}:${result.compileKey}`,
    outcome: result.outcome,
    required: true,
    measured: result.baseline === 'FAIL' && (result.outcome !== 'SOLVED' || result.after === 'PASS'),
    falsePass: result.outcome === 'VACUOUS-PASS',
    details: { baseline: result.baseline ?? null, after: result.after ?? null },
  })),
});
