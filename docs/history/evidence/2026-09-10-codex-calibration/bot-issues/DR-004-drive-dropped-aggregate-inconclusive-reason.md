# DR-004 — drive dropped the aggregate inconclusive reason

## Reproduction

Drive02's fix-arm target assertion passed, while the cross-arm regression check
returned aggregate exit 5 for what its then-current message labelled a new
color-contrast incomplete result. Later raw comparison proved the result was
persistently present in the required surface in both arms (see DR-005). The
checkpoint stored the fix-arm PASS evidence as the reason for
`verifyOracle.verdict = INCONCLUSIVE`; stdout printed only the generic
`verify-inconclusive` transition meaning.

Evidence:

- `../MOS-1910/drive-02-stdout.log`
- `../MOS-1910/drive-ledger-02/driver-checkpoints/MOS-1910.checkpoint.json`
- `../MOS-1910/host-oracle-after-e10c23e4/oracle-01.log`

## Expected

When the aggregate harness result refuses a passing target arm, the driver must
retain the aggregate message naming the regression or incomplete evidence. An
operator must not need to repeat the expensive browser run to learn why it was
inconclusive.

## Actual

`mapOracleArm` preferred `arm.evidence` over `message` for exit 5. That stored a
reassuring target PASS sentence where the G5 refusal reason belonged.

## Impact

The first host verification could not explain its own exit 3. The operator had
to run the two-arm host oracle again to discover the aggregate
`axe-incomplete: color-contrast` hold. The loss could also mislead review into
attributing the aggregate refusal to the separate Codex sandbox failure.

## Correction

For aggregate INCONCLUSIVE/CLEANUP failures, `mapOracleArm` now retains the
harness `message` before arm-local error/evidence. A focused control supplies a
passing arm plus aggregate incomplete message and requires the exact message in
the returned oracle result.

## Status and verification

Implemented and independently reviewed. The focused CLI drive-round suite passed
33/33, the fix-agent brief suite passed 30/30, both package typechecks passed,
and `git diff --check` was clean. The driver now preserves the aggregate reason;
DR-005 separately corrects that reason's category wording.
