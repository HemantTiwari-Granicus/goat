Drawers now accepts an optional `onClose` callback and invokes it for Escape on the topmost drawer. The Drawers and FormFieldMatrix stories remove the top drawer through that callback. Backdrop clicks retain their existing behavior; consumers must wire the callback to their drawer state.

Validation: the model’s full suite passed 726 tests (18 skipped). Two additional operator regressions cover the omitted callback and backdrop clicks. The expanded suite passed 727 tests with one lint failure, then the lint correction passed all nine focused drawer/quality tests, including types. ESM build and diff hygiene passed. Chromium browser checks cover nested dismissal one layer at a time, focus returning to each opener, keyboard reopening, and Matrix dismissal. WebKit passes Escape and focus trapping, but its pointer-open focus-return check ends on body; native Safari 27 / VoiceOver 10 activation and Escape return the VoiceOver cursor from “New Form web dialogue” to “Add Form button”. The baseline remains in the dialogue after Escape.

GOAT reproduced the baseline Escape failure and its candidate target assertions pass in Chromium. Whole-ticket acceptance remains partial: persistent axe uncertainties and the required acceptance manifest remain unresolved. Keep this PR in draft for QE.

One Codex GPT-5.6 Luna call: estimated $0.0417 standard / $0.0804 conservative long-context. This is a token estimate excluding operator-session and historical usage, not measured billing.

Jira: https://jira.granicus.com/browse/MOS-1905
Related focus-on-open draft: https://github.com/simpleviewinc/sv-mosaic/pull/1004
