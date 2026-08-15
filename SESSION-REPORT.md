# SESSION-REPORT — D3 baseline pin fix round

Branch: `work/D3-baseline-pin` (follow-up to commit `58946af`)

## What changed and why

Adversarial review found four defects in the baseline-pin harness. All four are fixed in `eval/fix-agent/baseline-compare.mjs` with regression tests and one real subprocess entrypoint test.

### 1. HIGH — comparison passed over zero computed rows

**Before:** `diffPhase5Summaries([], [])` returned `[]` and `syncPhase5Baseline` reported `baseline matches` with exit 0.

**After:** `validateComparableSummaries` refuses a zero-row computed summary (exit **2**, usage error). Establishing a new baseline also refuses an empty computed summary. Missing baseline file + non-empty computed remains the legitimate **establishing baseline** path (exit 0, writes once).

### 2. HIGH — duplicate ticket keys collapsed silently

**Before:** `new Map(recorded.map(...))` kept the last row; conflicting duplicates could match computed and report clean.

**After:** `findDuplicateTicketKey` scans both recorded and computed arrays before compare. Duplicate keys are a **malformed artifact** (exit **1**), naming the duplicated key.

### 3. LOW — `--update-baseline` presence-vs-value

**Before:** only the exact string `false` disabled update; `--update-baseline=0` and `--update-baseline=no` enabled the destructive path.

**After:** accepted values are documented in code: bare `--update-baseline` or `--update-baseline=true` enable; `--update-baseline=false` disables. Anything else (including `0`, `no`, empty `=`) is a usage error (exit **2** at CLI parse in `phase5-fallback.mjs`).

### 4. MEDIUM — tests did not exercise the entrypoint

**Before:** tests imported helpers only; `phase5-fallback.mjs` wiring could regress with all tests green.

**After:** `phase5-fallback.mjs entrypoint` describe runs the real script as a subprocess:
- `--update-baseline=0` → exit 2 before tickets (fast)
- drift against `GATE_PARITY_OUT` temp baseline → exit 1, temp file bytes unchanged, stdout names drift and states the baseline file is not modified on drift

Subprocess uses async `spawn` (not `execFileSync`) so Vitest workers stay responsive during the ~6-minute full run.

### Also fixed — non-atomic baseline write

`--update-baseline` and establish-baseline paths write to a same-directory temp file and `rename` into place so interruption cannot truncate the protected artifact.

### User-facing guarantee (precision of claim)

On drift (compare mode, no `--update-baseline`), the **baseline file on disk is not modified**. Staging under `eval/fix-agent/.work` still mutates during the run; that is required to compute the summary. The stdout line `baseline file on disk is not modified on drift` states the guarantee explicitly.

## Files touched

| File | Change |
|---|---|
| `eval/fix-agent/baseline-compare.mjs` | validation, atomic write, flag parsing |
| `eval/fix-agent/test/phase5-fallback-baseline.test.ts` | 11 new tests + entrypoint subprocess |
| `eval/fix-agent/vitest.config.ts` | 10-minute timeouts for real entrypoint test |

**Untouched:** `eval/fix-agent/phase5-fallback-results.json` (0-byte diff against `HEAD`).

`eval/phase5/results.json` was rewritten by the phase5 gate run and **reverted** before commit.

## Fail-first verification (each defect)

| Defect | How pre-fix behavior was confirmed | Test that fails without fix |
|---|---|---|
| 1 empty computed | Pre-fix `syncPhase5Baseline` had no empty guard; `validateComparableSummaries([], [])` would not refuse | `refuses compare when the computed summary is empty` |
| 2 duplicate keys | Pre-fix Map collapse: `recorded=[A PR-READY, A FIX-REFUSED]` + `computed=[A FIX-REFUSED]` invisible (`map.get('A').outcome === 'FIX-REFUSED'`) | `refuses when the recorded baseline contains duplicate ticket keys` |
| 3 flag truthiness | Pre-fix: `oldParse('0')` and `oldParse('no')` both returned `true` (enable) | `rejects --update-baseline=0` / `rejects --update-baseline=no` |
| 4 entrypoint | No subprocess test existed at `58946af` | `phase5-fallback.mjs entrypoint` describe (exit code + file bytes) |

## Gate output (measured this session)

```text
pnpm build && pnpm typecheck   → exit 0
pnpm test                      → exit 0, 1720 tests passed (was 1709 + 11 new)

node eval/phase2/run.mjs       → exit 0 — 7 SOLVED / 2 REFUSED / 1 FIX-REFUSED
node eval/phase5/run.mjs       → exit 0 — 7 PR-READY / 3 escalated / 0 false PASSes
node eval/phase4/verify-transforms.mjs → exit 0 — 38/38 decidable ACT failures handled correctly
```

Per-package test counts: aria-at-data 17 · assertion-spec 29 · review-ledger 45 · gate0 84 · inference 126 · a11y-verify 458 · mcp-server 64 · runner 107 · jira-adapter 166 · codemod 253 · scm-adapter 145 · e2e 12 · fix-agent (package) 161 · **eval/fix-agent 21** · cli 32.

Entrypoint drift subprocess test wall time: **~386s** (measured on this machine).

## What this does NOT establish

- **That every ticket outcome in the canonical baseline is stable forever.** Compare mode guards pinned fields against the recorded file; a model-authored row can still move if a provider is wired and re-run with `--update-baseline` would be required intentionally.
- **That staging is write-free on drift.** Only the baseline artifact is protected; `.work` staging still runs to produce the summary.
- **Fast CI for eval/fix-agent.** The entrypoint drift test runs ten Playwright tickets (~6 minutes). It is the seam that matters; skipping it would leave the compare/exit/write wiring unguarded again.
- **End-to-end cursor-agent determinism.** Subprocess test asserts exit code and baseline bytes, not patch text or model output.
- **`eval/phase2/run.mjs` baseline discipline.** Out of scope for this round.
