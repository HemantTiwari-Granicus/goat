/**
 * `createFixBranch` — turn an already-patched work tree into a committed
 * branch. It does not write any file content: PHASE5's runner "ends with the
 * target tree PATCHED by design" (step 11 needs the patch live to verify it),
 * so by the time this runs, `opts.files` are already sitting on disk. This
 * function's job is entirely git plumbing: verify, scope-check, branch,
 * stage, commit — and refuse loudly rather than sweep in anything it was not
 * told about.
 *
 * Cross-platform per REPO RULES: every git invocation goes through one
 * helper that always prepends `-c core.autocrlf=false` (host git config
 * cannot mangle line endings underneath this package) and always passes an
 * argv array with `shell: false` (a title or path containing a space or a
 * shell metacharacter is never reinterpreted).
 */
import { checkScope } from '@wcag-bot/assertion-spec';
import { assertBranchNameSafe } from './branch-name.js';
import {
  BranchAlreadyExistsError,
  DirtyTreeOutOfScopeError,
  EmptyPatchError,
  NotAGitWorkTreeError,
  PatchFilesMissingError,
  PostCheckoutStepFailedError,
  ScopeRefusedError,
  StagingMismatchError,
} from './errors.js';
import { git, failGit as fail } from './git-exec.js';
import { realRunProcess } from './process.js';
import {
  DEFAULT_COMMIT_IDENTITY,
  type CreateFixBranchOptions,
  type CreateFixBranchResult,
  type PreviousRef,
  type RunProcess,
} from './types.js';

/** POSIX-normalise a repo-relative path so a Windows separator or a leading `./` cannot cause a false mismatch. */
function normalizeRelPath(path: string): string {
  const parts = path.replace(/\\/g, '/').split('/');
  const out: string[] = [];
  for (const part of parts) {
    if (part === '' || part === '.') continue;
    if (part === '..') out.pop();
    else out.push(part);
  }
  return out.join('/');
}

interface StatusEntry {
  readonly x: string;
  readonly y: string;
  readonly path: string;
  readonly origPath?: string;
}

/**
 * Parse `git status --porcelain=v1 -z --untracked-files=all`.
 *
 * Verified against a real repo rather than trusted from memory (this
 * codebase's own rule for anything whose behaviour is easy to misremember):
 * after the 2-character status code and one space, the CURRENT path is
 * NUL-terminated; when either status character is `R` or `C` (rename/copy) a
 * second NUL-terminated token follows — the ORIGINAL path, in that order
 * (current path first, original second). `-z` also turns off git's C-style
 * quoting of unusual path bytes entirely, so nothing here needs to un-escape
 * a quoted path.
 */
function parsePorcelainZ(raw: string): StatusEntry[] {
  const tokens = raw.split('\0');
  if (tokens.length > 0 && tokens[tokens.length - 1] === '') tokens.pop();
  const entries: StatusEntry[] = [];
  for (let i = 0; i < tokens.length; i++) {
    const tok = tokens[i] ?? '';
    const x = tok.charAt(0);
    const y = tok.charAt(1);
    const path = tok.slice(3);
    if (x === 'R' || x === 'C' || y === 'R' || y === 'C') {
      const orig = tokens[++i] ?? '';
      entries.push({ x, y, path, origPath: orig });
    } else {
      entries.push({ x, y, path });
    }
  }
  return entries;
}

async function resolvePreviousRef(run: RunProcess, repoDir: string): Promise<PreviousRef> {
  const branch = await git(run, repoDir, ['symbolic-ref', '--short', '-q', 'HEAD']);
  const name = branch.stdout.split(/\r?\n/)[0]?.trim();
  if (branch.code === 0 && name) return { kind: 'branch', name };

  // Detached HEAD (or, in principle, an unborn one — `rev-parse HEAD` fails
  // loudly on that instead of returning a misleading empty commit).
  const sha = await git(run, repoDir, ['rev-parse', 'HEAD']);
  if (sha.code !== 0) fail(['rev-parse', 'HEAD'], sha);
  const commit = sha.stdout.split(/\r?\n/)[0]?.trim();
  if (!commit) fail(['rev-parse', 'HEAD'], sha);
  return { kind: 'detached', commit };
}

export async function createFixBranch(
  repoDir: string,
  opts: CreateFixBranchOptions,
): Promise<CreateFixBranchResult> {
  if (opts.files.length === 0) throw new EmptyPatchError();
  assertBranchNameSafe(opts.branchName);

  const run = opts.runProcess ?? realRunProcess;
  const identity = opts.commitAuthor ?? DEFAULT_COMMIT_IDENTITY;

  // 1. verify repoDir is a git work tree.
  const isWorkTree = await git(run, repoDir, ['rev-parse', '--is-inside-work-tree']);
  if (isWorkTree.code !== 0 || isWorkTree.stdout.trim() !== 'true') {
    throw new NotAGitWorkTreeError(
      repoDir,
      isWorkTree.stderr.trim() || isWorkTree.stdout.trim() || 'git rev-parse --is-inside-work-tree did not report true',
    );
  }

  // Recorded before anything can move it — "never switch the user's original
  // branch context without recording what it was."
  const previousRef = await resolvePreviousRef(run, repoDir);

  // 2. verify the patched files match outcome.patch's file list, and that
  //    nothing ELSE in the tree is dirty.
  const patchPaths = opts.files.map((f) => normalizeRelPath(f.path));
  const uniquePatchPaths = new Set(patchPaths);

  const status = await git(run, repoDir, ['status', '--porcelain=v1', '-z', '--untracked-files=all']);
  if (status.code !== 0) fail(['status', '--porcelain=v1', '-z', '--untracked-files=all'], status);
  const entries = parsePorcelainZ(status.stdout);
  const changedPaths = new Set<string>();
  for (const e of entries) {
    changedPaths.add(normalizeRelPath(e.path));
    // A rename's OLD path also disappeared — that is itself a change outside
    // the patch's file list unless the patch names it too.
    if (e.origPath) changedPaths.add(normalizeRelPath(e.origPath));
  }

  const missing = patchPaths.filter((p) => !changedPaths.has(p));
  if (missing.length > 0) throw new PatchFilesMissingError(missing);

  const extra = [...changedPaths].filter((p) => !uniquePatchPaths.has(p)).sort();
  if (extra.length > 0) throw new DirtyTreeOutOfScopeError(extra);

  // 3. route the file list through the EXISTING checkScope() — imported from
  //    @wcag-bot/assertion-spec, never reimplemented (HANDOFF's instruction).
  //    Checked against `patchPaths` — the SAME normalised list `git add`
  //    stages below — never the raw `opts.files`. `checkScope` normalises
  //    internally too, so this cannot change what it admits today, but it
  //    was two independently-hand-written normalisers agreeing by
  //    coincidence rather than by construction: the admitted set and the
  //    staged set must be read off one shared value, not two copies of the
  //    same logic that could silently drift apart.
  const scopeCheckFiles = opts.files.map((f, i) => ({ ...f, path: patchPaths[i] as string }));
  const scopeCheck = checkScope(opts.scope, scopeCheckFiles);
  if (!scopeCheck.ok) throw new ScopeRefusedError(scopeCheck.violations, scopeCheck.reasons);

  // 4. create the branch.
  const created = await git(run, repoDir, ['checkout', '-b', opts.branchName, opts.baseRef]);
  if (created.code !== 0) {
    if (/already exists/i.test(created.stderr)) throw new BranchAlreadyExistsError(opts.branchName);
    fail(['checkout', '-b', opts.branchName, opts.baseRef], created);
  }

  // From here on `repoDir` is no longer on `previousRef` — `checkout -b`
  // already moved it. Any failure in the remaining steps (most commonly a
  // pre-commit hook, husky/lint-staged, rejecting the patch — i.e. most real
  // repos) must not strand the caller on this half-finished bot branch with
  // no record of where they came from, so everything from here to the
  // return is wrapped: on failure, attempt to switch back to `previousRef`
  // and throw `PostCheckoutStepFailedError`, which states BOTH the
  // triggering failure and whether the restore itself worked — never a
  // guess. The branch already created is never deleted: it may hold staged
  // evidence a triager needs.
  try {
    // 5. git add -- <only those files>.
    const added = await git(run, repoDir, ['add', '--', ...patchPaths]);
    if (added.code !== 0) fail(['add', '--', ...patchPaths], added);

    // Verify the index holds exactly the intended files before committing —
    // "a boundary that trusts its caller is a comment" applied to this
    // package's own `add` call, not just to `checkScope`.
    const staged = await git(run, repoDir, ['diff', '--cached', '--name-only', '-z']);
    if (staged.code !== 0) fail(['diff', '--cached', '--name-only', '-z'], staged);
    const stagedPaths = staged.stdout
      .split('\0')
      .filter((s) => s !== '')
      .map(normalizeRelPath)
      .sort();
    const expectedPaths = [...uniquePatchPaths].sort();
    if (stagedPaths.length !== expectedPaths.length || stagedPaths.some((p, i) => p !== expectedPaths[i])) {
      throw new StagingMismatchError(expectedPaths, stagedPaths);
    }

    // 6. commit — path-scoped again with `--`, belt-and-suspenders against a
    //    TOCTOU race between the `add` above and this call.
    const commitArgs = [
      '-c',
      `user.name=${identity.name}`,
      '-c',
      `user.email=${identity.email}`,
      'commit',
      '-m',
      opts.commitMessage,
      '--',
      ...patchPaths,
    ];
    const committed = await git(run, repoDir, commitArgs);
    if (committed.code !== 0) fail(commitArgs, committed);

    const sha = await git(run, repoDir, ['rev-parse', 'HEAD']);
    if (sha.code !== 0) fail(['rev-parse', 'HEAD'], sha);
    const commit = sha.stdout.split(/\r?\n/)[0]?.trim();
    if (!commit) fail(['rev-parse', 'HEAD'], sha);

    return {
      branch: opts.branchName,
      commit,
      filesCommitted: expectedPaths,
      previousRef,
      commitAuthor: identity,
    };
  } catch (err) {
    throw await restoreAndWrapFailure(run, repoDir, opts.branchName, previousRef, err);
  }
}

/**
 * Attempt to switch back to `previousRef` after a post-checkout step failed,
 * then wrap the original failure so the caller learns both facts at once —
 * never left to guess whether it is safe to assume the restore worked.
 * Never throws itself: a failed restore is reported on the returned error,
 * not escalated into a second, uncaught throw racing the first.
 */
async function restoreAndWrapFailure(
  run: RunProcess,
  repoDir: string,
  branch: string,
  previousRef: PreviousRef,
  cause: unknown,
): Promise<PostCheckoutStepFailedError> {
  const target = previousRef.kind === 'branch' ? previousRef.name : previousRef.commit;
  let restored = false;
  let restoreError: string | undefined;
  try {
    const restore = await git(run, repoDir, ['checkout', target]);
    restored = restore.code === 0;
    if (!restored) {
      restoreError = restore.stderr.trim() || `git checkout ${target} exited ${restore.code ?? '(launch failed)'}`;
    }
  } catch (restoreErr) {
    restored = false;
    restoreError = restoreErr instanceof Error ? restoreErr.message : String(restoreErr);
  }
  return new PostCheckoutStepFailedError({
    branch,
    previousRef,
    cause,
    restored,
    ...(restoreError !== undefined ? { restoreError } : {}),
  });
}
