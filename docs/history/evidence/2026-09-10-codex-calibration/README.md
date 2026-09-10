# Offline reader calibration — 2026-09-10

The broader campaign produced an actual Codex-authored MOS-1910 focus repair on a local
branch. See the [ticket result](MOS-1910/RESULT.md) for the command, before/after proof,
accounting and persistent baseline contrast hold, and the
[session report](../../sessions/2026-09-10-codex-calibration.md) for bot repairs and combined
validation. The browser controls below retain their narrower calibration scope.

This directory separates three kinds of evidence: Chromium AX/keyboard/axe observations,
Safari/VoiceOver utterances, and ACT instrument-regression numbers. They are not interchangeable.

`reader-control-matrix.html` contains ticket-independent controls: good and bad accessible labels,
good and bad keyboard order, a correct disclosure and an `aria-expanded`-only contradiction, good
and bad contrast, and gradient contrast that must remain uncertain. `run-virtual-controls.mjs`
also records a same-target case where a name repair introduces low contrast.

Run the virtual instrument from the repository root:

```sh
node docs/history/evidence/2026-09-10-codex-calibration/run-virtual-controls.mjs
```

It writes `virtual-controls-observation.json`. Its result is virtual/browser evidence only.

The first run found that a native headless-Chromium Tab walk beginning from document focus did not
reproduce the positive-`tabindex` control's expected order. The raw observation is retained and
the browser-order calibration claim is stopped; see `bot-issues/CI-001-headless-tab-start-is-not-a-calibrated-order-control.md`.
The verifier's established behavior-gate order tests may still be reported as virtual assertions,
not as reader or native-browser calibration.

`keyboard-focus-controls.html` is a separate native-browser calibration for the supported path:
an explicit focus reset to a visible submit button, then Enter, then observation of the resulting
focus. `run-keyboard-focus-controls.mjs` records good and deliberately broken focus-after-submit
controls across Chromium, Firefox, and WebKit. It does not make a document-entry or reader claim.

For a real Safari/VoiceOver run, first enable the terminal host in **System Settings → Privacy &
Security → Accessibility**, turn VoiceOver on with **Command-F5**, and enable **VoiceOver Utility →
General → Allow VoiceOver to be controlled with AppleScript**. Open this directory's HTML fixture in
Safari, leave Safari frontmost, then run:

```sh
osascript docs/history/evidence/2026-09-10-codex-calibration/capture-safari-voiceover.applescript > safari-voiceover.tsv
```

Record the actual macOS, Safari, VoiceOver, language, verbosity, hint, and navigation settings with
the TSV. A blank file is not evidence of silence: it means the capture setup is not established.

The user deferred this real-reader run on 2026-09-10 because the required VoiceOver Utility
permission needs administrator access. It is neither a failed VoiceOver result nor a passed calibration.
