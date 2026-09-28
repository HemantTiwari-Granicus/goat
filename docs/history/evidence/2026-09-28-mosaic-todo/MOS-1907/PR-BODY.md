## Problem and change

DataView list data cells copied their column label into `aria-label`, so a table reader could announce the column twice. This removes that redundant cell attribute while keeping native table content, adds `scope="col"` to every data and conditional column header, and gives reorder/select/bulk headers visually hidden translated names. The page object's four value locators now use the existing one-based CSS column position; its former `position + 1` selected the next column.

Ticket: [MOS-1907](https://jira.granicus.com/browse/MOS-1907).

## Validation

- Mosaic source tests, source typecheck, and lint: 120 test files passed, 728 tests passed, 18 skipped.
- Focused Chromium Playwright test against local Storybook: 1 passed. It checks Title and Categories against independent first-row cells and would catch the old off-by-one locator.
- Public browser assertions pass for all 125 list data cells lacking `aria-label`, all eight normal-state headers having exact `scope="col"`, and all three selected/bulk-state headers having exact scope. Focused component tests cover hidden names and conditional states.
- CRLF-aware diff hygiene passed. Independent source/test reviewer approved final commit `f09c8ee99`.

The pristine baseline failed the cell-attribute assertion. Goat's first post-edit whole-page comparison reported 123 new axe `region` findings because removing the cell label changed finding identity; paired raw scans show `region` findings actually fell from 152 to 150. A reviewed Goat comparator source replay retains these as blocking identity ambiguity, not a clean acceptance pass. Native NVDA/JAWS/VoiceOver speech and external Apex uptake remain unobserved, so this PR stays a draft. MOS-1909 [draft PR #1016](https://github.com/simpleviewinc/sv-mosaic/pull/1016) carries the same header-scope lines; the branches need reconciliation when one merges.
