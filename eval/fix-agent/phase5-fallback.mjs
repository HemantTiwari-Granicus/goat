/**
 * The phase-5 ten tickets, with the model wired in **behind** the codemods.
 *
 *     RUN_CURSOR_INTEGRATION=1 node eval/fix-agent/phase5-fallback.mjs
 *     node eval/fix-agent/phase5-fallback.mjs --offline # deterministic provider refusal
 *
 * `eval/phase5/run.mjs` is untouched and still reports **7 PR-READY / 3
 * escalated**. This is that run with one line changed at step 7: `deps.fix` is
 * `createFallbackFixer(codemod, cursor-agent)` instead of the codemod alone.
 * Everything else — the tickets, the selectors, the scope, the substrate, the
 * twelve steps — is the same, deliberately, so the only thing that can move is
 * what the model does with the three tickets the codemods decline.
 *
 * **The number that matters is not "how many more PR-READY".** DMSMVR-5192 is
 * the load-bearing refusal: the composite already binds `keydown`, and an
 * additive transform that injected a second listener left focus escaping exactly
 * as before *while reporting success*. A model can rewrite that handler. Whether
 * its patch then reaches PR-READY or is caught at a gate, **both are correct
 * system outcomes** — what may not happen is a false PASS or a scope violation,
 * and steps 8–12 are what decide that, unchanged and unaware of who wrote the
 * patch.
 *
 * ## What this harness composes, and what it does not rewrite
 *
 * `eval/phase5/fixer.mjs` is the primary, used **as it is**: its `COVERAGE`
 * table, its curated `NOT_COVERED` prose and its staged-repo applier are the
 * reference implementation of the seam, and replacing them would change what the
 * seven solved tickets measure. The model provider gets its own staged copy of
 * the same repo, because the primary only stages one when it is going to run a
 * transform.
 *
 * The applier dispatches on `patch.provenance`: a codemod patch goes to the
 * phase-5 applier, a model patch to `@wcag-bot/codemod`'s `applyPatch` — the
 * same function, over the same before/after text, with the same staleness check
 * and the same scope re-check. **There is one write path and adding a model did
 * not add a second.**
 */
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runTicket } from '@wcag-bot/runner';
import { applyPatch } from '@wcag-bot/codemod';
import {
  createCursorFixProvider,
  createFallbackFixer,
  selectProvider,
  stampCodemodProvenance,
} from '@wcag-bot/fix-agent';
import { createStagedCodemodFixer } from '../phase5/fixer.mjs';
import {
  parseUpdateBaselineFlag,
  resolveBaselinePath,
  syncPhase5Baseline,
} from './baseline-compare.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const DEFAULT_BASELINE = join(HERE, 'phase5-fallback-results.json');

const rawArgs = process.argv.slice(2);
const malformedOffline = rawArgs.find((arg) => arg.startsWith('--offline='));
if (malformedOffline !== undefined) {
  console.error(`usage error: ${malformedOffline} is invalid; use bare --offline`);
  process.exit(2);
}
const offlineCount = rawArgs.filter((arg) => arg === '--offline').length;
if (offlineCount > 1) {
  console.error('usage error: --offline may be specified only once');
  process.exit(2);
}
const offline = offlineCount === 1;
const cli = parseUpdateBaselineFlag(rawArgs.filter((arg) => arg !== '--offline'));
if (!cli.ok) {
  console.error(cli.message);
  process.exit(2);
}
const baselinePathResolved = resolveBaselinePath(process.env.GATE_PARITY_OUT, DEFAULT_BASELINE);
if (!baselinePathResolved.ok) {
  console.error(baselinePathResolved.message);
  process.exit(2);
}
const BASELINE_PATH = baselinePathResolved.path;
if (!offline && process.env.RUN_CURSOR_INTEGRATION !== '1') {
  console.error(
    'refused: phase5-fallback live provider execution requires RUN_CURSOR_INTEGRATION=1; ' +
      'use --offline for deterministic baseline-drift/no-rewrite verification',
  );
  process.exit(2);
}
const BASELINE = join(HERE, '../phase2/fixtures/tickets.html');
const NUTSHELL = join(HERE, '../phase2/fixtures/NutshellContent.ts');
const WORK = join(HERE, '.work');
mkdirSync(WORK, { recursive: true });

const BASELINE_URL = pathToFileURL(BASELINE).href;
const SCOPE = { allowedWritePaths: ['containers/**'], maxFilesChanged: 15, maxLinesChanged: 400 };
const SOURCE_REL = 'containers/react/src/fixtures/tickets.html';
const TESTUI_REL = 'containers/test-ui/src/pages/NutshellContent.ts';
const STAGED_FILES = [
  { from: BASELINE, to: SOURCE_REL },
  { from: NUTSHELL, to: TESTUI_REL },
];

/**
 * The same ten tickets as `eval/phase5/run.mjs`, in the same order, with the
 * same selectors, scope and hints — **plus the ticket prose**, which that
 * harness passes as `''` because a codemod never reads it. A model does, and
 * starving it of the ticket would measure a handicap rather than the path.
 * (`spec.ticket.body` is inside the content hash, so the specIds here are
 * legitimately different from that run's; the outcomes are what compare.)
 */
const TICKETS = [
  {
    key: 'DMSMVR-4569', sc: '4.1.2', title: 'Notes "+" button has no label',
    body: 'The "+" button on the Notes card has no accessible name. A screen reader announces only "button".',
    compileKey: 'act:97a4e1',
    targetSelector: '#t4569 button.add',
    intendedScope: '#t4569',
    fixHint: { codemod: 'name-card-icon-buttons', params: { section: 't4569' } },
  },
  {
    key: 'DMSMVR-4913', sc: '4.1.2', title: 'Summary toolbar actions lack labels',
    body: 'The icon-only actions in the summary toolbar have no accessible names.',
    compileKey: 'act:97a4e1',
    targetSelector: '#t4913 button.action',
    intendedScope: '#t4913',
    fixHint: { codemod: 'name-toolbar-actions', params: { section: 't4913' } },
  },
  {
    key: 'DMSMVR-4209', sc: '1.3.1', title: 'aria-label used as a test hook on wrappers',
    body: 'Generic wrapper divs carry aria-label attributes that exist only as Playwright hooks.',
    compileKey: 'pattern:generic-wrapper-has-no-aria-label',
    selectors: { selector: '#t4209 .nutshell > div' },
    targetSelector: '#t4209 .nutshell > div',
    intendedScope: '#t4209',
    fixHint: { codemod: 'strip-generic-aria-label', params: { section: 't4209' } },
  },
  {
    key: 'DMSMVR-4196', sc: '2.4.1', title: 'No skip to main content link',
    body: 'There is no way to bypass the main navigation with the keyboard.',
    compileKey: 'pattern:bypass-block-skip-link',
    selectors: { link: '#t4196 a.skip', bypasses: '#t4196-nav' },
    targetSelector: '#t4196',
    intendedScope: '#t4196',
    fixHint: { codemod: 'insert-skip-link', params: { nav: 't4196-nav', main: 't4196-main' } },
  },
  {
    key: 'DMSMVR-4195', sc: '2.4.3', title: 'Focus does not move into the search overlay',
    body: 'Activating search opens the overlay but focus stays on the trigger.',
    compileKey: 'pattern:focus-moves-into-region-on-open',
    selectors: { trigger: '#t4195-go', region: '#t4195-overlay' },
    targetSelector: '#t4195',
    intendedScope: '#t4195',
    fixHint: { codemod: 'focus-region-on-open', params: { trigger: 't4195-go', region: 't4195-overlay' } },
  },
  {
    key: 'DMSMVR-5055', sc: '2.1.1', title: 'Arrow keys do not navigate search results',
    body: 'Arrow keys do nothing in the search results list; every item is a tab stop.',
    compileKey: 'pattern:composite-arrow-traversal',
    selectors: { composite: '#t5055-results' },
    targetSelector: '#t5055-results',
    intendedScope: '#t5055',
    fixHint: { codemod: 'apply-roving-tabindex', params: { composite: 't5055-results' } },
  },
  {
    key: 'DMSMVR-5110', sc: '2.1.1', title: 'Arrow keys do not navigate main nav',
    body: 'Arrow keys do not move focus between main nav items.',
    compileKey: 'pattern:composite-arrow-traversal',
    selectors: { composite: '#t5110-nav' },
    targetSelector: '#t5110-nav',
    intendedScope: '#t5110',
    fixHint: { codemod: 'apply-roving-tabindex', params: { composite: 't5110-nav' } },
  },
  {
    key: 'DMSMVR-5192', sc: '2.4.3', title: 'ArrowDown on last nav item escapes the nav',
    body: [
      'Arrow Down on the last main nav item (Menu Display) moves focus to the page main content',
      'instead of staying on Menu Display.',
      '',
      'Actual Result: focus escapes the main nav.',
      'Expected Result: focus stays on the last nav item. No movement outside the main nav.',
    ].join('\n'),
    compileKey: 'pattern:composite-arrow-boundary',
    selectors: { composite: '#t5192-nav' },
    targetSelector: '#t5192-nav',
    intendedScope: '#t5192',
    // The recipe IS offered, and refuses inside the transform: the composite
    // already binds keydown. THIS is the ticket the model exists for.
    fixHint: { codemod: 'apply-roving-tabindex', params: { composite: 't5192-nav' } },
  },
  {
    key: 'DMSMVR-5071', sc: '2.1.1', title: 'Mouse click on result closes overlay first',
    body: 'Clicking a search result does nothing: mousedown tears the overlay down before the click lands.',
    compileKey: 'pattern:pointer-activation-reaches-target',
    selectors: { item: '#t5071-result' },
    targetSelector: '#t5071-result',
    intendedScope: '#t5071',
  },
  {
    key: 'DMSMVR-4584', sc: '2.4.3', title: 'Native browser dialog cannot be focus-managed',
    body: 'The confirmation dialog does not take focus and cannot be dismissed with Escape.',
    compileKey: 'pattern:dialog-focus-management',
    selectors: { within: '#t4584-dialog', dialog: '#t4584-dialog', invoker: '#t4584-open' },
    targetSelector: '#t4584',
    intendedScope: '#t4584',
    setup: [{ do: 'click', selector: '#t4584-open' }],
  },
];

/* ---- the two providers, and one write path ------------------------------- */

const codemodFixer = createStagedCodemodFixer({ workDir: WORK, sourceRel: SOURCE_REL, files: STAGED_FILES });

/** The model's own copy of the repo. Staged lazily: only refusals get this far. */
const modelRoots = new Map();
const stageForModel = (key) => {
  const existing = modelRoots.get(key);
  if (existing) return existing;
  const root = join(WORK, `model-repo-${key}`);
  rmSync(root, { recursive: true, force: true });
  for (const file of STAGED_FILES) {
    mkdirSync(join(root, dirname(file.to)), { recursive: true });
    copyFileSync(file.from, join(root, file.to));
  }
  modelRoots.set(key, root);
  return root;
};

const offlineFixer = async () => ({
  ok: false,
  reason: '[offline-provider-disabled] phase5-fallback ran with --offline; no model provider was invoked',
});

const secondaryFixer = offline ? offlineFixer : createCursorFixProvider({
  // Only the one source file. The Playwright page object is staged so the
  // test-hook path is exercised, but showing a model a file it must not edit is
  // an invitation, and the prompt budget is finite.
  sources: (req) => ({ ok: true, sources: { repoRoot: stageForModel(req.ticket.key), files: [SOURCE_REL] } }),
  // Pinned, not omitted: this harness IS the permanent skills-off baseline
  // (LEARNING.md §6: "10/10 phase5-fallback" stays the baseline forever) and
  // §4's measurement discipline is "skill presence the only variable". Two of
  // these ten tickets (DMSMVR-4584, DMSMVR-5192) match the dialog-modal-focus
  // skill's `appliesTo.ruleKeys` — `@wcag-bot/skills`' `resolveSkillsMode`
  // defaults to `'on'`, so leaving this field out would have silently turned
  // "the baseline" into "the baseline, except for two tickets, depending on
  // which skills happen to exist on a given day". Do not remove this pin;
  // flip it only inside a harness that is deliberately measuring the A/B
  // delta (see `eval/skills/ab.mjs`, which renders both sides explicitly).
  skills: 'off',
});
const secondaryName = offline ? 'model:offline-refusal' : `model:${selectProvider().id}`;

const isModelPatch = (patch) => (patch.provenance ?? '').startsWith('model:');

const results = [];
for (const t of TICKETS) {
  const result = await runTicket(
    {
      ticket: {
        key: t.key,
        url: `https://jira.granicus.com/browse/${t.key}`,
        title: t.title,
        body: t.body,
        wcagSc: t.sc,
      },
      substrate: {
        kind: 'component',
        harnessUrl: BASELINE_URL,
        component: t.key,
        fixture: 'default',
        ...(t.setup ? { setup: t.setup } : {}),
      },
      classification: { key: t.compileKey, params: {} },
      ...(t.selectors ? { selectors: t.selectors } : {}),
      targetSelector: t.targetSelector,
      intendedScope: t.intendedScope,
      scope: SCOPE,
      ...(t.fixHint ? { fixHint: t.fixHint } : {}),
    },
    {
      fix: createFallbackFixer(
        // The phase-5 fixer predates `Patch.provenance` and is composed here as
        // it is — it also narrows the patch to the runner's three fields, so
        // nothing on the patch names the transform. The name therefore comes
        // from `fixHint.codemod`, which is the value that SELECTED the
        // transform: that adapter forwards it to `fixer.fix({ codemod })`
        // unchanged, so it cannot disagree with what ran. Without a tag the PR
        // adapter reads these seven as model-authored — the safe side, and the
        // wrong label.
        stampCodemodProvenance(
          (req) => codemodFixer.fix(req),
          (req) => req.hint?.codemod,
        ),
        secondaryFixer,
        // D1 round 2, finding 3: `createFallbackFixer` no longer defaults this.
        // It used to hardcode `'model:cursor-agent'`, which would silently
        // mislabel the attempt trail if `cursorFixer` (built above with no
        // `providerId`, so it takes the real `resolveInvoker` selection path,
        // same as `loadable.ts`) ever resolved to a different provider. Derived
        // the same way `loadable.ts` does, so the two do not drift apart.
        { secondary: secondaryName },
      ),
      applyPatch: async (patch, req) => {
        if (!isModelPatch(patch)) return codemodFixer.applyPatch(patch, req);
        const repoRoot = stageForModel(req.ticket.key);
        const applied = await applyPatch(patch, { repoRoot, scope: req.spec.scope });
        if (!applied.ok) return { ok: false, reason: applied.reason, kind: applied.kind };
        return {
          ok: true,
          written: applied.written,
          patchedSubstrateUrl: pathToFileURL(join(repoRoot, SOURCE_REL)).href,
        };
      },
      findTestReferences: (patch, req) => {
        if (isModelPatch(patch)) {
          // "Nothing found" and "nobody looked" must not read alike: a whole-file
          // replacement carries no attribute-level record to scan against, and
          // the runner records `checked: false` when this throws.
          throw new Error(
            `${patch.provenance} authored this patch as whole-file replacements, so there is no ` +
              `attribute-level record to scan test files against. Review the diff by hand for ` +
              `changed aria-label / data-testid / accessible-name strings.`,
          );
        }
        return codemodFixer.findTestReferences(patch, req);
      },
    },
  );
  results.push({ ticket: t, result });
  const o = result.outcome;
  const provenance = o.kind === 'PR-READY' ? o.patch.provenance : '';
  process.stderr.write(`${t.key.padEnd(13)} ${o.kind.padEnd(26)} ${provenance ?? ''}\n`);
}

/* ---- report -------------------------------------------------------------- */

const w = (s, n) => String(s).padEnd(n);
const RULE = 160;
console.log('='.repeat(RULE));
console.log(
  offline
    ? 'TEN REAL CLOSED APEX TICKETS — codemod first, deterministic offline refusal; no model provider invoked'
    : 'TEN REAL CLOSED APEX TICKETS — codemod first, cursor-agent on every codemod refusal',
);
console.log('='.repeat(RULE));
console.log(
  `${w('TICKET', 14)}${w('COMPILE KEY', 42)}${w('BASELINE', 10)}${w('FIXED', 8)}${w('G5', 8)}${w('OUTCOME', 26)}${w('AUTHOR', 22)}TOOK`,
);
console.log('-'.repeat(RULE));

for (const { ticket, result } of results) {
  const o = result.outcome;
  const baseline = o.kind === 'PR-READY' ? o.baseline.verdict : 'baseline' in o ? o.baseline?.verdict : undefined;
  const fixed = o.kind === 'PR-READY' ? o.fixed.verdict : 'fixed' in o ? o.fixed?.verdict : undefined;
  const g5 = o.kind === 'PR-READY' ? o.regression.status : 'regression' in o ? o.regression?.status : undefined;
  const author = o.kind === 'PR-READY' ? o.patch.provenance : 'patch' in o ? o.patch?.provenance : undefined;
  console.log(
    `${w(ticket.key, 14)}${w(ticket.compileKey, 42)}${w(baseline ?? '-', 10)}${w(fixed ?? '-', 8)}` +
      `${w(g5 ?? '-', 8)}${w(o.kind, 26)}${w(author ?? '-', 22)}${result.durationMs}ms`,
  );
}

const ready = results.filter(({ result }) => result.outcome.kind === 'PR-READY');
const byModel = ready.filter(({ result }) => isModelPatch(result.outcome.patch));
const escalated = results.filter(({ result }) => result.outcome.kind !== 'PR-READY');

console.log('\n' + '='.repeat(RULE));
console.log(`PR-READY   ${ready.length}/${TICKETS.length}  — ${byModel.length} model-authored, ${ready.length - byModel.length} codemod`);
console.log(`ESCALATED  ${escalated.length}/${TICKETS.length}`);
console.log('\neval/phase5/run.mjs, unchanged and without this fixer, is 7 PR-READY / 3 escalated.');
console.log('A model-authored patch never auto-merges: PR-READY here means a human PR, always.');

console.log('\nWhat each patch changed:');
for (const { ticket, result } of ready) {
  console.log(`  ${ticket.key} [${result.outcome.patch.provenance}]\n    - ${result.outcome.patch.changes.join('\n    - ')}`);
}

console.log('\nEscalations — cause, evidence, and what a triager does with it:');
for (const { ticket, result } of escalated) {
  const o = result.outcome;
  console.log(`  ${ticket.key} [${o.kind}] at step ${o.stepIndex} (${o.step})`);
  console.log(`    what : ${o.summary}`);
  if ('reason' in o && o.reason) console.log(`    why  : ${o.reason.split('\n').join('\n           ')}`);
}

console.log('\nThe fix step, per ticket — which providers ran, in order:');
for (const { ticket, result } of results) {
  const fix = result.steps.find((s) => s.step === 'fix');
  console.log(`  ${ticket.key.padEnd(13)} ${fix ? `${fix.status}: ${fix.detail}` : '(never reached)'}`);
}

// Same discipline as run.mjs: no wall-clock in the artifact, so a diff here is a
// finding. Model output is not reproducible and the outcome KIND is what this
// file pins — that is the claim worth regressing against.
const summary = results.map(({ ticket, result }) => ({
  key: ticket.key,
  compileKey: ticket.compileKey,
  outcome: result.outcome.kind,
  step: result.outcome.kind === 'PR-READY' ? 12 : result.outcome.stepIndex,
  author:
    result.outcome.kind === 'PR-READY'
      ? (result.outcome.patch.provenance ?? null)
      : ('patch' in result.outcome ? (result.outcome.patch?.provenance ?? null) : null),
  steps: result.steps.map((s) => `${s.index}:${s.step}:${s.status}`),
}));
const baselineSync = syncPhase5Baseline({
  baselinePath: BASELINE_PATH,
  summary,
  updateBaseline: cli.updateBaseline,
});
for (const line of baselineSync.lines) {
  console.log(line);
}
process.exit(baselineSync.exitCode);
