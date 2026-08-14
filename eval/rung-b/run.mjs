#!/usr/bin/env node
/**
 * Rung-B re-run on LIVE Apex (generation-2 oracle).
 *
 * Reuses frozen tickets + validated classifications from the 2026-08-13 hunt.
 * Does not re-classify. Does not create Apex branches/commits/stashes.
 * Reverts only files this run's applyPatch wrote, by explicit path.
 *
 *   APEX_STATE=... APEX=... node eval/rung-b/run.mjs
 */
import { execFileSync } from 'node:child_process';
import {
  copyFileSync,
  existsSync,
  mkdirSync,
  readFileSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { chromium } from 'playwright';
import { runTicket } from '@wcag-bot/runner';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..');
const RESULTS = join(REPO_ROOT, 'results');
const TICKETS = join(HERE, 'tickets');
const KEYS = ['APEXSEARCH-1', 'APEXSEARCH-2', 'APEXSEARCH-3', 'APEXSEARCH-4', 'APEXSEARCH-5'];

function requireEnv(name, why) {
  const value = process.env[name];
  if (value === undefined || value.trim() === '') {
    console.error(`error: ${name} is not set. ${why}`);
    process.exit(1);
  }
  return value;
}

const STATE = requireEnv(
  'APEX_STATE',
  'Capture with OUT=... node eval/phase5/capture-session.mjs',
);
const APEX = requireEnv('APEX', 'Absolute path of the live Apex checkout.');
if (!existsSync(APEX)) {
  console.error(`error: APEX=${APEX} does not exist.`);
  process.exit(1);
}
if (!existsSync(STATE)) {
  console.error(`error: APEX_STATE=${STATE} does not exist.`);
  process.exit(1);
}

mkdirSync(RESULTS, { recursive: true });

function apexGit(args, opts = {}) {
  return execFileSync('git', ['-C', APEX, ...args], {
    encoding: 'utf8',
    ...opts,
  });
}

function authedOpener() {
  let browser;
  const open = async (substrate) => {
    browser ??= await chromium.launch({ headless: true });
    const context = await browser.newContext({
      storageState: JSON.parse(readFileSync(STATE, 'utf8')),
      ignoreHTTPSErrors: true,
      viewport: { width: 1440, height: 900 },
    });
    const page = await context.newPage();
    page.setDefaultTimeout(45_000);
    const url = substrate.kind === 'component' ? substrate.harnessUrl : substrate.url;
    const response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 60_000 });
    if (response && !response.ok()) {
      await context.close();
      throw new Error(`substrate did not load: HTTP ${response.status()} at ${url}`);
    }
    const landed = new URL(page.url());
    const expected = new URL(url);
    if (landed.origin !== expected.origin) {
      const where = landed.href.slice(0, 120);
      await context.close();
      throw new Error(
        `the session is not authenticated: ${url} redirected off-origin to ${where}. ` +
          `Refresh ${STATE} and re-run. Nothing has been measured.`,
      );
    }
    return {
      session: {
        page,
        engine: 'chromium',
        supportsCdp: true,
        close: () => context.close(),
      },
      dispose: async () => {
        await context.close();
      },
    };
  };
  open.closeBrowser = async () => {
    if (browser) {
      await browser.close().catch(() => undefined);
      browser = undefined;
    }
  };
  return open;
}

async function loadFixerDeps() {
  const loadable = await import(
    join(REPO_ROOT, 'packages/fix-agent/dist/loadable.js')
  );
  /** @type {string[]} */
  const writtenThisRun = [];
  const applyPatch = async (patch, req) => {
    const out = await loadable.applyPatch(patch, req);
    if (out?.ok && Array.isArray(out.written)) {
      for (const p of out.written) {
        if (typeof p === 'string' && p.length > 0 && !writtenThisRun.includes(p)) {
          writtenThisRun.push(p);
        }
      }
    }
    return out;
  };
  return {
    fix: loadable.fix,
    applyPatch,
    revertPatch: loadable.revertPatch,
    findTestReferences: loadable.findTestReferences,
    writtenThisRun,
  };
}

function loadValidated(key) {
  return JSON.parse(readFileSync(join(TICKETS, `${key}.validated.json`), 'utf8'));
}

function loadTicket(key) {
  return JSON.parse(readFileSync(join(TICKETS, `${key}.json`), 'utf8')).ticket;
}

function decidingGate(result) {
  const o = result.outcome;
  if (!o) return null;
  for (const label of ['baseline', 'fixed', 'vacuity']) {
    const ev = o[label];
    if (!ev) continue;
    const failed = (ev.assertions ?? []).find((a) => a.status === 'fail' || a.status === 'inconclusive');
    if (failed) return { phase: label, assertionId: failed.id, status: failed.status, actual: failed.actual ?? failed.reason };
  }
  if (o.kind === 'PR-READY') return { phase: 'fixed', note: 'all asserted gates PASS' };
  if (o.step) return { phase: `step:${o.step}`, kind: o.kind };
  return { kind: o.kind };
}

function wallMs(result) {
  const steps = result.steps ?? [];
  if (steps.length === 0) return null;
  return steps.reduce((sum, s) => sum + (typeof s.ms === 'number' ? s.ms : 0), 0);
}

/**
 * Revert only paths this bot wrote. Never `checkout .` / reset / clean / stash.
 * Paths from applyPatch are absolute under APEX or repo-relative; normalise.
 */
function revertBotWrites(written) {
  if (!written.length) return { reverted: [], skipped: [] };
  const reverted = [];
  const skipped = [];
  for (const raw of written) {
    let rel = raw;
    if (rel.startsWith(APEX + '/')) rel = rel.slice(APEX.length + 1);
    if (rel.startsWith('/')) {
      skipped.push({ path: raw, reason: 'absolute path outside APEX' });
      continue;
    }
    // User's six uncommitted files must never be touched by us unless we wrote them.
    // Only checkout the explicit path the applier reported.
    try {
      apexGit(['checkout', '--', rel]);
      reverted.push(rel);
    } catch (err) {
      skipped.push({ path: rel, reason: String(err?.message ?? err).slice(0, 200) });
    }
  }
  return { reverted, skipped };
}

function savePatchIfAny(key, written) {
  if (!written.length) return null;
  const rels = written.map((raw) => {
    let rel = raw;
    if (rel.startsWith(APEX + '/')) rel = rel.slice(APEX.length + 1);
    return rel;
  }).filter((r) => !r.startsWith('/'));
  if (!rels.length) return null;
  // Diff only the bot-touched paths against HEAD (includes our edits; user's
  // other dirty files stay out of this patch file).
  let diff = '';
  try {
    diff = apexGit(['diff', '--', ...rels], { stdio: ['ignore', 'pipe', 'pipe'] });
  } catch (err) {
    // git diff exits 1 when there are differences in some configs; execFileSync throws.
    diff = err?.stdout ?? '';
  }
  if (!diff || !diff.trim()) return null;
  const out = join(RESULTS, `${key}.patch`);
  writeFileSync(out, diff);
  return out;
}

async function runAbstained(key, validated, openSession) {
  const ticket = loadTicket(key);
  const reason =
    validated.prediction?.reason ??
    validated.nextStep ??
    'classifier abstained (frozen validated classification)';
  const code = validated.prediction?.abstentionCode ?? 'no-key';
  const started = Date.now();
  const result = await runTicket(
    {
      ticket,
      substrate: {
        kind: 'page',
        url: 'https://dms-test.local.granicuscrm.com/inquiries/',
        setup: [{ do: 'waitFor', selector: 'button' }],
      },
      intendedScope: null,
      // No classification: use deps.classify so the frozen abstention is the
      // step-1 answer. Re-classifying would contaminate the comparison.
    },
    {
      classify: () => ({
        ok: false,
        reason,
        code,
      }),
      // openSession unused (NO-KEY never opens) but present for parity.
      openSession,
    },
  );
  return { result, wallClockMs: Date.now() - started, written: [] };
}

async function runActionable(key, openSession, fixerDeps) {
  const inputPath = join(HERE, 'input-APEXSEARCH-2.json');
  const input = JSON.parse(readFileSync(inputPath, 'utf8'));
  // Ensure fixHint.repoRoot points at this APEX (frozen path is the same machine).
  input.fixHint = { ...input.fixHint, repoRoot: APEX };
  fixerDeps.writtenThisRun.length = 0;
  const started = Date.now();
  const result = await runTicket(input, {
    fix: fixerDeps.fix,
    applyPatch: fixerDeps.applyPatch,
    revertPatch: fixerDeps.revertPatch,
    findTestReferences: fixerDeps.findTestReferences,
    openSession,
  });
  return {
    result,
    wallClockMs: Date.now() - started,
    written: [...fixerDeps.writtenThisRun],
  };
}

function summarise(key, validated, { result, wallClockMs, written }, restore) {
  const o = result.outcome;
  return {
    key,
    classification: validated.prediction?.abstained
      ? {
          key: validated.prediction.abstainKey ?? null,
          abstained: true,
          reason: validated.prediction.reason,
        }
      : {
          key: validated.prediction?.key ?? result.compileKey,
          abstained: false,
          params: validated.prediction?.params ?? {},
        },
    compileKey: result.compileKey,
    outcome: o?.kind ?? null,
    decidingGate: decidingGate(result),
    wallClockMs,
    stepWallMs: wallMs(result),
    summary: o?.summary ?? null,
    action: o?.action ?? null,
    reason: o?.reason ?? null,
    baseline: o?.baseline
      ? {
          verdict: o.baseline.verdict,
          assertions: o.baseline.assertions,
          reasons: o.baseline.reasons,
        }
      : null,
    fixed: o?.fixed
      ? {
          verdict: o.fixed.verdict,
          assertions: o.fixed.assertions,
          reasons: o.fixed.reasons,
        }
      : null,
    steps: (result.steps ?? []).map((s) => ({
      index: s.index,
      step: s.step,
      status: s.status,
      detail: String(s.detail ?? '').slice(0, 500),
      ms: s.ms,
    })),
    written,
    restore,
    patchFile: restore?.patchFile ?? null,
  };
}

async function main() {
  console.log(`rung-b re-run  APEX=${APEX}`);
  console.log(`baseline HEAD=${apexGit(['rev-parse', 'HEAD']).trim()} branch=${apexGit(['branch', '--show-current']).trim()}`);

  const openSession = authedOpener();
  // Session probe before any ticket (D15: stop on OAuth redirect).
  {
    const probe = await openSession({
      kind: 'page',
      url: 'https://dms-test.local.granicuscrm.com/inquiries/',
      setup: [],
    });
    await probe.dispose();
    console.log('session probe: OK (same-origin)');
  }

  const fixerDeps = await loadFixerDeps();
  const summaries = [];

  for (const key of KEYS) {
    console.log('\n' + '='.repeat(80));
    console.log(`TICKET ${key}`);
    console.log('='.repeat(80));
    const validated = loadValidated(key);
    copyFileSync(join(TICKETS, `${key}.json`), join(RESULTS, `${key}.ticket.json`));
    copyFileSync(join(TICKETS, `${key}.validated.json`), join(RESULTS, `${key}.validated.json`));

    let runOut;
    if (validated.prediction?.abstained || validated.abstained) {
      runOut = await runAbstained(key, validated, openSession);
    } else if (key === 'APEXSEARCH-2') {
      runOut = await runActionable(key, openSession, fixerDeps);
    } else {
      throw new Error(`${key}: accepted non-abstain classification but no frozen input`);
    }

    const o = runOut.result.outcome;
    console.log(`OUTCOME: ${o?.kind}  compileKey=${runOut.result.compileKey}  wall=${runOut.wallClockMs}ms`);
    if (o?.summary) console.log('summary:', o.summary);
    if (o?.reason) console.log('reason :', String(o.reason).slice(0, 400));
    for (const s of runOut.result.steps ?? []) {
      console.log(`  ${String(s.index).padStart(2)}. ${String(s.step).padEnd(12)} ${String(s.status).padEnd(10)} ${String(s.detail).slice(0, 200)}`);
    }

    let restore = { written: runOut.written, patchFile: null, reverted: [], skipped: [] };
    if (runOut.written.length) {
      const patchFile = savePatchIfAny(key, runOut.written);
      restore.patchFile = patchFile;
      const { reverted, skipped } = revertBotWrites(runOut.written);
      restore = { ...restore, reverted, skipped };
      console.log(`restore: reverted=${JSON.stringify(reverted)} skipped=${JSON.stringify(skipped)} patch=${patchFile}`);
    }

    const summary = summarise(key, validated, runOut, restore);
    writeFileSync(join(RESULTS, `${key}.result.json`), JSON.stringify({ summary, raw: runOut.result }, null, 2));
    summaries.push(summary);
  }

  const prReady = summaries.filter((s) => s.outcome === 'PR-READY').length;
  const report = {
    headline: `${prReady} of 5 PR-READY (was 0 of 5)`,
    generatedAt: new Date().toISOString(),
    apexHead: apexGit(['rev-parse', 'HEAD']).trim(),
    apexBranch: apexGit(['branch', '--show-current']).trim(),
    apexStatusPorcelain: apexGit(['status', '--porcelain']),
    tickets: summaries,
  };
  writeFileSync(join(RESULTS, 'summary.json'), JSON.stringify(report, null, 2));
  console.log('\n' + report.headline);
  for (const s of summaries) {
    console.log(`  ${s.key}: ${s.outcome}  key=${s.compileKey ?? s.classification.key}  ${s.wallClockMs}ms`);
  }
  await openSession.closeBrowser();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
