# Copy-paste demo: one real ticket, end to end

Everything else under `eval/` is a harness (ten tickets, wired into a script that
builds its own fixer). This directory is the opposite: the smallest thing that
proves the bot works, run through the **real CLI**, the way an adopter would
actually invoke it — no custom script standing in for `wcag run`.

It drives **DMSMVR-4569** (the "+" button ticket CLAUDE.md and
`eval/phase5/run.mjs` both use) through all twelve steps of `packages/runner`'s
`runTicket`, using `@wcag-bot/fix-agent`'s fallback fixer
(`@wcag-bot/fix-agent/fallback` — codemod primary, `cursor-agent` secondary),
and reaches `PR-READY` **without a model call**, because this ticket has a
bounded codemod (`name-card-icon-buttons`).

## The exact working command

From the repo root, after `pnpm install && pnpm build`:

```bash
FIXER=$(node -e "console.log(require('node:url').pathToFileURL(require('node:path').resolve('packages/fix-agent/dist/loadable.js')).href)")
node eval/demo/make-run-input.mjs > /tmp/run-input.json && \
  node packages/cli/dist/cli.js run --input /tmp/run-input.json --fixer "$FIXER"
```

Verified output (step numbers and timing will vary slightly run to run; the
outcome will not). `specId` will also vary — it's a content hash over the
whole compiled spec, and `substrate.harnessUrl` (an absolute path this script
resolves fresh per checkout, above) is part of what gets hashed, so no single
value is correct for every clone:

```
PR-READY — DMSMVR-4569 via act:97a4e1 (spec <specId — varies per checkout path>)
   1 classify    ok        act:97a4e1 (caller-supplied)
   2 resolve     ok        no params to resolve
   3 compile     ok        <specId — varies per checkout path> — SC 4.1.2, 1 assertion(s)
   4 open        ok        file:///.../eval/phase2/fixtures/tickets.html
   5 baseline    ok        FAIL reproduced — hasAccessibleName:fail {"role":"button","name":""}
   6 scan        ok        20 pre-existing finding(s); intendedScope="#t4569" matched 1 element(s)
   7 fix         ok        1 file(s): Notes: named its "+" button "Add Note" (...) [codemod:name-card-icon-buttons]
   8 scope       ok        1 file(s) within containers/** — wrote 1: containers/react/src/fixtures/tickets.html
   9 verify      ok        PASS — hasAccessibleName:pass {"role":"button","name":"Add Note"}
  10 vacuity     ok        unpatched substrate still FAILs — hasAccessibleName:fail {"role":"button","name":""}
  11 regression  ok        G5 clean — no rule's violation count increased outside the intended change (...)
  12 outcome     ok        PR-READY
  ~900ms
```

Exit code `0`. Step 7's `[providers: codemod=patch (codemod:name-card-icon-buttons)]`
(visible with `--json`, or by reading `result.outcome.patch.provenance`) confirms the
codemod primary patched it and the model secondary was never invoked.

`make-run-input.mjs` also prints (to stderr, so it never lands in the JSON) the
exact fixer path and full command for **your** checkout — read that instead of
retyping the block above if you want the simplest possible path.

## Why two files, not one static JSON

`substrate.harnessUrl` and `fixHint.repoRoot` must be **absolute**. There is no
value for either that is correct in a file checked into git and correct on
every machine that clones it, so:

- **`run-input.example.json`** is the real `RunTicketInput` shape — everything
  else in it (`ticket`, `classification`, `targetSelector`, `intendedScope`,
  `scope`, `fixHint.codemod`/`files`/`params`) is a genuine, working value,
  mined from `eval/phase5/run.mjs`'s own `TICKETS` construction for this
  ticket. Only those two fields hold clearly-marked placeholder prose instead
  of a plausible-looking fake path — opening this file and using it directly
  fails loudly (Gate 0's schema rejects a `harnessUrl` that is not a URL at
  all) rather than silently pointing at nothing.
- **`make-run-input.mjs`** is the one place both get resolved for real, via
  `pathToFileURL(...).href` — never a hand-built `file://` string, never a
  `.pathname` round-trip (this checkout's own path, "Wcag bot", contains a
  space; `.pathname` percent-encodes it and double-encodes on the way back).
  Run it, don't hand-edit the example.

## Why it also stages a file, not just two strings

`harnessUrl` (what the baseline reads) and `fixHint.repoRoot` (what actually
gets patched) have to be **two different files**. `wcag run` has no flag to
inject `deps.revertPatch` — `FixerDeps`
(`packages/mcp-server/src/runner-binding.ts`) carries only `fix` /
`applyPatch` / `findTestReferences` — so without two instances, step 10's
vacuity guard would read the fixer having overwritten the very baseline it
re-checks and report `VACUOUS-PASS` on a fix that was real. This is the same
reason `eval/phase5/fixer.mjs` stages a fresh repo copy per ticket instead of
patching the shared fixture in place.

`make-run-input.mjs` stages a fresh copy of `eval/phase2/fixtures/tickets.html`
under `eval/demo/.work/repo/containers/react/src/fixtures/tickets.html` (Apex's
own layout — the codemod's `containers/**` write-boundary scope and the
fixture's section ids assume it) **on every run**, and points `harnessUrl` at
the real, never-written fixture in `eval/phase2/fixtures/`.

## Run it again — regenerate, don't reuse

**Always run both commands together.** `run-input.json` names a *staged*
`repoRoot` that step 8 writes into; reusing yesterday's file points `wcag run`
at an already-fixed file. `name-card-icon-buttons` then correctly finds
nothing left to name and **refuses** — and because a refusal (not a crash)
is exactly what hands a ticket to the model, `createFallbackFixer` calls the
`cursor-agent` secondary next. If `cursor-agent` is not set up for real use in
your environment that call can hang or fail slowly, for reasons that have
nothing to do with this bot. Regenerating first (`make-run-input.mjs` stages a
fresh copy every time) avoids this entirely — it is not an optimisation, it is
required for a second run to mean the same thing as the first.

## Full loop

`full-loop.mjs` chains the four product steps on this machine — fixture pull,
classify, `wcag run`, local PR artifact — without inventing any new package
API. From the repo root, after `pnpm install && pnpm build`:

```bash
# Default: skip the live model (--key act:97a4e1). DMSMVR-4569 has a bounded
# codemod under that key, so the demo reaches PR-READY without cursor-agent.
node eval/demo/full-loop.mjs

# Optional: live model via classify --live (requires cursor-agent on PATH)
node eval/demo/full-loop.mjs --classify
```

What each stage calls:

1. **pull** — `packages/jira-adapter/dist/bin/pull.js` against
   `eval/phase1/tickets`, key `DMSMVR-4569`, base URL `https://jira.granicus.com`.
2. **classify** — default bakes `--key act:97a4e1` into the run input (see
   `--help` for why). `--classify` runs
   `wcag classify --live --ticket-key DMSMVR-4569 --ticket <t>` (createCursorInvoker:
   `--mode ask`, timeout, empty scratch cwd).
3. **run** — regenerates input via `make-run-input.mjs` (never reuse a stale
   file), inits a nested git repo in the staged tree so prepare-pr has a work
   tree, then `wcag run --input … --fixer <file-URL to fix-agent/loadable.js> --json`.
4. **prepare-pr** — wraps the JSON outcome as `{ outcome, ticket }` and runs
   `packages/scm-adapter/dist/bin/prepare-pr.js` against the staged repo, writing
   `pr.md` under a fresh `os.tmpdir()` work directory (path printed).

Exit `0` only when every stage succeeds; otherwise the first failing stage's
code. The summary block names every artifact. Do not pin a `specId` from the
transcript — it hashes absolute paths and varies per checkout by design.

## What's next (not exercised by the short command above)

A `PR-READY` outcome is exactly what `wcag prepare-pr` / the scm-adapter bin
turns into a branch, a commit and a local PR artifact. `full-loop.mjs` is the
tested one-liner for that; `packages/scm-adapter/test/cli.test.ts` and
`packages/cli/test/cli.test.ts` cover the command in isolation.

## Files here

| File | Purpose |
|---|---|
| `run-input.example.json` | A real `RunTicketInput` for DMSMVR-4569, minus two placeholder fields that must be absolute. |
| `make-run-input.mjs` | Resolves those two fields for the current checkout and stages the file they name. Prints the resolved JSON to stdout, a usage hint to stderr. |
| `full-loop.mjs` | End-to-end demo: pull → classify → run → local `pr.md`. |
| `.work/` | Created by `make-run-input.mjs`; gitignored (`.gitignore` in this directory), safe to delete between runs. |
