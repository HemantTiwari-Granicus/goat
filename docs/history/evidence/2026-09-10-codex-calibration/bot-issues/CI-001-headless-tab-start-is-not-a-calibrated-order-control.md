# CI-001 — headless Tab start is not a calibrated ordering control

## Finding

`run-virtual-controls.mjs` expected a native Chromium Tab sequence of `second → first → third`
for `tabindex="1"`, `tabindex="2"`, and default controls. On macOS 26.6.2 with Chromium
151.0.7922.34, the observed sequence was `first → third → body` after focusing `body`.

## Evidence

`virtual-controls-observation.json`, captured 2026-09-09T20:04:42.335Z, retains both the fixed
expectation and the raw observed sequence. A focused standalone probe reproduced the same start:
`first → third → body → second → first`.

## Impact

The calibration harness cannot use this raw headless Tab sequence to establish either direction of
a native browser tab-order claim. It must not be used as reader evidence. The M0 behavior-gate
tests remain a separate virtual assertion instrument until a browser-start procedure is calibrated.

## Required follow-up

Calibrate a browser-native starting state that does not depend on `body.focus()`, then add a
positive and negative replay with the browser, version, and starting focus recorded. Do not change
the expected order to fit this observation.

## Resolution, limited to focus-after-submit

`keyboard-focus-controls.html` and `run-keyboard-focus-controls.mjs` now begin every run on an
explicitly focused visible control and verify that reset before pressing a key. On macOS 26.6.2,
Chromium 151.0.7922.34 (headed and headless), Firefox 153.0, and WebKit 26.5, a keyboard Enter on
the good form moves focus from its submit button to the revealed result; the deliberately broken
form reveals its result while focus remains on submit. The same runs establish an ordinary
explicit-focus Tab sequence of `tab-start → tab-one → tab-two`.

This resolves the ticket-relevant focus-after-submit calibration only. It does not rehabilitate the
original body-focus/positive-`tabindex` experiment, which remains invalid for native tab-order
claims.
