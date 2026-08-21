# MOS-1929 Refutation Findings

Working notes captured during review.

## Finding 1 — Escape-dismiss blast radius is limited in-repo (confirmed)

- **Observed fix shape:** `Dialog` now only forwards `onClose` to MUI (`StyledDialog`) and does not add custom key handlers.
  - Evidence: `packages/mosaic/src/components/Dialog/Dialog.tsx` adds `onClose` destructuring and passes it directly to `<StyledDialog open={open} onClose={onClose} ...>`.
  - Evidence: `packages/mosaic/src/components/Dialog/DialogTypes.tsx` adds `onClose?: MUIDialogProps["onClose"]`.
- **MUI reason wiring:** Correctly delegated to MUI, so `"escapeKeyDown"` comes from MUI's native `onClose` reason path, not a bespoke/bypassed path.
- **In-repo consumers of Mosaic `Dialog` (components + story):**
  - `packages/mosaic/src/components/Form/Form.tsx`
  - `packages/mosaic/src/components/Field/FormFieldMapCoordinates/FormFieldMapCoordinates.tsx`
  - `packages/mosaic/src/components/Field/FormFieldAddress/FormFieldAddress.tsx`
  - `packages/storybook/stories/components/Dialog/Dialog.stories.tsx`
- **Risk reality check:** the three component call sites are destructive/unsaved confirmation dialogs, but none passes `onClose`, so Escape behavior for those flows is unchanged by this commit (still non-dismissable by Escape).
  - `Form`: unsaved-leave confirm dialog (`"Are you sure you want to leave?"`) has no `onClose`.
  - `FormFieldMapCoordinates`: irreversible remove confirm (`"Are you sure you want to remove these coordinates?"`) has no `onClose`.
  - `FormFieldAddress`: irreversible remove confirm (`"Are you sure you want to remove this address?"`) has no `onClose`.
- **Opt-out support:** No explicit opt-out prop (e.g. `disableEscapeKeyDown`) was added in Mosaic `Dialog`. Current branch does not need it for existing component consumers because they did not opt in to dismiss-on-Escape in the first place.

## Finding 2 — Focus restore is MUI-native, not custom (confirmed)

- The branch does not implement custom focus-return logic in `Dialog` at all; it only forwards `onClose`.
- `StyledDialog` is a styled wrapper around `@mui/material/Dialog` and does not set `disableRestoreFocus` or other focus-management overrides.
  - Evidence: `packages/mosaic/src/components/Dialog/Dialog.styled.tsx`.
- Because no custom restore code was added, there is no double-restore race introduced by this commit (no extra `focus()` calls on close path).
- Net behavior relies on MUI's built-in modal focus trap/restore when the parent actually closes the dialog (i.e., when consumer `onClose` updates `open` state).

## Finding 3 — Two-spec split preserves the triad contract (confirmed)

- Canonical template excerpt (`.refute/gate0-dialog-pattern-excerpt.txt`) builds exactly three assertions for `dialog-focus-management`:
  - `trap` (`focus-trapped-in-dialog`)
  - `esc` (`escape-closes`)
  - `restore` (`focus-returns-to-invoker`)
- `spec-open.json` includes `trap` + `esc`.
- `spec-closed.json` includes `restore`.
- Union of `spec-open` and `spec-closed` covers all assertion IDs present in the template excerpt; no template assertion ID disappears in the split.
- On the "focus moves in" concern: there is no separate fourth assertion in the excerpt; that check appears to be part of the `restore` scenario behavior, and `restore` remains present verbatim in `spec-closed.json`.

## Finding 4 — Builder's template criticism is mostly real, with one caveat

- **Corroborated from excerpt:** `invoker` is explicitly required for the `restore` leg (`focus-returns-to-invoker`) and is not auto-invented.
  - Evidence: excerpt lines showing the `invoker` param comment and `restore` mapping.
- **Corroborated from excerpt:** assertion build order is `trap`, then `esc`, then `restore`.
  - Evidence: excerpt build array order.
- **Caveat:** the excerpt alone does not prove verdict precedence (`FAIL` outranking `INCONCLUSIVE`) because that logic lives in verifier code outside this excerpt. So "ordering strands fix arm" is plausible and consistent with EVIDENCE, but only partially verifiable from the excerpt artifact itself.

## Finding 5 — Unit tests cover Escape + restore, with one robustness gap

- Added tests do cover both requested legs:
  - Escape path calls `onClose` with reason `"escapeKeyDown"`.
  - Escape-close path returns focus to invoker after dialog unmount.
- If "restore focus to invoker" regresses while close-on-Escape still works, the second test should fail on `expect(invoker).toHaveFocus()`.
- Mild fragility:
  - First test keys on MUI reason literal `"escapeKeyDown"` (API-level coupling to MUI string contract).
  - Second test does not explicitly assert that focus moved into the dialog before Escape; a pathological implementation that never moved focus off the invoker could still satisfy the final focus assertion.

## Finding 6 — Diff hygiene has a blocking whitespace failure

- `git diff --check develop...HEAD` reports trailing whitespace in added lines in:
  - `packages/mosaic/src/components/Dialog/Dialog.tsx`
  - `packages/mosaic/src/components/Dialog/DialogTypes.tsx`
  - `packages/storybook/stories/components/Dialog/Dialog.stories.tsx`
- Scope/churn otherwise stays tight (Dialog, Dialog types, Dialog tests, Dialog story).

## Verdict

**NOT SUBMITTABLE** in current state.

Must change first:
1. Remove trailing whitespace so `git diff --check` passes cleanly.
2. (Quality follow-up, non-blocking for this verdict) Clarify whether internal destructive/unsaved confirmation dialogs should also become Escape-dismissable; current in-repo component consumers do not pass `onClose`, so their behavior did not change.

## `git status --short` (final)

```text
?? .refute/
```

