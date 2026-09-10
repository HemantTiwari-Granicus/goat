# DR-006 — empty regression identity could pair as a baseline limitation

## Reproduction

Pass baseline and candidate regression scans whose incomplete entries have an
empty or whitespace-only `ruleId`, `identity.key`, or `identity.descriptor`.
`validFinding` previously checked only that these values were strings. The two
malformed entries could therefore pair on an empty key and be reported as an
unchanged outside baseline limitation.

## Expected

An empty rule or identity is not comparable evidence. The scan must be rejected
as `scan-invalid`, remain INCONCLUSIVE, and never enter the harmless baseline
limitation channel.

## Actual

Empty strings passed validation. `pairPersisting` could match them under an
empty identity and remove them from blocking uncertainty.

## Impact

Malformed or partially lost axe evidence could make a regression comparison
look measured and clean when the result could not actually be identified.

## Status and verification

Implemented. Regression scan validation now requires non-empty trimmed
`ruleId`, identity key, and descriptor strings. Parameterized controls cover all
three fields and require fail-closed `scan-invalid` evidence with no baseline
limitation. Independent review approved the correction. G5 tests passed 29/29,
Mosaic acceptance tests passed 80/80, and the a11y package typecheck/build
passed.
