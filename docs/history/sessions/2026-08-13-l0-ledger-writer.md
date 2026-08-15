# SESSION-REPORT: L0 experience ledger writer

Branch: `learn/L0-ledger`. Base: `b1c6f0c`.

## What was built

| Piece | Where |
|---|---|
| `@wcag-bot/ledger` package | `packages/ledger/` (schema, fingerprint, JSONL writer, stats, activation) |
| Git-tracked store root | `ledger/README.md` (namespaces created on write as `ledger/<targetRepo>/records.jsonl`) |
| `deps.ledger` opaque sink | `packages/runner` (`RunTicketDeps.ledger`); called once after every outcome |
| CLI activation | `wcag run --ledger <dir> --target-repo <slug>` or `WCAG_BOT_LEDGER` + `WCAG_BOT_TARGET_REPO` |
| Status line | Always prints `ledger: off` or `ledger: on (...)` before the run result |
| Stats | `wcag ledger stats [--ledger <dir>] [--target-repo <slug>] [--json]` |
| MCP wiring | `wcag_run_ticket` optional `ledgerDir` / `targetRepo`; same activation rules |

Records cover **all** outcomes (`PR-READY` and `ESCALATED` with `escalationCause`), including refusals and failures. Timestamps only inside ledger records.

## Baseline vs final gates

Baseline (before any change), this worktree:

| Package | Tests |
|---|---|
| aria-at-data | 17 |
| assertion-spec | 29 |
| gate0 | 71 |
| inference | 118 |
| a11y-verify | 378 |
| mcp-server | 64 |
| runner | 88 |
| jira-adapter | 159 |
| codemod | 194 |
| scm-adapter | 145 |
| cli | 24 |
| fix-agent | 104 |
| **total** | **1391** |

Final (`pnpm -r build && pnpm -r typecheck && pnpm -r test`, all green):

| Package | Tests | Delta |
|---|---|---|
| ledger (new) | 17 | +17 |
| runner | 91 | +3 |
| cli | 27 | +3 |
| (others unchanged) | | |
| **total** | **1414** | **+23** |

## §0 proof: verification never learns

Grep for ledger imports under verification / compiler packages (no matches):

```
rg -n "@wcag-bot/ledger|from ['\"].*/ledger|ledger/" \
  packages/a11y-verify/src packages/gate0/src packages/assertion-spec/src
# (no matches)
```

Who depends on `@wcag-bot/ledger`: `packages/cli`, `packages/mcp-server`, `packages/ledger` only.

Runner mentions (opaque callback only; no package import):

```
packages/runner/src/types.ts  readonly ledger?: (result: RunResult) => void | Promise<void>;
packages/runner/src/run.ts    await deps.ledger(result);  // after outcome; failures swallowed
```

Default path (no `--ledger` / env): `ledger: off`, no writes. Existing eval baselines and tests untouched.

## Adopted §8 decisions (not relitigated)

1. Ledger is **git-tracked** at repo-root `ledger/` (not gitignored). Revisit at publish.
2. **Per-target-repo namespace** inside one store: `ledger/<targetRepo>/records.jsonl`. `--target-repo` / `WCAG_BOT_TARGET_REPO` required when ledger is on.
3. Human PR feedback: **out of scope until L3**.

## Exit criterion / live eval

Unit and fixture coverage for well-formedness, append-only, off-by-default, fingerprint determinism, per-target namespacing, and `ledger stats`. A full 10-ticket eval with `--ledger` was **not** run here (would need live network/model access for the model path). **Live eval pending.**

## Open questions

1. Should `targetRepo` become a first-class field on `RunTicketInput` (rather than CLI flag / env / optional JSON key) so MCP and eval harnesses share one place?
2. Fingerprint currently best-efforts from baseline assertion `actual` plus optional node hints. Should step 5 start recording structured `{tag, role, attributeNames, parentLandmark}` on `VerdictEvidence` so class-tier recall (L1) does not depend on AX summarise shape?
3. Runner `Patch` still carries only `path` + `linesChanged` (not before/after). Ledger stores that plus `changes` summaries. Is that enough for L2 replay, or does replay need the codemod-rich patch with `before`/`after`?
