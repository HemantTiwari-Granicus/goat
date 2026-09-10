#!/usr/bin/env node
/** One-shot checkout-state diagnostic. No browser, oracle, provider, or counter. */
import { createHash } from 'node:crypto';
import { execFileSync, spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const OUT = join(HERE, 'clean-candidate-diagnostic');
const TARGET = '/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1910-codex-calibration-2026-09-10';
const CANDIDATE = 'e10c23e44689e1bc4ca47f35518df485ec8df584';
const FORM = 'packages/mosaic/src/components/Form/Form.tsx';
const FOCUS_TEST = 'packages/mosaic/src/__tests__/components/Form/Form.focusError.test.tsx';
const sha = (path) => createHash('sha256').update(readFileSync(path)).digest('hex');
const git = (...args) => execFileSync('git', ['-C', TARGET, ...args], { encoding: 'utf8' }).trim();

mkdirSync(OUT, { recursive: true });
const original = { head: git('rev-parse', 'HEAD'), status: git('status', '--porcelain') };
if (original.head !== CANDIDATE || original.status !== '') {
  throw new Error(`original target refusal: ${JSON.stringify(original)}`);
}

function run(label, command, args, cwd, timeout) {
  const startedAt = new Date().toISOString();
  const started = Date.now();
  const child = spawnSync(command, args, {
    cwd,
    env: { ...process.env, CI: 'true' },
    encoding: 'utf8',
    timeout,
    maxBuffer: 100 * 1024 * 1024,
  });
  const completedAt = new Date().toISOString();
  writeFileSync(join(OUT, `${label}.stdout.log`), child.stdout ?? '');
  writeFileSync(join(OUT, `${label}.stderr.log`), child.stderr ?? '');
  const result = {
    command: [command, ...args].join(' '),
    cwd,
    startedAt,
    completedAt,
    durationMs: Date.now() - started,
    status: child.status,
    signal: child.signal,
    error: child.error?.message ?? null,
  };
  writeFileSync(join(OUT, `${label}.result.json`), `${JSON.stringify(result, null, 2)}\n`);
  return result;
}

const worktree = mkdtempSync(join(tmpdir(), 'wcag-mosaic-project-test-candidate-'));
let identity = null;
let install = null;
let test = null;
let failure = null;
let cleanup = null;
try {
  const add = run('worktree-add', 'git', ['-C', TARGET, 'worktree', 'add', '--detach', worktree, CANDIDATE], HERE, 60_000);
  if (add.error || add.status !== 0) throw new Error(`worktree add failed: ${JSON.stringify(add)}`);
  const detachedHead = execFileSync('git', ['-C', worktree, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim();
  const detachedStatus = execFileSync('git', ['-C', worktree, 'status', '--porcelain'], { encoding: 'utf8' }).trim();
  if (detachedHead !== CANDIDATE || detachedStatus !== '') {
    throw new Error(`detached identity refusal: head=${detachedHead}, dirty=${JSON.stringify(detachedStatus)}`);
  }
  identity = {
    candidate: CANDIDATE,
    worktree,
    head: detachedHead,
    cleanBeforeInstall: true,
    node: { executable: process.execPath, version: process.version },
    pnpm: {
      executable: execFileSync('which', ['pnpm'], { encoding: 'utf8' }).trim(),
      version: execFileSync('pnpm', ['--version'], { encoding: 'utf8' }).trim(),
    },
    pnpmLockSha256: sha(join(worktree, 'pnpm-lock.yaml')),
    formSha256: sha(join(worktree, FORM)),
    focusTestSha256: sha(join(worktree, FOCUS_TEST)),
  };
  writeFileSync(join(OUT, 'identity.json'), `${JSON.stringify(identity, null, 2)}\n`);
  install = run('frozen-install', 'pnpm', ['install', '--frozen-lockfile'], worktree, 5 * 60_000);
  if (install.error || install.status !== 0) throw new Error(`frozen install failed: ${JSON.stringify(install)}`);
  test = run(
    'project-tests',
    'pnpm',
    ['--filter', '@simpleview/sv-mosaic', 'test'],
    worktree,
    15 * 60_000,
  );
  if (test.error || test.status !== 0) failure = `project tests did not pass: ${JSON.stringify(test)}`;
} catch (error) {
  failure = error instanceof Error ? error.message : String(error);
} finally {
  cleanup = run('worktree-remove', 'git', ['-C', TARGET, 'worktree', 'remove', '--force', worktree], HERE, 60_000);
  rmSync(worktree, { recursive: true, force: true });
  if (cleanup.error || cleanup.status !== 0) {
    failure = `${failure ? `${failure}; ` : ''}cleanup failed: ${JSON.stringify(cleanup)}`;
  }
}

const originalAfter = { head: git('rev-parse', 'HEAD'), status: git('status', '--porcelain') };
if (originalAfter.head !== CANDIDATE || originalAfter.status !== '') {
  failure = `${failure ? `${failure}; ` : ''}original target changed: ${JSON.stringify(originalAfter)}`;
}
const result = {
  schema: 'wcag.mosaic.clean-candidate-project-test/v1',
  identity,
  install,
  test,
  cleanup,
  originalBefore: original,
  originalAfter,
  failure,
  interpretationBoundary:
    'A pass supports a checkout/install-state confound but does not explain the prior timeout or clear the reused-target preflight. A failure is not retried.',
};
writeFileSync(join(OUT, 'result.json'), `${JSON.stringify(result, null, 2)}\n`);
process.stdout.write(`${JSON.stringify({ status: test?.status ?? null, failure, result: join(OUT, 'result.json') })}\n`);
process.exitCode = failure ? 1 : 0;
