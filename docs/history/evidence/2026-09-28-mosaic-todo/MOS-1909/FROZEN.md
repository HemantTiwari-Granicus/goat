# MOS-1909 frozen acceptance, before target authoring

Ticket: [MOS-1909](https://jira.granicus.com/browse/MOS-1909), Ready/To Do, Story, 2 points on Mosaic board 2183. Full ticket text and both refinement comments are retained at `docs/history/evidence/2026-09-10-m1-live/MOS-1909/ticket.json`. No matching implementation PR was found; older MOS-1909 work is selector/probe evidence only. PR #1000/MOS-1912 is adjacent selected-row state, already merged into the pinned base.

Target: isolated worktree `/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/MOS-1909-goat-2026-09-28`, branch `MOS-1909-goat-2026-09-28`, pristine upstream `origin/develop` commit `d4fc3a766d6f722659847575b7c1d9ae26cb3030`. The old, dirty Mosaic main checkout and older worktrees are outside this run.

## Required outcomes

1. List display's select-all checkbox in `DataViewTHead` exposes the exact name `Select all rows`; list per-row selection checkboxes in `DataViewTr` expose `Select row` or a contextual row identifier. The real checkbox input carries the name in both unchecked and checked states.
2. Grid display's select-all checkbox in `DataViewActionsRow` exposes `Select all rows`. Grid per-row selection checkboxes in `DataViewDisplayGrid` expose `Select row` or a contextual row identifier. The grid per-row branch is a sibling missed by the ticket's file list but included by its broad selection-checkbox scope.
3. Every list table header has `scope="col"`: data columns rendered by `DataViewTh`, plus direct `DataViewTHead` reorder, bulk-select, actions, and bulk-action replacement headers when their branches render. Grid uses no table, so header scope is inapplicable there.
4. Existing selection behavior survives: per-row toggling, select-all, checked/indeterminate states, disabled states, list/grid switching, sorting, bulk actions, and representative repeated interactions. The new labels must not interfere with callback behavior.
5. Browser DOM and accessibility-tree checks must observe the actual input name and explicit `scope` attribute before and after. A native screen reader's speech is a separate unobserved requirement until actual reader evidence exists. Host tests/build/typecheck and diff hygiene must pass; unresolved oracle uncertainty stays unresolved.

The ticket's `inputProps` example is stale on the pinned source: `Checkbox` accepts direct `aria-label`/`aria-labelledby` props and forwards them through MUI `slotProps.input`. Authoring must use the current public component API. No target source edit has been made at freeze time.

## Planned evidence and baseline prediction

Use the real `components-dataview--playground` Storybook story on the pinned base with selection enabled. Measure list select-all, first row, grid select-all and first grid row through browser role/name; each should currently have an empty accessible name. Inspect every rendered `<th>` for the `scope` attribute, including conditional header states; the current source sets none. Preserve a good named-checkbox/header control to demonstrate the instrument detects both pass and fail. The source baseline identifies the missing attributes; browser observations must be retained separately.

Run the public `wcag classify --live`, `wcag compile`, and `wcag drive` pipeline with explicit `codex-cli` provider and non-Astra model. The ACT form-field-name key covers checkbox naming but does not cover header `scope`; the full acceptance manifest or a narrow reviewed GOAT gate must account for both. An ACT name-only PASS cannot close this ticket. Allow at most three started fix calls, count cancellations, and retain exact provider transcript, token observations and unknown dollars.

Native reader speech and downstream Apex version uptake/QE remain pending and cannot be represented as verified by DOM, AX, host tests, or source predictions.
