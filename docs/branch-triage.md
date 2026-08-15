# Branch triage

Written 2026-08-15 during repo-reorg Phase 3.2. The plan's rule is explicit: GC deletes
**only** `git branch --merged main`; unmerged branches are deliverables, not clutter, and each
gets a verdict before anything happens to it.

**Done in that pass:** 29 merged branches deleted, 14 spent worktrees removed. Nothing unmerged
was touched.

**One near-miss worth recording.** `work/I1-variance` was *merged*, so it was a GC candidate —
but its worktree held `eval/variance/` (a variance measurement harness: `provider.mjs`,
`report.mjs`, `run.mjs`, per-ticket run records, a results table) as **untracked files present
on no branch and not on main**. Removing the worktree would have destroyed it permanently. It is
now committed, which correctly makes the branch unmerged again. *The lesson generalises: a
merged branch is only safe to GC once its worktree is clean, and "clean" means checked, not
assumed.*

## Verdicts

| Branch | State | Verdict |
|---|---|---|
| `learn/L0-ledger` | **live** — repair in progress | Merge once the refuted integrity defects are fixed and re-refuted. The fingerprint blocker is deliberately deferred (needs an oracle change). |
| `learn/S0-skills` | **live** — repair in progress | Merge once the schema fail-open, prompt-injection surface, and the unpinned skills-off baseline are fixed. |
| `work/cost-telemetry` | **live** — repair in progress | Merge once the two "unmeasured reads as zero" blockers are fixed. |
| `work/cost-brief-template` | **live** — redesign in progress | Merge only if the redesigned lint catches held-out lazy input; otherwise ship it with the residual hole documented. |
| `work/cost-structured-outputs` | **live** — repair in progress | Merge once the failed-with-exit-0 and zero-gates blockers are fixed. |
| `work/cost-driver` | **live** — finishing | Merge once the three bypass guarantees are re-verified. Cost lever 1. |
| `work/cost-sweep-script` | **live** — finishing | Merge once every check is proven able to fail. |
| `work/I1-variance` | carries the variance harness, otherwise merged | **Keep.** Decide separately whether `eval/variance/` graduates into `eval/` proper; it is a real instrument and should not sit on a side branch forever. |
| `learn/L1-recall` | 14 commits, 67 files; report says "A/B pending" | **Keep, blocked.** L1 is class-tier recall — and the L0 refutation proved the node fingerprint is degenerate in production, so the class tier cannot be built until that is fixed. Do not merge until then. |
| `learn/L2-replay` | 19 commits, 77 files; report claims zero-model and fall-through tests | **Keep.** Replay tier is the ≈0.1–0.3M/ticket floor in the cost ladder. Needs a refute pass before merge; nothing has adversarially reviewed it. |
| `learn/FP-abstain` | 19 commits, 82 files | **Keep, needs review.** Largest unmerged learning branch; no refutation on record. |
| `learn/S1-skills` | 10 commits, 43 files | **Keep.** Sits on top of S0 — re-evaluate after S0's repair lands, since S0's schema and render changes may invalidate its assumptions. |
| `work/D1-refusal-falsifier` | 1 commit — falsified `RefusalKind`→difficulty on 5071/4584 | **Archive-tag, do not merge.** Its value is the negative result, which is already recorded in memory and in the session history. Tag it so the evidence is reachable, then drop the branch. |
| `work/jira-tiers` | 1 commit — catalogue coverage on nine real open Jira tickets | **Keep.** Real measurement against real tickets; feeds ticket selection for the ladder. |
| `work/live-apex-rungb` | 1 commit — rung-B live Apex re-run, 0/5 PR-READY under gen-2 gates | **Keep as evidence.** A measured negative on the second target repo; superseded numerically by later generations, so merge is probably wrong, but the record matters. |
| `docs/expert-plans` | 1 commit, seven expert analyses with verification status | **Keep or fold into `docs/plans/`.** Pure documentation; no code risk. Cheapest to resolve. |

## Standing rule

A worktree is removed when its branch merges. Nothing else removes one, and nothing is removed
without checking `git status` in it first.
