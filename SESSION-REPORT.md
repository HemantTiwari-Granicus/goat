# FAILS

D1 refusal-kind falsifier: the proposed `RefusalKind` → difficulty mapping does not survive the measured record. Two of the three load-bearing refusals never emit a `RefusalKind` at all, and both were model-solved; 4584 does **not** emit `target-not-found`.

## Verdict (kill question)

**FAILS.** Dry-running the fix path and reading typed `RefusalKind` cannot score difficulty for the tickets that matter most.

- **DMSMVR-5192**: emits exact `existing-behaviour` → predicted `D2-HARD` → ground truth model-solved. This one cell holds.
- **DMSMVR-5071** and **DMSMVR-4584**: emit **no** `RefusalKind` (adapter prose only, no transform selected). Predicted `UNDECIDABLE` ("capability gap, not a hard ticket"). Ground truth: both `PR-READY` via `model:cursor-agent` in `eval/fix-agent/phase5-fallback-results.json`. That is the same outcome class as 5192, mis-scored.
- **4584 specifically**: does **not** emit `target-not-found`. Measured adapter reason is the `NOT_COVERED` prose about `window.confirm` / ConfirmDialog across 14 files. The design's feared `target-not-found` → `UNKNOWN` path is not what the code emits. The real failure is worse: **no kind**, routed to `UNDECIDABLE`, for a ticket the bot demonstrably handles.

## Method

Measurement-only script: `eval/d1-refusal-falsifier/dry-run.mjs` (no production `src/` edits).

Two real paths per ticket:

1. `createCodemodFixer().fix(...)` when the phase5 eval supplies a `fixHint` (typed `RefusalKind` source of truth).
2. `createStagedCodemodFixer().fix(...)` (what `runTicket` step 7 actually sees).

Ticket table, compile keys, and fixHints copied from `eval/phase5/run.mjs`. Standing baselines were not modified.

Blocked without inventing a seam: **no shipped `key → transform → params` map**. Dry-run used the eval's hardcoded `fixHint`s. That absence is itself a finding (CURSOR-TASK notes it "pays twice").

## RefusalKind enum (closed set)

From `packages/codemod/src/types.ts`:

`unknown-codemod` · `missing-param` · `target-not-found` · `ambiguous-target` · `existing-behaviour` · `attribute-conflict` · `signal-missing` · `no-change` · `spec-tampered` · `io-error`

Runner seam: `FixOutcome` refusal has **only** `reason: string` (no `kind` field). `runner-adapter` folds kind into `[kind] …`; phase5 `fixer.mjs` folds into `kind: …` when a transform refuses, or emits bare prose for `NOT_COVERED`.

## Per-ticket dry-run table

| Ticket | compileKey | Transform | Patch? | Typed RefusalKind | Adapter | Predicted | Ground truth | Fit |
|---|---|---|---|---|---|---|---|---|
| DMSMVR-4569 | act:97a4e1 | name-card-icon-buttons | yes | (none) | ok | D0-DETERMINISTIC | codemod PR-READY | fit |
| DMSMVR-4913 | act:97a4e1 | name-toolbar-actions | yes | (none) | ok | D0-DETERMINISTIC | codemod PR-READY | fit |
| DMSMVR-4209 | pattern:generic-wrapper-has-no-aria-label | strip-generic-aria-label | yes | (none) | ok | D0-DETERMINISTIC | codemod PR-READY | fit |
| DMSMVR-4196 | pattern:bypass-block-skip-link | insert-skip-link | yes | (none) | ok | D0-DETERMINISTIC | codemod PR-READY | fit |
| DMSMVR-4195 | pattern:focus-moves-into-region-on-open | focus-region-on-open | yes | (none) | ok | D0-DETERMINISTIC | codemod PR-READY | fit |
| DMSMVR-5055 | pattern:composite-arrow-traversal | apply-roving-tabindex | yes | (none) | ok | D0-DETERMINISTIC | codemod PR-READY | fit |
| DMSMVR-5110 | pattern:composite-arrow-traversal | apply-roving-tabindex | yes | (none) | ok | D0-DETERMINISTIC | codemod PR-READY | fit |
| DMSMVR-5192 | pattern:composite-arrow-boundary | apply-roving-tabindex | no | **existing-behaviour** | `existing-behaviour: …` | D2-HARD | model PR-READY | fit |
| DMSMVR-5071 | pattern:pointer-activation-reaches-target | **(none)** | no | **(none)** | prose only | UNDECIDABLE | model PR-READY | **MISFIT** |
| DMSMVR-4584 | pattern:dialog-focus-management | **(none)** | no | **(none)** | prose only | UNDECIDABLE | model PR-READY | **MISFIT** |

Exact emitted strings for the three refusals:

- **5192** typed kind: `existing-behaviour`
  - reason: `#t5192-nav already binds keydown. This transform only ADDS behaviour…`
- **5071** typed kind: **absent** (transform never called)
  - adapter reason: `the fix is app-specific overlay state management — deciding *when* the overlay may tear down relative to the pointer sequence. No bounded pattern covers it, and a transform that guessed would be authoring logic, not applying a recipe.`
- **4584** typed kind: **absent** (transform never called)
  - adapter reason: `a browser-supplied confirm() is not an element in the page, so there is nothing to focus-manage. The human fix replaces window.confirm with a new ConfirmDialog component across 14 files — that is a component being written, not a pattern being applied.`

Raw JSON: `eval/d1-refusal-falsifier/dry-run-results.json`.

## Confusion table (predicted level vs actual outcome)

| Predicted (from dry-run) | Actual (fallback author / phase5) | Tickets |
|---|---|---|
| D0-DETERMINISTIC | codemod PR-READY (~1s class) | 4569, 4913, 4209, 4196, 4195, 5055, 5110 |
| D2-HARD | model PR-READY (73–107s class) | 5192 |
| UNDECIDABLE | model PR-READY (same class as 5192) | **5071, 4584** |
| D3-HUMAN | (none in this set) | — |
| UNKNOWN | (none in this set) | — |

No ticket emitted `signal-missing` or `target-not-found` on this dry-run. The D3 and feared-UNKNOWN rows are empty against ground truth here.

## How much signal RefusalKind carries

On the ten real tickets: **almost none as a difficulty instrument.**

- Only **one** of ten tickets produces a typed refusal kind: `existing-behaviour` (5192).
- Two of three known refusals never enter the enum.
- `signal-missing` (the design's D3 signal) does not appear on this corpus at all (4569 now patches; the kind exists in transforms for missing naming signals, but not on these ten outcomes).
- Across transform source, call sites skew to `target-not-found` and `io-error` (locator / apply failures), not to the two kinds the difficulty table leans on. The enum is rich in declaration and poor in discriminating the measured refusals.

## What blocked measurement

1. **No shipped key → transform → params map.** `eval/phase5/fixer.mjs` has `COVERAGE` (key → prose) and `NOT_COVERED` (key → prose), not key → codemod name. Selecting a transform requires eval-local `fixHint`. Without that, dry-run as an automatic instrument does not start.
2. **5071 / 4584 are refused before any transform runs.** There is no `RefusalKind` to read; inventing one would be reinterpreting prose.
3. **Runner contract drops the type.** Even when a transform refuses, step 7 consumers see a string unless they parse a prefix.

## What would fix it (if anyone still wants difficulty scoring)

1. **Do not score difficulty from `RefusalKind` alone.** The phase5 coverage split already exists: in `COVERAGE` vs in `NOT_COVERED`. Measured: `NOT_COVERED` tickets (5071, 4584) are model-solvable, same as `existing-behaviour`. Map both to model territory (`D2-HARD`), not `UNDECIDABLE`.
2. **If a typed kind is required at the adapter**, add an adapter-level kind for "no bounded pattern" (e.g. `no-pattern`) distinct from transform `RefusalKind`, and treat it like `existing-behaviour` for routing. Do not pretend it is `target-not-found`.
3. **A richer enum does not fix 5071/4584.** They never call a transform. Enriching `RefusalKind` without wiring a transform (or an adapter kind) changes nothing.
4. **Abandon dry-run-as-difficulty** is the honest alternative: phase5 + fallback outcomes already classify D0 vs model-reachable. Building the missing key→transform map "pays twice" and still leaves the `NOT_COVERED` blind spot.

## Gates

Baseline before measurement: `pnpm -r build && pnpm -r typecheck && pnpm -r test` → **1399 passed**.

Standing baseline sha256 (unchanged):

| Artifact | sha256 |
|---|---|
| `packages/act-corpus/data/derived/calibration-full.json` | `55902f0174e3df9f3c64dc0fd51db32b6d8ec0345e5a91a108e87b33ff501566` |
| `eval/phase2/results.json` | `a764f1a812cd4edd71a14b2f48bdd6155d9c7b7025420fc9b54d74020998a630` |
| `eval/fix-agent/phase5-fallback-results.json` | `e47341fa56c8ae6ec0d535f8b9b690dcbadb254c6b76c0fcbd849ff8a9ab636e` |

Reproduce: `node eval/d1-refusal-falsifier/dry-run.mjs`
