MOS-1924 restores keyboard focus to the active day after a year is selected from the date picker.

## Validation

- 6 focused DatePicker tests passed.
- Mosaic ESM and CJS production builds and the full Storybook build passed.
- In Storybook, Enter on focused year 2026 changed to the day view with focus on day 21, role `gridcell`, and `tabindex=0`.
- GOAT diff-hygiene gate passed.
- Native AppleScript VoiceOver tour was attempted; the unattended macOS session returned `-1728` before its first cursor observation, so no native-reader pass is claimed.

## DevQA

Open Date Field Playground with the keyboard, switch to year view, choose a year with Enter or Space, and confirm focus is visibly placed on the active day so arrow-key date navigation continues immediately.
