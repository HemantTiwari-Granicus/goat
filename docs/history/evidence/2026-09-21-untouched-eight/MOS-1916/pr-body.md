MOS-1916 replaces fixed panel widths with viewport-bounded widths and allows action and header rows to wrap at narrow viewports.

## Validation

- 60 focused component tests passed.
- Mosaic ESM and CJS production builds passed.
- At a 320px live Storybook viewport, PageHeader measured 320px wide with no document overflow and its row wrapped.
- GOAT diff-hygiene gate passed.
- Native AppleScript VoiceOver tour was attempted; the unattended macOS session returned `-1728` before its first cursor observation, so no native-reader pass is claimed.

## DevQA

At 400% zoom or a 320px CSS viewport, exercise PageHeader, DataView actions and column settings, multiselect filters, advanced selection, map coordinates, and address drawers. Confirm content reflows without page-level horizontal scrolling.
