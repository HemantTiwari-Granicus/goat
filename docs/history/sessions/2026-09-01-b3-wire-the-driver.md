# B3 — wiring the driver. All five phases, and one gate that could not fail

**2026-09-01**, running into the early hours of 09-02. Built from
[plans/2026-09-01-b3-wire-the-driver.md](../../plans/2026-09-01-b3-wire-the-driver.md).
Branch `work/B3-wire-the-driver`, **not pushed, no PR** — north-star §9.

---

## The bottom line

`wcag drive --ticket <KEY> --ledger <dir> --profile <id>` now runs intake → triage → locate → fix →
verify → evidence on a real budget and stops at the human gate. It was 850 lines on an unmerged
worktree that skipped four of those stages; it is now on a branch, wired to the pieces that landed
on 2026-08-25, with a bounded round loop.

**Not yet run live.** No model call has been spent through this path. Every number below is from
tests and from the four instruments, not from a ticket. The ledger denominator is still zero.

## What the plan asked for, and what happened

| phase | done | how it is decided |
|---|---|---|
| 1 — the seat can write | yes | a stub seat edits a file; the assertion is on the file's bytes |
| 2 — consume the 2026-08-25 work | yes | `renderFixPrompt` and `parseFixReply` are gone |
| 3 — the bounded round loop | yes | a round-1 hygiene failure appears verbatim in round 2's prompt |
| 4 — accounting | yes | `modelUsage` reads tokens; `aggregateMetrics` keys on status |
| 5 — the CLI seam and the gate | yes | an AST call-graph guard, plus the gate's own message |

## The finding this work paid for: a gate that could not fail

Phase 3's first test failed, and not for the reason I expected. The hygiene gate reported
`ok line endings — all 0 file(s)` on a worktree whose line endings I had just broken.

`scripts/check-diff-hygiene.mjs` diffs **two refs** — `base...head`, head defaulting to `HEAD`. It
cannot see an uncommitted working tree. And `renderFixBrief` tells the seat, in its own words, *"Do
not commit. Do not push. Leave the change in the working tree."*

So as the two pieces stood, the gate ran on every round and passed on every round, whatever the seat
did. That is CLAUDE.md rule 5 exactly: a check that cannot fail is worse than no check, because it
reports the reassuring answer with no measurement behind it. It is also the third appearance of the
same MOS-1850 defect — line-ending churn — surviving the check built for it.

The two halves already disagreed and nobody had read them together. `renderFixBrief`'s round-history
section says *"Your previous work is already committed in this worktree. Read the git log and the
diff before you start."* That sentence describes a loop where the **harness** commits between
rounds. It does now: `ClaudeWorktreeFixer` commits the round under `wcag-bot`'s identity before the
gate runs, which makes the gate live and makes that sentence true.

That change forced a second one. The driver's write guard compares the fixer's `written[]` claim
against `git status`, and after a round commit `git status` is clean — so the guard would have
passed on everything. `DiffPort.changedPaths` now answers "what did **this round** touch", spanning
both sides of the commit: `git diff <round start>..HEAD` union `git status --porcelain`.

## Four more things found while building

**1. The write seat had no permission mode, and nothing had ever checked it could write.**
Finding 1 of the plan, confirmed. `createClaudeWriteInvoker` took `CLAUDE_BASE_ARGS` minus
`--tools ''` and replaced it with nothing. `--permission-mode` is now required with **no default**,
typed to the six modes `claude --help` documents at v2.1.252, and validated at construction because
`drive.ts` reads it from an environment variable. A stub-binary test asserts a file's bytes changed
on disk; under mutation (`stdin: prompt` → `closed`) it goes red.

For the record, since it looked like a blocker: `--safe-mode` does **not** refuse
`bypassPermissions`. The flag that refuses it is `--restricted`, which this seat does not pass.

**2. `--add-dir` is variadic, so the prompt moved to stdin.** Finding 6. The shared spawn seam grew a
**required** `stdin` field — `closed` or `prompt` — rather than a default, because "closed" is
silently right for two adapters and silently wrong for the third, and the third's failure mode is an
empty envelope that reads as a finished run. A test asserts the prompt is absent from argv entirely
*and* present on stdin; asserting only the absence would pass on a seat handed nothing.

**3. Abstention was an exception.** The driver's write guard threw on `written: []` unconditionally,
so a seat that honestly declined killed the run with a `StageContractViolationError`. North-star §5
calls abstention honest and free. The guard's two rules are now separated: the claim must always
match `git status` (the anti-lying rule, which holds for the empty case too), and it must be
non-empty only when the job did not admit a gap.

**4. `UiProfile` and the profile schema had drifted.** The zod schema requires
`ui.libraryPrefixes`; the TypeScript interface omitted it. A `ProjectProfile` built by hand
type-checked while missing a field the loader guarantees. `fix-round.mjs` never noticed because it
is JavaScript.

## Phase 4: the accounting defect, reproduced then fixed

`readTokens` reading `modelUsage` came across with the B3-minimal port and is tested against the
recorded envelopes.

The second item needed a reproduction first, and the roadmap said so. `aggregateMetrics` ended:

```js
if (unmeasuredSegments === 0) return measured(measuredValue);
```

That reads a **counter** to answer a question about **status**. An `unavailable` input whose counter
happened to be 0 had its `measuredValue` — a subtotal, labelled as one — added in and the result
relabelled `measured`. The word "unavailable" was in the input and nothing looked at it.

The zero is reachable through the package's own exported surface: `unavailableRawTokens(subtotal, 0,
[...])` is a legal call and `metricFromRaw` passes the count straight through. Three tests fail on
the old build and pass on the new one; the fourth — a *declared* zero staying `measured` — passes on
both, which is the half a careless repair would break. `summarizeRunTelemetry`'s per-row count had
the same shape and got the same fix.

## Phase 5: the governance guard is structural now

`driver.ts`'s header has always claimed *"`run()` also contains no path that pushes or opens a PR"*.
That was tested only behaviourally, which is also true of a build where `run()` *could* reach
publication and merely did not on the paths the tests walked.

`publication-unreachable.test.ts` parses `driver.ts` with the TypeScript compiler, builds the
class's own `this.*` call graph, BFSes from `run()`, and asserts `#publish` is not in the reachable
set and no reachable member names a publication method. Two guards against vacuity: it asserts the
parser actually found `TicketDriver` and a two-hop path, and it asserts `#publish` **is** reachable
from `openPullRequest` — otherwise the whole thing would pass on a driver that cannot publish at
all. Under mutation (a `#publish` call added to `#stepReview`) it goes red.

## Numbers

Every instrument holds at its recorded headline. None moved.

```
eval/phase2/run.mjs                    7 SOLVED / 2 REFUSED / 1 FIX-REFUSED
eval/phase5/run.mjs                    7 PR-READY / 3 escalated / 0 false PASSes
eval/phase4/verify-transforms.mjs      38/38 decidable
packages/a11y-verify calibrate-full    0/106 false-PASS
```

Per-package suites, each run alone:

```
driver           150 passed   (was 145; +5 publication guard, +2 abstention, −2 folded)
cli               74 passed   (was 62; +9 round loop, +3 drive context)
fix-agent        290 passed   (was 286 on this tree; +10 write seat, +4 report contract)
runner           185 passed   (+4 aggregate-status)
project-profile   75 passed
eval/fix-round    31 passed
```

`pnpm build` and `pnpm typecheck` are green. `check-repo-shape.mjs` and `check-doc-links.mjs` pass.

**One pre-existing failure, not mine.** `packages/scm-adapter/test/publish.test.ts` has a probe test
asserting *"this repo has gh installed but no configured remote"*. This repo now has one —
`origin https://github.com/shrishah05/goat.git`. It fails identically in the untouched
`.worktrees/L1-recall` checkout, which is how I know it is environmental. Separately, `pnpm test`
under turbo produces 5-second timeouts in a different package on each run (dossier freshness,
fix-agent loadable, eval-e2e generators); each passes alone. That is machine load, not a finding,
but it does mean the aggregate `pnpm test` exit code is currently not readable on this host.

## The intra-family refutation, and what it found (2026-09-02)

**`intra-family`, and that qualifier is load-bearing.** Cursor is suspended and this repo holds no
API credential, so there is no second family to reach. Builder **`claude-opus-5`**, refuter
**`claude-sonnet-5`** — a real model gap, per the playbook, but a same-family reviewer shares some
of the builder's blind spots by construction. This is a weaker bar than the one that found real
defects in six of six green-gated branches on 2026-08-15. Do not read "refuted and converged"
without the qualifier.

Brief: [`refute-brief-B3.txt`](../evidence/2026-09-01-b3-wire-the-driver/refute-brief-B3.txt).
Verdict: [`refutation-B3-intra-family.txt`](../evidence/2026-09-01-b3-wire-the-driver/refutation-B3-intra-family.txt).
Six findings. I verified each against the source before acting; two were real defects.

### Finding 1 — CONFIRMED and fixed. A restart erased the round history.

`TicketDriver` checkpoints `state`, `iteration` and the rest, so a halted or crashed ticket resumes
where it stopped — `driver.ts:325` restores `#iteration` verbatim. `RoundLog` did not: `runDriver()`
built a fresh one on every call, in memory only.

So a second process starting on the same ticket began at round 1 with empty history.
`roundDir(c, 1)` overwrote the real round 1's prompt and transcripts, and the seat was told
"nothing has failed yet" when a round had already run and failed hygiene. No error, no exit code.
It silently switched off the one capability phase 3 exists to deliver.

This is a designed scenario, not an exotic one: `Campaign.assertRunnable()` runs at the top of every
loop tick, so halting mid-fix-loop is a supported behaviour of this system.

**Fixed:** `RoundLog` persists to `<runDir>/round-log.json` after every mutation — not at exit,
because a log flushed only on a clean exit is exactly the log a crash loses. A malformed file
**throws** rather than being ignored; starting over because the file would not parse reaches the
same damage by another road. Four tests, three of which go red when the restore is removed.

### Finding 2 — CONFIRMED and fixed. `git add -A` swept in work the bot did not do.

`#commitRound` staged everything in the target with no pathspec. Anything already uncommitted there
became part of what `changedPaths()` reported as "this round's change", and the write guard's match
rule runs unconditionally — it is not switched off by an admitted gap. Two silent failures:

- An honest abstention (`written: []`) collides with somebody else's leftover files, and the guard
  throws a contract violation on a run that did nothing wrong.
- A leftover path happens to match the seat's claim, and the guard validates a change the seat
  never made.

Scoping the commit to `profile.sourceRoots` would not fix it — a real fix legitimately touches tests
outside those roots. **Fixed** with the honest precondition instead: `drive` refuses to start when
the target worktree is dirty, names every path, and does so before any model call, so the refusal
is free.

### Finding 3 — CONFIRMED, small. Rename handling was git's choice, not this code's.

`git diff --name-only` reports a rename as one path or two depending on the host's `diff.renames`.
Now passed `--no-renames`, so a moved file is two changed paths on every host — which is what a
reviewer reads anyway.

### Finding 4 — CONFIRMED as a limit of the guard, and answered with a blunter check.

The call graph matches `this.<name>` and nothing else. A call through a local variable, a
destructured method, a `Map`-stored callback, a free function, or computed access would be invisible
to it. The refuter confirmed none of those shapes exists in `driver.ts` today, so the guard is not
currently defeated — but nothing would catch one added tomorrow. Added a whole-file count: `#publish`
is referenced exactly three times, at three named sites. Blunt, and no call shape dodges it.

**I got the count wrong on the first attempt** — I asserted two and there are three, because the
constructor closure that captures the port is a reference too. The test caught it.

### Finding 5 — PARTLY UPHELD. The floor is now labelled as a floor.

`Math.max(unmeasuredSegments, 1)` reports 1 where every input claimed 0, and that number is read by
a human as a count. The refuter also confirmed, by tracing every producer, that no live call site
supplies the 0 this guards against — both hardcode 1 — so the repair closes a path reachable through
the exported API rather than one firing today. It says so now: when the floor applies, a reason line
states that the count is a floor and not a measurement.

The refuter noted it did **not** re-run the suite to check my "three fail before, one passes on
both" claim. I did, before and after, and the mutation is recorded above.

### Finding 6 — resolved by its own existence.

It observed that `refutation-B3-intra-family.txt` was 0 bytes. It was: my first refuter call died
because Claude Code auto-updated itself mid-session to 2.1.257 and left its platform-native binary
uninstalled, so every `claude` invocation failed. Repaired by reinstalling (2.1.258) and the round
re-run. Nothing in this repository caused it, and nothing here would have caught it.

## Branch state, checked rather than assumed (2026-09-02)

Surveyed before merging anything. Only B3 is a candidate; nothing else on disk is.

| branch | ahead of `main` | state |
|---|---|---|
| `work/B4-classifier-accounting` | 0 | already merged. Worktree checked clean and **removed** |
| `docs/stable5-evidence` | 0 | already merged |
| `work/B3-wire-the-driver` | 4 | this work |
| ~~`work/B3-minimal`~~ | 1 | superseded by this branch. Worktree checked clean, worktree and branch **removed**, commit preserved as tag `retired/B3-minimal` |
| `work/B5-campaign-scaffolding` | 1 | superseded by `work/B5-rebuild` |
| `work/B5-rebuild` | 4 | **no verdict exists.** Its intra-family refutation returned live findings, and two commits claim fixes — but §3, §4 and §5 of [the batch-two session report](./2026-08-22-batch-two-build-phase.md) were never written. Its bottom-line table points at sections that do not exist, because that session died when cursor hit its usage limit |
| `build/B6-watcher` | 1 | recorded as **parked**, nothing spent on it. No refutation |
| `learn/FP-abstain`, `L1-recall`, `L2-replay`, `S1-skills` | 5–10 | the roadmap freezes the learning stack. Four worktrees, three carrying an untracked `CURSOR-TASK.md` and one an edited `SESSION-REPORT.md` — left alone, not cleaned |

None of B5, B6 or the learning stack blocks a live run. B5 is the campaign scorecard; B6 is the
watcher that must exist before a real PR opens, not before a run.

## What is still not done

- **No live run.** Zero model spend through `wcag drive`. Until a ticket goes through it, the cost
  numbers B3 exists to produce do not exist.
- **`RefuterPort`, `GateRunner` and `JudgmentCaller` are still typed refusals.** Cursor is
  suspended and this repo holds no API credential, so cross-family refutation stays unavailable —
  ADR 0006. `stopAfterEvidence: true` means the run halts before they are reached.
- **This branch has not been refuted.** Green gates are not a merge bar here, and six of six
  green-gated branches came back with real defects on 2026-08-15. A refutation round is owed, and
  under the suspension it would be **intra-family** — a weaker bar than the one that found those
  defects, and any verdict from it must say so.
- **The seat's oracle run cap is per round by construction**, not by a counter reset: each round
  gets its own run directory, so `fix-oracle.mjs`'s counter file starts fresh. A single shared
  directory would have spent the whole ticket's budget in round 1 and refused every run afterwards
  at exit 7. Worth stating because nothing tests it end to end yet.
