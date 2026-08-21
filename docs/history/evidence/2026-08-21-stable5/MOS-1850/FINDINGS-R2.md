# MOS-1850 Round-2 Refute Findings (delta `69e42ad6..79c2fb41`)

Scope reviewed: exactly 4 commits (`8241729f`, `182c903a`, `b519e7b4`, `79c2fb41`) and their 11 touched files.

## 1) Shared-type blast radius (`MosaicLabelValue`)

Confirmed from diff: `ariaLabel?: string` was added to shared type `MosaicLabelValue` in `packages/mosaic/src/types/index.ts`.

### Consumer inventory (from repo-wide grep of `MosaicLabelValue`, excluding `node_modules`)

Exact grep hits (43):
- `packages/consumer-tests/index.ts`
- `packages/mosaic/src/__tests__/components/Field/FormFieldAddress/AddressStateField/AddressStateField.test.tsx`
- `packages/mosaic/src/__tests__/components/Field/FormFieldAdvancedSelection/AdvancedSelectionDrawer.test.tsx`
- `packages/mosaic/src/__tests__/utils/array/toggle.test.ts`
- `packages/mosaic/src/components/CheckboxList/CheckboxListTypes.ts`
- `packages/mosaic/src/components/ChipList/ChipListTypes.ts`
- `packages/mosaic/src/components/DataView/DataViewColumDrawer/DataViewColumnDrawerContent.tsx`
- `packages/mosaic/src/components/DataView/DataViewTypes.ts`
- `packages/mosaic/src/components/DataView/example/MultiSelectHelper.ts`
- `packages/mosaic/src/components/DataView/example/SingleSelectHelper.ts`
- `packages/mosaic/src/components/DataViewFilterDate/DataViewFilterDateTypes.ts`
- `packages/mosaic/src/components/DataViewFilterMultiselect/DataViewFilterMultiselectDropdownContent.tsx`
- `packages/mosaic/src/components/DataViewFilterMultiselect/DataViewFilterMultiselectTypes.ts`
- `packages/mosaic/src/components/DataViewFilterSingleSelect/DataViewFilterSingleSelectTypes.ts`
- `packages/mosaic/src/components/DataViewPrimaryFilter/DataViewPrimaryFilterTypes.ts`
- `packages/mosaic/src/components/Field/FormFieldAddress/AddressAutocomplete/AddressAutocompleteField.tsx`
- `packages/mosaic/src/components/Field/FormFieldAddress/AddressStateField/AddressStateField.tsx`
- `packages/mosaic/src/components/Field/FormFieldAddress/AddressTypes.tsx`
- `packages/mosaic/src/components/Field/FormFieldAdvancedSelection/AdvancedSelectionDrawer.tsx`
- `packages/mosaic/src/components/Field/FormFieldAdvancedSelection/AdvancedSelectionTypes.tsx`
- `packages/mosaic/src/components/Field/FormFieldAdvancedSelection/FormFieldAdvancedSelection.tsx`
- `packages/mosaic/src/components/Field/FormFieldCheckbox/FormFieldCheckboxTypes.tsx`
- `packages/mosaic/src/components/Field/FormFieldChips/FormFieldChipsTypes.tsx`
- `packages/mosaic/src/components/Field/FormFieldDropdown/FormFieldDropdown.tsx`
- `packages/mosaic/src/components/Field/FormFieldDropdown/FormFieldDropdownTypes.tsx`
- `packages/mosaic/src/components/Field/FormFieldPhone/FormFieldPhoneTypes.tsx`
- `packages/mosaic/src/components/Field/FormFieldRadio/FormFieldRadio.tsx`
- `packages/mosaic/src/components/Field/FormFieldRadio/FormFieldRadioTypes.tsx`
- `packages/mosaic/src/components/PickerPanel/PickerPanelTypes.ts`
- `packages/mosaic/src/mock/options.ts`
- `packages/mosaic/src/transforms/column_transforms.tsx`
- `packages/mosaic/src/types/index.ts`
- `packages/mosaic/src/utils/form/validators.ts`
- `packages/mosaic/src/utils/hooks/useAdvancedOptions/UseAdvancedOptionsTypes.ts`
- `packages/mosaic/src/utils/hooks/useAdvancedOptions/useAdvancedOptions.ts` (comment-only import reference)
- `packages/mosaic/src/utils/hooks/useOptions/useOptions.ts`
- `packages/storybook/stories/components/CheckboxList/CheckboxList.stories.tsx`
- `packages/storybook/stories/components/DataView/DataView.stories.tsx`
- `packages/storybook/stories/components/DataView/example/MultiSelectHelper.ts`
- `packages/storybook/stories/components/DataView/example/SingleSelectHelper.ts`
- `packages/storybook/stories/components/DataViewFilterDate/DataViewFilterDate.stories.tsx`
- `packages/storybook/stories/components/Field/FormFieldAdvancedSelection/AdvancedSelection.stories.tsx`
- `packages/storybook/stories/components/PickerPanel/PickerPanel.stories.tsx`

Related runtime delta paths that do not mention `MosaicLabelValue` by name but consume it through props/types:
- `packages/mosaic/src/components/CheckboxList/CheckboxList.tsx`
- `packages/mosaic/src/__tests__/components/CheckboxList/CheckboxList.test.tsx`
- `packages/mosaic/src/__tests__/components/Field/FormFieldCheckbox/FormFieldCheckbox.test.tsx`

Per-consumer disposition:

- **Type-only (no runtime flow; no DOM/serialization risk from the new field by itself)**:
  - `packages/mosaic/src/types/index.ts` (declaration site)
  - `packages/mosaic/src/components/CheckboxList/CheckboxListTypes.ts`
  - `packages/mosaic/src/components/ChipList/ChipListTypes.ts`
  - `packages/mosaic/src/components/DataView/DataViewTypes.ts`
  - `packages/mosaic/src/components/DataViewFilterDate/DataViewFilterDateTypes.ts`
  - `packages/mosaic/src/components/DataViewFilterMultiselect/DataViewFilterMultiselectTypes.ts`
  - `packages/mosaic/src/components/DataViewFilterSingleSelect/DataViewFilterSingleSelectTypes.ts`
  - `packages/mosaic/src/components/DataViewPrimaryFilter/DataViewPrimaryFilterTypes.ts`
  - `packages/mosaic/src/components/Field/FormFieldAddress/AddressTypes.tsx`
  - `packages/mosaic/src/components/Field/FormFieldAdvancedSelection/AdvancedSelectionTypes.tsx`
  - `packages/mosaic/src/components/Field/FormFieldCheckbox/FormFieldCheckboxTypes.tsx`
  - `packages/mosaic/src/components/Field/FormFieldChips/FormFieldChipsTypes.tsx`
  - `packages/mosaic/src/components/Field/FormFieldDropdown/FormFieldDropdownTypes.tsx`
  - `packages/mosaic/src/components/Field/FormFieldPhone/FormFieldPhoneTypes.tsx`
  - `packages/mosaic/src/components/Field/FormFieldRadio/FormFieldRadioTypes.tsx`
  - `packages/mosaic/src/components/PickerPanel/PickerPanelTypes.ts`
  - `packages/mosaic/src/utils/hooks/useAdvancedOptions/UseAdvancedOptionsTypes.ts`

- **Runtime consumers that carry `MosaicLabelValue` objects in state/handlers (new `ariaLabel` can travel as extra data, but no unintended DOM spread found)**:
  - `packages/mosaic/src/utils/hooks/useOptions/useOptions.ts` (preserves option objects)
  - `packages/mosaic/src/components/Field/FormFieldRadio/FormFieldRadio.tsx` (`onChange(option)`)
  - `packages/mosaic/src/components/Field/FormFieldDropdown/FormFieldDropdown.tsx` (`onChange(option)`)
  - `packages/mosaic/src/components/Field/FormFieldAdvancedSelection/FormFieldAdvancedSelection.tsx` (`onChange(options)`)
  - `packages/mosaic/src/components/Field/FormFieldAdvancedSelection/AdvancedSelectionDrawer.tsx` (`onChange(checked)`)
  - `packages/mosaic/src/components/Field/FormFieldAddress/AddressStateField/AddressStateField.tsx` (dropdown value object flow)
  - `packages/mosaic/src/components/Field/FormFieldAddress/AddressAutocomplete/AddressAutocompleteField.tsx` (sets `country`/`state` objects)
  - `packages/mosaic/src/components/DataViewFilterMultiselect/DataViewFilterMultiselectDropdownContent.tsx` (keeps checked options; apply maps to values)
  - `packages/mosaic/src/components/DataView/DataViewColumDrawer/DataViewColumnDrawerContent.tsx` (constructs fresh `{label,value}` objects)
  - `packages/mosaic/src/transforms/column_transforms.tsx` (reads chip labels only)
  - `packages/mosaic/src/utils/form/validators.ts` (reads `country.value`)
  - `packages/mosaic/src/mock/options.ts` (fixture data)
  - `packages/mosaic/src/components/DataView/example/SingleSelectHelper.ts`
  - `packages/mosaic/src/components/DataView/example/MultiSelectHelper.ts`
  - `packages/mosaic/src/components/CheckboxList/CheckboxList.tsx` (intentional `ariaLabel -> aria-label` forwarding in this delta)

- **Story/test/consumer-test call sites (compile/runtime verification only; no product DOM spread introduced by this delta)**:
  - `packages/storybook/stories/components/CheckboxList/CheckboxList.stories.tsx`
  - `packages/storybook/stories/components/DataView/DataView.stories.tsx`
  - `packages/storybook/stories/components/DataView/example/MultiSelectHelper.ts`
  - `packages/storybook/stories/components/DataView/example/SingleSelectHelper.ts`
  - `packages/storybook/stories/components/DataViewFilterDate/DataViewFilterDate.stories.tsx`
  - `packages/storybook/stories/components/Field/FormFieldAdvancedSelection/AdvancedSelection.stories.tsx`
  - `packages/storybook/stories/components/PickerPanel/PickerPanel.stories.tsx`
  - `packages/mosaic/src/__tests__/utils/array/toggle.test.ts`
  - `packages/mosaic/src/__tests__/components/Field/FormFieldAdvancedSelection/AdvancedSelectionDrawer.test.tsx`
  - `packages/mosaic/src/__tests__/components/Field/FormFieldAddress/AddressStateField/AddressStateField.test.tsx`
  - `packages/mosaic/src/__tests__/components/CheckboxList/CheckboxList.test.tsx`
  - `packages/mosaic/src/__tests__/components/Field/FormFieldCheckbox/FormFieldCheckbox.test.tsx`
  - `packages/consumer-tests/index.ts`
  - `packages/mosaic/src/utils/hooks/useAdvancedOptions/useAdvancedOptions.ts` (grep hit is comment-only)

### Unintended-flow checks

- **Unknown DOM attribute risk from new field**: no new `...option`-style spreading of `MosaicLabelValue` objects into native DOM elements was introduced by this delta. In changed runtime path, `CheckboxList` destructures `ariaLabel` and intentionally maps it to `aria-label` on `Checkbox` (`CheckboxList.tsx`).
- **Serialization into form values/state**: `CheckboxList` toggle path stores full option objects (`toggle(... [option] ...)`), so if option includes `ariaLabel`, selected values now include it. This is consistent with existing behavior for optional `description` and not a novel serialization pattern.
- **Cross-component bleed**: other `MosaicLabelValue` consumers (dropdown/radio/chips/picker/data-view flows) continue using label/value semantics; none in this delta forwards `ariaLabel` as an unintended DOM prop.

### Excess-property / TS strictness check

- Adding optional `ariaLabel?: string` is structurally widening and does **not** break existing object literals that only provide `{ label, value }`.
- No compile-time break pattern found in consumers using `MosaicLabelValue` aliases, `Omit<MosaicLabelValue, ...>`, or function args typed as `MosaicLabelValue`.

## 2) New warnings behavior

Warnings added:
- `CheckboxList.tsx`: warns when option lacks both `label` and `ariaLabel`.
- `Checkbox.tsx`: warns when visible `label` is provided alongside `aria-label` / `aria-labelledby`.

Observed behavior:
- **Not dev-only gated**: both are unconditional `console.warn` calls; no `NODE_ENV` guard in these call sites.
- **Render-frequency**: both execute during render paths and can fire repeatedly on each render while condition holds (not once-per-mount).
- **Test pollution risk**:
  - test setup uses `failOnConsole()` (`packages/mosaic/src/__tests__/setup.mts`), so unmocked warnings would fail tests.
  - new tests explicitly `spyOn(console, "warn")` where warning is expected.
  - targeted run of changed suites passed:
    - `Checkbox.test.tsx`
    - `CheckboxList.test.tsx`
    - `FormFieldCheckbox.test.tsx`

## 3) Precedence correctness

- Winner when both visible `label` and aria attrs are set: **aria attribute wins** for accessible name.
- Wiring confirms this: `Checkbox` forwards `props["aria-label"]` / `props["aria-labelledby"]` to underlying input via `inputProps`.
- Warning text in `Checkbox.tsx` correctly states that aria takes precedence and overrides visible label for assistive tech.

## 4) Integration-test honesty (revert-proof claim)

New assertions validate accessible name on **role `checkbox` elements** at relevant layers:
- `Checkbox.test.tsx`: `queryByRole("checkbox", { name: "Green" })`
- `CheckboxList.test.tsx`: same role+name assertion
- `FormFieldCheckbox.test.tsx`: same role+name assertion

This would **not** pass if `aria-label` were applied only to a non-checkbox wrapper `div`; role+name query targets checkbox semantics, i.e. the input-backed checkbox control.

## 5) Story control delta

- Additive-only control confirmed in `FormFieldCheckbox.stories.tsx`:
  - new arg: `includeUnlabeledSwatchOption`
  - default set to `false` (existing story defaults unchanged)
- The demo option added by toggle is `{ value: "swatch", label: "", ariaLabel: "Swatch" }`.
- Sighted rendering under this story path is intentionally textless for that option (checkbox row with no visible label text), which matches the accessibility demo intent but does not itself render a visual “swatch” glyph.

## 6) Delta hygiene

- `git diff --check 69e42ad6..79c2fb41`: clean (no whitespace errors reported).
- File scope in range: expected 11 files only (checkbox/checkboxlist/formfieldcheckbox + tests + 2 stories + shared type file).
- CRLF cleanup concern:
  - final commit `79c2fb41` touches only 2 story files.
  - whitespace-insensitive stats show semantic change only in `FormFieldCheckbox.stories.tsx`; `Checkbox.stories.tsx` churn is non-semantic whitespace/EOL.
  - no repo-wide line-ending flip detected in this delta.

## Verdict

**SUBMITTABLE with one caution**: functional/accessibility wiring and tests are correct for this delta, but the two new warnings are production-visible and can spam per render (not dev-only, not once). If production-console cleanliness is a release requirement, gate or de-duplicate warnings before merge; otherwise this round is ready.

## git status --short

```text
?? .refute/
```

