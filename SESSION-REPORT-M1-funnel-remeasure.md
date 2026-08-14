# M1 — re-measuring the classify funnel on generation 3

ROADMAP-NEXT.md's first unblocked item: the 9 real open Jira tickets pulled on `work/jira-tiers`
compiled **4 of 9** at a generation-2 base. Generation 3 added the tooltip key and the probed-slot
fix, both of which were *predicted* to move that number to ≥6/9. Nobody had run it. It is free, so it
ran.

Same nine tickets (stored as files on `work/jira-tiers`, so no live Jira is needed), same command
(`wcag classify --live`), newer catalogue.

## Result: 4/9 → 5/9 on the clean run

| ticket | generation 2 | generation 3 | |
|---|---|---|---|
| DMSMVR-5098 | `act:97a4e1` | `act:97a4e1` | — |
| DMSMVR-4577 | `act:afw4f7` | `act:afw4f7` | — |
| DMSMVR-4994 | `pattern:bypass-block-skip-link` | `pattern:bypass-block-skip-link` | — |
| **DMSMVR-5139** | **`abstain:no-key`** | **`pattern:keyboard-focus-exposes-tooltip`** | **win** |
| **DMSMVR-4996** | **`abstain:too-vague`** | **`pattern:generic-wrapper-has-no-aria-label`** | **win** |
| **DMSMVR-5187** | **`pattern:composite-arrow-traversal`** | **`abstain:too-vague`** | **lost** |
| DMSMVR-4897 | `abstain:too-vague` | `abstain:too-vague` | — |
| DMSMVR-4937 | `abstain:too-vague` | `abstain:too-vague` | — |
| DMSMVR-4993 | `abstain:too-vague` | `abstain:too-vague` | — |

**Both predicted mechanisms fired, exactly as named.**

- **DMSMVR-5139** was the *only* `abstain:no-key` in the generation-2 pull — the one abstention caused
  by a genuine catalogue hole rather than ticket prose. The tooltip key closed it. That is the
  cleanest possible confirmation that the key was built for a real gap.
- **DMSMVR-4996** was recorded as a near-miss: the classifier wanted
  `pattern:generic-wrapper-has-no-aria-label` and refused because the template's required `count` slot
  was unfilled. The probed-slot fix filled it. Also confirmed.

## The third row is the finding

DMSMVR-5187 compiled at generation 2 and abstained here, which reads as a regression. It is not one.
Re-run three times, it returned `pattern:composite-arrow-traversal` every time — the generation-2
answer.

**So `classify` is non-deterministic on real tickets, and the funnel number is a single sample of a
stochastic process.** Both 4/9 and 5/9 are k=1 measurements. Neither has error bars, and the
difference between them is within the variance of one ticket.

This is not a new idea in the repo — [PHASE3.md:219](./PHASE3.md) already predicted it: *"One
subagent per ticket yields no variance estimate. Run k≥5 per ticket — the model's run-to-run variance
will very likely exceed the between-arm gap."* That advice was written about the phase-3 A/B and was
never applied to the funnel. This is the first observation of the effect on a real ticket.

**Consequence for the roadmap:** an exit criterion of "≥6/9 compiled" is not measurable as written.
It needs a stated k and a rule for what counts as compiled (modal answer? any run? all runs?). Until
then, no funnel number in this repo should be quoted as a rate.

## Provenance of these numbers

The nine-ticket batch ran **20:31:28–20:34:59**. A concurrent job rebuilt `fix-agent`'s `dist` at
**20:36:58**, after the batch completed — so the table above is measured against a single, stable
build and is clean.

The three confirmation re-runs of DMSMVR-5187 ran between those times and **may straddle the
rebuild**. They are therefore reported as an indication that the abstention is not stable, not as a
variance measurement. A proper k=5 run on a quiescent tree is still owed.

## What I could not verify

- **No variance figure.** The k=5 run was started and deliberately killed once the concurrent rebuild
  was discovered, rather than reporting a number measured against a moving build. 1-abstention-in-4 is
  an observation, not a rate.
- **Whether the two wins are stable.** Both are k=1. If `keyboard-focus-exposes-tooltip` fires on only
  some runs of DMSMVR-5139, the capability is weaker than the table implies. This is the single most
  important thing to measure next, because those two rows are what generation 3 bought.
- **Whether generation 2's 4/9 would still reproduce** on its own tree. The baseline is quoted from
  `work/jira-tiers`'s report, not re-measured.
- **The classifier model version differs** from the generation-2 run (`cursor-agent`
  `2026.08.11-e8db854` here). Some of the movement in either direction may be the provider, not the
  catalogue. Nothing here separates those.
- **Nine tickets is not a backlog.** ROADMAP-NEXT.md flags that the 83% Mosaic-blocked figure these
  were drawn from came from a query the repo itself calls the wrong label set.
