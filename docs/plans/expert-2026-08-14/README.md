# Expert analyses from the 2026-08-14 session

Seven documents (~420 KB) produced by role-specialised agents, each grounded in this repo and cited to files.
**They are analysis, not verified truth.** They lived on the `docs/expert-plans` branch for that reason until
2026-08-16, when the branch was folded into `main` under this directory per the
[docs/branch-triage.md](../../branch-triage.md) verdict — a root-level `plans/` would have slipped past both
shape gates while quietly undoing the 2026-08-15 reorg.
Where a claim was checked against source, it says so below.

| File | What it is | Status |
|---|---|---|
| `PM-PLAN.md` | Product plan: what this is today, positioning vs axe/Deque and the overlay industry, metric tree, riskiest assumptions | Its central claim — precision-at-merge has a denominator of zero — is verified: no bot PR has ever been reviewed |
| `EM-PLAN.md` | Engineering audit: architecture verdict, risk register, quality bars, test-theatre assessment | Two findings verified in source and FIXED: gate parity, and the half-applied JSX guard |
| `AI-PLAN.md` | AI-systems reliability audit of the model layer: failure taxonomy, abstention calibration, prompt architecture, eval methodology | Its top finding (unhardened live-classify spawn) was verified and FIXED on `fix/classify-hardening` |
| `A11Y-DIFFICULTY-RUBRIC.md` | Domain rubric: what makes a WCAG defect hard, 26 worked placements, the judgment boundary | Found the focus-return false-PASS pathway — verified in source and FIXED on `fix/focus-return-gap` |
| `EM-DIFFICULTY-MECHANISM.md` | Spec for scoring ticket difficulty by dry-running the transform and reading its `RefusalKind` | **FALSIFIED.** See `work/D1-refusal-falsifier`: only 1 of 10 tickets emits a kind; 5071/4584 emit none and were model-solved. Do not build as written |
| `PM-ROADMAP.md` | Ticket roadmap: merge sequencing, instrument/coverage/safety lanes, first-ten-days cut, NOT-NOW list | Partly executed. Its I2 acceptance criterion was corrected before use (see review) |
| `AI-ROADMAP-REVIEW.md` | Adversarial review of the roadmap by the AI-systems agent | Caught that I2 as written would measure a code path that never executes — verified: every eval ticket supplies selectors directly |

## The two ideas worth keeping regardless

**The decidability gap Δ** (`A11Y-DIFFICULTY-RUBRIC.md`) — the distance between the evidence class the oracle
reaches and the evidence class the success criterion requires. Declarative-vs-interactive predicts *effort*;
Δ predicts *wrongness*. Every green-but-wrong outcome in this repo's history was Δ>0 routed as Δ=0. This
survived the falsification of the mechanism that was meant to compute it.

**Independent convergence as signal.** The PM and EM agents, working separately, both arrived at gate
composition as the binding constraint — matching the repo's own round-16 finding. Three independent arrivals
is why it was fixed first.
