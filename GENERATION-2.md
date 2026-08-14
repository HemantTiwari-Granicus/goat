# Generation 2 — the re-baseline after the gate-parity merge

Roadmap ticket **M1**. Recorded 2026-08-14, after merging `fix/gate-parity`, `fix/focus-return-gap`,
`fix/classify-hardening` and `fix/jsx-reparse` into `main`.

Generation 1 measured an oracle whose gate composition was supplied by each caller — the runner wired four
gates, the MCP server wired eight, and thirteen `act:` templates emitted assertions only G1 could decide.
Numbers taken under that wiring are not comparable to numbers taken after it. This file is the line between
them.

## Verifier identity

`VERIFIER_VERSION` is now **derived** from the oracle's composition
(`packages/a11y-verify/src/standard-gates.ts`), not hand-edited. It was frozen at `'0.0.1'` across 122 commits
and 60+ gate fixes, which is what made the generation boundary invisible in the first place.

Generation 2 verifier: **`oracle-c967892dbaa5`**

Standard gate set: **G1, G2a, G2b, G8, G7, G4, G6, G3**. G5 stays pipeline-only — it needs a before/after
pair and runs at runner step 11.

## Frozen artifacts

These are deterministic and byte-reproducible. Each hash below was produced by re-running the generator on
merged `main` and confirming a clean tree — not by copying the previous value.

| Artifact | sha256 (first 16) | Status under generation 2 |
|---|---|---|
| `packages/act-corpus/data/derived/calibration-full.json` | `55902f0174e3df9f` | unchanged — re-run, byte-identical |
| `eval/phase2/results.json` | `a764f1a812cd4edd` | unchanged |

Calibration under generation 2: **0/106 false-PASS**, holding.

## Deliberately NOT frozen

**`eval/fix-agent/phase5-fallback-results.json`** (`e47341fa56c8ae6e`) — this harness **spawns the real
model**. Its output is a draw from a nondeterministic process, so freezing its hash as a generation-2 artifact
would assert a reproducibility this file does not have. It is a record of one run, not a baseline. Treat any
future difference in it as resampling noise until a variance study says otherwise.

## What this re-baseline does NOT establish

The re-measurement moved nothing: calibration byte-identical, phase-2 7/2/1, phase5 10/10. **That is not
evidence the gate-parity fix was unnecessary.** Calibration already wired G1 and never suffered the gap, and
not one of the ten eval tickets routes to an `engineRule` template — the eval set was shaped around the old
four-gate wiring, so it is structurally blind to the defect that was fixed.

Two instruments are therefore still missing, and neither is scheduled here:

1. **Eval tickets that route to `engineRule` templates.** Thirteen of twenty-three `act:` templates are that
   shape and none is represented in the eval set.
2. **Calibration over the `pattern:*` half of the namespace.** `calibrate-full.mjs` iterates only ACT corpus
   cases, so "0/106 false-PASS" covers the ACT-derived templates — while the `pattern:*` half carries 8 of the
   10 real tickets.

Until those exist, generation 2 is a *safety* baseline (nothing regressed) and not a *capability* baseline.
Quote it accordingly.
