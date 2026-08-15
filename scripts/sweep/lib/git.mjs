// git-backed facts the sweep needs: where the repo root is, what worktrees
// exist, and whether a diff has whitespace/conflict-marker problems.
//
// `git` is used directly (spawnSync with an argv array, not a shell string)
// everywhere in this file -- it is the one external tool this whole repo
// already depends on, it behaves identically on macOS/Linux/Windows (Git for
// Windows ships the same porcelain), and driving it by argv avoids any
// shell-quoting question entirely.

import { spawnSync } from 'node:child_process';
import { dirname } from 'node:path';

function git(args, cwd) {
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  return {
    ok: r.status === 0 && !r.error,
    status: typeof r.status === 'number' ? r.status : null,
    stdout: (r.stdout ?? '').trim(),
    stderr: (r.stderr ?? '').trim(),
    error: r.error ? String(r.error.message || r.error) : null,
  };
}

/** The root of whichever checkout/worktree `cwd` is inside. */
export function getWorktreeRoot(cwd) {
  const r = git(['rev-parse', '--show-toplevel'], cwd);
  if (!r.ok) {
    throw new Error(`git rev-parse --show-toplevel failed in ${cwd}: ${r.error || r.stderr}`);
  }
  return r.stdout;
}

/** The root of the *main* checkout, even when `cwd` is inside a linked worktree. */
export function getMainCheckoutRoot(cwd) {
  const r = git(['rev-parse', '--git-common-dir'], cwd);
  if (!r.ok) {
    throw new Error(`git rev-parse --git-common-dir failed in ${cwd}: ${r.error || r.stderr}`);
  }
  // --git-common-dir may print an absolute or a cwd-relative path depending
  // on git version; resolve it relative to cwd to normalize either case.
  const gitDir = r.stdout;
  const abs = gitDir.startsWith('/') || /^[A-Za-z]:[\\/]/.test(gitDir) ? gitDir : `${cwd}/${gitDir}`;
  return dirname(abs);
}

/**
 * Parses `git worktree list --porcelain` into a flat list of worktree paths.
 * Never mutates anything -- this is read-only inventory, full stop.
 */
export function listWorktrees(cwd) {
  const r = git(['worktree', 'list', '--porcelain'], cwd);
  if (!r.ok) {
    return { ok: false, error: r.error || r.stderr || `exit ${r.status}`, worktrees: [] };
  }
  const worktrees = [];
  for (const line of r.stdout.split('\n')) {
    if (line.startsWith('worktree ')) {
      worktrees.push({ path: line.slice('worktree '.length).trim() });
    } else if (line.startsWith('branch ') && worktrees.length > 0) {
      worktrees[worktrees.length - 1].branch = line.slice('branch '.length).trim();
    } else if (line === 'bare' && worktrees.length > 0) {
      worktrees[worktrees.length - 1].bare = true;
    } else if (line === 'detached' && worktrees.length > 0) {
      worktrees[worktrees.length - 1].detached = true;
    }
  }
  return { ok: true, error: null, worktrees };
}

/**
 * Runs `git diff [--cached] [ref] --check` (trailing whitespace / conflict
 * markers). Exit 0 = clean. Never stages, commits, or otherwise mutates state.
 *
 * `staged` matters more than it looks: plain `git diff` compares the working
 * tree to the index. A newly-created file that has been `git add`-ed but not
 * modified since shows up as *no* difference under plain `git diff` (working
 * tree === index for that file) -- and an untracked file that was never
 * staged at all is invisible to `git diff` in either mode. `--cached`
 * (staged vs HEAD) is what actually inspects new file content before a first
 * commit; a sweep whose whole purpose is "check what's about to be
 * committed" is checking nothing for brand-new files without it.
 */
export function gitDiffCheck({ cwd, ref, staged = false }) {
  const args = ['diff'];
  if (staged) args.push('--cached');
  if (ref) args.push(ref);
  args.push('--check');
  const r = spawnSync('git', args, { cwd, encoding: 'utf8', windowsHide: true });
  return {
    command: `git ${args.join(' ')}`,
    cwd,
    exitCode: typeof r.status === 'number' ? r.status : null,
    stdout: r.stdout ?? '',
    stderr: r.stderr ?? '',
    spawnError: r.error ? String(r.error.message || r.error) : null,
  };
}
