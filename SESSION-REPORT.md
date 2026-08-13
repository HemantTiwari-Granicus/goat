# SESSION-REPORT: L1 recall (retrieval, exemplars, A/B harness)

Branch: `learn/L1-recall`. Base: `main` + merge of `learn/L0-ledger` and `learn/S0-skills`.

## What was built and where

| Piece | Where |
|---|---|
| A/B harness (commit 1, no recall) | `eval/ledger/ab.mjs`, `baselines.mjs`, `metrics.mjs` |
| Minimal patch hunks (Decision C) | `packages/ledger/src/types.ts`, `record.ts` |
| Structured fingerprint (Decision B) | `packages/ledger/src/fingerprint.ts`; runner `captureNodeFacts` at step 5 |
| Retrieval filter/rank/k=2 + tiers | `packages/ledger/src/retrieve.ts` |
| `specHash` demotion to rule-tier | `retrieve.ts` + tests |
| Classification few-shot (§3a) | `exemplars.ts`, `inference` `buildClassificationRequest`, CLI `wcag prompt --ledger`, MCP `wcag_classify_ticket` |
| Fix-prompt exemplars (§3b) | `fix-agent` `buildPromptWithSkills` + `exemplarsSection` |
| Truncation precedence (Decision A) | exemplars yield before skills; tested in `fix-agent/test/exemplars.test.ts` |
| Fence injection defence (§5) | `exemplarFence` / ledger + fix-agent tests |
| Provenance `+recall:` | `assertion-spec` `withRecallTickets`; stamped on model patches; visible on step-7 line and PR body |

Anti-exemplars and replay are **not** in this phase (L2). `packages/skills/`, `skills/`, `eval/skills/`, and `packages/jira-adapter/` were not touched (S1 / Decision D).

## Baseline vs final gate totals

Baseline (before any L1 change), this worktree:

| Package | Tests |
|---|---|
| aria-at-data | 17 |
| assertion-spec | 34 |
| ledger | 17 |
| gate0 | 71 |
| inference | 118 |
| a11y-verify | 378 |
| skills | 16 |
| mcp-server | 64 |
| runner | 91 |
| jira-adapter | 159 |
| codemod | 194 |
| scm-adapter | 145 |
| cli | 27 |
| fix-agent | 108 |
| **total** | **1439** |

Final (`pnpm -r build && pnpm -r typecheck && pnpm -r test`, all green):

| Package | Tests | Delta |
|---|---|---|
| assertion-spec | 36 | +2 |
| ledger | 28 | +11 |
| inference | 121 | +3 |
| runner | 93 | +2 |
| fix-agent | 111 | +3 |
| (others unchanged) | | |
| **total** | **1460** | **+21** |

## §0 proof: verification never learns

```
rg -n "@wcag-bot/ledger|from ['\"].*/ledger|ledger/" \
  packages/a11y-verify/src packages/gate0/src packages/assertion-spec/src
# (no matches)
```

Who depends on `@wcag-bot/ledger`: `packages/cli`, `packages/mcp-server`, `packages/ledger` only.

Runner: opaque `deps.ledger` callback only (no package import). `nodeFacts` on `RunResult` is structured evidence for the ledger writer; it is not read by any gate and is not part of `VerdictEvidence`.

`packages/fix-agent` does **not** import `@wcag-bot/ledger`; the CLI/MCP boundary loads and passes pre-rendered exemplar sections.

Default path (no `--ledger`): no exemplar injection; classifier request without exemplars is byte-identical to today; `ledger: off` status line unchanged.

## Decision B: calibration before/after

Standing artifact hashes (unchanged; Decision B did not touch `a11y-verify` gates or calibration writers):

| Artifact | sha256 |
|---|---|
| `packages/act-corpus/data/derived/calibration-full.json` | `55902f0174e3df9f3c64dc0fd51db32b6d8ec0345e5a91a108e87b33ff501566` |
| `eval/phase2/results.json` | `a764f1a812cd4edd71a14b2f48bdd6155d9c7b7025420fc9b54d74020998a630` |
| `eval/fix-agent/phase5-fallback-results.json` | `e47341fa56c8ae6ec0d535f8b9b690dcbadb254c6b76c0fcbd849ff8a9ab636e` |

**No bytes changed.** Structured facts live on `RunResult.nodeFacts` / ledger records only, never on `VerdictEvidence` or calibration rows. Full `calibrate-full.mjs` re-run was not required to settle this; the oracle import graph and standing artifacts are untouched.

## Decision C: record shape change

`LedgerPatch.files[]` now always carries `hunks: [{ beforeStart, afterStart, beforeLines, afterLines }]`.

- Prefer runtime hunks from the codemod/model patch.
- Else derive a minimal hunk from before/after text (shared prefix/suffix trimmed; capped at 200 lines/side).
- Never whole files, never absolute paths.
- Pre-fix records with empty `hunks` remain valid but are useless for L2 replay (expected).

## A/B harness

```
node eval/ledger/ab.mjs
```

Current output (instrument-only):

- ledger-off standing baselines intact: phase-2 **7/2/1**, phase5-fallback **10/10**
- ledger-on live delta: **pending**
- Model tickets measured: DMSMVR-5192 / 5071 / 4584

Live command (when cursor-agent + network are available; do not fake):

```
WCAG_BOT_LEDGER=$PWD/ledger WCAG_BOT_TARGET_REPO=apex \
  node eval/fix-agent/phase5-fallback.mjs
# record per-ticket firstAttemptSuccess / modelCalls / wallClockMs into
# eval/ledger/results/ledger-on.json, then:
node eval/ledger/ab.mjs --live-on eval/ledger/results/ledger-on.json
```

## Decision D (jira-adapter off-limits): what S1 / merge-second needs

Provenance is already visible in the step-7 record line (`[…+recall:…]`) and the PR body (raw provenance string). For Jira write-back, the adapter should quote the same `patch.provenance` (including `+recall:` ticket keys and `+skills:` ids) in the escalation / PR-ready comment so recalled exemplars are never silent. No code landed here.

## Open questions

1. Should `wcag run` auto-load fix exemplars into the composed model fixer when `--ledger` is on, or keep exemplar injection as an explicit fixer-config concern?
2. Exact-tier hits currently feed fix exemplars (with class). L2 replay should consume them instead; confirm the handoff does not double-inject.
3. Classification few-shot without a candidate `ruleKey` (cold start) uses any PR-READY plus abstain precedent. Is a global few-shot pack from `skills/research/edgecases.md` still wanted as a non-ledger cold start?

## What remains for a live run

- Run the A/B harness with a real `cursor-agent` path on 5192 / 5071 / 4584, ledger the only variable.
- Populate `eval/ledger/results/ledger-on.json` with first-attempt / modelCalls / wallClockMs.
- Re-run `node eval/ledger/ab.mjs --live-on …` and record the measured delta.
- **Live delta pending** until then.
