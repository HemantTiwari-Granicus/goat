# FG-003 — later-field control inverted email validity

## Reproduction

Run the compiled `second-error` control after deterministically filling Required
with `ok`, Email with `bad`, and returning focus to Save. The fixture marked Email
invalid only when its value was *not* `bad`.

## Expected

The frozen MOS-1910 control treats `Required=ok, Email=bad` as the later-field
error case and focuses Email after Save activation.

## Actual

The inverted fixture condition left both fields valid, so the behavior gate
correctly returned FAIL for no visible invalid field while the control expected
PASS.

## Impact

The intended later-field positive control did not exercise the stated ticket
state and could not validate the new deterministic fill setup or focus contract.

## Status

Fixed locally by marking Email invalid when its value equals `bad`. The setup
also focuses Save after the final fill so the gate does not reject target focus
left by setup as stale evidence.

## Verification

`packages/a11y-verify/test/failed-submit-focus.test.ts` runs this through the
compiled Gate 0 pattern and standard gate composition. The targeted replay result
is recorded after the correction in `failed-submit-focus-gate-results.md`.

