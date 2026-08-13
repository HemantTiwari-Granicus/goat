/**
 * The single place `-c core.autocrlf=false` gets prepended to a `git`
 * invocation. `git.ts` and `publish.ts` both call `git()` here rather than
 * shelling out on their own, so there is exactly one place to audit for REPO
 * RULES' "pass -c core.autocrlf=false on every git invocation" — a second,
 * independently-written wrapper would be a second place that rule could
 * silently stop holding.
 */
import { GitCommandFailedError } from './errors.js';
import type { ProcessResult, RunProcess } from './types.js';

export const GIT_SAFE_FLAGS = ['-c', 'core.autocrlf=false'] as const;

export async function git(run: RunProcess, cwd: string, args: readonly string[]): Promise<ProcessResult> {
  return run('git', [...GIT_SAFE_FLAGS, ...args], { cwd });
}

export function failGit(args: readonly string[], result: ProcessResult): never {
  throw new GitCommandFailedError(args, result.code, result.stderr);
}
