# MOS-1907 — remove redundant DataView cell names

Ready Story, 3 points on live MOSAIC Kanban board 2183. Canonical base
`d4fc3a766`; prior Goat-authored `c6fe0add8` was transplanted without
conflict as `5735cf039`, then Sol Goat authored corrective commits
`da3d6433e` and `f09c8ee99`. The final clean branch is draft PR
<https://github.com/simpleviewinc/sv-mosaic/pull/1018>. Terra approved both
corrective diffs. No Jira transition or merge occurred.

The candidate removes redundant data-cell `aria-label`, retains cell content,
sets `scope="col"` on all normal/conditional list headers, names empty
reorder/select/bulk headers with visually hidden translated text, and changes
four page-object value locators to use the existing one-based CSS position.
The first corrective E2E test assumed Title was at position 3 and failed; a
live DOM inspection showed reorder1/select2/actions3/Image4/Title5. The
second Goat call corrected the test. Final focused Chromium Playwright E2E
passed 1/1 against candidate Storybook port10001, checking Title and
Categories extraction against independent first-row cells. The candidate
Mosaic suite passed 120 files / 728 tests (18 skipped), including configured
source typecheck/lint. ESM and CJS builds and CRLF-aware hygiene passed.

Public narrow browser checks against the final candidate passed for all 125
data cells without `aria-label`, eight normal-state list headers with exact
scope, and three selected/bulk-state headers with exact scope. The pristine
baseline failed the cell assertion. Focused component tests cover visually
hidden header text and conditional branches. Native reader speech was not
observed, so the ticket's duplicate-announcement outcome remains a predicted
reader effect rather than a verified announcement.

The formal driver escalated INCONCLUSIVE rather than certifying the whole
ticket. Its first candidate scan reported 123 new axe `region` findings, but
raw same-engine/same-scope scans showed the rule count *fell* 152→150 and all
findings fell 257→253: removing `aria-label` changed keys from named data
cells to anonymous cells. A reviewed Goat comparator repair preserves true
new-rule and stable-node regressions while classifying this loss of identity
as blocking uncertainty. Source replay on the paired scans found zero
definite new findings and 182 identity ambiguities (123 region, 34 contrast,
25 image-alt), plus three baseline limitations; that is not a clean PASS.
The initial formal driver used the old comparator dist, and full acceptance
also lacked trusted native-reader/caller evidence. External Apex uptake is
unobserved. The draft PR discloses these limits and the shared `scope="col"`
lines with MOS-1909 draft PR #1016, which need reconciliation after merge.

The two current Sol Codex calls recorded 1,303,473 input tokens (1,212,800
cached) / 7,192 output, then 905,788 input (836,608 cached) / 6,245 output.
Dollar cost was unavailable. The historical Sep9 Goat call is separately
recorded in its original evidence and is not silently counted as a current
accepted run.
