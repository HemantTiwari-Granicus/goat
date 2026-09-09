/**
 * The vocabulary of the SCM adapter — step 5, "raise a PR".
 *
 * `@wcag-bot/runner` is a **devDependency**: types only, no runtime import, no
 * cycle. `@wcag-bot/codemod`'s `runner-adapter.ts` set this precedent — Track A
 * froze `Outcome`/`PrReady` as the contract Tracks B and C build against, and
 * importing the real types (rather than restating them) means the compiler
 * checks this package against that contract on every build instead of a comment
 * doing it. Nothing here reaches past those types into the runner's internals.
 *
 * ### The shape gap this file works around
 *
 * `PrReady` (packages/runner/src/types.ts) carries the compiled key, the spec
 * id, params, the patch, and every gate's evidence — but it carries **no ticket
 * title, no ticket URL, and no WCAG SC**. `RunResult.ticket` is the bare key
 * string; the full `RunnerTicket` (title/url/wcagSc) lives only inside
 * `runTicket`'s closure and is never attached to the outcome. `spec.criterion`
 * (the compiled template's own WCAG SC) is read at `run.ts` step 3 and then
 * discarded — it survives only on the `CRITERION-MISMATCH` escalation, never on
 * `PR-READY`. Verified by reading `run.ts` in full, not assumed.
 *
 * That is a real gap in the frozen contract, not a design choice of this
 * package: a PR body cannot say what ticket it is for using the outcome alone.
 * `PreparePullRequestOptions.ticket` is where the caller supplies what the
 * outcome cannot — required, because a PR with no identifiable ticket is not a
 * safe default to paper over (REPO RULES: "optional with a safe-looking default
 * is a defect smell").
 *
 * ### Provenance — typed and real
 *
 * `Patch.provenance` is a real, typed field on `@wcag-bot/runner`'s `Patch`
 * (`provenance?: PatchProvenance`), populated by `@wcag-bot/fix-agent`.
 * `readProvenance` (`provenance.ts`) still reads it defensively at runtime
 * rather than trusting the type outright: absent or malformed reads as
 * "unknown author," which renders as model-authored — the safe side, stated
 * in the PR body.
 */
import type {
  AssertionEvidence,
  Escalation,
  EscalationKind,
  Outcome,
  Patch as RunnerPatch,
  PrReady,
  RegressionEvidence,
  ResolvedParam,
  ResolvedParams,
  ScopeEvidence,
  TestHookEvidence,
  TestHookReference,
  VerdictEvidence,
} from '@wcag-bot/runner';
import type { PatchFile, Scope, ScopeViolation } from '@wcag-bot/assertion-spec';

export type {
  AssertionEvidence,
  Escalation,
  EscalationKind,
  Outcome,
  PrReady,
  RegressionEvidence,
  ResolvedParam,
  ResolvedParams,
  ScopeEvidence,
  TestHookEvidence,
  TestHookReference,
  VerdictEvidence,
};
export type { RunnerPatch };

/**
 * What the runner's outcome cannot supply. **Only `key` is required** — it is
 * the one field `branchName`/`commitMessage` cannot do without. `title`,
 * `url` and `wcagSc` are rendered when given and are explicitly stated as
 * absent when not — never guessed, never silently omitted without saying so.
 */
export interface TicketMeta {
  readonly key: string;
  readonly title?: string;
  readonly url?: string;
  /** The ticket's own claimed WCAG SC — distinct from, and not cross-checked against, the compiled spec's. */
  readonly wcagSc?: string;
}

export interface PreparePullRequestOptions {
  readonly ticket: TicketMeta;
}

/**
 * Pure rendering output. Byte-reproducible for the same `(outcome, opts)` —
 * no wall-clock, no random id, no object-iteration-order dependence (every
 * map this package reads is sorted before it is rendered).
 */
export interface PreparedPullRequest {
  readonly branchName: string;
  readonly commitMessage: string;
  readonly title: string;
  readonly body: string;
}

/* ------------------------------------------------------------------------- *
 * createFixBranch
 * ------------------------------------------------------------------------- */

/**
 * `scope` is not in the brief's shorthand signature
 * `{baseRef, branchName, files, commitMessage}`, but `checkScope` — which
 * HANDOFF requires this package to call, never reimplement — takes one, and a
 * silently-invented default here is exactly the "optional with a safe-looking
 * default" smell REPO RULES forbids. Reconstruct it from a `PrReady.scope`
 * (`ScopeEvidence`) with `scopeFromEvidence` (`render.ts`) rather than passing
 * the raw `Scope` a second, undocumented way.
 */
export interface CreateFixBranchOptions {
  readonly baseRef: string;
  readonly branchName: string;
  readonly files: readonly PatchFile[];
  readonly commitMessage: string;
  readonly scope: Scope;
  /**
   * Commit identity. Optional because git commits categorically need one and a
   * real target repo's ambient `user.name`/`user.email` is the ordinary source
   * — but an automated PR bot committing under an unlabelled human identity is
   * its own hazard, so the default below is an explicit, clearly-bot-labelled
   * identity rather than silently inheriting whatever the host happens to have
   * configured (or failing outright in a CI-less sandbox with none at all).
   * Always echoed back in the result, so nothing about who authored the commit
   * is left unstated.
   */
  readonly commitAuthor?: CommitIdentity;
  /** Injectable for tests. Defaults to a real `child_process.spawn`. */
  readonly runProcess?: RunProcess;
}

export interface CommitIdentity {
  readonly name: string;
  readonly email: string;
}

export const DEFAULT_COMMIT_IDENTITY: CommitIdentity = {
  name: 'wcag-fix-bot',
  email: 'wcag-fix-bot@users.noreply.github.com',
};

/** Where HEAD pointed before `createFixBranch` moved it — always recorded, never silently lost. */
export type PreviousRef =
  | { readonly kind: 'branch'; readonly name: string }
  | { readonly kind: 'detached'; readonly commit: string };

export interface CreateFixBranchResult {
  readonly branch: string;
  readonly commit: string;
  readonly filesCommitted: readonly string[];
  readonly previousRef: PreviousRef;
  readonly commitAuthor: CommitIdentity;
}

/* ------------------------------------------------------------------------- *
 * Local PR artifact
 * ------------------------------------------------------------------------- */

export interface ArtifactMeta {
  readonly ticket: TicketMeta;
  readonly compileKey: string;
  readonly specId: string;
  readonly provenance: string;
}

export interface WriteArtifactResult {
  readonly path: string;
  readonly bytesWritten: number;
}

/* ------------------------------------------------------------------------- *
 * publishDraft
 * ------------------------------------------------------------------------- */

export interface PublishOptions {
  /** The explicit opt-in. Anything else — including an absent field — refuses without probing anything. */
  readonly publish: true;
  /** Defaults to `origin`. */
  readonly remote?: string;
  /** `gh pr create --base`. Omitted lets `gh` infer the repo's default branch — its own documented behaviour, not a guess of this package's. */
  readonly base?: string;
  /**
   * The GitHub owner the branch was pushed to, when that is not the repository
   * `gh` resolves from `cwd` — i.e. a fork.
   *
   * `gh pr create --head <branch>` looks for the branch on the resolved
   * repository. Pushing to a fork and then asking for a same-repo head is a
   * `gh` error, not a wrong PR, so this was a refusal rather than a hazard —
   * but it made the ordinary contributor flow (fork, branch, PR upstream)
   * unreachable through this function. With `headOwner` the flag becomes
   * `--head <owner>:<branch>`, which is `gh`'s own documented cross-fork form.
   *
   * It qualifies **only** the `--head` flag. The push refspec stays
   * `<branch>:<branch>` against `remote`, so the guarantee at the top of
   * `publish.ts` — this function pushes the fix branch and nothing else — is
   * unchanged.
   */
  readonly headOwner?: string;
  readonly runProcess?: RunProcess;
}

export type PublishRefusalKind =
  | 'not-requested'
  | 'gh-not-found'
  | 'no-remote'
  | 'branch-mismatch'
  | 'push-failed'
  | 'gh-pr-create-failed';

export type PublishResult =
  | {
      readonly ok: true;
      readonly prUrl: string;
      readonly remote: string;
      readonly branch: string;
      /** Always `true`. A model-authored patch is never promoted past draft, and this package does not distinguish codemod-authored patches from that rule — see README. */
      readonly draft: true;
    }
  | {
      readonly ok: false;
      readonly kind: PublishRefusalKind;
      readonly reason: string;
      readonly detail?: Readonly<Record<string, unknown>>;
    };

/* ------------------------------------------------------------------------- *
 * Process spawning — the one seam that touches the outside world
 * ------------------------------------------------------------------------- */

export interface ProcessResult {
  /** `null` means the command could not even be launched (e.g. ENOENT) — never thrown, always reported. */
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export type RunProcess = (
  cmd: string,
  args: readonly string[],
  opts: { readonly cwd: string },
) => Promise<ProcessResult>;

export type { PatchFile, Scope, ScopeViolation };
