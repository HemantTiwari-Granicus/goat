# SESSION-REPORT: L2 replay (replay tier, anti-exemplars, refusal precedent)

Branch: `learn/L2-replay`. Base: `learn/L1-recall` (L0 ledger writer, S0 skills, L1 retrieval + exemplars).

## What was built and where

| Piece | Where |
|---|---|
| Exact-tier replay select + hunk materialize | `packages/ledger/src/replay.ts` |
| Anti-exemplar select/render (fenced DATA) | `packages/ledger/src/anti.ts` |
| Refusal precedent select | `packages/ledger/src/precedent.ts` |
| Exact hits leave fix-exemplar pool | `packages/ledger/src/retrieve.ts` (`selectFixExemplars` = class only) |
| `replay:` PatchProvenance | `packages/assertion-spec/src/scope.ts` |
| Ledger-blind fall-through | `packages/runner/src/fallthrough.ts` (`runTicketWithReplayFallthrough`) |
| `nodeFacts` / `skipProvenancePrefixes` on FixRequest | `packages/runner/src/types.ts`, `run.ts` |
| Replay + refusal-precedent fixers | `packages/fix-agent/src/l2.ts` |
| Prompt extras wire + hint injection | `packages/fix-agent/src/l2-wire.ts`, `provider.ts` |
| Truncation order (Decision A extended) | `buildPromptWithSkills`: ticket → skills → anti → positive |
| CLI/MCP `--ledger` wiring | `packages/cli/src/commands.ts`, `packages/mcp-server/src/{operations,tools}.ts` |

Did not touch `packages/inference/`, `packages/gate0/`, `packages/a11y-verify/`, the catalogue, or `LEARNING.md`.

## Baseline vs final gate totals

Baseline (before any L2 change), this worktree:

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
| assertion-spec | 37 | +1 |
| ledger | 38 | +10 |
| runner | 97 | +4 |
| fix-agent | 117 | +6 |
| (others unchanged) | | |
| **total** | **1481** | **+21** |

Standing eval / calibration artifact hashes (unchanged):

| Artifact | sha256 |
|---|---|
| `packages/act-corpus/data/derived/calibration-full.json` | `55902f0174e3df9f3c64dc0fd51db32b6d8ec0345e5a91a108e87b33ff501566` |
| `eval/phase2/results.json` | `a764f1a812cd4edd71a14b2f48bdd6155d9c7b7025420fc9b54d74020998a630` |
| `eval/fix-agent/phase5-fallback-results.json` | `e47341fa56c8ae6ec0d535f8b9b690dcbadb254c6b76c0fcbd849ff8a9ab636e` |

## §0 proof: verification never learns

```
rg -n "@wcag-bot/ledger|from ['\"].*/ledger|ledger/" \
  packages/a11y-verify/src packages/gate0/src packages/assertion-spec/src
# (no matches)
```

Runner: no `@wcag-bot/ledger` import. `fallthrough.ts` only inspects `patch.provenance` strings already on the failed patch. Opaque `deps.ledger` sink unchanged (write-only after the outcome).

`packages/fix-agent` still does not import `@wcag-bot/ledger`; CLI/MCP load records and pass materialisers / sections in.

Default path (no `--ledger`): no L2 wrap, no fall-through helper, no anti-exemplar injection. Behaviour matches today.

## How zero-model-call is proven

`packages/fix-agent/test/l2.test.ts`: composed replay fixer returns `replay:` patch; a model stub that increments a counter is never called.

`packages/runner/test/l2-replay.test.ts`: end-to-end fixture run with a replay-only fixer reaches PR-READY while a model branch behind `skipProvenancePrefixes` stays at zero calls.

## How fall-through is proven

`packages/runner/test/l2-replay.test.ts`:

- Replay candidate that leaves the page broken → `FIX-DID-NOT-VERIFY` → `runTicketWithReplayFallthrough` re-runs with `skipProvenancePrefixes: ['replay:']` → model/codemod path reaches PR-READY.
- Non-replay failure does not retry (ticket is not made worse than no ledger).

## Truncation order test

`packages/fix-agent/test/exemplars.test.ts` (Decision A extended):

1. Skills beat positive exemplars under a tight budget.
2. Anti-exemplars beat positive exemplars under a tight budget.
3. Anti-exemplar fence keeps injection-shaped text inside markers.

## Decision B: replay re-verifies from zero

Same suite: a `replay:` PR-READY run and a `model:` PR-READY run share the identical post-apply step sequence (`scope` → `verify` → `vacuity` → `regression` → `outcome`), each with baseline FAIL, fixed PASS, vacuity FAIL. No gate is skipped because a record matched.

## Open questions

1. Should refusal precedent also match exact-tier same-path escalations from a *different* ticket key, or stay same-ticket only (implemented: same ticket + same ruleKey)?
2. Live wall-clock for "escalate in <5 s" needs a ledger-on run against a real refusal recurrence; fixture path proves the short-circuit (no model, no codemod) but not wall time.
3. When replay materialize refuses (hunk drift), should that refusal be recorded as an anti-exemplar automatically?

## What remains for a live run

**Live run pending.** Exact command (needs cursor-agent / network / a target repo with a known recurrence):

```
WCAG_BOT_LEDGER=$PWD/ledger WCAG_BOT_TARGET_REPO=apex \
  wcag run --input ./path/to/recurring-ticket.json \
  --fixer "file://$PWD/packages/fix-agent/dist/loadable.js" \
  --ledger "$PWD/ledger" --target-repo apex
```

Expect: exact-tier hit → provenance `replay:<recordId>` → PR-READY with zero model calls; or a prior FIX-REFUSED for the same ticket → escalate with precedent in the reason (Jira write-back already renders escalation evidence). Do not fake that result here.
