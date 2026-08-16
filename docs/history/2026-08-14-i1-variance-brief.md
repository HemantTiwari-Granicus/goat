# TASK: I1 — measure model variance at k≥10 (the cursor brief, preserved)

*Preserved verbatim 2026-08-16 from the untracked `CURSOR-TASK.md` in the I1 worktree, when the
worktree was removed after `work/I1-variance` merged. It was the only copy — the same near-miss
shape docs/branch-triage.md records for the harness itself. The title line below is the original.*

## TASK: I1 — measure model variance at k≥10. Build the instrument, report the intervals, conclude nothing.

Branch `work/I1-variance`, based on merged `main` (generation 2, `b1209b5`). Gates green at base: **1434 tests**.

## Why this is the gating instrument
**Every model number this project owns is k=1** — 100% classification precision, 10/10 PR-READY, 3/3 live
Apex: each is a single draw from a nondeterministic process. The repo already knows: `PHASE3.md:210` says
*"a 3–1 win is noise"*, §219 prescribes **k≥5**, and line 351 admits *"k=1. No variance estimate."*

Until the noise floor is known, no A/B on the roadmap can be read, and no headline number can be honestly
quoted. This ticket produces the floor.

## The acceptance criterion was rewritten — read why
A roadmap draft required this ticket to *"name at least one number the intervals disqualify."* **That is
pre-registering a finding** — it asks the measurement to prove a conclusion it has not yet made. It is deleted.

Your job is to **report the intervals and let them say what they say**, including the entirely acceptable
outcome that every existing number survives. A run in which nothing is disqualified is a successful run.

## Read first
1. `CLAUDE.md` — repo rules. Binding.
2. `PHASE3.md` §8 — the repo's own statistical discipline, including the k≥5 prescription.
3. `eval/fix-agent/phase5-fallback.mjs`, `eval/phase5/`, `eval/demo/` — the existing harnesses and how a single
   run is driven today.
4. `packages/fix-agent/src/classify.ts` — the hardened `classifyLive` path (`--mode ask`, timeout,
   process-group kill, empty scratch cwd). **All resampling must go through it.**
5. `GENERATION-2.md` — what is frozen, and why `phase5-fallback-results.json` deliberately is not.

## Setup
`pnpm install`; confirm green BEFORE any change: `pnpm -r build && pnpm -r typecheck && pnpm -r test`.

## Scope
1. **A resampling harness**: run each ticket **k≥10** times with everything else held fixed, recording per run
   the outcome, wall-clock, attempt count, and the **provider version/binary identity**. A variance number
   without the provider it was measured against is not reproducible.
2. **Targets**: the 10 classification tickets and the 3 model-fix tickets (5192 / 5071 / 4584).
3. **Report per-ticket Wilson score intervals** on the success proportion — per ticket, not pooled, because
   pooling hides a ticket that is a coin flip inside an otherwise reliable set. Report wall-clock as a
   distribution (median and spread), never as a single number.
4. **State the power implication explicitly**: given the measured floor, how large a paired sample would be
   needed to detect a plausible effect. For reference, at OR=4 McNemar needs roughly 20 discordant pairs
   (~100–150 paired tickets; ~60–85 per arm unpaired). Say what k the floor implies for any future A/B.
5. **Resumability**: the run is long and may be interrupted. Persist per-run records as they complete so a
   restart does not discard finished work, and so partial results are still readable.

## Hard invariants
- **Conclude nothing beyond the intervals.** Do not declare any capability improved, degraded, or disproved.
  Do not tune prompts, retries or parameters to improve a result — that would corrupt the very baseline being
  established. Measure the system as it is on this branch.
- **Every model call goes through the hardened path** — `--mode ask`, timeout, process-group kill, empty
  scratch cwd. Never a raw `cursor-agent -p` spawn.
- **Do not overwrite standing artifacts.** Write all output under `eval/variance/`. The frozen artifacts
  (`calibration-full.json`, `eval/phase2/results.json`) must not move — if either does, STOP and report.
  `phase5-fallback-results.json` is NOT frozen; do not treat differences there as regressions — that is exactly
  the noise you are quantifying.
- This run consumes real model calls. If the budget or wall-clock runs out, **report honest partial results with
  the achieved k per ticket** rather than padding, extrapolating, or silently reducing k. A truthful k=6 beats
  a fabricated k=10.
- Do NOT edit `LEARNING.md`. Do NOT weaken existing tests.

## Exit criterion
Per-ticket Wilson intervals for all 13 tickets at the achieved k (target ≥10), with provider identity recorded,
a wall-clock distribution per ticket, and the stated sample size any future A/B would require. No conclusions.

## Gates
```
pnpm -r build && pnpm -r typecheck && pnpm -r test
```
(The resampling run itself is separate from the suite — do not wire a long live run into `pnpm test`.)

## Deliverable
Commits on `work/I1-variance`. Never touch `main`. Never push. Never modify files outside this worktree.
`SESSION-REPORT.md`: the harness design, achieved k per ticket, the per-ticket interval table, the wall-clock
distributions, the provider identity, the power implication, and anything that could not be resampled and why.
