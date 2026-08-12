/**
 * Phase 1 — the completeness instrument.
 *
 * For each real closed accessibility ticket whose human fix is in git history:
 * compile a spec from the ticket's ACT rule, then diff what the spec ASSERTS
 * against what the human actually CHANGED. Every human change the spec did not
 * assert is a completeness gap.
 *
 * The ACT corpus structurally cannot measure this — every ACT case tests exactly
 * one rule in isolation, so spec completeness there is 100% by construction.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { compileFromRule, getTemplate, hasTemplate } from '../../packages/gate0/dist/index.js';

const HERE = dirname(fileURLToPath(import.meta.url));

/**
 * Ticket -> ACT rule mapping, assigned by reading each ticket's own text and
 * its cited WCAG criterion. In Phase 3 a model does this step; here it is done
 * by hand and deliberately generously — where a rule plausibly fits, it is
 * assigned, so the coverage number is an upper bound rather than a strawman.
 */
const CASES = [
  { key: 'DMSMVR-4569', rule: '97a4e1', sc: '4.1.2', what: 'Notes "+" button has no accessible name' },
  { key: 'DMSMVR-4913', rule: '97a4e1', sc: '4.1.2', what: 'Summary toolbar icon actions lack labels' },
  { key: 'DMSMVR-4209', rule: null, sc: '1.3.1', what: 'aria-label used as a test hook on generic wrappers' },
  { key: 'DMSMVR-4196', rule: null, sc: '2.4.1', what: 'No skip-to-main-content link (Bypass Blocks)' },
  { key: 'DMSMVR-4195', rule: null, sc: '2.4.3', what: 'Focus does not move into the search overlay' },
  { key: 'DMSMVR-5055', rule: null, sc: '2.1.1', what: 'Arrow keys do not navigate search results' },
  { key: 'DMSMVR-5071', rule: null, sc: '2.1.1', what: 'Mouse click on result closes overlay (Safari)' },
  { key: 'DMSMVR-5110', rule: null, sc: '2.1.1', what: 'Arrow keys do not navigate main/sub nav' },
  { key: 'DMSMVR-5192', rule: null, sc: '2.4.3', what: 'Arrow Down escapes the nav into page content' },
  { key: 'DMSMVR-4584', rule: null, sc: '2.4.3', what: 'Native browser dialog: focus not managed' },
];

const SUBSTRATE = { kind: 'page', url: 'http://localhost:10001/' };

/** The behaviour scenarios the IR can express today (BehaviorScenarioSchema). */
const SCENARIOS = [
  'tab-order-matches-dom', 'focus-visible-at-every-stop', 'focus-returns-to-invoker',
  'escape-closes', 'focus-trapped-in-dialog', 'expanded-state-flips',
  'single-tabbable-in-composite', 'no-keyboard-trap',
];

/**
 * What each ticket's fix would actually need asserted, named in the IR's own
 * vocabulary where one exists. `null` entries are the vocabulary gap: a real
 * fix whose correctness no existing scenario can state.
 */
const NEEDED = {
  'DMSMVR-4569': ['(ax-node name)'],
  'DMSMVR-4913': ['(ax-node name)'],
  'DMSMVR-4209': [null /* accessible name is not the test hook */],
  'DMSMVR-4196': [null /* activating skip link moves focus to main */],
  'DMSMVR-4195': [null /* focus moves INTO overlay on open */],
  'DMSMVR-5055': [null /* arrow keys traverse the composite */, 'single-tabbable-in-composite'],
  'DMSMVR-5071': [null /* pointer activation does not destroy focus target */],
  'DMSMVR-5110': [null /* arrow keys traverse the composite */],
  'DMSMVR-5192': [null /* arrow key does not escape the composite at its boundary */],
  'DMSMVR-4584': ['focus-trapped-in-dialog', 'escape-closes', 'focus-returns-to-invoker'],
};

function loadTicket(key) {
  const d = JSON.parse(readFileSync(join(HERE, 'tickets', `${key}.json`), 'utf8'));
  return {
    key,
    url: `https://jira.granicus.com/browse/${key}`,
    title: d.fields.summary,
    body: d.fields.description ?? '',
  };
}

/** Files the human touched, and what class of change each represents. */
function readDiff(key) {
  const raw = readFileSync(join(HERE, 'cases', `${key}.diff`), 'utf8');
  const files = [...raw.matchAll(/^diff --git a\/(\S+)/gm)].map((m) => m[1]);
  const added = raw.split('\n').filter((l) => l.startsWith('+') && !l.startsWith('+++'));
  const removed = raw.split('\n').filter((l) => l.startsWith('-') && !l.startsWith('---'));
  return { files, added, removed, raw };
}

/**
 * What the spec would have to assert for the human's change to be *verified*.
 * Derived from the diff, not from the ticket — the human diff is ground truth.
 */
function changeClasses({ added, removed }) {
  const body = [...added, ...removed].join('\n');
  const classes = new Set();
  if (/\btooltip\s*:|aria-label=|aria-labelledby=|\blabel\s*:/.test(body)) classes.add('accessible-name');
  if (/\brole=|role\s*:|<time|<nav|<main|semantic/.test(body)) classes.add('role/semantics');
  if (/aria-describedby|title=/.test(body)) classes.add('description');
  if (/aria-expanded|aria-controls|aria-selected|aria-current|aria-activedescendant/.test(body)) classes.add('state');
  if (/onKeyDown|ArrowDown|ArrowUp|keydown|Escape|\bkey ===/.test(body)) classes.add('keyboard');
  if (/\.focus\(\)|tabIndex|focusable|activeElement|FOCUSABLE/.test(body)) classes.add('focus-management');
  if (/data-testid|getByTestId|locator\(/.test(body)) classes.add('test-selectors');
  if (/aria-live|role="status"|role="alert"/.test(body)) classes.add('announcement');
  return [...classes];
}

console.log('='.repeat(104));
console.log('PHASE 1 — SPEC COMPLETENESS AGAINST REAL TICKETS');
console.log('='.repeat(104));

let compiled = 0;
let noTemplate = 0;
const gapTally = new Map();

for (const c of CASES) {
  const diff = readDiff(c.key);
  const classes = changeClasses(diff);
  for (const cl of classes) gapTally.set(cl, (gapTally.get(cl) ?? 0) + 1);

  console.log(`\n${c.key}  SC ${c.sc}  —  ${c.what}`);
  console.log(`  human changed : ${diff.files.length} files, +${diff.added.length}/-${diff.removed.length}`);
  console.log(`  change classes: ${classes.join(', ') || '(none detected)'}`);

  if (!c.rule || !hasTemplate(c.rule)) {
    noTemplate++;
    console.log(`  SPEC          : REFUSED — no Gate 0 template for SC ${c.sc}`);
    console.log(`  gap           : 100% — nothing is asserted, so nothing is verified`);
    continue;
  }

  const res = compileFromRule({
    actRuleId: c.rule,
    ticket: loadTicket(c.key),
    substrate: SUBSTRATE,
  });

  if (!res.ok) {
    noTemplate++;
    console.log(`  SPEC          : REFUSED — ${res.reason}`);
    continue;
  }

  compiled++;
  const t = getTemplate(c.rule);
  console.log(`  SPEC          : ${res.spec.assertions.length} assertion(s) from ${c.rule} (${t.ruleName})`);
  for (const a of res.spec.assertions) {
    console.log(`      - ${a.kind}  selector="${a.selector ?? '(n/a)'}"  ${JSON.stringify(a.expect ?? a.scenario ?? {})}`);
  }
  console.log(`  scope         : allowedWritePaths=${JSON.stringify(res.spec.scope.allowedWritePaths)} maxFiles=${res.spec.scope.maxFilesChanged}`);
  const outOfScope = diff.files.filter((f) => !f.startsWith('src/'));
  console.log(`  files the human touched that this scope FORBIDS writing: ${outOfScope.length}/${diff.files.length}`);
}

console.log(`\n${'='.repeat(104)}`);
console.log(`compiled to a spec : ${compiled}/${CASES.length}`);
console.log(`refused            : ${noTemplate}/${CASES.length}`);
console.log(`\nhuman-change classes across the eval set (how often each appears):`);
for (const [k, v] of [...gapTally].sort((a, b) => b[1] - a[1])) {
  console.log(`  ${String(v).padStart(2)}/${CASES.length}  ${k}`);
}

// ---- the vocabulary gap ----------------------------------------------------
// A template can only be written if the IR can *state* the property. Where the
// needed scenario does not exist, Phase 2 is a schema change, not a template.
console.log(`\n${'='.repeat(104)}`);
console.log('BEHAVIOUR VOCABULARY — can the IR even state what these fixes did?\n');
const used = new Set();
let expressible = 0, inexpressible = 0;
for (const [key, needs] of Object.entries(NEEDED)) {
  for (const n of needs) {
    if (n === null) inexpressible++;
    else { expressible++; if (SCENARIOS.includes(n)) used.add(n); }
  }
}
console.log(`  properties real fixes establish : ${expressible + inexpressible}`);
console.log(`  statable in today's IR          : ${expressible}`);
console.log(`  NOT statable (schema gap)       : ${inexpressible}`);
console.log(`\n  scenarios in the enum          : ${SCENARIOS.length}`);
console.log(`  exercised by a real ticket     : ${used.size}  (${[...used].join(', ')})`);
console.log(`  never needed by any real ticket: ${SCENARIOS.filter((s) => !used.has(s)).length}  (${SCENARIOS.filter((s) => !used.has(s)).join(', ')})`);
