MOS-1923 moves section expansion onto a real arrow button with a visible focus treatment and exposes its expanded state and controlled panel.

## Validation

- 2 focused section keyboard tests passed.
- Mosaic ESM and CJS production builds and the full Storybook build passed.
- Storybook browser check found focusable Expand/Collapse buttons with `aria-expanded` and unique `aria-controls` values.
- GOAT diff-hygiene gate passed.
- Native AppleScript VoiceOver tour was attempted; the unattended macOS session returned `-1728` before its first cursor observation, so no native-reader pass is claimed.

## DevQA

Open Form Varying Sections and tab through the section headers. Confirm the arrow receives a visible focus indicator and Enter/Space toggles only that section while its announced expanded state changes.
