MOS-1919 adds an optional bottom action bar after the form fields and removes the narrow-layout CSS order override that disagreed with DOM focus order.

## Validation

- 7 focused Form tests passed.
- Focused Form Playground E2E suite passed (5 passed, 1 skipped).
- Mosaic ESM and CJS production builds and the full Storybook build passed.
- Storybook browser check found two Save actions, verified the final field precedes the bottom Save action, and measured the top action container at CSS order 0.
- GOAT diff-hygiene gate passed.
- Native AppleScript VoiceOver tour was attempted; the unattended macOS session returned `-1728` before its first cursor observation, so no native-reader pass is claimed.

## DevQA

Open Form Playground and tab from the final field. Confirm focus moves forward to the bottom Save/Cancel actions, both action bars remain usable, and the narrow layout follows the same visual and DOM order.
