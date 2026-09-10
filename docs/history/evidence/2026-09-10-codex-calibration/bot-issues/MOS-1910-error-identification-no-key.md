# Bot issue: MOS-1910 has no compile key or gate

Observed during the 2026-09-10 MOS-1910 calibration intake. The live ticket reports a
specific form behavior: after a failed submit, `Form` scrolls the first errored field into
view but leaves keyboard focus on the Save button. This is WCAG 3.3.1 / SCR32 error
identification and focus movement.

The existing classifier evidence is an accepted `abstain:no-key` result at
`docs/history/evidence/2026-09-09-batch/MOS-1910/classify-result.json`. The catalogue
explicitly discriminates `act:e086e5` (empty accessible name) from
`no-key:error-identification` in `packages/inference/src/catalogue.ts:365`, and listed
`sc-3.3.1-3.3.3-error-identification` as a no-key defect at intake. The calibration now
adds a narrow Gate 0 key and browser gate; no existing Mosaic unit test covers
`moveToError` focus on the untouched baseline.

The source baseline is directly testable: `packages/mosaic/src/components/Form/Form.tsx:83-105`
sets `moveToError`, finds the first mounted error, and calls only
`mount.fieldRef.scrollIntoView({ behavior: "smooth" })`. The adjacent auto-focus effect at
`Form.tsx:109-142` proves the package already uses `requestAnimationFrame` plus `inputRef.focus()`
for initial focus, but that mechanism is absent from the submit-error path.

This was a real bot capability gap, not a ticket-quality refusal. The calibration key and gate
express the first errored field's focus target after submit, preserve the first-error ordering,
and avoid claiming coverage for error-message wording or live-region announcement content.

## Criterion boundary

The browser gate can establish the ticket's chosen focus behavior and the associated invalid
field. It cannot by itself establish the whole of WCAG 3.3.1: [SCR32](https://www.w3.org/WAI/WCAG22/Techniques/client-side-script/SCR32)
and the [Understanding 3.3.1 guidance](https://www.w3.org/WAI/WCAG22/Understanding/error-identification.html)
also concern identifying or describing the error in text. A passing focus assertion must therefore
be reported as the MOS-1910 behavior contract, with independent screen-reader verification still
pending; it must not be presented as proof of speech output or complete SC 3.3.1 compliance.

## Gate0 plumbing and setup status

The implemented narrow pattern uses four required selector params: `form`, `submit`, `errorTarget`,
and `orderedFields`.
`form` scopes the interaction and lets the gate require the submit control and target to be inside
the same form; `submit` is the unique activation control; `errorTarget` is the expected first
errored control. The gate should require each selector to match exactly one element, require the
target to be a form descendant, submit the form, confirm the target is invalid, and compare
`document.activeElement` with that exact target. It should also reject an earlier invalid control
in the form's measured field order so `errorTarget` cannot be a merely focused invalid field.

The bounded setup extension now adds `do: 'fill'` with a string value to
`packages/assertion-spec/src/schema.ts` and `packages/a11y-verify/src/substrate/playwright.ts`.
The locator remains strict, and the compiled behavior test proves the external setup can fill
Required=`ok` and Email=`bad` before the gate submits. The public acceptance spec must carry those
steps in `substrate.setup`; the gate itself must not hardcode values or selectors. The scenario
remains focus-only and must not claim error text or screen-reader speech coverage.

The independent setup-path review found one required sequencing detail: Playwright `fill` leaves
the last field focused, while G6 deliberately rejects a nominated target that was already focused
before submit was established. Therefore the later-invalid setup must be
`fill Required=ok`, `fill Email=bad`, then `focus Save`, followed by the gate's Enter action. The corrected filled later-field control passes. An adversarial setup that omits the final focus step
continues to return INCONCLUSIVE by design; this is a stale-focus control, not evidence against the
fill primitive.
