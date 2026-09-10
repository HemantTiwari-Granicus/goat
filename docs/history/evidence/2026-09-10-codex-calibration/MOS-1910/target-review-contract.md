# MOS-1910 target-review contract

## Baseline source observation

At baseline commit `d088069214f0b70e2fdd34b506132b81d180d401`, invalid
submission in `packages/mosaic/src/components/Form/useForm/useForm.ts` sets
`stable.current.moveToError = true` before it dispatches the new error map.
`Form.tsx` observes `errors` and `moveToError`, finds the first mounted error in
`stable.fields` order, and scrolls `mount.fieldRef` to it. It does not focus the
input.

`moveToError` is not reset after an invalid submission. Subsequent field value
changes can validate `onBlurChange` fields once `hasSubmitted` is true, and
blur validation also replaces the error map. Each such error-map update reruns
the Form effect while `moveToError` remains true.

## Required product behavior

A failed submission must make one focus request for the first mounted invalid
field, using the focusable `mount.inputRef` rather than the wrapper
`mount.fieldRef`, while retaining the existing scroll behavior. The request
must be consumed or be tied to a particular failed submission. Later validation
updates from typing or blur must not move focus back to the first error.

The implementation must tolerate a missing or unmounted input reference and
must not throw. It must preserve a later failed submission's ability to focus
its then-first error.

## Required target regression evidence

The Codex-authored target test should cover:

- Required invalid submission focuses Required; Required=`ok` plus Email=`bad`
  focuses Email.
- A repeated failed submission creates another valid focus request.
- After an invalid submission, a user can focus and type or blur another field;
  validation may update errors but focus remains where the user placed it.
- Valid/no-error submission does not create an error-focus request.
- Missing or unmounted `inputRef` does not throw or redirect focus.
- Existing `fieldRef.scrollIntoView` behavior remains available.

Browser acceptance remains the separate evidence for the compiled Email
scenario. These controls establish browser-visible focus behavior; they do not
establish screen-reader speech or WCAG conformance beyond this narrow pattern.

## Candidate review and independent browser evidence

Candidate commit `e10c23e44689e1bc4ca47f35518df485ec8df584` consumes
`stable.moveToError` before it selects, scrolls, and schedules focus for the
mounted first error. This gives each invalid submission one focus request;
another invalid submission sets the flag again. The change keeps
`mount.fieldRef.scrollIntoView` and calls `mount.inputRef?.focus()` in
`requestAnimationFrame`.

The Codex-authored test covers Required-to-Email ordering, repeat submission,
later blur validation without focus theft, valid submission, and a missing
input reference. The candidate host suite reported 729 passing tests and 18
skipped. It does not directly exercise a callback after component unmount, and
it reaches the shared `submitForm` path rather than composing the QuickSubmit
story's native form wiring.

Independent Chromium evidence from
`independent-browser-focus-review.json` observed Required focus after failed
submit, Email focus after a later-error submit and after a repeated submit,
focus retained on Slow after Email's blur validation, and the QuickSubmit
success handler with Save still focused. The probe uses candidate commit
`e10c23e44689e1bc4ca47f35518df485ec8df584` and starts/stops a local Storybook
server. It is DOM-focus evidence only: no Safari, VoiceOver, or screen-reader
speech was observed.

The separate host oracle records baseline exact-focus FAIL and candidate exact-
focus PASS, but its aggregate is INCONCLUSIVE because both arms have the same
unresolved `color-contrast` `bgOverlap` result at `#email-input`. The repeated
result is persistent required-scope uncertainty, not an observed candidate
contrast delta or a measured ratio. It prevents an overall accessibility
acceptance claim; it does not change the recorded focus observations.
