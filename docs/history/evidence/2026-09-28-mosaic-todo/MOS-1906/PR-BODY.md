## Problem and change

The shared Checkbox currently derives its name from visible label text and exposes that same text as a separate browse-mode node. This change gives a labeled native input an explicit `aria-label` through the current `slotProps.input` API and hides only the duplicate visible label text. The outer label stays unhidden, the optional description tooltip anchor remains outside the hidden subtree, and clicking the visible text still toggles the checkbox. Explicit caller `aria-label` and `aria-labelledby` retain precedence. The shared implementation is exercised through CheckboxList and checkbox-group callers.

Ticket: [MOS-1906](https://jira.granicus.com/browse/MOS-1906).

## Validation

- On current `develop` base `d4fc3a766`, the public v2 DOM/AX assertion fails for missing explicit input name and hidden text. The final candidate passes all five narrow assertions: nonempty Dog root, unhidden outer label, hidden marked text-only span, exact input `aria-label="Dog"`, and AX checkbox/name Dog.
- Mosaic host suite passes 120 test files / 734 tests (18 skipped), including configured source typecheck and lint. Focused Checkbox, CheckboxList, and FormFieldCheckbox tests cover naming, ARIA precedence, disabled/no-label behavior, description-anchor exposure, label click, and caller selection.
- A separate real-component described-Checkbox control passed on pristine base, failed on an intermediate candidate that hid the entire label/tooltip, then passed on the final candidate. The shared label helper is unchanged in the final base-to-head diff.
- In a real Chromium Storybook run, clicking the visible Dog text changed its input from unchecked to checked and the CheckboxList selection from `[]` to Dog. Independent Terra source/test review and CRLF-aware diff hygiene pass.

The formal Goat drive remains **INCONCLUSIVE/PARTIAL** because trusted whole-ticket acceptance and native screen-reader speech were not captured. DOM/AX evidence predicts that the redundant text is removed from browse navigation; it does not prove what NVDA, JAWS, or VoiceOver announces. External Apex uptake and every downstream caller were not observed. The live classifier abstained on the full speech obligation, so the public spec is explicitly operator-selected and partial. This draft has not been merged or used to transition Jira.
