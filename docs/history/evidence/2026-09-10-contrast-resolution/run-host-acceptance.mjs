#!/usr/bin/env node
/**
 * One bounded, host-owned MOS-1910 replay after the pinned-axe correction.
 *
 * This evidence runner never invokes a fixer/provider. It first requires the
 * baseline and candidate real project suites to pass, then reserves one of
 * this phase's three host-oracle slots before invoking the production Mosaic
 * acceptance API.
 */
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import {
  appendFileSync,
  closeSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  openSync,
  readFileSync,
  rmSync,
  unlinkSync,
  writeFileSync,
} from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';

import { AXE_ENGINE, VERIFIER_VERSION } from '../../../../packages/a11y-verify/dist/index.js';
import {
  createDefaultDeps,
  parseCliArgs,
  resolveSpec,
  runAcceptance,
} from '../../../../eval/mosaic/lib.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO = resolve(HERE, '../../../..');
const RUN_DIR = join(HERE, 'host-acceptance-run');
const TARGET = '/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1910-codex-calibration-2026-09-10';
const BASELINE = 'd088069214f0b70e2fdd34b506132b81d180d401';
const CANDIDATE = 'e10c23e44689e1bc4ca47f35518df485ec8df584';
const SPEC = resolve(REPO, 'docs/history/evidence/2026-09-10-codex-calibration/MOS-1910/spec.json');
const PARAM_FACTS = resolve(REPO, 'docs/history/evidence/2026-09-10-codex-calibration/MOS-1910/parameter-facts.json');
const NARROW_PARAM_FACTS = resolve(REPO, 'docs/history/evidence/2026-09-10-codex-calibration/MOS-1910/parameter-facts-keyboard-invalid-email.json');
const ACCEPTED_INPUT = resolve(REPO, 'docs/history/evidence/2026-09-10-codex-calibration/MOS-1910/accepted-drive-input.json');
const FORM = 'packages/mosaic/src/components/Form/Form.tsx';
const FOCUS_TEST = 'packages/mosaic/src/__tests__/components/Form/Form.focusError.test.tsx';
const STORY = 'components-form--validators';
const MAX_RUNS = 3;

const sha = (bytes) => createHash('sha256').update(bytes).digest('hex');
const read = (path) => readFileSync(path);
const git = (...args) => execFileSync('git', ['-C', TARGET, ...args], { encoding: 'utf8' }).trim();
const fileSha = (path) => sha(read(path));

mkdirSync(RUN_DIR, { recursive: true });
const lockPath = join(RUN_DIR, 'active.lock');
let lockFd;
try {
  lockFd = openSync(lockPath, 'wx');
  writeFileSync(lockFd, `${JSON.stringify({ pid: process.pid, startedAt: new Date().toISOString() })}\n`);
} catch (error) {
  throw new Error(`host acceptance lock refusal at ${lockPath}: ${error instanceof Error ? error.message : String(error)}`);
}
const releaseLock = () => {
  if (lockFd === undefined) return;
  closeSync(lockFd);
  lockFd = undefined;
  try { unlinkSync(lockPath); } catch {}
};
process.once('exit', releaseLock);

const head = git('rev-parse', 'HEAD');
const dirtyBefore = git('status', '--porcelain');
if (head !== CANDIDATE || dirtyBefore !== '') {
  throw new Error(`target identity refusal: expected clean ${CANDIDATE}, got ${head}, dirty=${JSON.stringify(dirtyBefore)}`);
}

const expectedSpecSha = 'fa965e8c6fb33cb3ccc5fea189f6ca3b3400af89c4a1c9c1bbc88c185da7d737';
const specSha256 = fileSha(SPEC);
if (specSha256 !== expectedSpecSha) {
  throw new Error(`spec identity refusal: expected ${expectedSpecSha}, got ${specSha256}`);
}
const immutableInputs = [
  [PARAM_FACTS, 'fab92f6cee63cc3736a5c226684a9a287883a3f0f8d98f6fc692be64f22b330c'],
  [NARROW_PARAM_FACTS, '2d42e32e71facabdb394aa6c7fb6040d6b8ef4b8f8bab87e12da98e88413d20c'],
  [ACCEPTED_INPUT, 'd130713c18e84a4f231ac4666f5405bec1f9d1feb99932922d92b4630c9b9bea'],
].map(([path, expectedSha256]) => ({ path, expectedSha256, actualSha256: fileSha(path) }));
for (const input of immutableInputs) {
  if (input.actualSha256 !== input.expectedSha256) {
    throw new Error(`input identity refusal for ${input.path}: expected ${input.expectedSha256}, got ${input.actualSha256}`);
  }
}

// Derive the server address from the immutable spec, then run the production
// argument/spec resolver now. This must happen before project tests and before
// reserving a run, so a stale command cannot spend either resource.
const specDocument = JSON.parse(readFileSync(SPEC, 'utf8'));
const harnessUrl = new URL(specDocument?.substrate?.harnessUrl);
if (
  harnessUrl.protocol !== 'http:' ||
  harnessUrl.hostname !== 'localhost' ||
  harnessUrl.pathname !== '/iframe.html' ||
  harnessUrl.searchParams.get('id') !== STORY ||
  harnessUrl.searchParams.get('viewMode') !== 'story' ||
  [...harnessUrl.searchParams.keys()].some((key) => key !== 'id' && key !== 'viewMode')
) {
  throw new Error(`spec harness URL refusal: ${harnessUrl.href}`);
}
const PORT = Number(harnessUrl.port);
if (!Number.isSafeInteger(PORT) || PORT !== 10021) {
  throw new Error(`spec port refusal: expected frozen port 10021, got ${JSON.stringify(harnessUrl.port)}`);
}
const opts = parseCliArgs([
  '--target-repo', TARGET,
  '--story', STORY,
  '--spec', SPEC,
  '--baseline-ref', BASELINE,
  '--fix-ref', CANDIDATE,
  '--port', String(PORT),
]);
const resolvedSpec = resolveSpec(opts);
if (resolvedSpec.specId !== specDocument.specId) {
  throw new Error(`production spec resolution changed specId: expected ${specDocument.specId}, got ${resolvedSpec.specId}`);
}
const portProbe = spawnSync('lsof', ['-nP', `-iTCP:${PORT}`, '-sTCP:LISTEN'], { encoding: 'utf8' });
writeFileSync(join(RUN_DIR, 'port-preflight.stdout.log'), portProbe.stdout ?? '');
writeFileSync(join(RUN_DIR, 'port-preflight.stderr.log'), portProbe.stderr ?? '');
writeFileSync(
  join(RUN_DIR, 'port-preflight.result.json'),
  `${JSON.stringify({ port: PORT, harnessUrl: harnessUrl.href, status: portProbe.status, signal: portProbe.signal, error: portProbe.error?.message ?? null }, null, 2)}\n`,
);
// lsof exits 1 when the selection has no matching listener.
if (portProbe.error || portProbe.status !== 1) {
  throw new Error(`port ${PORT} is not proven free: status=${portProbe.status}, error=${portProbe.error?.message ?? 'none'}`);
}

const expectedAxeEngine = {
  name: 'axe-core',
  version: '4.13.0',
  sourceSha256: '21f1c9ce363ff394c7064446c787b99d21a7bb5332422cb6a5fda6bbfaff5be5',
};
const expectedVerifierVersion = 'oracle-46092af7fabe';
if (JSON.stringify(AXE_ENGINE) !== JSON.stringify(expectedAxeEngine)) {
  throw new Error(`axe engine identity refusal: expected ${JSON.stringify(expectedAxeEngine)}, got ${JSON.stringify(AXE_ENGINE)}`);
}
if (VERIFIER_VERSION !== expectedVerifierVersion) {
  throw new Error(`verifier identity refusal: expected ${expectedVerifierVersion}, got ${VERIFIER_VERSION}`);
}

function runLogged(label, command, args, cwd, timeout) {
  const execution = spawnSync(command, args, {
    cwd,
    env: { ...process.env, CI: 'true' },
    encoding: 'utf8',
    timeout,
    maxBuffer: 100 * 1024 * 1024,
  });
  writeFileSync(join(RUN_DIR, `${label}.stdout.log`), execution.stdout ?? '');
  writeFileSync(join(RUN_DIR, `${label}.stderr.log`), execution.stderr ?? '');
  const result = {
    command: [command, ...args].join(' '),
    cwd,
    status: execution.status,
    signal: execution.signal,
    error: execution.error?.message ?? null,
  };
  writeFileSync(join(RUN_DIR, `${label}.result.json`), `${JSON.stringify(result, null, 2)}\n`);
  return result;
}

const baselineWorktree = mkdtempSync(join(tmpdir(), 'wcag-mosaic-project-test-baseline-'));
let baselineProjectTestResult;
try {
  const add = runLogged(
    'baseline-worktree-add',
    'git',
    ['-C', TARGET, 'worktree', 'add', '--detach', baselineWorktree, BASELINE],
    REPO,
    60_000,
  );
  if (add.error || add.status !== 0) throw new Error(`baseline worktree add failed: ${JSON.stringify(add)}`);
  const install = runLogged(
    'baseline-project-install',
    'pnpm',
    ['install', '--frozen-lockfile'],
    baselineWorktree,
    5 * 60_000,
  );
  if (install.error || install.status !== 0) throw new Error(`baseline install failed: ${JSON.stringify(install)}`);
  baselineProjectTestResult = runLogged(
    'baseline-project-tests',
    'pnpm',
    ['--filter', '@simpleview/sv-mosaic', 'test'],
    baselineWorktree,
    15 * 60_000,
  );
  if (baselineProjectTestResult.error || baselineProjectTestResult.status !== 0) {
    throw new Error(`baseline project tests did not pass: ${JSON.stringify(baselineProjectTestResult)}`);
  }
} finally {
  const removal = runLogged(
    'baseline-worktree-remove',
    'git',
    ['-C', TARGET, 'worktree', 'remove', '--force', baselineWorktree],
    REPO,
    60_000,
  );
  rmSync(baselineWorktree, { recursive: true, force: true });
  if (removal.error || removal.status !== 0) {
    throw new Error(`baseline worktree cleanup failed: ${JSON.stringify(removal)}`);
  }
}

const candidateWorktree = mkdtempSync(join(tmpdir(), 'wcag-mosaic-project-test-candidate-'));
let candidateProjectTestResult;
try {
  const add = runLogged(
    'candidate-worktree-add',
    'git',
    ['-C', TARGET, 'worktree', 'add', '--detach', candidateWorktree, CANDIDATE],
    REPO,
    60_000,
  );
  if (add.error || add.status !== 0) throw new Error(`candidate worktree add failed: ${JSON.stringify(add)}`);
  const install = runLogged(
    'candidate-project-install',
    'pnpm',
    ['install', '--frozen-lockfile'],
    candidateWorktree,
    5 * 60_000,
  );
  if (install.error || install.status !== 0) throw new Error(`candidate install failed: ${JSON.stringify(install)}`);
  candidateProjectTestResult = runLogged(
    'candidate-project-tests',
    'pnpm',
    ['--filter', '@simpleview/sv-mosaic', 'test'],
    candidateWorktree,
    15 * 60_000,
  );
  if (candidateProjectTestResult.error || candidateProjectTestResult.status !== 0) {
    throw new Error(`candidate project tests did not pass: ${JSON.stringify(candidateProjectTestResult)}`);
  }
} finally {
  const removal = runLogged(
    'candidate-worktree-remove',
    'git',
    ['-C', TARGET, 'worktree', 'remove', '--force', candidateWorktree],
    REPO,
    60_000,
  );
  rmSync(candidateWorktree, { recursive: true, force: true });
  if (removal.error || removal.status !== 0) {
    throw new Error(`candidate worktree cleanup failed: ${JSON.stringify(removal)}`);
  }
}
const dirtyAfterTests = git('status', '--porcelain');
if (dirtyAfterTests !== '') {
  throw new Error(`project tests changed the target worktree: ${JSON.stringify(dirtyAfterTests)}`);
}

const counterPath = join(RUN_DIR, 'oracle-runs.count');
let spent = 0;
if (existsSync(counterPath)) {
  const raw = readFileSync(counterPath, 'utf8').trim();
  if (!/^\d+$/.test(raw)) throw new Error(`invalid host oracle counter ${JSON.stringify(raw)}`);
  spent = Number(raw);
}
if (!Number.isSafeInteger(spent) || spent < 0 || spent >= MAX_RUNS) {
  throw new Error(`host oracle cap spent: ${spent} of ${MAX_RUNS}`);
}
const attempt = spent + 1;
writeFileSync(counterPath, `${attempt}\n`);
const startedAt = new Date().toISOString();
appendFileSync(
  join(RUN_DIR, 'oracle-runs.jsonl'),
  `${JSON.stringify({ attempt, maxRuns: MAX_RUNS, status: 'started', startedAt })}\n`,
);

const provenance = {
  schema: 'wcag.mosaic.host-acceptance-provenance/v1',
  attempt,
  maxRuns: MAX_RUNS,
  startedAt,
  target: {
    path: TARGET,
    baseline: BASELINE,
    candidate: CANDIDATE,
    acceptanceUsesDetachedRefs: true,
    candidateClean: true,
    baselineFormSha256: sha(execFileSync('git', ['-C', TARGET, 'show', `${BASELINE}:${FORM}`])),
    candidateFormSha256: fileSha(join(TARGET, FORM)),
    candidateFocusTestSha256: fileSha(join(TARGET, FOCUS_TEST)),
  },
  spec: { path: SPEC, sha256: specSha256 },
  harness: { url: harnessUrl.href, story: STORY, port: PORT },
  immutableInputs,
  verifier: { version: VERIFIER_VERSION, axeEngine: AXE_ENGINE },
  botFiles: Object.fromEntries(
    [
      'packages/a11y-verify/src/axe-engine.ts',
      'packages/a11y-verify/src/gates/rules.ts',
      'packages/a11y-verify/src/gates/regression.ts',
      'packages/a11y-verify/src/standard-gates.ts',
      'packages/a11y-verify/dist/axe-engine.js',
      'packages/a11y-verify/dist/gates/rules.js',
      'packages/a11y-verify/dist/gates/regression.js',
      'packages/a11y-verify/dist/standard-gates.js',
    ].map((path) => [path, fileSha(resolve(REPO, path))]),
  ),
  projectTests: {
    baseline: baselineProjectTestResult,
    candidate: candidateProjectTestResult,
  },
};
writeFileSync(join(RUN_DIR, `attempt-${String(attempt).padStart(2, '0')}-preflight.json`), `${JSON.stringify(provenance, null, 2)}\n`);

const logs = [];
const deps = createDefaultDeps({
  log(message) {
    const line = String(message);
    logs.push(line);
    process.stderr.write(`${line}\n`);
  },
});

let result;
let invocationError = null;
try {
  result = await runAcceptance(opts, deps);
} catch (error) {
  invocationError = error instanceof Error ? error.message : String(error);
}
const completedAt = new Date().toISOString();
const baselineOutcome = result?.baseline?.raw?.target?.find((outcome) => outcome.assertionId === 'failed-submit-focus');
const candidateOutcome = result?.fix?.raw?.target?.find((outcome) => outcome.assertionId === 'failed-submit-focus');
const baselineEngine = result?.baseline?.regressionScan?.engine;
const candidateEngine = result?.fix?.regressionScan?.engine;
const integrityFailures = [];
if (invocationError) integrityFailures.push(`acceptance threw: ${invocationError}`);
if (result?.baseline?.raw?.verifierVersion !== VERIFIER_VERSION) integrityFailures.push('baseline verifier identity mismatch');
if (result?.fix?.raw?.verifierVersion !== VERIFIER_VERSION) integrityFailures.push('candidate verifier identity mismatch');
if (JSON.stringify(baselineEngine) !== JSON.stringify(AXE_ENGINE)) integrityFailures.push('baseline axe engine identity mismatch');
if (JSON.stringify(candidateEngine) !== JSON.stringify(AXE_ENGINE)) integrityFailures.push('candidate axe engine identity mismatch');
if (baselineOutcome?.status !== 'fail') integrityFailures.push(`baseline focus outcome was ${baselineOutcome?.status ?? 'missing'}, expected fail`);
if (candidateOutcome?.status !== 'pass') integrityFailures.push(`candidate focus outcome was ${candidateOutcome?.status ?? 'missing'}, expected pass`);
if (git('rev-parse', 'HEAD') !== CANDIDATE || git('status', '--porcelain') !== '') {
  integrityFailures.push('target identity or cleanliness changed during acceptance');
}

const payload = {
  ...provenance,
  completedAt,
  invocationError,
  result,
  observed: {
    baselineFocus: baselineOutcome ?? null,
    candidateFocus: candidateOutcome ?? null,
    baselineEngine: baselineEngine ?? null,
    candidateEngine: candidateEngine ?? null,
  },
  integrityFailures,
  logs,
};
const rawPath = join(RUN_DIR, `attempt-${String(attempt).padStart(2, '0')}-raw.json`);
writeFileSync(rawPath, `${JSON.stringify(payload, null, 2)}\n`);
appendFileSync(
  join(RUN_DIR, 'oracle-runs.jsonl'),
  `${JSON.stringify({ attempt, maxRuns: MAX_RUNS, status: 'completed', startedAt, completedAt, resultCode: result?.code ?? null, integrityFailures, rawPath })}\n`,
);
process.stdout.write(`${JSON.stringify({ attempt, resultCode: result?.code ?? null, integrityFailures, rawPath })}\n`);
process.exitCode = integrityFailures.length > 0 ? 8 : result.code;
