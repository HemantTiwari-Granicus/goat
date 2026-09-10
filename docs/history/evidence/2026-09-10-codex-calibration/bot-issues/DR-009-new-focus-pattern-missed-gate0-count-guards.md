# DR-009 — new focus pattern missed Gate 0 count guards

## Reproduction

After the catalogue gained `pattern:failed-submit-focuses-first-error`, the
full validation run failed in the dead assistive-tech lane because its
measured compile-key count remained 31 while `listKeys()` returned 32. After
that count was corrected, the focused Gate 0 test exposed the second stale
measurement: behavior assertions increased from 11 to 12.

Evidence:

- `../combined-validation-2026-09-10-post-DR008.raw.log`
- `../gate0-count-correction.raw.log`
- `../../../../../packages/gate0/test/dead-assistive-tech-lane.test.ts`

## Correction

The test-only measurements now pin 32 compile keys and 12 behavior
assertions. The existing loop synthesizes every declared pattern parameter,
including the new focus pattern, and compiles it before counting assertion
kinds. The zero `aria-at`, zero `announcement`, and zero refusal assertions
remain unchanged, so the dead-lane guard retains its semantic purpose.

The inference prompt truncation guard was independently updated from 34 to 35
keys and passes; its count is rendered from `CATALOGUE.length`. The MCP
namespace agreement guards likewise needed the source-backed update from 31
compilable / 34 total to 32 compilable / 35 total.

## Status

Observed in the source-frozen combined run on 2026-09-10. Focused Gate 0,
inference, and MCP tests pass after the intentional measurements were
updated. Terra independently reviewed the packet; the final full suite passed
72/72 Turbo tasks, including the Gate 0, inference, and MCP test packages.
