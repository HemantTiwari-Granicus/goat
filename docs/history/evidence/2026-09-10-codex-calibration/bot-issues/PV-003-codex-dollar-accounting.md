# PV-003 — Codex CLI does not publish dollar cost in its JSONL stream

## Reproduction

Run `codex exec --json` and inspect the documented terminal `turn.completed` event. It publishes
input, cached-input and output token counters, but the installed CLI contract has no USD field or
dollar-budget flag. The official non-interactive documentation shows the same JSONL usage shape:
<https://learn.chatgpt.com/docs/non-interactive-mode>.

## Expected

Record the token counters Codex actually publishes. Keep dollars typed as unavailable, including
an unmeasured-segment reason. Bound an unattended run with the driver's fixed iteration cap,
token reservations, oracle-run cap, subprocess timeout and cancellation.

## Actual

There was no Codex adapter. Any newly added adapter that inferred price from a model name would
turn a rate-card estimate into a measured runtime value; recording zero would be worse.

## Impact

This campaign cannot make a measured or guaranteed per-ticket dollar claim from Codex CLI output.
The driver can stop future calls based on reservations, but that is an operating stop rather than
a bound on the call already made.

## Status

Admitted limitation, handled fail-closed. Tokens are measured from JSONL after subtracting cached
input from the inclusive input count so the stored tuple remains additive. Dollars remain
`unavailable` with reason `codex CLI JSONL does not publish USD cost`; the run accounting is
therefore `INCOMPLETE`. Sessions are ephemeral and never resumed.

## Verification

The Codex JSONL unit test asserts exact raw token fields and an unavailable dollar value with one
unmeasured segment. CLI help now says `--max-budget-usd` is a driver reservation stop and not a
measured or guaranteed Codex spend bound.

