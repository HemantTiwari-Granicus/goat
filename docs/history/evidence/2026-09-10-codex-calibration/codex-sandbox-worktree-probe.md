# Codex sandbox worktree probe — 2026-09-10

## Question

`eval/mosaic/lib.mjs` creates and removes a detached baseline worktree with
`git -C <target> worktree add/remove`. Git writes the common repository's
`.git/worktrees` metadata, which is outside a linked target worktree. The
Codex drive seat currently grants workspace-write, the per-round evidence
directory, and local network; this probe checked whether the installed sandbox
runner can evaluate that exact dependency without calling a model or touching
Mosaic.

## Installed command surface

`codex sandbox macos --help` failed before running a policy:

```
sandbox-exec: execvp() of 'macos' failed: No such file or directory
```

`codex sandbox --help` exposes a generic seatbelt runner with a required
configuration-derived permission profile/state. It does not accept the
`codex exec --sandbox workspace-write` selector. `codex exec --help` confirms
that workspace-write and `--add-dir` are exec options, and that `--add-dir`
means an additional **writable** directory.

## Disposable probe

A disposable Git main checkout and linked detached target worktree were created
under `/tmp/wcag-codex-worktree-probe.mD7ZJb`. From the linked target, the common
Git directory was `/private/tmp/wcag-codex-worktree-probe.mD7ZJb/main/.git`,
outside the target. No arm worktree was created.

Attempting the generic sandbox runner with the obvious profile name did not
start the Git command:

```
codex sandbox -P workspace-write -C <linked-target> --log-denials -- \
  git -C <linked-target> worktree add --detach <arm> HEAD

Error: default_permissions requires a [permissions] table
```

The same error occurred for a harmless `git status` invocation. It is a local
runner-configuration failure before policy evaluation, not evidence that the
Git metadata write is allowed or denied. No model invocation, Mosaic worktree,
or Mosaic Git metadata was touched.

## Result

**INCONCLUSIVE.** The installed standalone sandbox runner cannot reproduce the
policy selected by `codex exec` in this host configuration. The live oracle
must preserve its own add/remove transcript and fail closed on a worktree or
cleanup error. This probe does not justify widening the seat's writable roots
or enabling danger-full access.
