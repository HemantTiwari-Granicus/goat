# SESSION-REPORT — D3 baseline pin for `phase5-fallback.mjs`

Branch: `work/D3-baseline-pin`

## What changed and why

`eval/fix-agent/phase5-fallback.mjs` used to **overwrite** `phase5-fallback-results.json` on every run, so a moved outcome kind was laundered into an updated baseline and the regression was invisible. That violated the repo rule: run twice and diff the two runs; a moved number is a finding.

**Fix:** extracted baseline discipline into `eval/fix-agent/baseline-compare.mjs` and wired the script to:

1. **Default:** compare the freshly computed summary against the recorded baseline. On any structural difference, print a ticket/field/old→new diff and exit **1** without writing.
2. **No baseline present:** write the file once, print that a new baseline is being established, exit **0**.
3. **`--update-baseline`:** explicit re-record; prints the same diff lines as it writes.
4. **`GATE_PARITY_OUT`:** overrides the baseline artifact path (see below). An empty value is a **usage error** (exit **2**) before any tickets run.

Comparison is **structural** over the pinned fields (`compileKey`, `outcome`, `step`, `author`, `steps`), keyed by ticket `key`. JSON key order cannot produce a phantom finding.

**Additional files** (required for testable logic):

- `eval/fix-agent/baseline-compare.mjs` — compare/sync helpers
- `eval/fix-agent/test/phase5-fallback-baseline.test.ts` — 10 regression tests
- `eval/fix-agent/package.json` — added `test` / `typecheck` scripts
- `eval/fix-agent/tsconfig.json` — vitest/typecheck config
- `pnpm-lock.yaml` — devDependencies for `@wcag-bot/eval-fix-agent`

**Untouched:** `eval/fix-agent/phase5-fallback-results.json` (0-byte diff against `HEAD`).

## `GATE_PARITY_OUT` semantics (post-D3)

| Value | Meaning |
|---|---|
| unset | Baseline path is `eval/fix-agent/phase5-fallback-results.json` (the git-tracked standing record) |
| non-empty path | Baseline path for compare / establish / `--update-baseline` |
| `""` (empty) | Usage error, exit 2 — not a fallback to the default |

Previously this variable only redirected the **write**. Now it redirects the **baseline artifact** for all three modes (verify, establish, update). Gate-parity remeasure can still point at a scratch copy under `eval/gate-parity/` without touching the standing baseline, because the default run no longer writes at all unless establishing or `--update-baseline`.

## Gate output (measured this session)

```text
pnpm build && pnpm typecheck   → exit 0
pnpm test                      → exit 0, 1709 tests passed (was 1699 + 10 new)

node eval/phase2/run.mjs       → exit 0 — 7 SOLVED / 2 REFUSED / 1 FIX-REFUSED
node eval/phase5/run.mjs       → exit 0 — 7 PR-READY / 3 escalated / 0 false PASSes
node eval/phase4/verify-transforms.mjs → exit 0 — 38/38 decidable ACT failures handled correctly
```

Per-package test counts: aria-at-data 17 · assertion-spec 29 · review-ledger 45 · gate0 84 · inference 126 · a11y-verify 458 · mcp-server 64 · runner 107 · jira-adapter 166 · codemod 253 · scm-adapter 145 · e2e 12 · fix-agent (package) 161 · **eval/fix-agent 10** · cli 32.

Empty `GATE_PARITY_OUT` smoke: exit 2, stderr `usage error: GATE_PARITY_OUT is set but empty …` (before ticket loop).

## Tests added

| Test | Asserts |
|---|---|
| unchanged summary | exit 0, baseline file bytes unchanged |
| moved outcome kind | exit 1, names `DMSMVR-5192`, field `outcome`, `"FIX-REFUSED" → "PR-READY"`, baseline not rewritten |
| no baseline | writes file, message contains `establishing baseline` |
| `--update-baseline` | rewrites, prints diff with ticket + old→new |
| empty `GATE_PARITY_OUT` | usage error |
| key-order stability | no phantom diff when only property order differs |
| `--update-baseline=false` | does not enable update mode |
| `--update-baseline=` | usage error |

## What this does NOT establish

- **End-to-end `phase5-fallback.mjs` against live cursor-agent.** Tests exercise `baseline-compare.mjs` in isolation. A full fallback run still depends on provider credentials and model output; only the **outcome kind** (and related pinned fields) are regression-guarded, not patch text.
- **`eval/phase2/run.mjs` baseline discipline.** Phase 2 still overwrites `results.json` on every run unless `GATE_PARITY_OUT` points elsewhere. D3 scope was fix-agent only.
- **That running the fallback gate in CI is cheap or deterministic.** Compare mode assumes the codemod path is stable; model-authored rows can still move if a provider is wired in and re-run with `--update-baseline` would be required — the diff output is the guard against doing that silently.
- **Scratch artifacts from other gates.** Running `eval/phase4/verify-transforms.mjs` and `eval/phase5/run.mjs` as required gates rewrites their local `results.json` files; those were reverted and are **not** part of this commit.
