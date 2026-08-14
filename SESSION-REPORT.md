# 0 of 5 PR-READY (was 0 of 5)

Rung-B re-run on live Apex under the generation-2 oracle (`b1209b5`, `createStandardGates`). Frozen tickets and validated classifications from the 2026-08-13 hunt; no re-classification, no tuning.

## Per-ticket results

| Ticket | Compile key | Outcome | Deciding gate | Wall-clock | Escalation / note |
|--------|-------------|---------|---------------|------------|-------------------|
| APEXSEARCH-1 | `abstain:no-key` (frozen) | `NO-KEY` | step 1 classify | 0 ms | No catalogue key for dangling `aria-describedby` IDREFs (ACT 6a7281 / known engine gap) |
| APEXSEARCH-2 | `act:afw4f7` | `FIX-DID-NOT-VERIFY` | G7 `minimumContrast` (post-fix still FAIL) | 170520 ms | Baseline reproduced; patch written; verify still 3.91:1 |
| APEXSEARCH-3 | `abstain:no-key` (frozen) | `NO-KEY` | step 1 classify | 0 ms | No key for selected/current state on section switcher |
| APEXSEARCH-4 | `abstain:no-key` (frozen) | `NO-KEY` | step 1 classify | 0 ms | No key for single-tabbable-in-composite |
| APEXSEARCH-5 | `abstain:no-key` (frozen) | `NO-KEY` | step 1 classify | 0 ms | No key for landmark uniqueness / landmark name |

Artifacts under `results/` (`*.result.json`, `summary.json`, `run.log`, `APEXSEARCH-2.patch`).

## APEXSEARCH-2 contrast verdict (the falsifiable prediction)

The prediction held on the detect side and failed on the fix side.

1. **Baseline now reproduces.** Step 5: `FAIL` via G7, `3.91:1` (`rgb(0, 141, 168)` on white, 14px), needs 4.5. Same number as the 2026-08-13 eight-gate proof. This is **not** `BASELINE-DID-NOT-REPRODUCE` and **not** `GATE-SET-INCOMPLETE`. Gate wiring was the previous blocker; that part is fixed.
2. **Fix path ran.** Codemod `strengthen-text-contrast` refused (`target-not-found`). Model fallback (`cursor-agent`) patched `GlobalSearchDropdownItems.tsx` with `& a { color: theme.color.teal["700"] }` (within the frozen `GlobalSearch/**` write scope).
3. **Verify still FAIL at 3.91:1.** Post-fix G7 reported the same `rgb(0, 141, 168)` (teal 600). The override did not change the served computed colour (Link `StyledA` still wins, or the override never painted). Outcome: `FIX-DID-NOT-VERIFY`. File reverted; deliverable patch kept at `results/APEXSEARCH-2.patch`.

So the binding constraint for APEXSEARCH-2 is no longer missing G7. It is now: bounded transform cannot find a colour target in the scoped file, and the model patch that stayed inside the frozen write boundary did not move the measured ratio.

## Apex-tree restoration proof

Compared to baselines at
`…/d72da859-…/scratchpad/apex-baseline-status.txt` and `apex-baseline-head.txt`:

```
git status --porcelain
 M containers/graphql-v1/lib/models/test.ts
 M containers/graphql-v1/package.json
 M containers/react/package.json
 M containers/server/package.json
 M containers/shared/package.json
 M containers/test-ui/package.json
```

Matches `apex-baseline-status.txt` **exactly** (`STATUS_MATCH`).

```
git rev-parse HEAD
bf8d26404cf34d3913c2f4fd8040b7a391cdd6a0
```

Matches `apex-baseline-head.txt` **exactly** (`HEAD_MATCH`). Branch remains `develop`. No Apex commits, branches, stash, reset, or clean. Only bot write reverted by explicit path:
`git checkout -- containers/react/src/components/GlobalSearch/GlobalSearchDropdownItems.tsx`.

## Credential deletion

`apex-state.json` deleted as the final action of this session (confirmed below after commit). Path was
`/private/tmp/claude-502/-Users-Shared-sv-kubernetes/d72da859-b76c-4566-af82-9a57434ebf1f/scratchpad/apex-state.json`. Contents were never printed or copied into this worktree.

## What blocked each ticket

- **1, 3, 4, 5:** Frozen classifier abstentions (`abstain:no-key`). Correct escalations; vocabulary gap, not gate wiring.
- **2:** Oracle detects and the fixer runs; the produced patch does not satisfy G7 under the frozen scope/files. Not a gate-set incompleteness.

## Harness

`eval/rung-b/run.mjs` plus `package.json`: reuses frozen tickets/validated JSON and `input-APEXSEARCH-2.json`, injects authenticated `openSession`, codemod-primary / model-fallback fixer from `@wcag-bot/fix-agent`, writes results, reverts only applier-reported paths.
