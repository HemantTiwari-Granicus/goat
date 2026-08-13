# @wcag-bot/scm-adapter

Step 5 of the product goal, "raise a PR": turns a `PR-READY` outcome from
`@wcag-bot/runner`'s `runTicket` into a branch, a commit, and a PR artifact.

**Local-only by default.** Nothing is pushed anywhere unless a caller opts in.
This repository has no remote and publishing to a real one is a decision
nobody has made — see `DECISIONS` in the project root's session notes.

## The four operations

```
outcome (PR-READY)
   │
   ▼
preparePullRequest(outcome, { ticket })   pure, deterministic
   │  → { branchName, commitMessage, title, body }
   ▼
createFixBranch(repoDir, { baseRef, branchName, files, commitMessage, scope })
   │  → { branch, commit, filesCommitted, previousRef, commitAuthor }
   │  (repoDir's tree must already be patched — this only verifies, scopes, and commits)
   ▼
writePrArtifact(prepared, outPath, meta)   ALWAYS runs — the default output
   │  → { path, bytesWritten }
   ▼
publishDraft(repoDir, prepared, { publish: true, ... })   OPT-IN ONLY
      → { ok: true, prUrl, ... } | { ok: false, kind, reason }
```

1. **`preparePullRequest(outcome, opts)`** — pure rendering. Refuses (throws a
   typed `OutcomeNotReadyError`) on anything that isn't `kind: 'PR-READY'`.
   `opts.ticket` is required: the outcome itself carries no ticket title, URL,
   or WCAG SC — see "The shape gap" below.
2. **`createFixBranch(repoDir, opts)`** — the runner's own design leaves the
   target tree already patched (its step 11 needs to verify the live patch),
   so this package never writes file *content*. It verifies `repoDir` is a
   git work tree, verifies the work tree's dirty files are *exactly*
   `opts.files` (refusing on anything extra — `DirtyTreeOutOfScopeError` — or
   anything claimed but not actually changed — `PatchFilesMissingError`),
   routes the file list through `@wcag-bot/assertion-spec`'s real
   `checkScope()` (imported, never reimplemented), creates the branch, and
   commits. Refuses (typed error) rather than throwing away or stashing
   anything unexpected.
3. **The local artifact** (`writePrArtifact`) — one deterministic markdown
   file, front-matter-ish header plus the rendered body plus the commit
   message. No network. This is the only thing that happens by default.
4. **`publishDraft(repoDir, prepared, opts)`** — opt-in only
   (`opts.publish === true`, re-checked internally rather than trusted from
   the caller). Probes `gh` presence and a configured remote; refuses
   (returns `{ ok: false, kind, reason }`, never throws — this is an ordinary,
   expected outcome in an environment with no remote wired up, not a caller
   error) when either is missing. When both are present: pushes the fix
   branch and runs `gh pr create --draft`. **`--draft` is unconditional** —
   there is no code path that omits it, and there is no merge command
   anywhere in this package.

## Standalone CLI

```
node dist/bin/prepare-pr.js --outcome <file> --repo <dir> --out <file> [--publish]
                             [--base-ref <ref>] [--remote <name>] [--base <branch>]
```

`--outcome` is a small JSON envelope this binary defines (not part of
`@wcag-bot/runner`'s own format), because the outcome alone cannot answer
"which ticket is this":

```json
{
  "outcome": { "kind": "PR-READY", "...": "..." },
  "ticket": { "key": "DMSMVR-4569", "title": "...", "url": "...", "wcagSc": "4.1.2" },
  "baseRef": "optional — defaults to --repo's current HEAD"
}
```

Exit codes (0/1/2 — see `cli.ts` for the full rationale): `0` completed, `1` a
definite refusal (not PR-READY, a git precondition, a publish refusal), `2`
the command was used wrongly (missing flag, unreadable/malformed file).

## The shape gap in `@wcag-bot/runner`'s `PrReady`

Read in full from `packages/runner/src/run.ts` and `types.ts`, not assumed:

- **No ticket title, URL, or WCAG SC anywhere in `Outcome` or `RunResult`.**
  `RunResult.ticket` is the bare key string; the full `RunnerTicket` lives
  only inside `runTicket`'s closure. `preparePullRequest`'s `opts.ticket` is
  where a caller supplies what the outcome cannot.
- **The compiled spec's own WCAG SC is discarded on the happy path.**
  `spec.criterion.wcagSc` is read at step 3 and compared against the ticket's
  claim, but only survives onto the `CRITERION-MISMATCH` escalation — never
  onto `PR-READY`. The PR body renders the *ticket's* claimed SC (from
  `opts.ticket.wcagSc`), not the spec's.
- **`Patch.files` is `{ path, linesChanged }[]` only** — no diff content, no
  hunks. That turns out not to matter here: `createFixBranch` commits
  whatever is already on disk (the runner leaves the tree patched by design),
  so the PR body's "What changed" section comes from `Patch.changes` (the
  fixer's own prose) rather than a reconstructed diff.
- **`Patch.provenance` is no longer a gap.** It is typed
  (`readonly provenance?: PatchProvenance`) on `@wcag-bot/runner`'s `Patch`,
  populated by `@wcag-bot/fix-agent`, and rendered in every PR body.
  `provenance.ts` still reads it defensively at runtime rather than trusting
  the type outright: absent or malformed reads as "unknown author," which
  renders as model-authored — the safe side.

## What this package will not do

- No new npm dependency. `@wcag-bot/assertion-spec` (runtime, for
  `checkScope`) and `@wcag-bot/runner` (devDependency, types only — see
  `packages/codemod/src/runner-adapter.ts` for the precedent) are the only
  two, and both are workspace-internal.
- No credential ever touches disk.
- No merge capability, anywhere, for any provenance.
- No `git stash` — worktrees in this repo share one stash stack.
