# @wcag-bot/act-corpus

W3C ACT Rules corpus plus the fixability triage derived from it.

Two jobs: it is the **calibration corpus** that Phase 0c gates on (docs/build.md §III), and it is the
**source of the codemod backlog** (docs/build.md §III, Phase 1).

## Contents

### `data/raw/` — upstream, unmodified

| File | What |
|---|---|
| `testcases.json` | 1,134 ACT test cases across 91 rules, each labelled `passed` / `failed` / `inapplicable`, with a URL to the test HTML. Fetched from `https://act-rules.github.io/testcases.json`. |
| `rules-merged.json` | Applicability, expectations, assumptions and WCAG mapping, extracted from all 91 rule pages at `act-rules.github.io/rules/<id>`. |

### `data/derived/` — our classification

| File | What |
|---|---|
| `rule-classification.json` | Per-rule record: scope (COMPONENT/PAGE), fixability (CODEMOD/LLM/HUMAN/DETECT_ONLY), the concrete transform where applicable, and the deterministic post-fix verifier. |
| `codemod-backlog.json` | The 35 CODEMOD rules with frequency × ease scores. The Phase 1 build order. |
| `codemod_table.md`, `llm_table.md`, `human_list.md`, `detect_list.md` | Rendered, readable versions of the above. |

### `scripts/` — the derivation, auditable and re-runnable

`build.py` (classification), `score.py` (frequency × ease ranking), `render.py` (markdown output).
Python because this is corpus/stats work — see [ADR 0001](../../docs/decisions/0001-node-typescript.md).

## Headline numbers

91 rules: **CODEMOD 35 (38.5%)** · LLM 33 (36.3%) · HUMAN 22 (24.2%) · DETECT_ONLY 1.
Scope: COMPONENT 70 (77%) / PAGE 21 (23%). Of the 68 automatable rules, 47 are component-scoped and
therefore loop-eligible; 21 are page-scoped and need a whole-document pass outside the loop.

## Two things not to lose

**Calibration is the hard gate.** Phase 0c requires **<1% false-PASS on the `failed` cases**. False-PASS
is the only error class that reaches production — false-FAIL only costs an escalation. Nothing
downstream starts until that holds.

**`23a2a8` (missing alt text) is HUMAN, not CODEMOD** — despite being the single most common failure in
the wild. The ground truth is in pixels, and a wrong "decorative" call silently hides real content,
which is worse than leaving the ticket open.

## Provenance

Fetched 2026-08-11. Upstream is unversioned, so `data/raw/` is the pin — treat re-fetching as a
deliberate, reviewed act, not a refresh. A change in the corpus invalidates prior calibration runs;
`eval_result` rows are keyed on verifier version for exactly this reason (ARCHITECTURE §8).
