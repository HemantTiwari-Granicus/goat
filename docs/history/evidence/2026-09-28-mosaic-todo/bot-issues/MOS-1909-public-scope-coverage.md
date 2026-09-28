# GOAT issue: MOS-1909 table-column scope was not expressible

## Finding

The public key `act:e086e5` can check accessible names on table cells. It cannot
assert the separate MOS-1909 obligation that every rendered column header,
including the bulk-selection header, has `scope="col"`. In the 2026-09-09
MOS-1907 live record, `wcag drive` returned `awaiting-pr-authorization` /
`REVIEWING` after the name oracle passed while checking only removal of 125
`<td>` labels. The same record measured zero `th[scope=col]` headers and noted
that its Gate 0 key could not express scope. A name-only green result therefore
did not cover the scope obligation.

## Correction

Added `pattern:table-column-header-scope` to Gate 0 and the inference catalogue.
The public compile contract accepts `headers` (the stable selector for every
required rendered column-header branch) and `count` (the positive count
measured on the pristine substrate). It emits one DOM assertion requiring
exact `scope="col"` on each match and the exact count. A minimum count of one
prevents a missing or over-restrictive selector from passing vacuously. This
checks markup presence only; it does not establish cell association, row-header
scope, accessible names, or screen-reader speech.

## Controls and verification

- Gate 0 pattern test compiles the exact selector/value/count and rejects
  missing and zero counts.
- Public CLI compatibility test compiles the key to the exact DOM assertion
  and rejects missing/zero counts at the public command boundary.
- DOM gate test passes with three correctly scoped headers, fails when one
  header has `scope="row"`, and fails for an incorrect expected count.
- Focused build passed with `pnpm --filter @wcag-bot/cli... build`.
- Focused suites passed: Gate 0 (185 tests), inference (140 tests), DOM gate
  (13 tests), and public CLI catalogue compatibility (5 tests).

## Live ticket evidence and review

The MOS-1909 first drive was inconclusive after the naming check changed from
FAIL to PASS while contrast identities remained ambiguous. The final
candidate and pristine base were checked through the public browser verifier
with separately compiled scope specs. The stable `table thead th` selector
matched eight normal-state headers and three selected/bulk-state headers on
the candidate, all with exact `scope="col"`; both baseline scope assertions
failed. The list and grid checkbox-name assertions also changed baseline
FAIL → candidate PASS. The full [ticket result](../MOS-1909/RESULT.md) records
the candidate target tests, independent review, driver report-contract abort,
and remaining native-reader/acceptance limits. The later combined Goat
closure passed Gate 0 189/189, inference 140/140, MCP 84/84, CLI 132/132,
and a11y-verify 713/713 after the separate MOS-1906 and comparator edits.

Independent source review: **APPROVED, conditional on retaining the reviewed
patch unchanged.** The reviewer found no source/behavior defect and confirmed
the public compile and fail-closed controls, exact value/count gate controls,
and catalogue caveat. The claim remains limited to a caller-supplied measured
nonempty set; it does not prove association, all runtime states/callers,
checkbox names, or native reader speech.

Ticket-level target/source review is complete for draft PR #1016. The
reviewed candidate has focused target regression tests, public baseline and
candidate checks, and host suite evidence. Overall ticket readiness remains
partial because native speech and external caller uptake are unobserved and
the second formal driver run stopped at the separate strict write-report
guard; the public checks are not presented as full acceptance.
