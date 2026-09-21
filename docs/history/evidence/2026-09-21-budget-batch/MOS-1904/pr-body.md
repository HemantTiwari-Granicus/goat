CheckboxIcon's visual subtree lacked an explicit decorative marker. Add `aria-hidden="true"` to its wrapper so the outline and checked/indeterminate icons are hidden from assistive technology while the sibling native checkbox and its label remain exposed.

Validation: 725 unit tests passed (18 skipped), ESM build and diff hygiene passed. Chromium and WebKit target checks confirm the icon is hidden and the checkbox remains named `Example`. Browser checks cover unchecked, checked, indeterminate, disabled, pointer toggle and Space toggle. No unit test added for this single attribute; existing tests and browser checks cover the behavior.

Native Safari 27 / VoiceOver 10 AppleScript activation reported checked and unchecked checkbox states on both baseline and candidate. The redundant decorative-icon announcement was not reproduced in this environment, so this confirms operability but does not prove the reported speech defect is fixed. GOAT's target assertions pass, but whole-ticket acceptance remains partial because its regression scan reports two new `region` findings and the required acceptance manifest is absent. Before the change axe reports the entire unlandmarked Storybook root; afterward it reports the existing checkbox input and label separately. This appears to be changed reporting of the same layout issue, but the GOAT regression result remains unresolved. Keep this PR in draft for QE.

GOAT used one Codex GPT-5.6 Luna fix call: estimated $0.0176 at standard token rates, $0.0335 with conservative long-context rates. This is a token estimate, excludes operator-session/historical usage, and is not measured billing.

Jira: https://jira.granicus.com/browse/MOS-1904
