/**
 * Real temp git repos for the freshness and authoring-only-guard suites.
 *
 * Mirrors `packages/scm-adapter/test/git-fixture.ts`'s idiom exactly (own
 * copy, not imported — see `src/process.ts`'s top comment for why this
 * package takes no workspace dependencies): `mkdtemp`+`os.tmpdir()`, never a
 * hardcoded path, so this suite runs unchanged on macOS/Linux/CI; every
 * fixture-setup git call passes explicit `-c user.name=... -c
 * user.email=...` (and `-c core.autocrlf=false`) so a sandbox with no global
 * git identity configured still runs this suite.
 */
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';

const TEST_IDENTITY = { 'user.name': 'Dossier Test', 'user.email': 'dossier-test@example.invalid' };

export function execGit(cwd: string, args: readonly string[], configs: Readonly<Record<string, string>> = {}): string {
  const cflags = Object.entries({ 'core.autocrlf': 'false', ...configs }).flatMap(([k, v]) => ['-c', `${k}=${v}`]);
  return execFileSync('git', [...cflags, ...args], { cwd, encoding: 'utf8' });
}

/** A fresh repo with one commit (so `HEAD` is a valid revision) and a clean work tree. */
export function initRepo(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wcag-dossier-'));
  execGit(dir, ['init', '-q']);
  execGit(dir, ['commit', '--allow-empty', '-q', '-m', 'init'], TEST_IDENTITY);
  return dir;
}

/** Write a repo-relative file, creating parent dirs as needed. */
export function writeRepoFile(repoDir: string, relPath: string, content: string): void {
  const abs = join(repoDir, relPath);
  mkdirSync(dirname(abs), { recursive: true });
  writeFileSync(abs, content, 'utf8');
}

/** Stage and commit whatever is on disk at `relPath` right now. Returns the new commit's full SHA. */
export function commitFile(repoDir: string, relPath: string, message = `touch ${relPath}`): string {
  execGit(repoDir, ['add', '--', relPath]);
  execGit(repoDir, ['commit', '-q', '-m', message], TEST_IDENTITY);
  return headCommit(repoDir);
}

/** `git rm` a repo-relative file and commit the deletion. Returns the new commit's full SHA. */
export function removeFile(repoDir: string, relPath: string, message = `remove ${relPath}`): string {
  execGit(repoDir, ['rm', '-q', '--', relPath]);
  execGit(repoDir, ['commit', '-q', '-m', message], TEST_IDENTITY);
  return headCommit(repoDir);
}

export function headCommit(repoDir: string): string {
  return execGit(repoDir, ['rev-parse', 'HEAD']).trim();
}

export function cleanupDir(dir: string): void {
  rmSync(dir, { recursive: true, force: true });
}
