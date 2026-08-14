# TASK: D1 — the refusal-kind falsifier. Try to KILL the difficulty design before anyone builds it.

You are in a git worktree on branch `work/D1-refusal-falsifier`, based on `fix/gate-parity`. Gates green at
base: **1399 tests**.

This is **roadmap ticket 3 of the first ten**, and it is deliberately cheap: minutes of compute to decide
whether a two-week design is sound. Your job is **not** to make the design look good. Your job is to find out
whether its central assumption survives contact with the measured record.

## The design being tested
An engineering spec proposes estimating a ticket's difficulty by **dry-running the fix path as an instrument**:
run the codemod transform for the classified key, and read its **typed `RefusalKind`** to decide the level.
The mapping it proposes (paraphrased):

- a transform produces a patch → `D0-DETERMINISTIC`
- `RefusalKind` = `existing-behaviour` → `D2-HARD` (the deterministic floor is defeated structurally)
- `RefusalKind` = `signal-missing` → `D3-HUMAN` (decidable, but the oracle is not a brake)
- target unresolvable / no wired gate / not loop-eligible → `UNDECIDABLE` (a capability gap, not a hard ticket)
- anything else → `UNKNOWN` (declines to score)

The spec's own stated falsification test — **run it exactly as written**:

> Replay the three known refusals (**DMSMVR-5192**, **DMSMVR-5071**, **DMSMVR-4584**) and record the
> `RefusalKind` each actually emits. 5192 is expected to match `existing-behaviour`. **4584's refusal text
> reads like `target-not-found`, which the table routes to UNKNOWN even though the model solved it** — if that
> is what it emits, the mapping is wrong for a case the bot demonstrably handles.

## Read first
1. `CLAUDE.md` — repo rules. Binding.
2. `packages/codemod/src/types.ts` — the `RefusalKind` enum. Enumerate **every** value; the design assumes it
   is a closed set that carries meaning.
3. `packages/codemod/src/transforms/` — which transforms exist and which keys they serve.
4. `eval/` — the harnesses, and where the ten real tickets and their fixtures live (`eval/fix-agent/phase5-fallback.mjs` and friends).
5. `DEFECTS.md` / `HANDOFF.md` / `COMPLETENESS.md` for the recorded outcomes of 5192, 5071 and 4584.

## Setup
- `pnpm install`; confirm green BEFORE anything: `pnpm -r build && pnpm -r typecheck && pnpm -r test`.

## What to do
1. **Run the actual dry-run** for all ten real tickets — not just the three refusals — and record, per ticket:
   the classified key, whether a transform exists, whether it produced a patch, and the **exact emitted
   `RefusalKind`** when it refused. Use the real code path; do not hand-simulate, and do not infer a
   `RefusalKind` from prose in a doc. If a ticket cannot be dry-run at all, that is itself a finding — say why.
2. **Score the proposed mapping against ground truth.** Ground truth = what actually happened to each ticket
   (codemod-solved ≈1 s / model-solved 73–107 s / refused / escalated), which is recorded in the repo.
   Produce a confusion table: predicted level vs actual outcome.
3. **Answer the kill question explicitly:** does the `RefusalKind` → difficulty mapping hold, partially hold,
   or fail? Specifically report what **4584** emits and whether it lands in `UNKNOWN` as feared.
4. **Report how much signal `RefusalKind` actually carries.** If most refusals collapse into one or two generic
   kinds, the design's spine is weak and you must say so plainly. If the enum is rich and discriminating,
   say that too.
5. **If it fails, say what would fix it** — a different signal, a richer enum, or abandoning the dry-run
   approach entirely.

## Hard invariants
- **Report what you measure, not what the design hopes.** A negative result is a successful ticket. Do not
  soften, round, or reinterpret an emitted `RefusalKind` to make the mapping fit.
- **Do not change production code to make the measurement work.** If a seam is missing (the spec itself notes
  there is no `key → transform → params` map in any shipped package, which may block the dry-run), then
  **report that as the finding** and measure whatever subset you honestly can. Do not build the missing seam
  here — that is its own ticket, and the spec notes it "pays twice".
- Test-only/measurement-only additions are fine; keep them out of shipped package `src/`.
- Standing baselines and calibration artifacts must not change. If any byte moves, STOP and report it.
- Do NOT edit `LEARNING.md`.

## Gates (green before you finish)
```
pnpm -r build && pnpm -r typecheck && pnpm -r test
```

## Deliverable
- Commits on `work/D1-refusal-falsifier`. Never touch `main`. Never push. Never modify files outside this worktree.
- `SESSION-REPORT.md` at the worktree root, leading with a one-line verdict: **HOLDS / PARTIALLY HOLDS /
  FAILS**. Then: the per-ticket dry-run table with exact emitted `RefusalKind`s, the predicted-vs-actual
  confusion table, the explicit 4584 answer, how much signal the enum carries, whatever blocked measurement,
  and — if it fails — what would fix it.
