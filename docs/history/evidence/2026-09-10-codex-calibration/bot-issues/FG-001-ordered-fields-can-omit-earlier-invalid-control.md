# FG-001 — orderedFields could omit an earlier invalid control

## Reproduction

Compile `pattern:failed-submit-focuses-first-error` with a native form containing
two visible fields. After Save activation, mark both fields `aria-invalid="true"`
and focus the second. Set both `errorTarget` and `orderedFields` to the second
field's selector.

Before the correction, the gate derived the first invalid field only from
`orderedFields`. It therefore classified the second field as first and passed,
even though the form contained an earlier visible invalid field.

## Expected

The gate must refuse a first-error claim when a visible, eligible
`aria-invalid="true"` descendant that precedes the expected target is absent
from `orderedFields`. An omitted later invalid element cannot refute that the
expected target is first.

## Actual

The caller-controlled selector could narrow the comparison set to the nominated
target and make the first-field check vacuous.

## Impact

A later-field focus regression could receive a false PASS through a syntactically
valid but incomplete accepted parameter set.

## Status

Fixed locally and refined after the FG-004 live counterexample. Post-activation
observation compares `orderedFields` with visible eligible invalid descendants
of the named form that precede the expected target. An omitted earlier invalid
descendant makes the assertion INCONCLUSIVE rather than accepting the target as first;
later invalid descendants are outside the ordering fact being proved.

## Verification

`packages/a11y-verify/test/failed-submit-focus.test.ts` includes the executable
`omitted-earlier` control. It nominates only the second invalid field and expects
INCONCLUSIVE with an explicit incomplete-selector reason. FG-004 adds the converse:
an invalid composite wrapper later than the correctly focused target passes.
