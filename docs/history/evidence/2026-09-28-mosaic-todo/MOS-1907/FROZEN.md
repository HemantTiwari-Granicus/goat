# MOS-1907 frozen acceptance on canonical develop

Story, 3 points, Ready on MOSAIC Kanban board 2183. Current canonical base:
`d4fc3a766`. Prior Goat-authored patch `c6fe0add8` was transplanted without
conflict as `5735cf039`; it is a starting candidate, not an accepted ticket.

Required behavior across list DataView callers:

1. Every data cell must retain its visible content and native table header
   association, without a duplicate `aria-label` from the column label. The
   DataViewTd prop must be removed only if its callers have no remaining need;
   non-data/action cells must not silently lose a name.
2. Every normal and conditional list column header must have `scope="col"`.
   This includes data columns, reorder, select-all, actions, and the bulk
   action replacement/spanning variants.
3. Reorder and bulk/select header cells need a programmatically available
   visually hidden label. Names must remain meaningful in normal and selected
   states without adding visible duplicate text.
4. The four e2e page-object cell locators must use stable data cell selectors
   after `aria-label` removal. `getPositionOfColumn(..., true)` already returns
   a CSS 1-based column position (first data cell is 3), so no extra +1 is
   allowed. Preserve filtering/sorting/row-value behavior.
5. Focused host tests should establish absent redundant data-cell attribute,
   exact header scope and hidden names including conditional branches, and
   e2e locator indexing. Preserve existing selection/sort behavior.

Prior patch covers (1) and the scope portion of (2). It leaves the empty
header names in (3) and has an off-by-one e2e locator in (4). MOS-1909 draft
PR #1016 independently carries the same `scope="col"` lines; these branches
must be reconciled after one PR merges. DOM/browser checks can establish cell
attributes, header relationships, and selectors; native NVDA/JAWS/VoiceOver
speech remains unobserved until exercised on platform readers.
