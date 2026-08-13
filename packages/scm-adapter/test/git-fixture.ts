/**
 * Real temp git repos for `git.test.ts` — `mkdtemp`+`os.tmpdir()`, never a
 * hardcoded path, so this suite runs unchanged on macOS/Linux/CI. Every
 * fixture-setup git call passes explicit `-c user.name=... -c
 * user.email=...` (and `-c core.autocrlf=false`, for the same reason
 * `src/git-exec.ts` always does) so a CI-less sandbox with no global git
 * identity configured still runs this suite — REPO RULES' own instruction.
 */
import { execFileSync } from 'node:child_process';
import { chmodSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const TEST_IDENTITY = { 'user.name': 'SCM Adapter Test', 'user.email': 'scm-adapter-test@example.invalid' };

export function execGit(cwd: string, args: readonly string[], configs: Readonly<Record<string, string>> = {}): string {
  const cflags = Object.entries({ 'core.autocrlf': 'false', ...configs }).flatMap(([k, v]) => ['-c', `${k}=${v}`]);
  return execFileSync('git', [...cflags, ...args], { cwd, encoding: 'utf8' });
}

/** A fresh repo with one commit (so `HEAD`/`main` is a valid `baseRef`) and a clean work tree. */
export function initRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wcag-scm-adapter-'));
  execGit(dir, ['init', '-q']);
  execGit(dir, ['commit', '--allow-empty', '-q', '-m', 'init'], TEST_IDENTITY);
  return dir;
}

/** Write a repo-relative file with exact bytes (no text-mode newline translation), creating parent dirs. */
export function writeRepoFile(repoDir: string, relPath: string, content: string | Buffer): void {
  const abs = join(repoDir, relPath);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content);
}

/** Commit a repo-relative file as it exists on disk right now, under the test identity — setup, not the code under test. */
export function commitFile(repoDir: string, relPath: string, message = `add ${relPath}`): void {
  execGit(repoDir, ['add', '--', relPath]);
  execGit(repoDir, ['commit', '-q', '-m', message], TEST_IDENTITY);
}

export function currentBranch(repoDir: string): string {
  return execGit(repoDir, ['symbolic-ref', '--short', '-q', 'HEAD']).trim();
}

export function headCommit(repoDir: string): string {
  return execGit(repoDir, ['rev-parse', 'HEAD']).trim();
}

export function branchExists(repoDir: string, name: string): boolean {
  try {
    execGit(repoDir, ['show-ref', '--verify', '-q', `refs/heads/${name}`]);
    return true;
  } catch {
    return false;
  }
}

/** The exact bytes git recorded for `path` at `ref`, via `git show` in binary mode — no newline translation. */
export function showBlob(repoDir: string, ref: string, path: string): Buffer {
  return execFileSync('git', ['-c', 'core.autocrlf=false', 'show', `${ref}:${path}`], { cwd: repoDir });
}

/**
 * Install a git hook that always rejects — the real-world shape of the
 * round-15 reproduction: husky/lint-staged (i.e. most real repos) reject a
 * commit via a non-zero-exiting `pre-commit` hook. A shebang script rather
 * than relying on the executable bit alone: Git for Windows runs hooks via
 * its bundled shell regardless of the NTFS permission model, so this is the
 * one form that behaves the same on every platform this suite runs on.
 */
export function installFailingHook(repoDir: string, hookName: string): void {
  const hookPath = join(repoDir, '.git', 'hooks', hookName);
  writeFileSync(hookPath, `#!/bin/sh\necho "simulated ${hookName} hook rejection" >&2\nexit 1\n`, 'utf8');
  chmodSync(hookPath, 0o755);
}
