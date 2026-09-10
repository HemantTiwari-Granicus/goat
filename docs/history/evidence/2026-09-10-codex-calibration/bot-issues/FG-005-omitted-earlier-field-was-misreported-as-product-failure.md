# FG-005 — omitted earlier field was misreported as a product failure

## Reproduction

Run `failed-submit-focuses-first-error` with `orderedFields` omitting a visible
invalid element before the nominated target. The executable `omitted-earlier`
fixture previously returned FAIL.

## Expected

The result must remain non-PASS, but incomplete caller-supplied ordering cannot
prove the page violated the focus requirement. The gate should report
INCONCLUSIVE and identify the insufficient selector coverage.

## Actual

The gate reported a product FAIL even though the missing earlier element showed
that the verifier lacked enough ordering evidence to decide which invalid field
was first.

## Impact

A selector measurement gap could be counted as a product defect and, before
DR-002, could authorize a paid repair against an unsupported baseline reason.

## Correction

The omitted-earlier branch now returns an undecided assertion with an explicit
insufficient-ordering reason. It still cannot pass. Exact observed failure to
retain focus on the known first invalid target remains FAIL.

## Status and verification

Implemented; independent review PASS (Terra, 2026-09-10). The focused compiled-standard suite
passes 15/15, including omitted-earlier INCONCLUSIVE, later-wrapper PASS, and
exact wrong-focus FAIL. `@wcag-bot/a11y-verify` typecheck passes. Review
confirmed the selector insufficiency remains non-PASS and does not relabel an
observed focus defect. Full combined campaign logging remains pending.
