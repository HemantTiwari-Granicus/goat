/**
 * I1 resampling harness.
 *
 *   node eval/variance/run.mjs                  # k=10, both arms
 *   node eval/variance/run.mjs --k 10 --arm classify
 *   node eval/variance/run.mjs --k 10 --arm fix
 *   node eval/variance/run.mjs --report-only
 *   node eval/variance/wilson.mjs --self-test
 *
 * Every model call goes through classifyLive / createCursorFixProvider (hardened
 * createCursorInvoker: --mode ask, timeout, process-group kill, empty scratch).
 * Per-run records land under eval/variance/runs/ as they complete so a restart
 * does not discard finished work. No prompts, retries, or parameters are tuned.
 */
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  rmSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { runTicket } from '@wcag-bot/runner';
import { applyPatch } from '@wcag-bot/codemod';
import {
  classifyLive,
  createCursorFixProvider,
  createFallbackFixer,
  resolveCursorBinary,
  stampCodemodProvenance,
} from '@wcag-bot/fix-agent';
import { createStagedCodemodFixer } from '../phase5/fixer.mjs';
import { captureProviderIdentity } from './provider.mjs';
import {
  CLASSIFY_CONDITION,
  CLASSIFY_TICKET_KEYS,
  MODEL_FIX_TICKET_KEYS,
  MODEL_FIX_TICKETS,
  classifyTicketText,
  expectedClassifyKey,
  loadLabels,
} from './tickets.mjs';
import { writeReport } from './report.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const RUNS = join(HERE, 'runs');
const PROVIDER_PATH = join(RUNS, 'provider-identity.json');
const BASELINE = join(HERE, '../phase2/fixtures/tickets.html');
const NUTSHELL = join(HERE, '../phase2/fixtures/NutshellContent.ts');
const WORK = join(HERE, '.work');
const BASELINE_URL = pathToFileURL(BASELINE).href;
const SCOPE = { allowedWritePaths: ['containers/**'], maxFilesChanged: 15, maxLinesChanged: 400 };
const SOURCE_REL = 'containers/react/src/fixtures/tickets.html';
const TESTUI_REL = 'containers/test-ui/src/pages/NutshellContent.ts';
const STAGED_FILES = [
  { from: BASELINE, to: SOURCE_REL },
  { from: NUTSHELL, to: TESTUI_REL },
];

const DEFAULT_K = 10;

function parseArgs(argv) {
  let k = DEFAULT_K;
  let arm = 'both'; // classify | fix | both
  let reportOnly = false;
  let tickets = null;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--report-only') {
      reportOnly = true;
      continue;
    }
    if (a === '--k' || a.startsWith('--k=')) {
      const v = a.startsWith('--k=') ? a.slice(4) : argv[++i];
      k = Number(v);
      if (!Number.isInteger(k) || k < 1) {
        process.stderr.write(`run.mjs: --k must be a positive integer, got ${v}\n`);
        process.exit(2);
      }
      continue;
    }
    if (a === '--arm' || a.startsWith('--arm=')) {
      const v = a.startsWith('--arm=') ? a.slice(6) : argv[++i];
      if (v !== 'classify' && v !== 'fix' && v !== 'both') {
        process.stderr.write(`run.mjs: --arm must be classify|fix|both, got ${v}\n`);
        process.exit(2);
      }
      arm = v;
      continue;
    }
    if (a === '--ticket' || a.startsWith('--ticket=')) {
      const v = a.startsWith('--ticket=') ? a.slice(9) : argv[++i];
      tickets = tickets ?? [];
      tickets.push(v);
      continue;
    }
    if (a === '--help' || a === '-h') {
      process.stdout.write(
        'Usage: node eval/variance/run.mjs [--k N] [--arm classify|fix|both] [--ticket KEY] [--report-only]\n',
      );
      process.exit(0);
    }
    process.stderr.write(`run.mjs: unknown argument ${a}\n`);
    process.exit(2);
  }
  return { k, arm, reportOnly, tickets };
}

function ensureRunsDir() {
  mkdirSync(RUNS, { recursive: true });
  mkdirSync(join(RUNS, 'classify'), { recursive: true });
  mkdirSync(join(RUNS, 'fix'), { recursive: true });
}

function runPath(arm, ticketKey, runIndex) {
  return join(RUNS, arm, ticketKey, `${String(runIndex).padStart(3, '0')}.json`);
}

function listCompleted(arm, ticketKey) {
  const dir = join(RUNS, arm, ticketKey);
  if (!existsSync(dir)) return [];
  return readdirSync(dir)
    .filter((n) => /^\d+\.json$/.test(n))
    .map((n) => Number(n.replace(/\.json$/, '')))
    .sort((a, b) => a - b);
}

function writeRun(arm, ticketKey, runIndex, record) {
  const dir = join(RUNS, arm, ticketKey);
  mkdirSync(dir, { recursive: true });
  const tmp = join(dir, `${String(runIndex).padStart(3, '0')}.partial.json`);
  const final = runPath(arm, ticketKey, runIndex);
  writeFileSync(tmp, JSON.stringify(record, null, 2));
  // Atomic-ish: write partial then rename by rewriting final and unlinking partial.
  writeFileSync(final, JSON.stringify(record, null, 2));
  try {
    rmSync(tmp);
  } catch {
    /* ignore */
  }
}

function ensureProvider() {
  if (existsSync(PROVIDER_PATH)) {
    return JSON.parse(readFileSync(PROVIDER_PATH, 'utf8'));
  }
  const identity = captureProviderIdentity();
  writeFileSync(PROVIDER_PATH, JSON.stringify(identity, null, 2));
  process.stderr.write(
    `provider: ${identity.binaryName} version=${identity.version} sha256=${(identity.sha256 ?? '').slice(0, 16)}…\n`,
  );
  return identity;
}

/* ---- classify arm -------------------------------------------------------- */

async function runClassifyOnce(ticketKey, runIndex, labels) {
  const expectedKey = expectedClassifyKey(ticketKey, labels);
  const ticketText = classifyTicketText(ticketKey);
  const t0 = Date.now();
  const result = await classifyLive({ ticketKey, ticketText });
  const wallClockMs = Date.now() - t0;

  let success = false;
  let predictedKey = null;
  let abstained = false;
  let abstainKey = null;
  let reason = null;

  if (result.status === 'accepted') {
    if (result.prediction.abstained) {
      abstained = true;
      abstainKey = result.prediction.abstainKey ?? null;
      reason = result.prediction.reason ?? null;
      success = false;
    } else {
      predictedKey = result.prediction.key;
      success = predictedKey === expectedKey;
    }
  } else if (result.status === 'escalate') {
    reason = result.reason;
    if (result.prediction?.key) predictedKey = result.prediction.key;
    if (result.prediction?.abstained) {
      abstained = true;
      abstainKey = result.prediction.abstainKey ?? null;
    }
    success = false;
  } else {
    reason =
      result.kind === 'invoke-failed'
        ? `invoke-failed:${result.result.kind}`
        : `${result.kind}:${result.reason ?? ''}`;
    success = false;
  }

  return {
    arm: 'classify',
    ticketKey,
    runIndex,
    condition: CLASSIFY_CONDITION,
    expectedKey,
    success,
    status: result.status,
    predictedKey,
    abstained,
    abstainKey,
    reason,
    attemptsUsed: result.attemptsUsed,
    wallClockMs,
    completedAt: new Date().toISOString(),
    binary: resolveCursorBinary(),
  };
}

/* ---- model-fix arm ------------------------------------------------------ */

/** Fresh baseline copy for one draw. Within a draw, reuse the same root. */
function freshStage(modelRoots, key) {
  const root = join(WORK, `model-repo-${key}`);
  rmSync(root, { recursive: true, force: true });
  for (const file of STAGED_FILES) {
    mkdirSync(join(root, dirname(file.to)), { recursive: true });
    copyFileSync(file.from, join(root, file.to));
  }
  modelRoots.set(key, root);
  return root;
}

function stagedRoot(modelRoots, key) {
  const existing = modelRoots.get(key);
  if (!existing) {
    throw new Error(`model repo for ${key} was never staged in this draw`);
  }
  return existing;
}

async function runFixOnce(ticket, runIndex, codemodFixer, modelRoots) {
  // One clean stage per draw so a prior patch cannot contaminate the next k.
  freshStage(modelRoots, ticket.key);

  const cursorFixer = createCursorFixProvider({
    // Pinned off: the recorded 2026-08-14 draws predate skills injection, and a
    // variance study holds the measured process fixed. Omitting this defaults to
    // 'on' and would silently change the process between recorded and future k.
    skills: 'off',
    sources: (req) => ({
      ok: true,
      sources: { repoRoot: stagedRoot(modelRoots, req.ticket.key), files: [SOURCE_REL] },
    }),
  });
  const isModelPatch = (patch) => (patch.provenance ?? '').startsWith('model:');

  const t0 = Date.now();
  const result = await runTicket(
    {
      ticket: {
        key: ticket.key,
        url: `https://jira.granicus.com/browse/${ticket.key}`,
        title: ticket.title,
        body: ticket.body,
        wcagSc: ticket.sc,
      },
      substrate: {
        kind: 'component',
        harnessUrl: BASELINE_URL,
        component: ticket.key,
        fixture: 'default',
        ...(ticket.setup ? { setup: ticket.setup } : {}),
      },
      classification: { key: ticket.compileKey, params: {} },
      ...(ticket.selectors ? { selectors: ticket.selectors } : {}),
      targetSelector: ticket.targetSelector,
      intendedScope: ticket.intendedScope,
      scope: SCOPE,
      ...(ticket.fixHint ? { fixHint: ticket.fixHint } : {}),
    },
    {
      fix: createFallbackFixer(
        stampCodemodProvenance(
          (req) => codemodFixer.fix(req),
          (req) => req.hint?.codemod,
        ),
        cursorFixer,
      ),
      applyPatch: async (patch, req) => {
        if (!isModelPatch(patch)) return codemodFixer.applyPatch(patch, req);
        const repoRoot = stagedRoot(modelRoots, req.ticket.key);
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
          throw new Error(
            `${patch.provenance} authored this patch as whole-file replacements, so there is no ` +
              `attribute-level record to scan test files against.`,
          );
        }
        return codemodFixer.findTestReferences(patch, req);
      },
    },
  );
  const wallClockMs = Date.now() - t0;
  const o = result.outcome;
  const success = o.kind === 'PR-READY';
  const author = success ? o.patch?.provenance ?? null : 'patch' in o ? o.patch?.provenance ?? null : null;
  const fixStep = result.steps.find((s) => s.step === 'fix');

  return {
    arm: 'fix',
    ticketKey: ticket.key,
    runIndex,
    compileKey: ticket.compileKey,
    success,
    outcomeKind: o.kind,
    author,
    stepIndex: success ? 12 : o.stepIndex,
    step: success ? 'outcome' : o.step,
    summary: success ? null : o.summary ?? null,
    reason: success ? null : 'reason' in o ? o.reason ?? null : null,
    fixDetail: fixStep ? `${fixStep.status}: ${fixStep.detail}` : null,
    attemptsUsed: null, // runner does not expose model attempt count on this path
    wallClockMs,
    durationMs: result.durationMs,
    completedAt: new Date().toISOString(),
    binary: resolveCursorBinary(),
  };
}

/* ---- driver -------------------------------------------------------------- */

async function fillArm(arm, ticketKeys, k, runOne) {
  for (const ticketKey of ticketKeys) {
    const done = listCompleted(arm, ticketKey);
    const have = done.length;
    if (have >= k) {
      process.stderr.write(`${arm} ${ticketKey}: already have k=${have} (≥${k}), skip\n`);
      continue;
    }
    for (let runIndex = 1; runIndex <= k; runIndex++) {
      if (done.includes(runIndex)) continue;
      process.stderr.write(`${arm} ${ticketKey} run ${runIndex}/${k} … `);
      try {
        const record = await runOne(ticketKey, runIndex);
        writeRun(arm, ticketKey, runIndex, record);
        process.stderr.write(
          `${record.success ? 'OK' : 'MISS'} ${record.wallClockMs}ms` +
            `${record.predictedKey ? ` key=${record.predictedKey}` : ''}` +
            `${record.outcomeKind ? ` ${record.outcomeKind}` : ''}\n`,
        );
      } catch (err) {
        const wallClockMs = 0;
        const record = {
          arm,
          ticketKey,
          runIndex,
          success: false,
          status: 'harness-error',
          reason: err instanceof Error ? err.stack ?? err.message : String(err),
          attemptsUsed: null,
          wallClockMs,
          completedAt: new Date().toISOString(),
          binary: resolveCursorBinary(),
        };
        writeRun(arm, ticketKey, runIndex, record);
        process.stderr.write(`ERROR ${err instanceof Error ? err.message : String(err)}\n`);
      }
    }
  }
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  ensureRunsDir();

  if (args.reportOnly) {
    writeReport(RUNS, HERE);
    return;
  }

  const provider = ensureProvider();
  const labels = loadLabels();

  // Freeze artifact guard: refuse to proceed if calibration or phase2 moved.
  const cal = join(HERE, '../../packages/act-corpus/data/derived/calibration-full.json');
  const p2 = join(HERE, '../phase2/results.json');
  if (!existsSync(cal) || !existsSync(p2)) {
    process.stderr.write('STOP: frozen artifact missing (calibration-full.json or phase2/results.json)\n');
    process.exit(3);
  }

  let classifyKeys = CLASSIFY_TICKET_KEYS;
  let fixKeys = MODEL_FIX_TICKET_KEYS;
  if (args.tickets) {
    classifyKeys = CLASSIFY_TICKET_KEYS.filter((k) => args.tickets.includes(k));
    fixKeys = MODEL_FIX_TICKET_KEYS.filter((k) => args.tickets.includes(k));
    const unknown = args.tickets.filter(
      (k) => !CLASSIFY_TICKET_KEYS.includes(k) && !MODEL_FIX_TICKET_KEYS.includes(k),
    );
    if (unknown.length) {
      process.stderr.write(`run.mjs: unknown ticket(s): ${unknown.join(', ')}\n`);
      process.exit(2);
    }
  }

  process.stderr.write(
    `I1 variance: k=${args.k} arm=${args.arm} provider=${provider.version} condition=${CLASSIFY_CONDITION}\n`,
  );

  if (args.arm === 'classify' || args.arm === 'both') {
    await fillArm('classify', classifyKeys, args.k, (ticketKey, runIndex) =>
      runClassifyOnce(ticketKey, runIndex, labels),
    );
  }

  if (args.arm === 'fix' || args.arm === 'both') {
    mkdirSync(WORK, { recursive: true });
    const codemodFixer = createStagedCodemodFixer({
      workDir: WORK,
      sourceRel: SOURCE_REL,
      files: STAGED_FILES,
    });
    const modelRoots = new Map();
    const byKey = new Map(MODEL_FIX_TICKETS.map((t) => [t.key, t]));
    await fillArm('fix', fixKeys, args.k, (ticketKey, runIndex) =>
      runFixOnce(byKey.get(ticketKey), runIndex, codemodFixer, modelRoots),
    );
  }

  writeReport(RUNS, HERE);
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? err.stack : String(err)}\n`);
  process.exit(1);
});
