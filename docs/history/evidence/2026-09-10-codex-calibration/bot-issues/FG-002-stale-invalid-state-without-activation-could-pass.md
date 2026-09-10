# FG-002 — stale invalid state without Save activation could pass

## Reproduction

Start with the nominated field already carrying `aria-invalid="true"`. Give the
Save control a keydown handler that prevents Enter's normal activation and moves
focus to that field. Run `failed-submit-focuses-first-error`.

Before the correction, the gate observed the invalid attribute and final focus
but did not observe activation of the nominated control. The unrelated keydown
movement could therefore pass as failed-submit evidence.

## Expected

The gate must observe keyboard Enter producing a trusted activation on the exact
unique Save control. Repeated invalid state may remain valid evidence only when
that activation occurs and exact target focus remains stable.

## Actual

Focus began on Save, but no event established that Save had been activated.
Preexisting invalid state plus unrelated focus movement satisfied the result
predicate.

## Impact

A fixture or product handler unrelated to validation could produce a false PASS,
and the result wording could imply validation was newly exposed when the state
predated the action.

## Status

Fixed locally. The gate installs a one-shot listener on the exact nominated
control before focusing it and requires a trusted click from keyboard Enter.
The pass evidence explicitly labels preexisting invalid state and makes no claim
that validation newly appeared. This matches MOS-1910, whose Save is a
`type="button"` with an `onClick` validation handler rather than a native submit
button.

## Verification

`packages/a11y-verify/test/failed-submit-focus.test.ts` preserves two executable
controls: `stale-no-activation` must FAIL, while `repeated-invalid` may PASS only
after exact trusted Save activation and must report the preexisting state.

