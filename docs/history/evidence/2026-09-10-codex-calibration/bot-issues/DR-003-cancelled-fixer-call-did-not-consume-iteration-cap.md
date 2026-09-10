# DR-003 — cancelled fixer call did not consume the iteration cap

## Reproduction

The first live MOS-1910 fixer invocation was cancelled after the baseline was
found invalid. Its checkpoint remained in FIXING with `iteration: 0`, even
though Codex had started and inspected the target. The driver bounded completed
iterations, so resuming or starting an operator-planned allowance from that
counter could grant three more calls.

Evidence:

- `../MOS-1910/drive-run/round-01/envelope.json`
- `../MOS-1910/drive-ledger/driver-checkpoints/MOS-1910.checkpoint.json`
- `../MOS-1910/drive-stderr.log`

## Expected

Every fixer invocation must consume the campaign allowance when it starts,
including cancellation and failure. The counter and configured ceiling must be
persisted before invoking the provider, survive resume, and fail closed if the
checkpoint cannot be written.

## Actual

Only a completed fix incremented `iteration`. A cancelled started call left the
completed-iteration counter at zero and had no separate persisted call count.

## Impact

The public three-round safety bound could be exceeded through cancellation or
crash. The observed campaign already spent one started call, so a restarted
default run could otherwise start three additional fixer calls.

## Correction

Checkpoint schema v4 stores `fixCallsStarted` and its immutable
`maxFixCalls`. The driver reserves budget, increments and saves the started-call
counter, and only then invokes the fixer. A save failure invokes no fixer.
`--max-fix-calls` / `WCAG_DRIVE_MAX_FIX_CALLS` accepts integers 1 through 3;
the default is 3. Resume requires the configured ceiling to match the
checkpoint. Older checkpoints are refused because they cannot reveal cancelled
started calls.

The corrected MOS-1910 run will use a fresh ledger with `--max-fix-calls 2`.
Together with the preserved first started call, the campaign ceiling remains
three.

## Status and verification

Implemented; independent review PASS (Terra, 2026-09-10). Focused controls cover cancellation,
pre-invocation persistence, save failure, cap exhaustion, same-cap resume,
resume widening refusal, schema v3 refusal, malformed counters, and public
1/2/3 validation. Review confirmed reservation, persisted counter, and save
occur before invocation; v3 checkpoints fail closed and a resumed cap cannot
be widened or reset. Full combined campaign logging remains pending.
