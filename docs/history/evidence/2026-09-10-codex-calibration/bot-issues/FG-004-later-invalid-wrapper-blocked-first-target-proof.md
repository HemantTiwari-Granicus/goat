# FG-004 — later invalid wrapper blocked proof that an earlier target is first

## Reproduction

Run the compiled MOS-1910 Email scenario against the baseline Validators story
with `orderedFields = form input:not([aria-hidden="true"])`. The setup fills
Required=`ok`, fills Email=`bad`, focuses Save, and presses Enter. The gate
reported:

> the form contains a visible eligible aria-invalid="true" descendant omitted
> by params.orderedFields; the nominated target cannot be proved first

The preserved DOM probe shows Email as the first invalid input and four later
MUI date-picker `div[role="group"][aria-invalid="true"]` wrappers. Those later
wrappers were outside `orderedFields`; none precedes `#email-input`.

Evidence:

- `../MOS-1910/drive-run/baseline-oracle.txt`
- `../MOS-1910/diagnose-ordered-fields.mjs`
- `../MOS-1910/diagnose-ordered-fields-result.json`

## Expected

An invalid element omitted from `orderedFields` should block first-target proof
only when it precedes the nominated target. An omitted earlier invalid control
must remain non-PASS because the ordering evidence is incomplete. A later invalid control or composite wrapper cannot make
an earlier target cease to be first.

## Actual

The gate used `allInvalid.some(field => !fields.includes(field))`, so any
visible invalid descendant anywhere in the form blocked the assertion. The
baseline went red for selector coverage instead of the reported focus defect.

## Impact

The false failure looked like a nonvacuous baseline reproduction and allowed
the driver to start one paid Codex fix call against an oracle that could not
pass from a correct focus-only product change. The operator cancelled that
call before any target edit. Its terminal usage was unavailable.

## Correction

The omission guard now checks only eligible invalid descendants that precede
the target in document order and are not an ancestor of it. The existing
omitted-earlier control is INCONCLUSIVE (FG-005). A new executable counterexample places
an invalid `role=group` wrapper after a correctly focused target and requires
PASS.

## Status and verification

Implemented; independent review PASS (Terra, 2026-09-10). The focused compiled-standard suite
passes 15/15, including omitted-earlier INCONCLUSIVE and omitted-later-wrapper PASS.
`@wcag-bot/a11y-verify` typecheck and `git diff --check` pass. A corrected live
baseline subsequently produced the exact focus-movement failure. Review
confirmed document-order filtering retains an independently invalid earlier
child while excluding a wrapper that contains the target. Full combined
campaign logging remains pending.
