# B3 — wire the driver. What is left, and the test that closes each piece

**Written 2026-09-01**, from a live re-measurement of `main` and of the `B3-minimal` worktree, plus
one partial MOS-1914 run through the hand-assembled seam.

[roadmap.md](../roadmap.md) stays the only queue. This is a build spec for the row named **B3**,
not a second queue. When a phase below lands, tick it in the roadmap row, not here.

**The one-line goal.** `wcag drive --ticket MOS-1914 --ledger <dir>` runs intake → triage → locate
→ fix → verify → hygiene → evidence, with a real budget, and stops at a human gate. Today that
command exists only on an unmerged worktree and skips four of those stages.

---

## 1. What actually exists, measured today

| thing | where | state |
|---|---|---|
| Driver state machine, ports, budget, checkpoints | `packages/driver` (3,188 lines) | Complete. **Zero consumers on `main`** |
| `wcag drive` entry | `.worktrees/B3-minimal` @ `42131ac`, `packages/cli/src/drive.ts` (850 lines) | **Compiles. `pnpm test` passes.** Its own commit says "NOT reviewed, NOT mergeable" |
| Write-enabled invoker | `packages/fix-agent/src/claude.ts:450` `createClaudeWriteInvoker` | Exists on `B3-minimal` only. See finding 1 |
| Fix-brief renderer | `renderFixBrief`, `@wcag-bot/fix-agent` | On `main`, landed 2026-08-25. **Not used by `drive.ts`** |
| Bounded inner oracle | `scripts/fix-oracle.mjs` | On `main`, landed 2026-08-25. **Not used by `drive.ts`** |
| Project profile | `@wcag-bot/project-profile` | On `main`, landed 2026-08-25. **Not used by `drive.ts`** |
| Round harness | `scripts/fix-round.mjs` | On `main`. Deterministic half of a round; holds no budget |

`B3-minimal` is **incomplete, not broken.** Four ports throw on purpose, each with its own message:
`RefuteReportReader`, `GateRunner`, `RefuterPort`, `JudgmentCaller` (`drive.ts:214–235`).

---

## 2. Six findings that change what "finish B3" means

These are the reason this document exists. Five come from reading `B3-minimal` against what landed
on `main` four days later. One was measured today, the expensive way.

### Finding 1 — the write-enabled seat has no permission mode

`CLAUDE_WRITE_BASE_ARGS` (`claude.ts:405`) is `CLAUDE_BASE_ARGS` with `--tools ''` removed. Nothing
replaces it. There is **no `--permission-mode`**.

Today's hand-spawned seat needed `--permission-mode bypassPermissions` before it would edit a file.
Whether `drive.ts`'s seat can write has **never been tested** — no test asserts a file changed on
disk, and no live `wcag drive` run has happened.

Why this is the expensive kind of hole: `parseFixReply` accepts a `written[]` claim from the model's
prose. If the seat cannot write, the claim is still accepted, the diff is empty, and the driver
records a fix that did not happen. That is CLAUDE.md's "optional, with a safe-looking default"
shape, in its worst position — the fixer reporting on itself.

**Done when:** a test spawns `createClaudeWriteInvoker` against a scratch git repo with a prompt
that must edit one file, and asserts the file's bytes changed *on disk*. Not that the reply said so.

### Finding 2 — `drive.ts` rebuilds the prompt that already landed

`renderFixPrompt` (`drive.ts:707`) is sixteen lines: three `JSON.stringify` dumps and a sentence.
`renderFixBrief` is the real one and carries the profile, the story index, the oracle command, the
hygiene command, the rebuild warning and the report contract.

The roadmap row already says B3 "should consume rather than rebuild them". It does not yet.

**Done when:** `renderFixPrompt` is deleted and `drive.ts` calls `renderFixBrief`.

### Finding 3 — the two reply contracts disagree

`parseFixReply` demands `{"written":[...],"summary":"..."}`. `renderFixBrief` instructs the seat to
end with `REPORT / story: / args: / oracle-exit: / files: / END REPORT`. A seat given the brief and
read by `parseFixReply` fails to parse every time.

`parseReport` already exists beside `renderFixBrief`, and already has the `END REPORT` regression
test from 2026-08-25.

**Done when:** `drive.ts` reads replies with `parseReport`, and `parseFixReply` is gone.

### Finding 4 — there is no inner loop

`drive.ts` calls the fixer **once**. It never runs `scripts/fix-oracle.mjs`, never runs the hygiene
gate, and has no round counter.

The 2026-08-25 MOS-1850 run is the argument: given a verdict saying its run proved nothing, the seat
left the component change byte-identical and invented a new story instead. It could not see a
verdict while it was working. `fix-oracle.mjs` exists precisely to close that, capped at four runs.

**Done when:** `wcag drive` runs bounded rounds — seat, oracle, hygiene, re-render the next prompt —
and a run whose round 1 breaks line endings shows the hygiene verdict verbatim inside round 2's
prompt.

### Finding 5 — per-ticket constants are hardcoded, and the profile already holds them

`drive.ts:59–60` hardcodes `DEFAULT_BASELINE_REF = 'develop'` and `DEFAULT_ORACLE_PORT = 10021`.

`@wcag-bot/project-profile` owns the port, the rebuild command and `ui.substrate.watchesSource` —
the field that deliberately refuses a default, because defaulting it to `true` makes the runner wait
for a rebuild that never happens and then blame a real fix.

A hardcoded `'develop'` is worse than the port: it grades the fix against the wrong tree and reports
a confident, wrong verdict.

**Done when:** `drive.ts` reads all three from `loadProfile()`, and no `DEFAULT_*` constant in that
file names a project-specific value.

### Finding 6 — `--add-dir` is variadic and eats a trailing prompt

Measured today, and it cost one round. `claude.ts:421` already carries this comment for `--tools`:
*"The prompt is last. See the header: `--tools` is variadic and would eat it."* `--add-dir` has the
same shape and is not covered by that comment.

This bites B3 directly: the seat must reach `scripts/fix-oracle.mjs` inside the goat repo, so
`drive.ts` needs `--add-dir`. The failure is silent in the worst way — `claude` exits 1 with
*"Input must be provided either through stdin or as a prompt argument"*, no model call, no spend,
and an **empty envelope**, which every downstream reader has to treat as "the run produced nothing".

**Done when:** the write invoker passes the prompt on **stdin**, and a test asserts the prompt is
never the final argv element.

---

## 3. The work, in order

Each phase is independently mergeable and carries the test that decides it. Order matters: phase 1
is the one that can invalidate the others.

### Phase 1 — prove the seat can write (blocks everything)

1. Add `--permission-mode` to `ClaudeSpawnOptions`, required for the write invoker, with **no
   default**. A default here is the defect shape this repo keeps paying for.
2. Move the prompt to stdin in `createClaudeWriteInvoker`.
3. Tests: bytes changed on disk (finding 1); prompt is not the last argv element (finding 6).

**Cost: zero model spend.** Both tests run against a scratch repo and a stub binary.

### Phase 2 — consume what landed on 2026-08-25

1. Delete `renderFixPrompt`, call `renderFixBrief`.
2. Delete `parseFixReply`, call `parseReport`.
3. Read baseline ref, port, rebuild command and `watchesSource` from `loadProfile()`.
4. Use `candidatesFromText` for the Locate stage instead of passing the raw ticket.

Findings 2, 3 and 5 close here. All of it is deletion plus rewiring; no new mechanism.

### Phase 3 — the bounded round loop

Fold `scripts/fix-round.mjs`'s logic into the driver's `FIXING ⇄ VERIFYING` edge. The script stays
as the standalone, budget-free path — it is useful exactly because it holds no budget.

The driver adds what the script deliberately does not: the model call, the dollar ledger, the round
cap, and the checkpoint between rounds.

**Done when:** a replayed round-1 hygiene failure appears verbatim in the round-2 prompt, and the
round cap refuses round N+1 with a typed reason rather than a silent stop.

### Phase 4 — accounting, and the two known defects it must not inherit

Both are already on the roadmap as live defects, and both sit on B3's path.

1. **`readTokens` must read `modelUsage`.** ADR 0005 App. A named `modelUsage` the dollar authority.
   Until this lands, a capped abort records **zero spend**, which reads as a free run.
2. **`aggregateMetrics` keys on a counter, not on `status`** (`packages/runner/src/telemetry.ts`).
   An `unavailable` value carrying `unmeasuredSegments: 0` is read as measured zero. Found by the
   B4 refutation 2026-08-21, **not reproduced end to end** — it needs a reproduction before a fix,
   and B3 gives it a second caller.

**Done when:** a run aborted at its cap reports its real spend, and a run with one unmeasured
segment reports INCOMPLETE rather than a confident number.

### Phase 5 — the CLI seam and the human gate

1. `wcag drive --ticket <KEY> --ledger <dir> --profile <id>`, in `packages/cli/src/commands.ts`.
2. `PublicationPort` stays `governanceDeniedPublication()`. The driver's `run()` must contain no
   path that reaches a push or a PR. That is north-star §9 and it is not a phase-5 convenience.
3. The run stops at `PR_OPEN` and prints the evidence directory.

**Done when:** an import-graph test asserts no path from `run()` reaches `PublicationPort`.

---

## 4. What this plan does not do

- **It does not restore cross-family refutation.** Cursor is suspended and this repo holds no API
  credential, so `RefuterPort` stays stubbed. Any verdict a same-family refuter produces is labelled
  `intra-family`, in the report, the evidence directory and the ledger row.
- **It does not touch the 90%.** No PR, no QE verdict. The ledger denominator stays zero until a
  fix is reviewed and merged, and B3 does not change that.
- **It does not merge `B3-minimal` as-is.** That branch is the starting point for phases 1–2, not a
  candidate. It predates the 2026-08-25 work and duplicates three pieces of it.

## 5. The order it has to run in, and why

Phase 1 first, because every later phase assumes the seat writes files. If finding 1 is real, the
850 lines of `drive.ts` have never done the one thing they exist to do, and phases 2–5 would be
built on top of that.

Phase 4 before any cost claim. The batch-two target is 3–4M tokens per ticket, and a number produced
by an accounting path that can report a confident zero is not a measurement.
