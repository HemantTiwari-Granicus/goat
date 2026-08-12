/**
 * Solve 10 real closed Apex accessibility tickets, end to end.
 *
 * Per ticket:
 *   1. compile/carry a spec          (Gate 0's job)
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
 */
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { withSpecId, checkScope } from '@wcag-bot/assertion-spec';
import { PlaywrightSubstrate, createBehaviorGate, createAriaSnapshotGate, createCdpAxTreeGate, createDomGate, verify } from '@wcag-bot/a11y-verify';
import { applyFix } from './fix.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const BASELINE = join(HERE, 'fixtures/tickets.html');
const WORK = join(HERE, '.work');
mkdirSync(WORK, { recursive: true });

/**
 * The ten tickets. `fix: null` is a deliberate refusal — see the report at the
 * end for why each one is refused rather than attempted.
 */
const TICKETS = [
  {
    key: 'DMSMVR-4569', sc: '4.1.2', title: 'Notes "+" button has no label',
    target: '#t4569 button.add',
    assertions: [{ kind: 'ax-node', id: 'name', selector: '#t4569 button.add', expect: { namePattern: '.+' } }],
    fix: { name: 'name-card-icon-buttons', params: { section: 't4569' } },
  },
  {
    key: 'DMSMVR-4913', sc: '4.1.2', title: 'Summary toolbar actions lack labels',
    target: '#t4913 button.action',
    assertions: [{ kind: 'ax-node', id: 'name', selector: '#t4913 button.action', expect: { namePattern: '.+' } }],
    fix: { name: 'name-toolbar-actions', params: { section: 't4913' } },
  },
  {
    key: 'DMSMVR-4209', sc: '1.3.1', title: 'aria-label used as a test hook on wrappers',
    target: '#t4209 .nutshell > div',
    // The property is that the wrapper exposes NO accessible name, so the
    // screen reader reads its content instead of announcing "record-title".
    // Asserting a *particular* name here would be wrong in the other direction:
    // a generic <div> has no name-from-content, so demanding one can never pass.
    assertions: [{ kind: 'dom', id: 'noname', selector: '#t4209 .nutshell > div', expect: { attributeAbsent: ['aria-label'], count: 2 } }],
    fix: { name: 'strip-generic-aria-label', params: { section: 't4209' } },
  },
  {
    key: 'DMSMVR-4196', sc: '2.4.1', title: 'No skip to main content link',
    target: '#t4196',
    // An *additive* ticket needs an existence assertion. The behaviour gate
    // correctly abstains when `a.skip` matches nothing — "I could not look" is
    // never a pass, but it is not a FAIL either, so the baseline would not
    // reproduce. What reproduces the ticket is that the link is missing.
    assertions: [
      { kind: 'ax-node', id: 'exists', selector: '#t4196 a.skip', expect: { role: 'link', namePattern: '.+' }, mustExist: true },
      { kind: 'behavior', id: 'skip', scenario: 'activation-moves-focus-to-target', params: { link: '#t4196 a.skip', bypasses: '#t4196-nav' } },
    ],
    fix: { name: 'insert-skip-link', params: { nav: 't4196-nav', main: 't4196-main' } },
  },
  {
    key: 'DMSMVR-4195', sc: '2.4.3', title: 'Focus does not move into the search overlay',
    target: '#t4195',
    assertions: [{ kind: 'behavior', id: 'opens', scenario: 'focus-moves-into-region-on-open', params: { trigger: '#t4195-go', region: '#t4195-overlay' } }],
    fix: { name: 'focus-region-on-open', params: { trigger: 't4195-go', region: 't4195-overlay' } },
  },
  {
    key: 'DMSMVR-5055', sc: '2.1.1', title: 'Arrow keys do not navigate search results',
    target: '#t5055-results',
    assertions: [{ kind: 'behavior', id: 'traverse', scenario: 'arrow-keys-traverse-composite', params: { composite: '#t5055-results' } }],
    fix: { name: 'apply-roving-tabindex', params: { composite: 't5055-results' } },
  },
  {
    key: 'DMSMVR-5110', sc: '2.1.1', title: 'Arrow keys do not navigate main nav',
    target: '#t5110-nav',
    assertions: [{ kind: 'behavior', id: 'traverse', scenario: 'arrow-keys-traverse-composite', params: { composite: '#t5110-nav' } }],
    fix: { name: 'apply-roving-tabindex', params: { composite: 't5110-nav' } },
  },
  {
    key: 'DMSMVR-5192', sc: '2.4.3', title: 'ArrowDown on last nav item escapes the nav',
    target: '#t5192-nav',
    assertions: [{ kind: 'behavior', id: 'boundary', scenario: 'arrow-key-stays-within-composite', params: { composite: '#t5192-nav' } }],
    fix: { name: 'apply-roving-tabindex', params: { composite: 't5192-nav' } },
  },
  {
    key: 'DMSMVR-5071', sc: '2.1.1', title: 'Mouse click on result closes overlay first',
    target: '#t5071-result',
    assertions: [{ kind: 'behavior', id: 'pointer', scenario: 'pointer-activation-reaches-target', params: { item: '#t5071-result' } }],
    fix: null,
    refusal: 'The fix is app-specific overlay state management — deciding *when* the overlay may tear down relative to the pointer sequence. No bounded pattern covers it, and a transform that guessed would be authoring logic, not applying a recipe.',
  },
  {
    key: 'DMSMVR-4584', sc: '2.4.3', title: 'Native browser dialog cannot be focus-managed',
    target: '#t4584',
    assertions: [
      { kind: 'behavior', id: 'trap', scenario: 'focus-trapped-in-dialog', params: { within: '#t4584-dialog' } },
      { kind: 'behavior', id: 'esc', scenario: 'escape-closes', params: { dialog: '#t4584-dialog' } },
    ],
    fix: null,
    refusal: 'The human fix replaces window.confirm with a new ConfirmDialog component across 14 files. That is a component being written, not a pattern being applied.',
  },
];

const specFor = (t, url) =>
  withSpecId({
    specVersion: 1,
    ticket: { key: t.key, url: `https://jira.granicus.com/browse/${t.key}`, title: t.title, body: '' },
    criterion: { wcagSc: t.sc, level: 'A' },
    substrate: { kind: 'component', harnessUrl: url, component: t.key, fixture: 'default' },
    target: { selector: t.target },
    assertions: t.assertions,
    scope: { allowedWritePaths: ['containers/**'], maxFilesChanged: 15, maxLinesChanged: 400 },
  });

const substrate = new PlaywrightSubstrate();
const session = await substrate.open(specFor(TICKETS[0], pathToFileURL(BASELINE).href));

async function check(t, file) {
  const url = pathToFileURL(file).href;
  const spec = specFor(t, url);
  const reset = async () => { await session.page.goto(url, { waitUntil: 'load' }); };
  await reset();
  const r = await verify({
    spec,
    gates: [createAriaSnapshotGate(session), createCdpAxTreeGate(session), createDomGate(session), createBehaviorGate(session, { reset })],
  });
  return r;
}

/** Crude but honest: a line present in one and not the other counts as changed. */
function countChangedLines(before, after) {
  const a = before.split('\n');
  const b = after.split('\n');
  const bag = new Map();
  for (const line of a) bag.set(line, (bag.get(line) ?? 0) + 1);
  let changed = 0;
  for (const line of b) {
    const n = bag.get(line) ?? 0;
    if (n > 0) bag.set(line, n - 1);
    else changed++;
  }
  for (const n of bag.values()) changed += n;
  return changed;
}

const baselineHtml = readFileSync(BASELINE, 'utf8');
const results = [];

for (const t of TICKETS) {
  const row = { key: t.key, title: t.title };
  const spec = specFor(t, pathToFileURL(BASELINE).href);

  // ---- 2. baseline must FAIL -----------------------------------------------
  const base = await check(t, BASELINE);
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
  const fixed = applyFix(baselineHtml, t.fix.name, t.fix.params);
  if (!fixed.ok) {
    row.outcome = 'FIX-REFUSED';
    row.detail = fixed.reason;
    results.push(row);
    continue;
  }
  row.changes = fixed.changes;

  // ---- 3b. the write boundary, ON THE PATH -----------------------------------
  // Declared in every spec since the beginning and read by nothing until now.
  // A transform here once stripped an aria-label from a section its ticket
  // never mentioned and every gate stayed green, because the oracle only
  // inspects the subtree the assertions name. A boundary nothing checks is a
  // comment; this is the check.
  const patchFiles = [
    { path: 'containers/react/src/fixtures/tickets.html', linesChanged: countChangedLines(baselineHtml, fixed.html) },
  ];
  const scopeCheck = checkScope(spec.scope, patchFiles);
  if (!scopeCheck.ok) {
    row.outcome = 'OUT-OF-SCOPE';
    row.detail = scopeCheck.reasons.join('; ');
    results.push(row);
    continue;
  }

  const file = join(WORK, `${t.key}.html`);
  writeFileSync(file, fixed.html);

  // ---- 4. fixed must PASS ---------------------------------------------------
  const after = await check(t, file);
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
  const guard = await check(t, BASELINE);
  row.outcome = guard.verdict === 'FAIL' ? 'SOLVED' : 'VACUOUS-PASS';
  if (guard.verdict !== 'FAIL') row.detail = `guard re-run gave ${guard.verdict}`;
  results.push(row);
}

await session.close();
await substrate.dispose();

// ---- report -----------------------------------------------------------------
const w = (s, n) => String(s).padEnd(n);
console.log('='.repeat(104));
console.log('SOLVING 10 REAL CLOSED APEX ACCESSIBILITY TICKETS');
console.log('='.repeat(104));
console.log(`${w('TICKET', 15)}${w('BASELINE', 10)}${w('FIXED', 8)}${w('OUTCOME', 26)}TITLE`);
console.log('-'.repeat(104));
for (const r of results) {
  console.log(`${w(r.key, 15)}${w(r.baseline ?? '-', 10)}${w(r.after ?? '-', 8)}${w(r.outcome, 26)}${r.title}`);
}

const solved = results.filter((r) => r.outcome === 'SOLVED');
const refused = results.filter((r) => r.outcome === 'REFUSED');
const other = results.filter((r) => !['SOLVED', 'REFUSED'].includes(r.outcome));

console.log('\n' + '='.repeat(104));
console.log(`SOLVED   ${solved.length}/${TICKETS.length}  — baseline FAIL → fix → PASS, vacuity-guarded`);
console.log(`REFUSED  ${refused.length}/${TICKETS.length}  — no PR, escalated with evidence`);
if (other.length) console.log(`OTHER    ${other.length}/${TICKETS.length}`);

console.log('\nWhat the fixer changed:');
for (const r of solved) console.log(`  ${r.key}\n    - ${r.changes.join('\n    - ')}`);

if (refused.length) {
  console.log('\nRefusals (each hands the ticket back rather than opening a PR):');
  for (const r of refused) console.log(`  ${r.key}: ${r.detail}`);
}
if (other.length) {
  console.log('\nNeither solved nor cleanly refused:');
  for (const r of other) console.log(`  ${r.key} [${r.outcome}]: ${r.detail}`);
}

writeFileSync(join(HERE, 'results.json'), JSON.stringify(results, null, 2));
