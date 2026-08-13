/**
 * Typed refusals.
 *
 * `preparePullRequest` and `createFixBranch` both document a bare success
 * shape (no `ok`/`kind` discriminant) — `{branchName, commitMessage, title,
 * body}` and `{branch, commit, filesCommitted, previousRef}` respectively — so
 * refusal has exactly one channel: throw. That mirrors this repo's own
 * `SpecValidationError` (`@wcag-bot/assertion-spec`), reserved for "anything
 * crossing a trust boundary" — a caller handing this package an escalation, a
 * dirty tree, or a scope violation is exactly that: a precondition the caller
 * was supposed to have checked, not an ordinary business outcome.
 *
 * `publishDraft` is deliberately different — see `publish.ts`. Failing to
 * publish (no `gh`, no remote) is an everyday, expected outcome in an
 * environment where publishing is opt-in and this repo itself has no remote,
 * so it returns a discriminated union rather than throwing, matching
 * `@wcag-bot/runner`'s own `ApplyOutcome`/`RevertOutcome` idiom for the same
 * reason.
 *
 * Every class here carries a stable `code` string (never renamed across a
 * refactor — it is what a catcher branches on) plus whatever structured
 * evidence a triager needs, not just a message.
 */
import type { Escalation, PreviousRef, ScopeViolation } from './types.js';

export abstract class ScmAdapterError extends Error {
  abstract readonly code: string;
}

/** `preparePullRequest` refused: the outcome was not `PR-READY`. */
export class OutcomeNotReadyError extends ScmAdapterError {
  readonly code = 'OUTCOME_NOT_READY';
  readonly kind: Escalation['kind'];
  readonly escalation: Escalation;
  constructor(escalation: Escalation) {
    super(
      `cannot prepare a pull request: the outcome is ${escalation.kind}, not PR-READY, at step ` +
        `${escalation.stepIndex} (${escalation.step}) — ${escalation.summary}. ${escalation.action}`,
    );
    this.name = 'OutcomeNotReadyError';
    this.kind = escalation.kind;
    this.escalation = escalation;
  }
}

/**
 * A `PR-READY` outcome whose own evidence contradicts the guarantee the kind
 * makes — `scope.ok`, `fixed.verdict`, `vacuity.verdict`. Cheap equality
 * checks on evidence the runner already computed, not a re-derivation of any
 * gate's logic; see `render.ts` for exactly which three are checked and why.
 * Should never fire against a real runner output — it exists as the same
 * "trust but verify" backstop this codebase applies everywhere a value is
 * about to become a real PR.
 */
export class InvariantViolationError extends ScmAdapterError {
  readonly code = 'INVARIANT_VIOLATION';
  constructor(message: string) {
    super(`PR-READY outcome failed an internal consistency check: ${message}`);
    this.name = 'InvariantViolationError';
  }
}

export class BranchNameError extends ScmAdapterError {
  readonly code = 'BRANCH_NAME_INVALID';
  constructor(message: string) {
    super(message);
    this.name = 'BranchNameError';
  }
}

export class NotAGitWorkTreeError extends ScmAdapterError {
  readonly code = 'NOT_A_GIT_WORK_TREE';
  readonly repoDir: string;
  constructor(repoDir: string, detail: string) {
    super(`${repoDir} is not a git work tree: ${detail}`);
    this.name = 'NotAGitWorkTreeError';
    this.repoDir = repoDir;
  }
}

/** `files` was empty. A patch that touches nothing never gets to call itself a commit. */
export class EmptyPatchError extends ScmAdapterError {
  readonly code = 'EMPTY_PATCH';
  constructor() {
    super('createFixBranch was given zero files — a patch that changes nothing has nothing to commit');
    this.name = 'EmptyPatchError';
  }
}

/** A file `outcome.patch` claims was touched is not on disk, or git records no change to it. */
export class PatchFilesMissingError extends ScmAdapterError {
  readonly code = 'PATCH_FILES_NOT_ON_DISK';
  readonly missing: readonly string[];
  constructor(missing: readonly string[]) {
    super(
      `the patch claims ${missing.length} file(s) were changed, but the work tree shows no change ` +
        `for: ${missing.join(', ')}. Either the patch was never written, was reverted, or repoDir is ` +
        `not the tree the fixer wrote to.`,
    );
    this.name = 'PatchFilesMissingError';
    this.missing = missing;
  }
}

/**
 * The work tree has changes outside the patch's own file list. `git add` is
 * path-scoped and would not itself sweep these in, but a change already
 * staged before this call runs *would* ride along on `git commit` (which
 * commits the whole index, not just what this call added) — so this refuses
 * rather than committing something nobody asked for. Never resolved by
 * stashing: worktrees in this repo share one stash stack.
 */
export class DirtyTreeOutOfScopeError extends ScmAdapterError {
  readonly code = 'DIRTY_TREE_OUT_OF_SCOPE';
  readonly extraFiles: readonly string[];
  constructor(extraFiles: readonly string[]) {
    super(
      `the work tree has ${extraFiles.length} change(s) outside the patch's file list, which would ` +
        `be swept into this commit: ${extraFiles.join(', ')}. Commit or revert them yourself first — ` +
        `this package will not stash or discard anything.`,
    );
    this.name = 'DirtyTreeOutOfScopeError';
    this.extraFiles = extraFiles;
  }
}

/** `checkScope` (imported, not reimplemented) said no. */
export class ScopeRefusedError extends ScmAdapterError {
  readonly code = 'SCOPE_REFUSED';
  readonly violations: readonly ScopeViolation[];
  readonly reasons: readonly string[];
  constructor(violations: readonly ScopeViolation[], reasons: readonly string[]) {
    super(`checkScope refused this patch: ${reasons.join('; ')}`);
    this.name = 'ScopeRefusedError';
    this.violations = violations;
    this.reasons = reasons;
  }
}

export class BranchAlreadyExistsError extends ScmAdapterError {
  readonly code = 'BRANCH_ALREADY_EXISTS';
  readonly branch: string;
  constructor(branch: string) {
    super(
      `branch ${branch} already exists. Branch names are deterministic (ticket + rule), so a second ` +
        `run for the same ticket lands here on purpose — this package will not force-overwrite or ` +
        `silently reuse it. Delete it or pick a different name if it is stale.`,
    );
    this.name = 'BranchAlreadyExistsError';
    this.branch = branch;
  }
}

/** After staging, the index did not contain exactly the intended files. Defensive; should not fire. */
export class StagingMismatchError extends ScmAdapterError {
  readonly code = 'STAGING_MISMATCH';
  readonly expected: readonly string[];
  readonly staged: readonly string[];
  constructor(expected: readonly string[], staged: readonly string[]) {
    super(
      `after 'git add', the index holds {${staged.join(', ')}} but the patch names ` +
        `{${expected.join(', ')}} — refusing to commit a mismatch between what was asked for and what ` +
        `is actually staged.`,
    );
    this.name = 'StagingMismatchError';
    this.expected = expected;
    this.staged = staged;
  }
}

/** A `git` subprocess exited non-zero (or could not be launched) at a step this package cannot recover from. */
export class GitCommandFailedError extends ScmAdapterError {
  readonly code = 'GIT_COMMAND_FAILED';
  readonly command: readonly string[];
  readonly exitCode: number | null;
  readonly stderr: string;
  constructor(command: readonly string[], exitCode: number | null, stderr: string) {
    super(`git ${command.join(' ')} failed (exit ${exitCode ?? 'launch failed'}): ${stderr.trim() || '(no stderr)'}`);
    this.name = 'GitCommandFailedError';
    this.command = command;
    this.exitCode = exitCode;
    this.stderr = stderr;
  }
}

function describePreviousRef(ref: PreviousRef): string {
  return ref.kind === 'branch' ? `branch '${ref.name}'` : `detached HEAD at ${ref.commit}`;
}

/**
 * A step AFTER `git checkout -b` (add, the staging check, commit, or the
 * final `rev-parse HEAD`) failed — most commonly a pre-commit hook (husky /
 * lint-staged, i.e. most real repos) rejecting the patch. `createFixBranch`
 * already moved HEAD off `previousRef` by the time any of these can fail, so
 * leaving the throw unhandled would strand the caller on the bot's
 * half-finished branch with no record of where they came from.
 *
 * `createFixBranch` responds by attempting `git checkout <previousRef>`
 * before throwing this — but a restore attempt is itself a git command that
 * can fail (a dirty tree, a second concurrent process, ...), so this never
 * assumes it worked. Both facts are carried explicitly, never implied:
 * `restored` and, when it is `false`, `restoreError` verbatim. "A writer
 * that reports success must say what it wrote" (CLAUDE.md) applies to an
 * un-writer just the same — a restore that claims success must have actually
 * moved HEAD, and one that failed must say so rather than go silent.
 *
 * The branch `createFixBranch` created is deliberately left in place either
 * way and is never deleted here — it may hold staged evidence (the patch,
 * the attempted commit) a triager needs, and this package does not destroy
 * work to tidy up after itself.
 */
export class PostCheckoutStepFailedError extends ScmAdapterError {
  readonly code = 'POST_CHECKOUT_STEP_FAILED';
  readonly branch: string;
  readonly previousRef: PreviousRef;
  /** Whether `git checkout <previousRef>` succeeded after the triggering failure. */
  readonly restored: boolean;
  /** The restore's own failure, verbatim — present exactly when `restored` is `false`. */
  readonly restoreError: string | undefined;

  constructor(info: {
    readonly branch: string;
    readonly previousRef: PreviousRef;
    readonly cause: unknown;
    readonly restored: boolean;
    readonly restoreError?: string;
  }) {
    const causeMessage = info.cause instanceof Error ? info.cause.message : String(info.cause);
    const target = describePreviousRef(info.previousRef);
    const restoreMessage = info.restored
      ? `The work tree was switched back to ${target}.`
      : `Switching back to ${target} ALSO failed (${info.restoreError ?? 'unknown error'}) — the work tree is ` +
        `still on ${info.branch}. Switch back manually.`;
    super(
      `createFixBranch failed on ${info.branch} after 'checkout -b' had already run: ${causeMessage} ` +
        `The branch was left in place (it may hold staged evidence) and was never deleted. ${restoreMessage}`,
    );
    this.name = 'PostCheckoutStepFailedError';
    this.branch = info.branch;
    this.previousRef = info.previousRef;
    this.restored = info.restored;
    this.restoreError = info.restoreError;
    if (info.cause !== undefined) this.cause = info.cause;
  }
}
