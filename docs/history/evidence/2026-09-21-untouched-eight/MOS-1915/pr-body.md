MOS-1915 gives every column-removal control a column-specific accessible name and announces the visible-column count after Apply.

## Validation

- 6 focused DataView tests passed.
- Mosaic ESM and CJS production builds passed.
- Storybook browser check confirmed names such as `Remove Image column` and the live message `Columns updated. 5 columns now visible.`.
- GOAT diff-hygiene gate passed.
- Native AppleScript VoiceOver tour was attempted; the unattended macOS session returned `-1728` before its first cursor observation, so no native-reader pass is claimed.

## DevQA

Open DataView Playground, open Columns, confirm each Remove button identifies its column, change the column selection, and choose Apply. VoiceOver should announce the updated visible-column count once.
