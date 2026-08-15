/**
 * The single place `-c core.autocrlf=false` gets prepended to a `git`
 * invocation, mirroring `@wcag-bot/scm-adapter`'s `src/git-exec.ts` (see
 * `process.ts` for why this is a local copy rather than a workspace
 * dependency). One place to audit for "pass -c core.autocrlf=false on every
 * git invocation" — REPO RULES' cross-platform requirement — rather than a
 * second, independently-written wrapper that could silently stop holding it.
 */
import type { ProcessResult, RunProcess } from './process.js';

export const GIT_SAFE_FLAGS = ['-c', 'core.autocrlf=false'] as const;

export async function git(run: RunProcess, cwd: string, args: readonly string[]): Promise<ProcessResult> {
  return run('git', [...GIT_SAFE_FLAGS, ...args], { cwd });
}
