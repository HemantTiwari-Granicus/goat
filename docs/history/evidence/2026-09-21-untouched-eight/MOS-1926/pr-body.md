MOS-1926 corrects the Kitchen Sink field name and initializes the example with real coordinates, so the initial-position card renders its configured location.

## Validation

- Mosaic ESM and CJS production builds and the full Storybook build passed.
- Storybook browser check found the corrected label, latitude 19.3884403, longitude -99.1747252, and the matching static-map marker.
- GOAT diff-hygiene gate passed.
- Native AppleScript VoiceOver tour was attempted; the unattended macOS session returned `-1728` before its first cursor observation, so no native-reader pass is claimed.

## DevQA

Open Map Coordinates Kitchen Sink. Confirm “Map with an initial map position set” immediately shows the configured Mexico City coordinates and map marker, while the standard and disabled examples keep their existing behavior.
