# Safari and VoiceOver availability probe

Captured 2026-09-10 before the real-reader run was deferred.

| Item | Observation |
|---|---|
| Host OS | macOS 26.6.2, ARM64 |
| Safari | Safari 26.6.2 present |
| VoiceOver | VoiceOver 10 and VoiceOver Utility present |
| Guidepup | No installed Guidepup application or executable found |
| Terminal assistive access | `tell application "System Events" ...` failed with `osascript is not allowed assistive access. (-1728)` |
| VoiceOver AppleScript | `content of last phrase` and `perform command "move right"` returned no utterance; this is not a speech observation |
| Locale/settings | Not captured: no supported reader session was established |

The probe did not change Privacy & Security or VoiceOver Utility settings. Safari and the VoiceOver
launch surface opened during the probe were closed afterward. The user deferred further real-reader
work because VoiceOver Utility permission requires administrator access. This is a deferred
calibration, neither a failed page control nor a passed reader calibration.

To resume later, enable the terminal host under **System Settings → Privacy & Security →
Accessibility**, turn VoiceOver on, and enable **VoiceOver Utility → General → Allow VoiceOver to
be controlled with AppleScript**. Then run `capture-safari-voiceover.applescript` with Safari
frontmost and record the resulting TSV with actual language, verbosity, hints, and navigation mode.
