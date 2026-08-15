# SESSION-REPORT: focus-return gap

Branch: `fix/focus-return-gap` (based on `fix/gate-parity`)
Tests after fix: **1408 passed** (was 1399 at base)

## Defect

G6 implements `focus-returns-to-invoker` (`behavior.ts`). No Gate 0 template emitted it, so no compiled ticket ever asked. Compounding that, `pattern:dialog-focus-management` only asserted trap + Escape. A modal whose *close* path strands focus on `<body>` (dialog hidden before restore) passed every emitted assertion.

## 1. Before/after fixture proof (the crux)

Fixture: `packages/a11y-verify/test/fixtures/focus-return.html`
Test: `packages/a11y-verify/test/focus-return-gap.test.ts`

| Fixture | Spec shape | Verdict | Evidence |
|---|---|---|---|
| Strand dialog (hide first, no restore) | **BEFORE** emission: trap + Escape only | **PASS** | Gap was real: close-path strand is invisible |
| Same strand dialog | **AFTER** compiled `pattern:dialog-focus-management` (adds restore) | **FAIL** | `restore` fails: expected focus on `#strand-open`, actual `focus is on <body>` |
| Correct dialog (restores to invoker) | AFTER compiled template | **PASS** | False-positive guard |

## 2. Where close-path coverage landed

**In G6's behavior sequence only**, not in the vacuity guard.

`focus-returns-to-invoker` already opens via the invoker, presses Escape, waits for dismiss, then checks focus on the invoker. Wiring the template makes every dialog-key verify exercise that close path.

The vacuity guard (runner step 10) re-runs the full spec on the unpatched substrate. Once restore is in the spec, vacuity covers close for free: an unpatched strand-close page must FAIL restore (or trap/esc). Special-casing a "closed" state in the vacuity guard would duplicate G6 and fight setup that opens the dialog for trap/esc.

## 3. Unreachable-capability audit

Lock test: `packages/gate0/test/unreachable-capabilities.test.ts`

Fails if a `BehaviorScenario` (or assertion kind) is decidable but neither emitted by a Gate 0 template nor listed in an acknowledged table.

| Capability | Gate | Emitted by | Verdict |
|---|---|---|---|
| `focus-returns-to-invoker` | G6 | `pattern:dialog-focus-management` (this branch) | **wired** |
| `focus-trapped-in-dialog` | G6 | `pattern:dialog-focus-management` | wired (pre-existing) |
| `escape-closes` | G6 | `pattern:dialog-focus-management` | wired (pre-existing) |
| `focus-moves-into-region-on-open` | G6 | `pattern:focus-moves-into-region-on-open` | wired |
| `arrow-keys-traverse-composite` | G6 | `pattern:composite-arrow-traversal` | wired |
| `arrow-key-stays-within-composite` | G6 | `pattern:composite-arrow-boundary` | wired |
| `activation-moves-focus-to-target` | G6 | `pattern:bypass-block-skip-link` | wired |
| `pointer-activation-reaches-target` | G6 | `pattern:pointer-activation-reaches-target` | wired |
| `focus-visible-at-every-stop` | G6 | `act:oj04fd` | wired |
| `no-keyboard-trap` | G6 | `act:80af7b` | wired |
| `tab-order-matches-dom` | G6 | none | **wire-later** (hand-spec / no-key until a ticket forces a key) |
| `expanded-state-flips` | G6 | none | **wire-later** (catalogue still `no-key:expanded-state-flips`) |
| `single-tabbable-in-composite` | G6 | none | **wire-later** (not a substitute for arrow traversal; keep no-key) |
| `announcement` kind | G3 | none | **pipeline-only** (ARIA-AT / announcement corpus) |
| `aria-at` kind | G4 | none | **pipeline-only** (corpus-driven) |
| G5 regression | G5 | n/a | **pipeline-only** (needs before/after; runner step 11) |

Nothing deleted: the three remaining unemitted G6 scenarios are real checks with honest no-key catalogue entries.

## 4. What changed in Gate 0

`pattern:dialog-focus-management` now requires `invoker` and emits:

1. `focus-trapped-in-dialog` (`within`)
2. `escape-closes` (`target` ← `dialog`)
3. `focus-returns-to-invoker` (`invoker`, `target` ← `dialog`)

Eval ticket params for DMSMVR-4584 gained `invoker: '#t4584-open'`.

## 5. Catalogue sync (forced by lock tests)

`packages/inference/` was listed as parallel-owned. The catalogue↔gate0↔labels triangle (`catalogue.test.ts`, `labels-vocabulary.test.ts`) turns red if Gate 0 gains a required param the catalogue omits. Minimum sync applied:

- catalogue: add `invoker`; remove `no-key:focus-returns-to-invoker`; route return-focus tickets to the dialog key
- baseline: `invoker` slot nouns; return-focus text → `pattern:dialog-focus-management`
- `eval/phase3/labels.json`: 4584 gains `invoker` (APG modal invoker; not arm-tuning)

Without that sync, `pnpm -r test` cannot be green after an honest template wire.

## 6. Measurements (standing baselines never edited)

Standing sha256 (unchanged after the run):

| Artifact | sha256 |
|---|---|
| `packages/act-corpus/data/derived/calibration-full.json` | `55902f0174e3df9f3c64dc0fd51db32b6d8ec0345e5a91a108e87b33ff501566` |
| `eval/phase2/results.json` | `a764f1a812cd4edd71a14b2f48bdd6155d9c7b7025420fc9b54d74020998a630` |
| `eval/fix-agent/phase5-fallback-results.json` | `e47341fa56c8ae6ec0d535f8b9b690dcbadb254c6b76c0fcbd849ff8a9ab636e` |

New results under `eval/focus-return/` (see `COMPARISON.md`).

### Calibration

| | before | after |
|---|---|---|
| false-PASS | **0/106** | **0/106** |
| correctly FAILed | 92/106 | 92/106 |
| Changed rows | | **0** |

False-PASS stayed 0. No halt.

### Phase 2

Before/after: **7 SOLVED / 2 REFUSED / 1 FIX-REFUSED**. Every row unchanged.

Cause: DMSMVR-4584 remains REFUSED (component rewrite, not a bounded transform). Adding restore does not change that refusal. Other tickets do not use the dialog key.

### Phase5 fallback

Before/after: **10/10 PR-READY**. Every row unchanged.

Note: the model patch for 4584 now mentions restoring focus to `#t4584-open` (the new assertion). Outcome stayed PR-READY.

### ACT transforms

**38/38** decidable ACT failures handled correctly (unchanged). Dialog pattern is outside the ACT corpus.

## 7. Could not / did not wire

- Separate key `pattern:focus-returns-to-invoker`: rejected; return is APG modal behaviour and belongs on the dialog key. A non-dialog overlay that only needs return without trap remains a vocabulary gap (see phase3 labels coverage note on 4195-adjacent cases).
- `tab-order-matches-dom`, `expanded-state-flips`, `single-tabbable-in-composite`: still no honest ticket-driven key; left acknowledged unreachable with lock coverage.
- Vacuity guard rewrite: unnecessary once G6 emits restore (see §2).

## 8. Existing tests that encoded the broken shape

None asserted "dialog key omits restore" as a desired property. Catalogue/baseline tests that treated return-focus as `abstain:no-key` were updated to the dialog key (they encoded the gap, not a product invariant worth keeping).
