# SESSION-REPORT — L0 ledger repair, resumed and verified

Branch: `learn/L0-ledger`, worktree `.worktrees/L0-ledger`. Resumes an agent killed mid-task by a
session limit; its work was committed as `7a4bc95 WIP — INCOMPLETE, DO NOT MERGE`.

## Headline finding

**The repair was already done.** `7a4bc95` itself added only `CURSOR-TASK.md` (a stray copy of the
original L0 build brief, harmless but unused by this report). The actual fix work sits in five commits
*before* the WIP marker — `82a3f50`, `d08d967`, `a713c97`, `7487a7b`, `4494cb8` — and between them they
implement every item in the FIX list (F3, F4, F5, F6, F7, F8, F9, F11) with targeted tests, and correctly
leave F1/F2 unfixed-but-pinned per the DO-NOT-FIX instruction. This session's job became **verification**,
not implementation: read every changed file, confirm each guard against its own described defect by
temporarily reverting it and watching the relevant test go red (then restoring), run every gate, and write
this report. No production code changed this session — see "Files touched" below.

## Per-finding status (all confined to `packages/{ledger,cli,mcp-server,runner}`)

| Finding | Status entering this session | Where | Mutation-test result |
|---|---|---|---|
| F3 — MCP/CLI discard write failures | **Fixed** | `ledger/src/activate.ts` (`ledgerOutcomeLine`), `mcp-server/src/tools.ts:614-620,707-780`, `cli/src/commands.ts:358-434` | Removing the `tally.failed > 0` branch → 2 ledger unit tests **and** the CLI (exit-4) **and** MCP (`ledgerWrites.failed`) end-to-end tests all went red. Confirmed real at both boundaries, not just unit-level. |
| F4 — case-insensitive tenant collision | **Fixed** | `ledger/src/writer.ts` (`foldTenantSlug`) | Reverting to `return raw` → 2 tests red. |
| F5 — one malformed line kills the file | **Fixed** | `ledger/src/writer.ts` (`readAllDetailed`) | Removing the per-line try/catch → conflict-marker test threw exactly the described `SyntaxError`, reproducing the pre-fix crash. |
| F6 — sink can mutate/hang the run | **Fixed** | `runner/src/run.ts` (`callLedgerSink`, `deepFreeze`) | (a) Handing the sink the live object instead of a frozen clone → 3 tests red (mutation changes outcome, same-object identity, no throw-on-mutation). (b) Removing the timeout race → the hang test timed out at its own 2000ms limit, reproducing the hang. |
| F7 — ledger misconfig aborts the run | **Fixed** | `cli/src/commands.ts:358-377`, `mcp-server/src/tools.ts:713-725` | Removing either try/catch → `resolveLedgerActivation`'s throw propagated uncaught through `cmdRun` / the tool handler, exactly the pre-fix defect. Confirmed independently on both boundaries. |
| F8 — `--ledger false` reads from env | **Fixed** | `ledger/src/activate.ts` (`isExplicitLedgerOff` early-return) | Disabling the early return → both the case-insensitive OFF_VALUES test and the "wins over env" test went red. |
| F9 — escape guard is unreachable | **Fixed** | `ledger/src/writer.ts` (`assertInsideRoot`) | Restoring the original constant-false comparison → the escape test went red. |
| F11 — `ledger/` not gitignored | **Fixed** | `.gitignore` (`ledger/*` + `!ledger/README.md`) | Practical check: wrote a real `ledger/apex/records.jsonl`, confirmed `git status --short` shows nothing and `git check-ignore -v` names the exact rule. `ledger/README.md` stays tracked. **Note (as required):** this partially reverses `LEARNING.md` §8 decision 1, which committed the whole store. The tradeoff changed because a record embeds fragments of the *target* repo's own source (componentPath, patch summaries) — for Apex that is customer/company code landing inside this bot repo on a routine `git add -A`. The metric substrate (row counts, outcome distribution) can be rebuilt by re-running tickets; a leaked source fragment cannot be un-committed. `ledger/README.md` stays tracked so the store's contract is still documented in a fresh checkout. |
| F1+F2 — degenerate fingerprint | **Correctly NOT fixed** | `ledger/src/fingerprint.ts` (doc comment), `ledger/test/ledger.test.ts` `DEFECT PIN (F1/F2)` block | Verified the pin is *sensitive*, not vacuous: temporarily taught `fingerprintFromEvidence` to read a string `actual` as a fake tag (reverted immediately after) and the pin failed loudly with the exact two fingerprints now distinct — proof it would catch a real fix landing, per its own "must fail loudly and be replaced" comment. |
| F10 — pre-step-12 death drops the row | **Correctly left open, documented** | Noted in `fingerprint.ts` doc comment and `ledgerOutcomeLine`'s "no record" branch | Not fixed (out of scope per brief). Still open: `mcp-server/src/operations.ts`'s `unavailable`/`no-fixer`/`runner-error` returns before `deps.ledger` is ever reached. |
| Concurrent append | **Correctly left open, documented** | Noted in `fingerprint.ts` doc comment | No test in this branch exercises two concurrent writers to one `records.jsonl`; `fs.appendFile`'s atomicity for this payload size is asserted "unlikely to interleave," not measured. |

## The F1/F2 defect pin, restated

`fingerprintFromEvidence` collapses to `unknown|role=-|attrs=-|landmark=-#<hash>` for any two tickets whose
only evidence is a string `actual` (most gates), because the one object-shaped `actual` that exists —
`summarise()` at `packages/a11y-verify/src/ax/node.ts:291-297` — returns `{role, name, states?}` with no
`tag` field, ever (confirmed by reading, not modifying, that file). `LEARNING.md` §1's class tier (same
rule key + same node fingerprint) is unusable until `a11y-verify`'s `summarise()` gains a `tag`, which is
explicitly out of scope here — it would move the oracle's calibration hash and needs its own
number-neutrality proof. The pin lives in `packages/ledger/test/ledger.test.ts`'s `DEFECT PIN (F1/F2)`
block and is commented to fail loudly and be replaced, not relaxed, the day this is fixed for real.

## Files touched this session

None in `packages/`. This session added only:
- `docs/history/sessions/2026-08-15-ledger-repair.md` (this file)
- `docs/INDEX.md` (new in this worktree — see "Repo-shape note" below)

Every mutation described above was applied, run, observed, and reverted via `cp`/`diff` byte-identical
restores before moving to the next; `git status --short` and `git diff --stat` were empty against
`packages/` before this commit.

## Repo-shape note (read before trusting the Gates block below)

This worktree's branch point is `b1c6f0c`; `main`'s tip (`c44778b`) is well ahead and includes the repo
reorg (`docs/` tree, root reduced to `CLAUDE.md` + `README.md`, `scripts/check-repo-shape.mjs` +
`check-doc-links.mjs`). `learn/L0-ledger` has **not** merged that reorg — this worktree's root still has
the pre-reorg layout (`LEARNING.md`, `ARCHITECTURE.md`, etc. at root; no `scripts/`; no
`docs/north-star.md` or `docs/ticket-calibration.md`; no prior `docs/INDEX.md`). Per this task's explicit
"no stash, no rebase" and "never touch sibling worktrees," I did not merge or rebase to pick up the reorg.
Concretely:
- `node scripts/check-repo-shape.mjs && node scripts/check-doc-links.mjs` — **could not run**; neither
  script exists on this branch. Not a finding about this session's work, a fact about this branch's age.
- `docs/INDEX.md` did not exist in this worktree; created fresh, scoped to this file only (not a full
  index of this worktree's other root docs — that is the separate, already-tracked reorg initiative).
- The root-level `SESSION-REPORT.md` and `CURSOR-TASK.md` predate this session (from the original L0
  build and the killed resume attempt, respectively) and were left untouched — out of scope for a repair
  confined to `packages/ledger`, `packages/cli`, `packages/mcp-server`, `packages/runner`.

## Gate output (measured this session)

```text
pnpm build                              → exit 0, 18/18 packages
pnpm typecheck                          → exit 0, 18/18 packages
pnpm --filter @wcag-bot/ledger test     → exit 0, 33/33
pnpm --filter @wcag-bot/runner test     → exit 0, 95/95
pnpm --filter @wcag-bot/cli test        → exit 0, 32/32
pnpm --filter @wcag-bot/mcp-server test → exit 0, 67/67
pnpm test (whole workspace)             → exit 0
node eval/phase2/run.mjs                → 7 SOLVED / 2 REFUSED / 1 FIX-REFUSED (matches required numbers)
node eval/phase4/verify-transforms.mjs  → 38/38 decidable ACT failures handled correctly
git diff --check                        → clean
scripts/check-repo-shape.mjs            → N/A, does not exist on this branch (see note above)
scripts/check-doc-links.mjs             → N/A, does not exist on this branch (see note above)
```

Per-package test counts (the 13 `packages/*` suites `pnpm test` runs; `eval/*` projects use their own
pass/fail reporters and are covered separately above): aria-at-data 17 · ledger 33 · assertion-spec 29 ·
gate0 71 · inference 118 · a11y-verify 378 · mcp-server 67 · runner 95 · jira-adapter 159 · codemod 194 ·
scm-adapter 145 · cli 32 · fix-agent 104.

**Total: 1442**, vs. **1414 before the repair** (stated in the task brief, measured at the pre-`82a3f50`
tip). **+28, not a drop.** The increase is accounted for by the new tests the fix commits added for
F3/F4/F5/F6/F7/F8/F9 (visible above as the named `F3 —`/`F4 —`/etc. `describe` blocks in
`ledger/test/ledger.test.ts`, `runner/test/ledger.test.ts`, `cli/test/cli.test.ts`, and
`mcp-server/test/ledger-tools.test.ts`) plus the `DEFECT PIN (F1/F2)` block; no existing test was weakened
or had its expected numbers changed to make this branch pass.

## What remains

Nothing in the FIX list. F1/F2 (fingerprint degeneracy) is deliberately unfixed per the brief, with its
pin verified sensitive. F10 (pre-step-12 death drops the ledger row) and concurrent-append safety are
open, documented gaps carried forward exactly as instructed — not silently dropped, not fixed out of
scope.
