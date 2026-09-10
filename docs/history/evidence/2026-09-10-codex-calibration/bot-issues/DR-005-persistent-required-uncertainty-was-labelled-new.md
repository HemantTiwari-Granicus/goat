# DR-005 — persistent required uncertainty was labelled as new

## Reproduction

Run the MOS-1910 two-arm acceptance oracle with the accepted Email focus spec.
Both arms contain the same identifiable `color-contrast` incomplete result on
`#email-input`, inside the required target scope. The comparator correctly
blocks readiness because required-scope uncertainty persists, but the aggregate
message called it a “new or changed incomplete/coverage result.”

Evidence:

- `../MOS-1910/host-oracle-after-e10c23e4/oracle-02-raw.json`
- `../MOS-1910/host-oracle-after-e10c23e4/oracle-03-axe-detail.json`
- `../MOS-1910/host-oracle-after-e10c23e4/oracle-03-email-contrast-summary.json`

The baseline and candidate normalized scans are byte-identical. The final raw
scan records the same axe-core 4.12.1 `bgOverlap` check, geometry, styles,
loaded fonts, active Save button, and no active animations in both arms.

## Expected

The result remains INCONCLUSIVE, while the message distinguishes uncertainty
that persists in the required surface from evidence introduced or changed by
the candidate.

## Actual

`newIncomplete` intentionally combined both categories for its fail-closed
decision, and `runAcceptance` described the whole union as “new or changed.”
That wording falsely attributed a persistent baseline measurement limitation to
the candidate.

## Impact

Reviewers could treat an honest readiness hold as evidence that the Codex patch
introduced a contrast regression, even though repeated same-spec runs showed no
cross-arm contrast difference.

## Status and verification

Implemented. The comparison now exposes `newOrChangedIncomplete` and
`persistentRequiredUncertainty` alongside the existing fail-closed union.
Acceptance messages report the categories separately. A focused two-arm control
requires an unchanged target-scope incomplete result to remain INCONCLUSIVE and
to be described only as persistent required-scope uncertainty. Independent
review confirmed the union remains blocking. G5 tests passed 29/29, Mosaic
acceptance tests passed 80/80, the a11y package typecheck/build passed, and
`git diff --check` was clean.
