#!/usr/bin/env node
/** Reproducible composed release gate; it never rewrites reviewed results. */
import { createWriteStream, existsSync, mkdirSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from 'node:fs';
import { execFileSync, spawn } from 'node:child_process';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import ts from 'typescript';
import { RELEASE_INSTRUMENT_SCHEMA } from './release-contract.mjs';
import { reviewedExpectations } from './release-expectations.mjs';

const ROOT = resolve(join(dirname(fileURLToPath(import.meta.url)), '..'));
let wrapperInterruptedBy;
const INSTRUMENTS = new Map([
  ['phase2', 'eval/phase2/run.mjs'], ['phase4', 'eval/phase4/verify-transforms.mjs'],
  ['phase5', 'eval/phase5/run.mjs'], ['calibrate-full', 'packages/a11y-verify/scripts/calibrate-full.mjs'],
  ['browser-regressions', 'eval/mosaic/replay-review-browser-regressions.mjs'],
]);
const value = (name) => { const i = process.argv.indexOf(name); return i < 0 ? undefined : process.argv[i + 1]; };
const values = (name) => process.argv.flatMap((arg, i) => arg === name ? [process.argv[i + 1]] : arg.startsWith(`${name}=`) ? [arg.slice(name.length + 1)] : []).filter(Boolean);
const canonicalJson = (value) => {
  if (Array.isArray(value)) return `[${value.map(canonicalJson).join(',')}]`;
  if (value && typeof value === 'object') return `{${Object.keys(value).sort().map(key => `${JSON.stringify(key)}:${canonicalJson(value[key])}`).join(',')}}`;
  return JSON.stringify(value);
};
const same = (a, b) => canonicalJson(a) === canonicalJson(b);

/**
 * Release lanes must never discover a developer's provider binary through a
 * default name.  Both explicit provider variables and cursor-agent/codex/
 * claude resolved through PATH land on this refusing executable instead.
 * Exported for the integration test so it exercises the production setup.
 */
export function createOfflineGuardedEnvironment({ outDir, inheritedEnv = process.env }) {
  const guard = join(ROOT, 'scripts/offline-provider-guard.mjs');
  const providerBin = join(outDir, 'offline-provider-bin');
  mkdirSync(providerBin, { recursive: true });
  for (const name of ['cursor-agent', 'codex', 'claude']) {
    const shim = join(providerBin, name);
    if (!existsSync(shim)) symlinkSync(guard, shim);
  }
  const env = { ...inheritedEnv, WCAG_BOT_OFFLINE: '1', TURBO_FORCE: 'true' };
  // A fixture is test-only authority. Never inherit one into an actual release
  // lane, where it could redirect an accidental provider spawn around the guard.
  for (const key of Object.keys(env)) if (/^(?:OPENAI|ANTHROPIC|CURSOR|JIRA)_|^WCAG_BOT_(?:PROVIDER|RUNNER|LIVE|OFFLINE_FIXTURE)/.test(key)) delete env[key];
  Object.assign(env, {
    PATH: `${providerBin}:${inheritedEnv.PATH ?? ''}`,
    WCAG_BOT_OFFLINE: '1',
    // Turbo limits package tasks; these bound the worker pools each Vitest
    // task can create, including Firefox-backed tests in the workspace lane.
    VITEST_MAX_THREADS: '2',
    VITEST_MIN_THREADS: '1',
    VITEST_MAX_FORKS: '2',
    VITEST_MIN_FORKS: '1',
    WCAG_BOT_CURSOR_BIN: join(providerBin, 'cursor-agent'),
    WCAG_BOT_CODEX_BIN: join(providerBin, 'codex'),
    WCAG_BOT_CLAUDE_BIN: join(providerBin, 'claude'),
  });
  return { env, providerBin };
}

/** Remove only compiler output directories declared in package/eval tsconfigs. */
function cleanCompilerOutputs() {
  const configDirs = ['packages', 'eval'].flatMap(parent => {
    const base = join(ROOT, parent);
    return readdirSync(base, { withFileTypes: true })
      .filter(entry => entry.isDirectory())
      .map(entry => join(base, entry.name, 'tsconfig.json'))
      .filter(existsSync);
  });
  const cleaned = [];
  for (const config of configDirs) {
    const read = ts.readConfigFile(config, ts.sys.readFile);
    if (read.error) throw new Error(`cannot parse TypeScript config ${config}: ${ts.flattenDiagnosticMessageText(read.error.messageText, '\n')}`);
    const parsed = ts.parseJsonConfigFileContent(read.config, ts.sys, dirname(config), undefined, config);
    if (parsed.errors.length) throw new Error(`cannot resolve TypeScript config ${config}: ${parsed.errors.map(error => ts.flattenDiagnosticMessageText(error.messageText, '\n')).join('; ')}`);
    const output = parsed.options.outDir;
    if (typeof output !== 'string') continue;
    const dir = resolve(output);
    const relative = dir.slice(ROOT.length + 1).split('/');
    if ((relative[0] !== 'packages' && relative[0] !== 'eval') || relative.length !== 3 || relative[2] !== 'dist') {
      throw new Error(`refusing unsafe compiler output cleanup from ${config}: ${JSON.stringify(output)}`);
    }
    rmSync(dir, { recursive: true, force: true });
    cleaned.push(dir.slice(ROOT.length + 1));
    // `composite` is inherited from tsconfig.base.json. TypeScript's default
    // build-info path is adjacent to this config, and can otherwise convince a
    // subsequent tsc invocation that removed dist files are current.
    const buildInfo = parsed.options.tsBuildInfoFile ? resolve(parsed.options.tsBuildInfoFile) : join(dirname(config), 'tsconfig.tsbuildinfo');
    const buildRelative = buildInfo.slice(ROOT.length + 1).split('/');
    if ((buildRelative[0] !== 'packages' && buildRelative[0] !== 'eval') || !buildRelative.at(-1)?.endsWith('.tsbuildinfo')) {
      throw new Error(`refusing unsafe TypeScript build-info cleanup from ${config}: ${JSON.stringify(parsed.options.tsBuildInfoFile ?? 'tsconfig.tsbuildinfo')}`);
    }
    rmSync(buildInfo, { force: true });
    cleaned.push(buildInfo.slice(ROOT.length + 1));
  }
  return cleaned.sort();
}

/** Strict validator used by the release command and its negative controls. */
export function validateInstrument(actual, expected) {
  const errors = [];
  if (!actual || actual.schemaVersion !== RELEASE_INSTRUMENT_SCHEMA) errors.push('wrong schemaVersion');
  if (!actual || actual.instrument !== expected.instrument) errors.push('wrong instrument');
  if (!Array.isArray(actual?.cases)) return [...errors, 'cases is not an array'];
  const byId = new Map();
  for (const item of actual.cases) {
    if (!item || typeof item.id !== 'string' || !item.id || typeof item.outcome !== 'string' || typeof item.required !== 'boolean' || typeof item.measured !== 'boolean' || typeof item.falsePass !== 'boolean') { errors.push('malformed case'); continue; }
    if (byId.has(item.id)) errors.push(`duplicate case ${item.id}`); byId.set(item.id, item);
    if (item.required && !item.measured) errors.push(`required case unmeasured ${item.id}`);
    if (item.falsePass) errors.push(`false PASS ${item.id}`);
  }
  const wanted = new Map(expected.cases.map(item => [item.id, item]));
  if (wanted.size !== expected.cases.length) errors.push('duplicate reviewed expectation');
  for (const item of expected.cases) {
    const got = byId.get(item.id);
    if (!got) { errors.push(`missing case ${item.id}`); continue; }
    for (const field of ['outcome', 'required', 'measured', 'falsePass']) if (got[field] !== item[field]) errors.push(`stale ${field} ${item.id}`);
  }
  for (const id of byId.keys()) if (!wanted.has(id)) errors.push(`unexpected case ${id}`);
  const validCases = actual.cases.filter(item => item && typeof item.id === 'string' && typeof item.outcome === 'string' && typeof item.required === 'boolean' && typeof item.measured === 'boolean' && typeof item.falsePass === 'boolean');
  const outcomes = {}; for (const item of validCases) outcomes[item.outcome] = (outcomes[item.outcome] ?? 0) + 1;
  const d = { total: validCases.length, required: validCases.filter(x => x.required).length, measured: validCases.filter(x => x.measured).length, unmeasured: validCases.filter(x => x.required && !x.measured).length, falsePasses: validCases.filter(x => x.falsePass).length, outcomes };
  if (!same(actual.denominators, d)) errors.push('incorrect denominators');
  if (expected.instrument === 'phase2') for (const item of validCases) {
    const d = item.details;
    if (!d || d.baseline !== 'FAIL' || (item.outcome === 'SOLVED' && d.after !== 'PASS') || (item.outcome !== 'SOLVED' && d.after !== null)) errors.push(`invalid Phase 2 proof ${item.id}`);
  }
  if (expected.instrument === 'phase4') for (const item of validCases) {
    const d = item.details;
    const valid = d && ((item.outcome === 'FIXED' && d.before === 'FAIL' && d.after === 'PASS') || (item.outcome === 'FIXED-RULE-INAPPLICABLE' && d.before === 'FAIL' && d.after === 'INCONCLUSIVE') || (item.outcome === 'CORRECTLY-REFUSED' && d.before === 'FAIL' && d.after === null) || (item.outcome === 'ORACLE-ABSTAINS' && d.before === 'INCONCLUSIVE' && d.after === null));
    if (!valid) errors.push(`invalid Phase 4 proof ${item.id}`);
  }
  if (expected.instrument === 'phase5') for (const item of validCases) {
    const d = item.details;
    if (!d || d.baseline !== 'FAIL' || !Array.isArray(d.steps)) { errors.push(`missing Phase 5 proof ${item.id}`); continue; }
    const stepsThroughTen = Array.from({ length: 10 }, (_, i) => `${i + 1}:`).every(prefix => d.steps.some(s => s.startsWith(prefix) && s.endsWith(':ok')));
    if (['PR-READY', 'REGRESSION-NOT-MEASURED'].includes(item.outcome) && !stepsThroughTen) { errors.push(`incomplete Phase 5 steps ${item.id}`); continue; }
    if (item.outcome === 'FIX-REFUSED' && !(d.fixed === null && d.steps.some(s => s === '7:fix:escalated'))) errors.push(`invalid Phase 5 refusal ${item.id}`);
    if (item.outcome === 'PR-READY' && !(d.fixed === 'PASS' && d.vacuity === 'FAIL' && d.regressionStatus === 'pass' && d.regressionMeasured === true && d.newViolations === 0 && d.unresolved?.length === 0 && d.steps.includes('11:regression:ok') && d.steps.includes('12:outcome:ok'))) errors.push(`invalid Phase 5 READY proof ${item.id}`);
    if (item.outcome === 'REGRESSION-NOT-MEASURED' && !(d.fixed === 'PASS' && d.vacuity === 'FAIL' && d.regressionStatus === 'inconclusive' && d.regressionMeasured === false && d.newViolations === 0 && Array.isArray(d.unresolved) && d.unresolved.length === 6 && d.unresolved.every(x => x?.reason === 'identity-ambiguous' && x.inTargetScope === true) && d.unresolved.filter(x => x.ruleId === 'button-name').length === 2 && d.unresolved.filter(x => x.ruleId === 'region').length === 4 && d.steps.includes('11:regression:escalated'))) errors.push(`invalid Phase 5 conservative refusal ${item.id}`);
  };
  if (expected.instrument === 'browser-regressions') for (const wantedCase of expected.cases) {
    const item = byId.get(wantedCase.id); const detail = item?.details; const wantedDetail = wantedCase.details;
    const valid = detail && wantedDetail && detail.file === wantedDetail.file && detail.title === wantedDetail.title && detail.expectedCount === wantedDetail.expectedCount && Array.isArray(detail.observed) && detail.observed.length === wantedDetail.expectedCount && detail.observed.every(observed => observed && typeof observed.name === 'string' && observed.name.endsWith(wantedDetail.title) && observed.status === 'passed');
    if (!valid) errors.push(`invalid browser regression proof ${wantedCase.id}`);
  }
  return errors;
}

const timeoutFor = (name) => {
  if (name === 'workspace-tests') return 20 * 60_000;
  if (name.startsWith('historical-')) return 20 * 60_000;
  if (INSTRUMENTS.has(name)) return 10 * 60_000;
  return 10 * 60_000;
};

/**
 * Snapshot only a lane leader and processes reached through its parent chain.
 * Turbo and browser launchers may create nested process groups, so their PGIDs
 * are retained before the leader receives TERM.  No executable-name matching
 * is used: unrelated browser/provider processes cannot become cleanup targets.
 */
function laneProcessSnapshot(seedPids) {
  try {
    const rows = execFileSync('ps', ['-Ao', 'pid=,ppid=,pgid='], {
      encoding: 'utf8',
      // Process discovery is a cleanup aid, never permission for an
      // unbounded subprocess to keep a timed-out release lane alive.
      timeout: 2_000,
      maxBuffer: 1024 * 1024,
      killSignal: 'SIGKILL',
    })
      .split('\n')
      .map(line => line.trim().split(/\s+/, 3).map(Number))
      .filter(row => row.length === 3 && row.every(Number.isInteger))
      .map(([pid, ppid, pgid]) => ({ pid, ppid, pgid }));
    const knownPids = new Set([...seedPids].filter(Number.isInteger));
    let expanded = true;
    while (expanded) {
      expanded = false;
      for (const row of rows) if (knownPids.has(row.ppid) && !knownPids.has(row.pid)) {
        knownPids.add(row.pid); expanded = true;
      }
    }
    const ownGroup = rows.find(row => row.pid === process.pid)?.pgid;
    const groups = new Set(rows.filter(row => knownPids.has(row.pid)).map(row => row.pgid));
    if (ownGroup !== undefined) groups.delete(ownGroup);
    return { pids: knownPids, groups, ownGroup };
  } catch (error) {
    return { pids: new Set(seedPids), groups: new Set(), ownGroup: undefined, error: String(error) };
  }
}

/**
 * Run each lane in its own process group. A runner/browser timeout is release
 * evidence, never an indefinitely pending process. Nested PGIDs are captured
 * from the lane's descendant tree before TERM and again before KILL.
 */
export const runReleaseLane = (name, command, env, outDir, options = {}) => new Promise((resolveRun) => {
  const [program, ...args] = command;
  const raw = join(outDir, 'raw', `${name}.log`);
  mkdirSync(dirname(raw), { recursive: true });
  const log = createWriteStream(raw);
  const timeoutMs = options.timeoutMs ?? timeoutFor(name);
  const killGraceMs = options.killGraceMs ?? 10_000;
  let timedOut = false; let interruptedBy; let terminating = false; let spawnError; let settled = false; let killer;
  let closed = null;
  const child = spawn(program, args, { cwd: ROOT, env, detached: true, stdio: ['ignore', 'pipe', 'pipe'] });
  const knownPids = new Set();
  const knownGroups = new Set();
  const captureOwned = (stage) => {
    if (child.pid !== undefined) knownPids.add(child.pid);
    const snapshot = laneProcessSnapshot(knownPids);
    for (const pid of snapshot.pids) knownPids.add(pid);
    for (const group of snapshot.groups) knownGroups.add(group);
    if (child.pid !== undefined) knownGroups.add(child.pid);
    // `laneProcessSnapshot` deliberately omits this wrapper's PGID from its
    // targets. Keep the value separately so a malformed process tree can
    // never turn a wrapper signal into a signal to this release process.
    if (snapshot.ownGroup !== undefined) knownGroups.delete(snapshot.ownGroup);
    const targets = [...knownGroups].sort((a, b) => a - b);
    log.write(`release-check: ${name} ${stage} captured PGIDs ${targets.join(',') || '(none)'}\n`);
    if (snapshot.error) log.write(`release-check: ${name} process snapshot failed: ${snapshot.error}\n`);
    return targets;
  };
  const copy = (chunk, target) => { log.write(chunk); target.write(chunk); };
  child.stdout.on('data', chunk => copy(chunk, process.stdout));
  child.stderr.on('data', chunk => copy(chunk, process.stderr));
  const terminateOwned = (signal, stage) => {
    const targets = captureOwned(stage);
    for (const group of targets) try { process.kill(-group, signal); } catch (error) {
      if (error?.code !== 'ESRCH') log.write(`release-check: could not ${signal} ${name} PGID ${group}: ${String(error)}\n`);
    }
  };
  const targetGroupsRemain = () => {
    const snapshot = laneProcessSnapshot(knownPids);
    for (const pid of snapshot.pids) knownPids.add(pid);
    for (const group of snapshot.groups) knownGroups.add(group);
    return [...knownGroups].filter(group => {
      try { process.kill(-group, 0); return true; } catch (error) { return error?.code !== 'ESRCH'; }
    });
  };
  const finalise = (code, signal) => {
    if (settled) return;
    settled = true;
    clearTimeout(timeout); if (killer) clearTimeout(killer);
    if (spawnError) log.write(`${spawnError.stack ?? String(spawnError)}\n`);
    process.off('SIGINT', relaySignal); process.off('SIGTERM', relaySignal);
    log.end(() => resolveRun({ name, status: code === 0 && !timedOut && !interruptedBy && !spawnError ? 'pass' : 'fail', exitCode: code ?? 1, signal: signal ?? undefined, processGroupId: child.pid, processGroupIds: [...knownGroups].sort((a, b) => a - b), raw, timeoutMs, ...(timedOut ? { timeout: true, reason: `lane timed out after ${timeoutMs}ms` } : {}), ...(interruptedBy ? { interrupted: interruptedBy, reason: `wrapper received ${interruptedBy}; terminated lane process group` } : {}), ...(spawnError ? { reason: `lane could not start: ${spawnError.message ?? String(spawnError)}` } : {}) }));
  };
  const finishAfterKill = (attempt = 0) => {
    const remaining = targetGroupsRemain();
    if (remaining.length && attempt < 20) {
      log.write(`release-check: ${name} still has owned PGIDs ${remaining.join(',')} after SIGKILL; waiting\n`);
      setTimeout(() => finishAfterKill(attempt + 1), 50);
      return;
    }
    if (remaining.length) log.write(`release-check: ${name} owned PGIDs still visible after SIGKILL: ${remaining.join(',')}\n`);
    finalise(closed?.code ?? null, closed?.signal ?? 'SIGKILL');
  };
  const escalate = () => {
    log.write(`release-check: ${name} did not stop after SIGTERM; sending SIGKILL to owned process groups\n`);
    terminateOwned('SIGKILL', 'before SIGKILL');
    finishAfterKill();
  };
  const timeout = setTimeout(() => {
    timedOut = true;
    terminating = true;
    log.write(`release-check: ${name} exceeded ${timeoutMs}ms; sending SIGTERM to owned process groups\n`);
    terminateOwned('SIGTERM', 'before SIGTERM');
    killer = setTimeout(escalate, killGraceMs);
  }, timeoutMs);
  const relaySignal = (signal) => {
    if (settled) return;
    interruptedBy ??= signal; wrapperInterruptedBy ??= signal;
    if (terminating) return;
    terminating = true;
    log.write(`release-check: wrapper received ${signal}; sending SIGTERM to ${name} owned process groups\n`);
    terminateOwned('SIGTERM', 'before SIGTERM');
    killer = setTimeout(escalate, killGraceMs);
  };
  process.once('SIGINT', relaySignal); process.once('SIGTERM', relaySignal);
  child.once('error', error => { spawnError = error; });
  child.once('close', (code, signal) => {
    closed = { code, signal };
    if (terminating) return;
    finalise(code, signal);
  });
});

const write = (outDir, report) => { mkdirSync(outDir, { recursive: true }); writeFileSync(join(outDir, 'release-summary.json'), `${JSON.stringify(report, null, 2)}\n`); };

async function main() {
  const ci = process.argv.includes('--ci'); const requestedOut = value('--out-dir'); const outDir = resolve(ROOT, requestedOut ?? join('.release', `${Date.now()}-${process.pid}`));
  const selected = values('--lane'); const valid = new Set(['core', 'historical', ...INSTRUMENTS.keys()]);
  if (selected.some(lane => !valid.has(lane) && lane !== 'browser') || (process.argv.includes('--out-dir') && !value('--out-dir'))) throw new Error('usage: [--ci] [--out-dir DIR] [--mosaic-repo PATH] [--lane core|browser|phase2|phase4|phase5|calibrate-full|historical]');
  if (existsSync(outDir)) throw new Error(`output directory already exists: ${outDir}; use a fresh --out-dir`);
  // Browser is a release alias, not a single test: its fresh build precedes all
  // browser-backed instruments and the contained historical regression corpus.
  const lanes = new Set(selected.length ? selected.flatMap(lane => lane === 'browser' ? ['core', ...INSTRUMENTS.keys()] : lane) : ci ? ['core', ...INSTRUMENTS.keys()] : ['core', ...INSTRUMENTS.keys(), 'historical']);
  const { env } = createOfflineGuardedEnvironment({ outDir });
  const containsAllContained = lanes.has('core') && [...INSTRUMENTS.keys()].every(lane => lanes.has(lane));
  const requestedScope = !ci && containsAllContained && lanes.has('historical') ? 'full' : ci && containsAllContained ? 'contained' : 'partial';
  const report = { schemaVersion: 'wcag-bot.release-check/v1', requestedScope, releaseScope: 'partial', lanes: [], cleanCompilerOutputs: [], ok: true };
  const stopForInterrupt = () => {
    if (!wrapperInterruptedBy) return false;
    report.ok = false;
    report.interrupted = wrapperInterruptedBy;
    report.releaseScope = 'partial';
    write(outDir, report);
    process.stdout.write(`release checks interrupted by ${wrapperInterruptedBy} (partial)\n`);
    process.exitCode = 130;
    return true;
  };
  const core = [['build', ['pnpm', 'exec', 'turbo', 'run', 'build', '--force', '--concurrency=2']], ['source-typecheck', ['pnpm', 'exec', 'turbo', 'run', 'typecheck', '--force', '--concurrency=2']], ['test-typecheck', ['pnpm', 'run', 'typecheck:test']], ['release-contract-controls', ['node', 'scripts/release-check.test.mjs']], ['offline-provider-resolution', ['pnpm', 'exec', 'tsx', 'scripts/offline-provider-resolution.test.mts']], ['offline-provider-guard', ['node', 'scripts/offline-provider-guard.test.mjs']], ['workspace-tests', ['pnpm', 'exec', 'turbo', 'run', 'test', '--force', '--concurrency=2']], ['docs-links', ['node', 'scripts/check-doc-links.mjs']], ['repo-shape', ['node', 'scripts/check-repo-shape.mjs']], ['package-boundaries', ['pnpm', 'run', 'check:package-boundaries']], ['package-boundary-controls', ['node', 'scripts/check-package-boundaries.mjs', '--self-test']], ['diff-check', ['git', 'diff', '--check']]];
  if (lanes.has('core')) {
    try { report.cleanCompilerOutputs = cleanCompilerOutputs(); } catch (error) {
      report.lanes.push({ name: 'clean-compiler-outputs', status: 'fail', reason: error instanceof Error ? error.message : String(error) }); report.ok = false;
    }
    for (const [name, command] of core) { const result = await runReleaseLane(name, command, env, outDir); report.lanes.push(result); if (result.status !== 'pass') report.ok = false; if (stopForInterrupt()) return; }
  }
  for (const [instrument, script] of INSTRUMENTS) {
    if (!lanes.has(instrument)) { report.lanes.push({ name: instrument, status: 'unexecuted', reason: ci ? 'contained CI lane' : 'not selected' }); continue; }
    const output = join(outDir, instrument); const result = await runReleaseLane(instrument, ['node', script, '--out-dir', output], env, outDir); let errors = [];
    if (result.status === 'pass' && existsSync(join(output, 'release-result.json'))) try { errors = validateInstrument(JSON.parse(readFileSync(join(output, 'release-result.json'))), reviewedExpectations(instrument)); } catch (error) { errors = [error instanceof Error ? error.message : String(error)]; } else errors = ['instrument did not write release-result.json'];
    report.lanes.push({ ...result, errors }); if (result.status !== 'pass' || errors.length) report.ok = false; if (stopForInterrupt()) return;
  }
  if (lanes.has('historical')) {
    const target = value('--mosaic-repo');
    if (ci) report.lanes.push({ name: 'historical', status: 'unexecuted', reason: 'contained CI cannot claim historical replay' });
    else if (!target) { report.lanes.push({ name: 'historical', status: 'fail', reason: 'full release requires --mosaic-repo PATH; no repository is auto-detected' }); report.ok = false; }
    else {
      const host = await runReleaseLane('historical-host', ['node', 'eval/mosaic/replay-review.mjs', '--target-repo', target, '--out', join(outDir, 'historical', 'host')], env, outDir);
      report.lanes.push(host); if (host.status !== 'pass') report.ok = false;
      if (stopForInterrupt()) return;
      const browser = await runReleaseLane('historical-browser', ['node', 'eval/mosaic/replay-review-browser.mjs', '--target-repo', target, '--out', join(outDir, 'historical', 'browser')], env, outDir);
      report.lanes.push(browser); if (browser.status !== 'pass') report.ok = false;
      if (stopForInterrupt()) return;
    }
  } else report.lanes.push({ name: 'historical', status: 'unexecuted', reason: ci ? 'contained CI cannot claim historical replay' : 'not selected' });
  report.releaseScope = report.ok && requestedScope === 'full' ? 'full' : report.ok && requestedScope === 'contained' ? 'contained' : 'partial';
  write(outDir, report); process.stdout.write(`${report.ok ? 'release checks passed' : 'release checks failed'} (${report.releaseScope})\n`); if (!report.ok) process.exitCode = 1;
}
if (process.argv[1] && import.meta.url === new URL(`file://${process.argv[1]}`).href) main().catch(error => { process.stderr.write(`release-check: ${error.message}\n`); process.exitCode = 2; });
