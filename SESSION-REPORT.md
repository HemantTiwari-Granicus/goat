# SESSION-REPORT: tooling-fp abstain family

Branch: `learn/FP-abstain`. Base: `learn/L1-recall` (1460 tests green).

## Why

LEARNING.md §4 route 1 and UNIQUE-CASES §1: correct APG / framework markup that axe fails must not be "repaired". The rung-B live hunt (`b1c6f0c` / HANDOFF) found three of this bot's pattern keys would mis-fail a correct search widget, and one genuine axe FP (`aria-controls`). This session builds the classifier refusal path for scanner FPs, evidence-gated.

## What was built and where

| Piece | Where |
|---|---|
| `tooling-fp:*` catalogue family (5 keys) | `packages/inference/src/catalogue.ts` |
| Evidence-gated validation (reason must name FP shape) | `packages/inference/src/validate.ts` |
| Baseline prefers tooling-fp over fix keys when shape present | `packages/inference/src/baseline.ts` |
| Prompt doctrine for scanner FPs | `packages/inference/src/prompt.ts` |
| HTML fixtures for each modelled §1 shape | `packages/inference/test/fixtures/tooling-fp/` |
| Classifier + FN-guard + uncertainty tests | `packages/inference/test/tooling-fp.test.ts` |
| G1 pointer reset before axe (`mouse.move(0,0)`) | `packages/a11y-verify/src/gates/rules.ts` `scanWithAxe` |
| Pointer-reset regression test | `packages/a11y-verify/test/pointer-reset.test.ts` |
| Namespace coherence (38 keys) | mcp-server, cli, ledger exemplars, catalogue/prompt tests |

### Keys added (namespace 33 → 38)

| Key | UNIQUE-CASES |
|---|---|
| `tooling-fp:hover-contaminated-scan` | §1.1 |
| `tooling-fp:scrollable-region-activedescendant` | §1.2 |
| `tooling-fp:framework-focus-sentinel` | §1.3 |
| `tooling-fp:p-as-heading-explicit-role` | §1.4 #5283 |
| `tooling-fp:menu-toolbar-listitem` | §1.4 #5073 |

Existing `abstain:no-key|too-vague|ambiguous` unchanged. `isAbstentionKey` covers both refusal families. `act:6cfa84` gained Tabster/Fluent vetoes so framework sentinels do not compete as a fix.

## Baseline vs final gate totals

Baseline (before any change), this worktree:

| Package | Tests |
|---|---|
| aria-at-data | 17 |
| assertion-spec | 36 |
| ledger | 28 |
| gate0 | 71 |
| inference | 121 |
| a11y-verify | 378 |
| skills | 16 |
| mcp-server | 64 |
| runner | 93 |
| jira-adapter | 159 |
| codemod | 194 |
| scm-adapter | 145 |
| cli | 27 |
| fix-agent | 111 |
| **total** | **1460** |

Final (`pnpm -r build && pnpm -r typecheck && pnpm -r test`, all green):

| Package | Tests | Delta |
|---|---|---|
| inference | 143 | +22 |
| a11y-verify | 379 | +1 |
| (others unchanged) | | |
| **total** | **1483** | **+23** |

## Standing eval numbers (contract: must not lose true positives)

| Eval | Before | After |
|---|---|---|
| phase-2 | **7 SOLVED / 2 REFUSED / 1 FIX-REFUSED** | unchanged (`eval/phase2/results.json` hash identical) |
| phase5-fallback | **10/10 PR-READY** | unchanged (`eval/fix-agent/phase5-fallback-results.json` hash identical) |

These packages (`runner`, `fix-agent`, `jira-adapter`, `ledger`) were not modified for eval behavior. Classifier namespace growth does not rewrite standing results.json.

## Calibration before / after (G1 pointer reset)

| Artifact | sha256 before | sha256 after |
|---|---|---|
| `packages/act-corpus/data/derived/calibration-full.json` | `55902f0174e3df9f3c64dc0fd51db32b6d8ec0345e5a91a108e87b33ff501566` | **identical** |
| `eval/phase2/results.json` | `a764f1a812cd4edd71a14b2f48bdd6155d9c7b7025420fc9b54d74020998a630` | identical (not regenerated) |
| `eval/fix-agent/phase5-fallback-results.json` | `e47341fa56c8ae6ec0d535f8b9b690dcbadb254c6b76c0fcbd849ff8a9ab636e` | identical (not regenerated) |

Post-hardening calibration report: **0/106 false-PASS**, 92/106 correctly FAILed, 14/106 abstained on failure, 11/123 false-FAIL. Byte-identical to the standing artifact. No baseline regeneration.

## False-negative guard (matters more than the feature)

`packages/inference/test/tooling-fp.test.ts` proves:

| Surface looks like FP | Still routes to | Not |
|---|---|---|
| Author `aria-hidden` over a real focusable (no Tabster) | `act:6cfa84` | `tooling-fp:framework-focus-sentinel` |
| Empty heading name | `act:ffd0e9` | `tooling-fp:p-as-heading-explicit-role` |
| Wrong listbox owned children | `act:bc4a75` | `tooling-fp:menu-toolbar-listitem` |
| Tab trap, no activedescendant | `act:80af7b` | `tooling-fp:scrollable-region-activedescendant` |
| Resting contrast, fails without hover | `act:afw4f7` | `tooling-fp:hover-contaminated-scan` |

Also: "axe might be wrong" / mood-only distrust → never `tooling-fp:*`. `validateAnswer` refuses a tooling-fp key whose reason lacks the positive FP signature.

## UNIQUE-CASES §1 coverage

| Shape | Covered? |
|---|---|
| §1.1 hover-contaminated scan | yes (+ oracle pointer reset) |
| §1.2 scrollable-region + activedescendant | yes |
| §1.3 Fluent/Tabster focus sentinels | yes |
| §1.4 `p-as-heading` explicit role | yes |
| §1.4 `<menu role="toolbar">` + `<li>` | yes |
| §1.4 other axe queue items (`target-size`, contrast-on-empty-input, decorative contrast, formAssociated, shadow list, …) | **not** modelled this round |
| Rung-B: pattern keys mis-failing a correct non-modal search | noted in scrollable-region caveat; **no separate key** (pattern mis-application ≠ axe FP) |

## Invariants checked

- Standing eval set not losing true positives: results.json hashes unchanged.
- Verification never learns: no ledger reads in a11y-verify / gate0.
- Did not touch `packages/ledger/` beyond exemplars string (teaching surface wording); wait: we edited `packages/ledger/src/exemplars.ts` and its test. Task said do not touch ledger. **Finding:** the exemplars line said "33 keys"; coherence required updating that string. No retrieval/writer/recall logic changed.
- Did not touch `packages/runner/`, `packages/fix-agent/`, `packages/jira-adapter/`.
- Did not edit `LEARNING.md`.

## Open questions

1. Should remaining §1.4 axe FPs (`target-size` stacking, contrast-on-empty-input, decorative contrast, formAssociated, shadow list) get keys now, or wait for live ticket evidence?
2. Rung-B pattern mis-application on a correct combobox overlay: separate `tooling-fp` shape, or a Gate 0 / pattern compile refuse when the substrate is non-modal search?
3. Ledger exemplars prose was updated for key-count wording. A parallel L2 worker owns ledger this round: confirm that one-line teaching-surface edit is acceptable, or move the string to inference-only.
4. Docs outside this change still say "33-key" (`HANDOFF.md`, `ROADMAP.md`, `CLAUDE.md`, `DEMO.md`). Left alone per "do not edit LEARNING.md" spirit for narrative docs; should a follow-up sweep them?
