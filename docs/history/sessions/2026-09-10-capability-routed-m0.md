# Capability-routed accessibility safety repairs

Work began 2026-09-09 and continued 2026-09-10, from
`46a021ee970278477d62091505fe0e6244f0cdb8`. **Status: first safety repair batch implemented,
independently reviewed, and locally validated; one measured readiness reduction remains.**
The [roadmap](../../roadmap.md) remains the live queue; the
[reliability review](../../plans/2026-09-09-accessibility-reliability-review.md) contains the findings
and M0–M5 completion conditions. This record does not claim a completed ticket or QE acceptance.

Shri requested: “use models according to their capabilities, astra just plans and we juggle
between different models to solve.” Astra prepared briefs, assigned ownership, interpreted review
findings, and maintained planning documents. Other models edited production code, ran tests,
and performed code review.

## Assignments and current outcomes

| Work | Builder | Different-model reviewer | Status |
|---|---|---|---|
| R1/R2: whole-page regression and uncertainty accounting | Sol; a second Sol handles review corrections | Terra | Core correction and end-to-end integration controls accepted |
| R3: simulator traversal completion | Terra | Sol | Traversal repair and integration adjustment accepted |
| R5: adaptive contrast and exact bold-text cutoff | Luna | Sol | Accepted on the bounded compiler/browser contract |
| R9: disclosure state and controlled-region agreement | Luna initially; escalated to Sol | Terra | Accepted on the declared state/visibility contract |

All reviews are **intra-family**. Different models and fresh review briefs helped uncover defects;
they do not establish independence from shared model limitations or replace observed reader behavior.
Terra prepared the isolated baseline measurements; Luna runs the combined candidate checks and
compares the four evaluation instruments after source changes settle.

## What independent review changed

Passing focused tests was insufficient in three initial patches:

- Simulator node/utterance identity missed accessibility-record invalidation. The first correction
  handled invalidation during setup; a second review found an ordinary delayed DOM update could
  still produce a partial transcript marked complete. The revised policy abstains on observed
  reading-surface mutations during traversal. A subsequent review caught a final awaited-read race;
  completion now requires a synchronous mutation drain after that read.
- Lowering the compiler's contrast floor exposed a rounded bold-font threshold in G7. Tests now
  distinguish text below 14pt from actual 14pt text and retain stricter explicit thresholds.
- Disclosure validation initially checked only one controlled region, allowed an unrelated override,
  silently selected one ambiguous fallback match, and sampled asynchronous rendering too early.
  That broader relationship and timing problem was reassigned from Luna to Sol.

Terra also refuted the first Sol regression patch: a changed uncertainty category could keep the
same identity, required coverage could disappear when a finding moved outside the target, invalid
scan metadata could be accepted, and incomplete coverage could be mislabeled as an introduced
violation. The correction must preserve the distinction between a known failure and an unknown.

Immutable intermediate review packets:

- [Initial simulator/contrast review](../evidence/2026-09-09-m0-implementation/review-simulator-contrast/review.json).
- [Simulator/contrast second review](../evidence/2026-09-09-m0-implementation/review-simulator-contrast/review-rerun-2026-09-10.json).
- [Simulator final-read race](../evidence/2026-09-09-m0-implementation/review-simulator-contrast/review-final-r3-2026-09-10.json).
- [Accepted simulator correction](../evidence/2026-09-09-m0-implementation/review-simulator-contrast/review-final-r3-acceptance-2026-09-10.json).
- [Accepted simulator integration adjustment](../evidence/2026-09-09-m0-implementation/review-simulator-contrast/review-r3-integration-acceptance-2026-09-10.json).
- [Initial disclosure review](../evidence/2026-09-09-m0-implementation/review-behavior/r9-luna-terra.json).
- [Accepted disclosure correction](../evidence/2026-09-09-m0-implementation/review-behavior/r9-terra-final-review.json).
- [Initial regression review](../evidence/2026-09-09-m0-implementation/review-regression/r1-r2-terra.json)
  and [runnable cases](../evidence/2026-09-09-m0-implementation/review-regression/r1-r2-terra-cases.mjs).
- [Sol regression correction](../evidence/2026-09-09-m0-implementation/review-regression/r1-r2-sol-correction.json).
- [Accepted regression correction](../evidence/2026-09-09-m0-implementation/review-regression/r1-r2-terra-final-review.json).

## Validation and limits

Terra freshly ran all four exact-number instruments
against an isolated archive of the starting commit, with its own dependency installation and build.
The [baseline record](../evidence/2026-09-09-m0-implementation/validation/baseline-46a021e-validation.json)
pins the raw logs. Observed results: phase2 **7 solved / 2 refused / 1 fix-refused**; phase5
**7 PR-ready / 3 escalated / 0 false passes**; phase4 **38/38 decidable**; calibration
**0/106 false passes**. Candidate results below distinguish fresh execution from cache replay;
path-dependent spec IDs are not comparable.

The first forced combined candidate run failed: **49/59 tasks succeeded, zero cached**. An older
multi-container assertion expected a definite failure for a single-event reading that the new cursor
contract correctly treats as ambiguous; the new 500-link budget test also exceeded its five-second
test timeout. The runner was canceled without a separate recorded assertion failure. Root document
guards passed. Preserve the
[failed run](../evidence/2026-09-09-m0-implementation/validation/candidate-20260910-combined-turbo.log).

The integration correction retains that original single-event example as an explicit unknown
control, adds named landmarks for a decisive multi-container failure, and introduces a configurable
positive step limit with the existing production default of 500. A six-link fixture now establishes
budget exhaustion at five steps without the expensive traversal. The correction received separate
Sol review, which accepted it in the linked integration packet.

The [second forced run](../evidence/2026-09-09-m0-implementation/validation/candidate-20260910-combined-attempt2-turbo.log)
passed all **537 accessibility tests**, then stopped at an MCP codemod integration test:
**59/65 tasks succeeded, zero cached**. It expected `PR-READY` but received
`REGRESSION-NOT-MEASURED` because six findings had unresolved identity. Sol established that the
path does not lose identity; the fixture cannot establish the new contract. The original fixture
remains a real-path negative control. A separate positive control assigns stable IDs to temporary
baseline and candidate copies before either scan. Both controls pass, with the comparator and
runner unchanged. See the
[integration correction](../evidence/2026-09-09-m0-implementation/review-regression/r1-r2-mcp-integration-sol.json).
Terra [accepted this adjustment](../evidence/2026-09-09-m0-implementation/review-regression/r1-r2-mcp-integration-terra-final-review.json).

The [third combined run](../evidence/2026-09-09-m0-implementation/validation/candidate-20260910-combined-attempt3-turbo.log)
passed **72/72 tasks with zero cache reuse**, including **3,197 tests across 166 files**, using
`pnpm exec turbo run build typecheck test --concurrency=2 --force`. This is the actual command;
it is not a claim that an unbounded `pnpm test` run passed. All candidate instruments then ran
serially and uncached. The [final validation packet](../evidence/2026-09-09-m0-implementation/validation/candidate-20260910-combined-attempt3-summary.json)
pins commands, logs, prior failed attempts, and source hashes:

| Instrument | Fresh baseline | Candidate | Interpretation |
|---|---|---|---|
| [Phase2](../evidence/2026-09-09-m0-implementation/validation/candidate-20260910-combined-attempt3-phase2.log) | 7 solved / 2 refused / 1 fix-refused | Same | Unchanged |
| [Phase5](../evidence/2026-09-09-m0-implementation/validation/candidate-20260910-combined-attempt3-phase5.log) | 7 PR-ready / 3 escalated / 0 false passes | **6 PR-ready / 4 escalated / 0 false passes** | DMSMVR-4569 now abstains on the required identity ambiguity above |
| [Phase4](../evidence/2026-09-09-m0-implementation/validation/candidate-20260910-combined-attempt3-phase4.log) | 38/38 decidable; 34 fixed / 4 refused | Same | Unchanged |
| [Calibration](../evidence/2026-09-09-m0-implementation/validation/candidate-20260910-combined-attempt3-calibrate-full.log) | 0/106 false passes; 11/123 false failures | **0/106 false passes; 9/123 false failures** | Two additional known-good cases pass, from 96/123 to 98/123 |

**Phase5 did not retain its expected headline.** Its original fixture and expected counts remain
unchanged. The extra abstention is a coverage cost of refusing unresolved regression identity;
it does not establish that the original candidate contained a measured defect. Recovering useful
coverage requires stronger identity evidence, not a weaker acceptance rule.

The generated Phase5 and calibration outputs were copied into the validation evidence before
restoring their previously clean tracked originals. Production/source/test hashes match before
and after validation: `d39891bf13b5a128507c6b3dc81ce6290e158539ff6898da91c185c7ec8fb43a`.
The working changes remain local and uncommitted. No live ticket, publication, or QE outcome was
produced by these synthetic checks.

An actual inaccessible-frame scan exceeded a 15-second browser-test bound during the initial
R1/R2 implementation. A subsequent [bounded browser probe](../evidence/2026-09-09-m0-implementation/validation/g5-sandboxed-srcdoc-frame-20260910.json)
completed the sandboxed/srcdoc scan in **29.994 seconds**, within its 45-second observation bound.
It retained `frame-tested` as required coverage uncertainty. G5 returned `INCONCLUSIVE`, with no
new violation; the Mosaic comparator also retained the blocking incomplete result. The earlier
15-second limit was insufficient to characterize this case. This result validates that particular
frame case, not a general completion bound for every iframe configuration. The
[probe source](../evidence/2026-09-09-m0-implementation/validation/g5-sandboxed-srcdoc-frame-20260910.mjs)
is preserved alongside the evidence.

Flat announcement phrase lists still cannot establish subject binding, live-event cause, silence,
or notification cardinality. The simulator checks a bounded observed traversal and does not observe
closed shadow roots or future mutations after its observation ends. Ambiguous single-event walks
abstain, which deliberately reduces decidable coverage. Disclosure visibility checks
do not establish keyboard activation or real screen reader behavior. M1–M5 and empirical reader
calibration remain planned work; no universal accessibility or “flawless bot” claim is supported.
Similarly, fixes with unresolved required regression identity can abstain even when a human can
see the intended repair. M1 needs stronger identity evidence and complete requirement coverage;
that work is necessary to improve useful coverage while retaining the stricter acceptance policy.
