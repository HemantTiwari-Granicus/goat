# B2 evidence — the Claude envelope, 2026-08-21

Raw material for [ADR 0005 Appendix A](../../../../decisions/0005-effective-tokens.md) and the
[session report](../../../sessions/2026-08-21-b2-dollar-authority.md). Every number in either
document is re-derivable from this directory.

## What is here

| File | What it is |
|---|---|
| `haiku-small-{1,2,3}.json` | Three repeats, same 41-character prompt, `claude-haiku-4-5-20251001`. The disjointness question of ADR 0005 §Why.4 |
| `haiku-large-{1,2}.json` | Two repeats, 40,285-character prompt, same model. A second token mix, so the price fit has more than one point |
| `sonnet-small-1.json`, `sonnet-large-1.json` | Same two prompts on `claude-sonnet-5`. These are the runs that identify the price schedule **and** expose the auxiliary call, because it lands under its own model key |
| `cap-{tiny-small,tiny-large,mid-large,ample-large}.json` | Four runs varying `--max-budget-usd`. Three abort, one succeeds. §A.7 |
| `measure.sh`, `cap.sh` | The capture scripts. Re-running them takes **new** measurements into `runs/` and `cap-runs/`; it does not reproduce these |
| `analyse.mjs`, `solve.mjs` | The analysis. These **do** run in place over the envelopes here |
| `analysis.txt`, `price-fit.txt` | Their output, as committed |

## Reproducing the analysis

```bash
cd docs/history/evidence/2026-08-21-b2-dollar-authority/B2
node analyse.mjs
node solve.mjs
```

Both skip `cap-*.json`: a capped abort reports `usage` with every counter zero **by design**
(§A.7), so including it in the healthy-run tables would average an absent measurement into a
present one — the exact defect shape this repository keeps paying for.

## The one thing to read first

`solve.mjs` fits the cache rates rather than assuming them. **Two equations in two unknowns always
fit exactly, so the residual proves nothing** — the discriminator is whether the fitted multipliers
are the published ones. Under list rates they land on 0.1000× and 2.0000×; under the introductory
rates they force 0.1533×, which nobody publishes. That is the whole argument for "the meter charges
list", and it is worth checking before citing it.
