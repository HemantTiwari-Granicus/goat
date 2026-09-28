# MOS-1909 review after Goat round 1

Goat/Codex `gpt-6-sol` authored target commit `e118d85fb5ea5c2111adbbff48f1439e8d5eb940` in the isolated worktree. The first round's source implementation covers all five frozen component locations. Intra-family Terra review found a blocking regression-test gap: no new tests assert the accessible names or exact header scope, conditional branches, selection state, or preserved callbacks. The second bounded Goat authoring call should add meaningful tests without changing the correct implementation unless a test reveals a real defect.

Required test cases:

- DataViewTHead: accessible name `Select all rows` on the actual input; unchecked/checked/indeterminate and disabled states; click still invokes the existing handler. Assert `scope="col"` on the reorder, bulk-select, actions, and data-column headers, and on the conditional bulk-action replacement header with selected rows. A `columnheader` role alone is insufficient because it exists without `scope`.
- DataViewTh: the data-column `<th>` has the exact scope, including sortable columns; preserve sort click behavior.
- DataViewTr: actual list-row input has name `Select row`, checked/disabled states and click callback preserved.
- DataViewActionsRow: grid select-all input has name `Select all rows`, checked/indeterminate/disabled states and callback preserved.
- DataViewDisplayGrid: grid per-row inputs have name `Select row`, distinct from the grid select-all; click still calls `onCheckboxClick` with the correct row index. Check at least two rows.

The source files intentionally use CRLF on the pinned base. `scripts/check-diff-hygiene.mjs` and `git -c core.whitespace=cr-at-eol diff --check` both pass for round 1. Do not rewrite line endings to satisfy plain Git's default CR warning.

Goat's round-1 acceptance oracle observed `hasAccessibleName` baseline FAIL to candidate PASS, but overall returned INCONCLUSIVE because seven pre-existing `color-contrast at div` findings had ambiguous regression identity. Formal acceptance also remains PARTIAL because the classifier correctly marked header scope uncovered and no manifest was supplied. Do not claim whole-ticket readiness or native speech verification based on the narrow name result.
