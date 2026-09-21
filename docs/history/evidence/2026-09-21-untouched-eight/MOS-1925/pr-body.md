MOS-1925 makes the selected-value Clear control keyboard reachable and keeps it visible while it owns focus.

## Validation

- 12 focused dropdown tests passed.
- Mosaic ESM and CJS production builds and the full Storybook build passed.
- Storybook browser check selected Cat, tabbed to the Clear button with `tabindex=0`, activated it with Enter, and observed the value clear.
- GOAT diff-hygiene gate passed.
- Native AppleScript VoiceOver tour was attempted; the unattended macOS session returned `-1728` before its first cursor observation, so no native-reader pass is claimed.

## DevQA

Open Dropdown Playground, select a value using the keyboard, press Tab to reach Clear, then activate it with Enter and Space. Confirm the selection clears and disabled/read-only fields do not expose an actionable Clear control.
