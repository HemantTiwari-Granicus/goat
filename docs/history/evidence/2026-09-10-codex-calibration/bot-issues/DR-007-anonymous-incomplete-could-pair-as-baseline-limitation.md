# DR-007 — anonymous incomplete could pair as a baseline limitation

## Reproduction

Give both regression arms an outside-scope incomplete result whose identity key
matches but whose `nodeIdentifiable` value is false. The old comparison paired
the entries by key and treated them as an unchanged baseline limitation.

## Expected

An anonymous identity cannot prove the two results belong to the same node.
The comparison must retain identity ambiguity as blocking uncertainty, even
when the coarse attribution says the entry lies outside the target.

## Actual

`pairPersisting` matched the anonymous incomplete entries and moved them to the
non-blocking baseline limitation channel. The scan's `allIdentifiable: false`
fact did not affect this path.

## Impact

A candidate could replace one anonymous incomplete result with a different
same-key anonymous result without changing the count, and the comparison could
still report the page clean enough to pass.

## Status and verification

Implemented. Paired incomplete results with a non-identifiable identity now
enter a separate `ambiguousPersistentUncertainty` channel and remain in the
fail-closed `newIncomplete` union. A focused control requires the result to stay
blocking and prevents it from entering baseline limitations. Independent review
approved the correction while preserving identifiable unchanged outside
incompletes as visible baseline limitations. G5 tests passed 29/29, Mosaic
acceptance tests passed 80/80, and the a11y package typecheck/build passed.
