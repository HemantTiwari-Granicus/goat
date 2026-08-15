# SESSION-REPORT: gate-parity

Branch: `fix/gate-parity` (based on `main` / `b1c6f0c`)
Verifier after fix: **`oracle-c967892dbaa5`**

## Defect

`verify()` took its gates as a caller-supplied array. The runner wired four gates (G2a, G2b, G8, G6) and ran G5 separately; the MCP server wired eight. Thirteen of twenty-three `act:` templates are `engineRule` (`kind:'rule'`), which only G1 can decide. Those tickets reached step 5 as INCONCLUSIVE and were reported as `BASELINE-DID-NOT-REPRODUCE`, a lie: the baseline was never decidable.

## 1. One gate set, owned by the oracle

`packages/a11y-verify/src/standard-gates.ts` exports:

- `STANDARD_VERIFY_GATE_IDS` / `createStandardGates(session, { reset })` — G1, G2a, G2b, G8, G7, G4, G6, G3
- G5 stays pipeline-only (needs a before/after pair; runner step 11)
- `ASSERTION_KIND_DECIDED_BY` — kind → required gate

Consumers: `packages/runner/src/run.ts` and `packages/mcp-server/src/operations.ts` both call `createStandardGates`. Eval harnesses (`calibrate-full.mjs`, `eval/phase2/run.mjs`) were switched too so re-measure uses the same composition.

Lock test: `packages/a11y-verify/test/standard-gates.test.ts` fails if runner or mcp-server introduce a second `gates: [ create*Gate…` literal or a local `gatesFor` that rebuilds the set.

## 2. Typed undecidable outcome

`gateCoverageGaps(spec, gateIds)` lists assertions the composed set cannot decide.

Runner outcome: **`GATE-SET-INCOMPLETE`** (fields: `compileKey`, `gaps[]` with `assertionId`, `assertionKind`, `missingGate`). Fired after open, before baseline. Action text explicitly says not to treat it as `BASELINE-DID-NOT-REPRODUCE`.

MCP / CLI: `verifySpec` status **`undecidable-spec`** with the same `gaps`.

Regression test: `escalations.test.ts` injects the old four-gate set via `deps.composeGates` against `act:5f99a7` and asserts `GATE-SET-INCOMPLETE` naming G1.

## 3. Derived `VERIFIER_VERSION`

Was frozen at `'0.0.1'` across 122 commits. Now:

```
oracle- + sha256(JSON.stringify({ gates, kindToGate, pipelineOnly: ['G5'] })).slice(0, 12)
```

Evaluates to **`oracle-c967892dbaa5`**. Surfaced on every `VerifyResult.verifierVersion` (unchanged call sites).

## 4. Re-measure (standing baselines never edited)

Standing sha256 (unchanged after the run):

| Artifact | sha256 |
|---|---|
| `packages/act-corpus/data/derived/calibration-full.json` | `55902f0174e3df9f3c64dc0fd51db32b6d8ec0345e5a91a108e87b33ff501566` |
| `eval/phase2/results.json` | `a764f1a812cd4edd71a14b2f48bdd6155d9c7b7025420fc9b54d74020998a630` |
| `eval/fix-agent/phase5-fallback-results.json` | `e47341fa56c8ae6ec0d535f8b9b690dcbadb254c6b76c0fcbd849ff8a9ab636e` |

New results under `eval/gate-parity/` (see `COMPARISON.md`).

### Calibration

| | before | after |
|---|---|---|
| false-PASS | **0/106** | **0/106** |
| correctly FAILed | 92/106 | 92/106 |
| false-FAIL | 11/123 | 11/123 |
| Changed rows | | **0** |

False-PASS stayed 0. No halt.

Standing calibration already ran G1; adding G3/G4/G8 (skipped when unused) moved no ACT verdicts.

### Phase 2

Before/after: **7 SOLVED / 2 REFUSED / 1 FIX-REFUSED**. Every row unchanged.

Cause: none of the ten eval tickets routes to an `engineRule` template (the set is shaped like the old four-gate wiring). Expanding the gate set does not change those outcomes.

### Phase5 fallback

Before/after: **10/10 PR-READY**. Every row unchanged. Same reason as phase 2.

### What *did* become decidable on the runner

These thirteen `act:` templates emit `kind:'rule'` and were undecidable on the runner’s old four-gate set. They are now covered by G1 via `createStandardGates`:

| key | axe rule |
|---|---|
| `act:59796f` | `input-image-alt` |
| `act:5f99a7` | `aria-valid-attr` |
| `act:5c01ea` | `aria-allowed-attr` |
| `act:674b10` | `aria-roles` |
| `act:4e8ab6` | `aria-required-attr` |
| `act:bc4a75` | `aria-required-children` |
| `act:6cfa84` | `aria-hidden-focus` |
| `act:a25f45` | `td-headers-attr` |
| `act:b5c3f8` | `html-has-lang` |
| `act:bf051a` | `html-lang-valid` |
| `act:2779a5` | `document-title` |
| `act:b4f0c3` | `meta-viewport` |
| `act:bc659a` | `meta-refresh` |

An incomplete gate set against any of these now escalates as `GATE-SET-INCOMPLETE` instead of lying at step 5.

## Existing tests changed

| File | Reason |
|---|---|
| `packages/runner/test/escalations.test.ts` | Added `GATE-SET-INCOMPLETE` case; injects the old 4-gate wiring via `composeGates` to prove the mislabel cannot return as `BASELINE-DID-NOT-REPRODUCE`. |
| `packages/a11y-verify/test/standard-gates.test.ts` | **New** lock + coverage + version tests. |
| `packages/cli/src/commands.ts` | Handle `undecidable-spec` (typecheck required after MCP union widened). |
| `packages/mcp-server/src/tools.ts` | Same for the MCP tool response path. |
| `packages/a11y-verify/scripts/calibrate-full.mjs` | Use `createStandardGates`; optional `GATE_PARITY_OUT` so standing `calibration-full.json` is not overwritten. |
| `eval/phase2/run.mjs` | Use `createStandardGates`; optional `GATE_PARITY_OUT`. |
| `eval/fix-agent/phase5-fallback.mjs` | Optional `GATE_PARITY_OUT` only (runner already uses the standard set). |

No standing baseline expectations were edited. No codemod package touched. No docs/learning.md edit.

## Gates at finish

`pnpm -r build && pnpm -r typecheck && pnpm -r test` must be green on this branch before this report is considered done.
