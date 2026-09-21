MOS-1922 makes the link and image editors modal dialogs with a Cancel action, Escape handling, focus containment, and focus restoration to the text editor.

## Validation

- 32 focused text-editor tests passed.
- Mosaic ESM and CJS production builds and the full Storybook build passed.
- Storybook browser check opened Edit link as a named modal, confirmed Cancel is present, and verified Escape closes it and restores focus to the contenteditable editor.
- GOAT diff-hygiene gate passed.
- Native AppleScript VoiceOver tour was attempted; the unattended macOS session returned `-1728` before its first cursor observation, so no native-reader pass is claimed.

## DevQA

Open Text Editor Playground. Open both Link and Image, then close each with Cancel and Escape. Confirm the dialog closes without saving and keyboard focus returns to the editor.
