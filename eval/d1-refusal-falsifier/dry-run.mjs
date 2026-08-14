/**
 * D1 refusal-kind falsifier — measurement only.
 *
 * Dry-runs the real fix path for the ten phase-5 tickets and records the exact
 * emitted RefusalKind (or the absence of one). Does not edit production src/.
 *
 * Two layers are measured deliberately:
 *   1. createCodemodFixer() — the typed RefusalKind source of truth
 *   2. createStagedCodemodFixer() — what phase5/runTicket actually sees
 *      (kind folded into a reason string, or prose with no kind at all)
 *
 * Run: node eval/d1-refusal-falsifier/dry-run.mjs
 */
import { copyFileSync, mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { compileFromKey } from '@wcag-bot/gate0';
import { createCodemodFixer } from '@wcag-bot/codemod';
import { createStagedCodemodFixer, COVERAGE, NOT_COVERED } from '../phase5/fixer.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const BASELINE = join(HERE, '../phase2/fixtures/tickets.html');
const NUTSHELL = join(HERE, '../phase2/fixtures/NutshellContent.ts');
const WORK = join(HERE, '.work');
const OUT = join(HERE, 'dry-run-results.json');

rmSync(WORK, { recursive: true, force: true });
mkdirSync(WORK, { recursive: true });

const SOURCE_REL = 'containers/react/src/fixtures/tickets.html';
const TESTUI_REL = 'containers/test-ui/src/pages/NutshellContent.ts';
const SCOPE = { allowedWritePaths: ['containers/**'], maxFilesChanged: 15, maxLinesChanged: 400 };
const BASELINE_URL = pathToFileURL(BASELINE).href;

/**
 * Same ten tickets as eval/phase5/run.mjs — classified key, optional fixHint.
 * fixHint is eval-local; no shipped package maps key → transform → params.
 */
const TICKETS = [
  {
    key: 'DMSMVR-4569',
    compileKey: 'act:97a4e1',
    targetSelector: '#t4569 button.add',
    fixHint: { codemod: 'name-card-icon-buttons', params: { section: 't4569' } },
  },
  {
    key: 'DMSMVR-4913',
    compileKey: 'act:97a4e1',
    targetSelector: '#t4913 button.action',
    fixHint: { codemod: 'name-toolbar-actions', params: { section: 't4913' } },
  },
  {
    key: 'DMSMVR-4209',
    compileKey: 'pattern:generic-wrapper-has-no-aria-label',
    // count is a page property; phase5 resolves it at step 2. For this dry-run
    // (fix path only) pin the measured fixture value from phase2.
    selectors: { selector: '#t4209 .nutshell > div', count: 2 },
    targetSelector: '#t4209 .nutshell > div',
    fixHint: { codemod: 'strip-generic-aria-label', params: { section: 't4209' } },
  },
  {
    key: 'DMSMVR-4196',
    compileKey: 'pattern:bypass-block-skip-link',
    selectors: { link: '#t4196 a.skip', bypasses: '#t4196-nav' },
    targetSelector: '#t4196',
    fixHint: { codemod: 'insert-skip-link', params: { nav: 't4196-nav', main: 't4196-main' } },
  },
  {
    key: 'DMSMVR-4195',
    compileKey: 'pattern:focus-moves-into-region-on-open',
    selectors: { trigger: '#t4195-go', region: '#t4195-overlay' },
    targetSelector: '#t4195',
    fixHint: { codemod: 'focus-region-on-open', params: { trigger: 't4195-go', region: 't4195-overlay' } },
  },
  {
    key: 'DMSMVR-5055',
    compileKey: 'pattern:composite-arrow-traversal',
    selectors: { composite: '#t5055-results' },
    targetSelector: '#t5055-results',
    fixHint: { codemod: 'apply-roving-tabindex', params: { composite: 't5055-results' } },
  },
  {
    key: 'DMSMVR-5110',
    compileKey: 'pattern:composite-arrow-traversal',
    selectors: { composite: '#t5110-nav' },
    targetSelector: '#t5110-nav',
    fixHint: { codemod: 'apply-roving-tabindex', params: { composite: 't5110-nav' } },
  },
  {
    key: 'DMSMVR-5192',
    compileKey: 'pattern:composite-arrow-boundary',
    selectors: { composite: '#t5192-nav' },
    targetSelector: '#t5192-nav',
    fixHint: { codemod: 'apply-roving-tabindex', params: { composite: 't5192-nav' } },
  },
  {
    key: 'DMSMVR-5071',
    compileKey: 'pattern:pointer-activation-reaches-target',
    selectors: { item: '#t5071-result' },
    targetSelector: '#t5071-result',
    // No fixHint in phase5 — NOT_COVERED at the adapter.
  },
  {
    key: 'DMSMVR-4584',
    compileKey: 'pattern:dialog-focus-management',
    selectors: { within: '#t4584-dialog', dialog: '#t4584-dialog' },
    targetSelector: '#t4584',
    setup: [{ do: 'click', selector: '#t4584-open' }],
    // No fixHint in phase5 — NOT_COVERED at the adapter.
  },
];

/** Ground truth from recorded phase2 / phase5 / phase5-fallback runs. */
const GROUND_TRUTH = {
  'DMSMVR-4569': { phase2: 'SOLVED', phase5: 'PR-READY', fallback: 'PR-READY', author: 'codemod' },
  'DMSMVR-4913': { phase2: 'SOLVED', phase5: 'PR-READY', fallback: 'PR-READY', author: 'codemod' },
  'DMSMVR-4209': { phase2: 'SOLVED', phase5: 'PR-READY', fallback: 'PR-READY', author: 'codemod' },
  'DMSMVR-4196': { phase2: 'SOLVED', phase5: 'PR-READY', fallback: 'PR-READY', author: 'codemod' },
  'DMSMVR-4195': { phase2: 'SOLVED', phase5: 'PR-READY', fallback: 'PR-READY', author: 'codemod' },
  'DMSMVR-5055': { phase2: 'SOLVED', phase5: 'PR-READY', fallback: 'PR-READY', author: 'codemod' },
  'DMSMVR-5110': { phase2: 'SOLVED', phase5: 'PR-READY', fallback: 'PR-READY', author: 'codemod' },
  'DMSMVR-5192': { phase2: 'refused', phase5: 'FIX-REFUSED', fallback: 'PR-READY', author: 'model' },
  'DMSMVR-5071': { phase2: 'refused', phase5: 'FIX-REFUSED', fallback: 'PR-READY', author: 'model' },
  'DMSMVR-4584': { phase2: 'refused', phase5: 'FIX-REFUSED', fallback: 'PR-READY', author: 'model' },
};

/**
 * Proposed mapping from CURSOR-TASK.md, applied mechanically.
 * Returns the predicted difficulty level from a dry-run observation.
 */
function predictLevel(obs) {
  if (obs.typedKind === null && obs.patchProduced === false && !obs.transformExists) {
    // no wired transform / not loop-eligible
    return 'UNDECIDABLE';
  }
  if (obs.patchProduced === true) return 'D0-DETERMINISTIC';
  if (obs.typedKind === 'existing-behaviour') return 'D2-HARD';
  if (obs.typedKind === 'signal-missing') return 'D3-HUMAN';
  if (obs.typedKind === 'target-not-found') return 'UNKNOWN';
  if (obs.typedKind === null) return 'UNKNOWN';
  return 'UNKNOWN';
}

function stageRepo(key) {
  const root = join(WORK, `repo-${key}`);
  rmSync(root, { recursive: true, force: true });
  mkdirSync(join(root, dirname(SOURCE_REL)), { recursive: true });
  mkdirSync(join(root, dirname(TESTUI_REL)), { recursive: true });
  copyFileSync(BASELINE, join(root, SOURCE_REL));
  copyFileSync(NUTSHELL, join(root, TESTUI_REL));
  return root;
}

function compileSpec(t) {
  const r = compileFromKey({
    key: t.compileKey,
    ...(t.selectors ? { params: t.selectors } : {}),
    ticket: {
      key: t.key,
      url: `https://jira.granicus.com/browse/${t.key}`,
      title: t.key,
      body: '',
    },
    substrate: {
      kind: 'component',
      harnessUrl: BASELINE_URL,
      component: t.key,
      fixture: 'default',
      ...(t.setup ? { setup: t.setup } : {}),
    },
    targetSelector: t.targetSelector,
    scope: SCOPE,
  });
  if (!r.ok) throw new Error(`Gate 0 refused ${t.key}: ${r.reason}`);
  return r.spec;
}

const fixer = createCodemodFixer({ discoverTestFiles: false });
const staged = createStagedCodemodFixer({
  workDir: join(WORK, 'staged'),
  sourceRel: SOURCE_REL,
  files: [
    { from: BASELINE, to: SOURCE_REL },
    { from: NUTSHELL, to: TESTUI_REL },
  ],
});

const rows = [];
for (const t of TICKETS) {
  const spec = compileSpec(t);
  const inCoverage = Object.prototype.hasOwnProperty.call(COVERAGE, t.compileKey);
  const notCoveredProse = NOT_COVERED[t.compileKey] ?? null;
  const transformName = t.fixHint?.codemod ?? null;
  const transformExists = transformName !== null;

  /** @type {object} */
  let typed = {
    ran: false,
    patchProduced: false,
    refusalKind: null,
    reason: null,
    evidence: null,
  };

  if (transformExists) {
    const repoRoot = stageRepo(t.key);
    const outcome = await fixer.fix({
      spec,
      codemod: transformName,
      params: t.fixHint.params ?? {},
      repoRoot,
      files: [SOURCE_REL],
      testFiles: [TESTUI_REL],
    });
    typed = {
      ran: true,
      patchProduced: outcome.ok === true,
      refusalKind: outcome.ok ? null : outcome.kind,
      reason: outcome.ok ? null : outcome.reason,
      evidence: outcome.ok ? null : [...(outcome.evidence ?? [])],
      filesChanged: outcome.ok ? outcome.patch.files.map((f) => f.path) : null,
      changes: outcome.ok ? [...outcome.patch.changes] : null,
    };
  }

  // Phase-5 adapter path: what runTicket step 7 actually receives.
  const adapterOutcome = await staged.fix({
    ticket: { key: t.key, url: `https://jira.granicus.com/browse/${t.key}`, title: t.key, body: '' },
    spec,
    compileKey: t.compileKey,
    ...(t.fixHint ? { hint: t.fixHint } : {}),
  });

  const adapterKindMatch =
    typeof adapterOutcome.reason === 'string'
      ? adapterOutcome.reason.match(/^([a-z0-9-]+): /)
      : null;
  const adapterBracketMatch =
    typeof adapterOutcome.reason === 'string'
      ? adapterOutcome.reason.match(/^\[([a-z0-9-]+)\] /)
      : null;

  const obs = {
    key: t.key,
    compileKey: t.compileKey,
    transformExists,
    transformName,
    inCoverageTable: inCoverage,
    notCoveredProse,
    typedRefusalKind: typed.refusalKind,
    patchProduced: typed.patchProduced || (adapterOutcome.ok === true),
    typedPath: typed,
    adapterPath: {
      ok: adapterOutcome.ok,
      reason: adapterOutcome.ok ? null : adapterOutcome.reason,
      // Adapter does not carry a typed kind field. Parse only when the reason
      // was built as `${kind}: …` by phase5/fixer.mjs from a real transform refusal.
      parsedKindFromReason: adapterOutcome.ok
        ? null
        : (adapterBracketMatch?.[1] ?? adapterKindMatch?.[1] ?? null),
      // Flag when the "kind" prefix is actually the start of prose (e.g. "the fix is…").
      parsedKindIsRefusalKindEnum: (() => {
        const k = adapterOutcome.ok
          ? null
          : (adapterBracketMatch?.[1] ?? adapterKindMatch?.[1] ?? null);
        const ENUM = new Set([
          'unknown-codemod',
          'missing-param',
          'target-not-found',
          'ambiguous-target',
          'existing-behaviour',
          'attribute-conflict',
          'signal-missing',
          'no-change',
          'spec-tampered',
          'io-error',
        ]);
        return k !== null && ENUM.has(k);
      })(),
    },
  };

  // For prediction, prefer the typed kind from createCodemodFixer when it ran;
  // otherwise null (no transform wired).
  const predictObs = {
    transformExists,
    patchProduced: obs.patchProduced,
    typedKind: typed.ran ? typed.refusalKind : null,
  };
  const predicted = predictLevel(predictObs);
  const gt = GROUND_TRUTH[t.key];

  rows.push({
    ...obs,
    predictedLevel: predicted,
    groundTruth: gt,
    mappingFit:
      predicted === 'D0-DETERMINISTIC' && gt.author === 'codemod'
        ? 'fit'
        : predicted === 'D2-HARD' && gt.author === 'model' && typed.refusalKind === 'existing-behaviour'
          ? 'fit'
          : predicted === 'UNDECIDABLE' && gt.author === 'model'
            ? 'MISFIT: model-solved but mapped UNDECIDABLE'
            : predicted === 'UNKNOWN' && gt.author === 'model'
              ? 'MISFIT: model-solved but mapped UNKNOWN'
              : predicted === 'D0-DETERMINISTIC' && gt.phase5 === 'FIX-REFUSED'
                ? 'MISFIT'
                : 'see-table',
  });
}

const summary = {
  measuredAt: new Date().toISOString(),
  refusalKindEnum: [
    'unknown-codemod',
    'missing-param',
    'target-not-found',
    'ambiguous-target',
    'existing-behaviour',
    'attribute-conflict',
    'signal-missing',
    'no-change',
    'spec-tampered',
    'io-error',
  ],
  seamNote:
    'No shipped key→transform→params map. Dry-run used eval/phase5 fixHints. ' +
    'Runner FixOutcome has no kind field; phase5 adapter folds kind into reason or emits prose only.',
  coverageKeys: Object.keys(COVERAGE),
  notCoveredKeys: Object.keys(NOT_COVERED),
  tickets: rows,
};

writeFileSync(OUT, JSON.stringify(summary, null, 2) + '\n');

// Human-readable table to stdout.
console.log('ticket\tcompileKey\ttransform\tpatch?\ttyped RefusalKind\tadapter parsed kind\tpredicted\tgt author\tfit');
for (const r of rows) {
  console.log(
    [
      r.key,
      r.compileKey,
      r.transformName ?? '(none)',
      r.patchProduced ? 'yes' : 'no',
      r.typedRefusalKind ?? '(none)',
      r.adapterPath.parsedKindIsRefusalKindEnum
        ? r.adapterPath.parsedKindFromReason
        : `(none; prose)`,
      r.predictedLevel,
      r.groundTruth.author,
      r.mappingFit,
    ].join('\t'),
  );
}
console.log(`\nwrote ${OUT}`);
