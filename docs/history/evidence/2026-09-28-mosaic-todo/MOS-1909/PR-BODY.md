## Problem and change

In DataView list and grid displays, selection checkbox inputs have no accessible name. List column headers also omit explicit `scope="col"`. This change names the select-all and per-row inputs in both displays and scopes the list's data, reorder, selection, actions, and bulk-state headers. It keeps selection and sort callbacks intact and adds focused tests for names, states, callbacks, and conditional headers.

Ticket: [MOS-1909](https://jira.granicus.com/browse/MOS-1909).

## Validation

- `CI=true pnpm --filter @simpleview/sv-mosaic test`: 121 files passed, 744 tests passed, 18 skipped; package source typecheck and lint passed.
- Public browser assertions on the final candidate passed for list names, grid names, initial list header scope (8 headers), and selected-row bulk-state scope (3 headers). The pristine baseline failed these four assertions.
- CRLF-aware diff hygiene passed. Independent reviewer approved commit `833cf1022`.
- Separate `types:tests` exits with the same 83 TypeScript diagnostics on both the pristine base and this branch; no diagnostics were added.

The browser checks establish DOM/accessibility names and exact scope, while native NVDA/JAWS/VoiceOver speech and external Apex uptake remain unobserved. Goat's second driver run stopped after the target tests because its changed-file report validator rejected a cumulative file list for a test-only round; final candidate browser assertions were run independently. Overall task acceptance remains partial. This PR remains a draft for those limits.
