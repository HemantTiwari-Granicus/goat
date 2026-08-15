import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { execFileSync } from 'node:child_process';
import { runSuiteCheck, runExecCheck, runGitDiffCheck } from '../lib/checks.mjs';

let workDir;

beforeAll(() => {
  workDir = mkdtempSync(join(tmpdir(), 'sweep-checks-'));
});

afterAll(() => {
  rmSync(workDir, { recursive: true, force: true });
});

describe('runSuiteCheck', () => {
  it('PASSES when the exact passing count is reported and exit code is 0', () => {
    const check = {
      id: 's1', type: 'suite',
      command: `node -e "console.log('Tests  3 passed (3)')"`,
      expectedPassing: 3,
    };
    const r = runSuiteCheck(check, { repoRoot: workDir });
    expect(r.pass).toBe(true);
    expect(r.actual.passing).toBe(3);
  });

  it('RED: FAILS when the actual passing count differs from expected', () => {
    const check = {
      id: 's2', type: 'suite',
      command: `node -e "console.log('Tests  3 passed (3)')"`,
      expectedPassing: 4, // deliberately wrong
    };
    const r = runSuiteCheck(check, { repoRoot: workDir });
    expect(r.pass).toBe(false);
    expect(r.actual.passing).toBe(3);
    expect(r.reason).toMatch(/3 !== expected 4/);
  });

  it('RED: FAILS when the command exits 0 but prints no parseable passing count (the "ran zero tests, exit 0" trap)', () => {
    const check = {
      id: 's3', type: 'suite',
      // Deliberately exits 0 while printing nothing resembling a vitest
      // "Tests N passed (N)" summary -- this is this repo's own recorded
      // failure shape: "a CI job that passed having run zero tests."
      command: `node -e "console.log('nothing to see here')"`,
      expectedPassing: 3,
    };
    const r = runSuiteCheck(check, { repoRoot: workDir });
    expect(r.pass).toBe(false);
    expect(r.actual.parsed).toBe(false);
    expect(r.reason).toMatch(/no numeric "Tests \.\.\. passed" line/);
  });

  it('RED: FAILS on a non-zero exit even when the passing count happens to match (new failures alongside old passes)', () => {
    const check = {
      id: 's4', type: 'suite',
      command: `node -e "console.log('Tests  3 passed (3)'); process.exit(1)"`,
      expectedPassing: 3,
    };
    const r = runSuiteCheck(check, { repoRoot: workDir });
    expect(r.pass).toBe(false);
    expect(r.reason).toMatch(/exit code 1/);
  });

  it('sums across multiple "Tests" lines in one combined output, matching real multi-package pnpm output shape', () => {
    const check = {
      id: 's5', type: 'suite',
      command: `node -e "console.log('pkgA test:       Tests  2 passed (2)'); console.log('pkgB test:       Tests  5 passed (5)')"`,
      expectedPassing: 7,
    };
    const r = runSuiteCheck(check, { repoRoot: workDir });
    expect(r.pass).toBe(true);
  });
});

describe('runExecCheck', () => {
  it('PASSES when exit code matches expected', () => {
    const r = runExecCheck({ id: 'e1', type: 'exec', command: 'node -e "process.exit(0)"', expectedExitCode: 0 }, { repoRoot: workDir });
    expect(r.pass).toBe(true);
  });

  it('RED: a nonexistent command is NOT silently treated as a pass (command-not-found must not masquerade as exit 0)', () => {
    const r = runExecCheck(
      { id: 'e2', type: 'exec', command: 'this-command-does-not-exist-anywhere-xyz123', expectedExitCode: 0 },
      { repoRoot: workDir },
    );
    expect(r.pass).toBe(false);
    expect(r.actual.exitCode).not.toBe(0);
    expect(r.actual.exitCode).not.toBeNull();
  });

  it('RED: exit code mismatch fails even for a "successful" nonzero code', () => {
    const r = runExecCheck({ id: 'e3', type: 'exec', command: 'node -e "process.exit(2)"', expectedExitCode: 0 }, { repoRoot: workDir });
    expect(r.pass).toBe(false);
    expect(r.actual.exitCode).toBe(2);
  });

  it('honours an explicit non-zero expectedExitCode (a check is not hardcoded to only accept 0)', () => {
    const r = runExecCheck({ id: 'e4', type: 'exec', command: 'node -e "process.exit(2)"', expectedExitCode: 2 }, { repoRoot: workDir });
    expect(r.pass).toBe(true);
  });

  it('applies expectedStdoutPattern when present, for oracle-arm style verdict matching', () => {
    const pass = runExecCheck(
      { id: 'e5', type: 'exec', command: `node -e "console.log('VERDICT: PASS')"`, expectedExitCode: 0, expectedStdoutPattern: 'VERDICT: PASS' },
      { repoRoot: workDir },
    );
    expect(pass.pass).toBe(true);

    const fail = runExecCheck(
      { id: 'e6', type: 'exec', command: `node -e "console.log('VERDICT: FAIL')"`, expectedExitCode: 0, expectedStdoutPattern: 'VERDICT: PASS' },
      { repoRoot: workDir },
    );
    expect(fail.pass).toBe(false);
  });
});

describe('runGitDiffCheck', () => {
  let repo;

  beforeAll(() => {
    repo = join(workDir, 'diffcheck-repo');
    mkdirSync(repo, { recursive: true });
    execFileSync('git', ['init', '-q'], { cwd: repo });
    execFileSync('git', ['config', 'user.email', 'sweep-test@example.com'], { cwd: repo });
    execFileSync('git', ['config', 'user.name', 'sweep test'], { cwd: repo });
    writeFileSync(join(repo, 'a.txt'), 'clean file\n');
    execFileSync('git', ['add', '.'], { cwd: repo });
    execFileSync('git', ['commit', '-q', '-m', 'initial'], { cwd: repo });
  });

  it('PASSES (exit 0) on a clean working tree', () => {
    const r = runGitDiffCheck({ id: 'g1', type: 'git-diff-check', expectedExitCode: 0 }, { repoRoot: repo });
    expect(r.pass).toBe(true);
  });

  function resetRepo() {
    // Every check-mutating test resets state both before and after it runs --
    // relying on "the previous test happened to clean up" is exactly the kind
    // of cross-test coupling that produces a false failure reason (caught
    // live: an earlier version of the untracked-file test below failed for
    // the wrong reason because a prior test's dirty `a.txt` was still unstaged).
    execFileSync('git', ['reset', '--hard', '-q', 'HEAD'], { cwd: repo });
    execFileSync('git', ['clean', '-fdq'], { cwd: repo });
  }

  it('RED: FAILS when the working tree has trailing whitespace', () => {
    resetRepo();
    writeFileSync(join(repo, 'a.txt'), 'clean file\ndirty line with trailing space   \n');
    const r = runGitDiffCheck({ id: 'g2', type: 'git-diff-check', expectedExitCode: 0 }, { repoRoot: repo });
    expect(r.pass).toBe(false);
    expect(r.actual.exitCode).not.toBe(0);
    resetRepo();
  });

  it('RED: a brand-new untracked file with trailing whitespace is INVISIBLE to plain (unstaged) git diff --check', () => {
    // This is the gap `staged` exists to close: plain `git diff` compares
    // working tree to the index, and an untracked file is in neither. A
    // sweep meant to catch whitespace problems in files about to be
    // committed for the first time would silently miss them without --cached.
    // Verified directly at the shell before writing this assertion:
    //   git diff --check         -> exit 0 (blind)
    //   git diff --cached --check -> exit 0 too, until the file is `git add`-ed
    resetRepo();
    writeFileSync(join(repo, 'brand-new.txt'), 'trailing space here   \n');
    const r = runGitDiffCheck({ id: 'g3', type: 'git-diff-check', expectedExitCode: 0 }, { repoRoot: repo });
    expect(r.pass).toBe(true); // proves the blind spot exists when staged is not used
    resetRepo();
  });

  it('staged:true catches the same brand-new file once it is staged (git diff --cached --check)', () => {
    resetRepo();
    writeFileSync(join(repo, 'brand-new.txt'), 'trailing space here   \n');
    execFileSync('git', ['add', 'brand-new.txt'], { cwd: repo });
    const r = runGitDiffCheck({ id: 'g4', type: 'git-diff-check', expectedExitCode: 0, staged: true }, { repoRoot: repo });
    expect(r.pass).toBe(false);
    resetRepo();
  });
});
