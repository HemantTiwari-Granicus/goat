# DR-002 — any red baseline could launch a fix for the wrong failure

## Reproduction

The first MOS-1910 drive reached the baseline oracle with a compiled
failed-submit focus assertion. The baseline returned FAIL because a later
invalid date-picker wrapper was omitted from `orderedFields`, rather than
because focus failed to move to Email. `MosaicOracleRunner.baseline` mapped any
FAIL arm to driver FAIL, and the state machine transitioned from BASELINING to
FIXING at `2026-09-09T23:27:37.779Z`.

Evidence:

- `../MOS-1910/drive-run/baseline-oracle.txt`
- `../MOS-1910/drive-ledger/driver-checkpoints/MOS-1910.checkpoint.json`
- `../MOS-1910/drive-run/round-01/envelope.json`
- `../MOS-1910/drive-stderr.log`

## Expected

Before a paid fix call, the baseline failure must demonstrate the accepted
ticket property. Contract setup, selector scope, missing evidence, and harness
failures must be INCONCLUSIVE even when the assertion gate reports FAIL.

## Actual

The driver treated the unrelated scope failure as reproduction and launched
Codex round 1. The operator cancelled the call after reading the saved baseline
evidence. Codex had only inspected/search-read the target; the target remained
clean at `d088069214f0b70e2fdd34b506132b81d180d401`.

## Impact

One paid call started without a valid defect reproduction, consumed a degraded
500,000-token/$1.25 reservation in the checkpoint, and published no terminal
usage row. Without operator inspection, the model could have changed product
code to satisfy a scope error or spent all three rounds against an impossible
oracle.

## Correction

The drive now checks structured failed-submit baseline evidence before
returning FAIL to the state machine. For
`pattern:failed-submit-focuses-first-error`, only the assertion observation
that the target was invalid after trusted activation but exact focus did not
remain establishes this ticket property. The structured outcome must also be
the exact `failed-submit-focus` assertion with `status: fail`; matching prose
on a pass, inconclusive, stale, or malformed outcome cannot authorize FIXING. Other red reasons return
INCONCLUSIVE and cannot enter FIXING. Other established keys keep their prior
mapping.

## Status and verification

Implemented; independent review PASS (Terra, 2026-09-10). Four focused controls prove scope
failure refusal, exact-focus reproduction acceptance, non-failing status
refusal, and unchanged behavior for other keys. The CLI drive-round suite passes,
CLI typecheck and
`git diff --check` pass. Review covered the named assertion, required `fail`
status, exact observation, and the non-failing-status control. The fresh live
baseline subsequently recorded the required exact focus failure. The combined
campaign log remains pending.
