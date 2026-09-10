# DR-001 — drive ignored the project profile's functional test command

## Reproduction

Run `wcag drive` with the `sv-mosaic` profile. The fix brief tells the seat to
run `CI=true pnpm --filter @simpleview/sv-mosaic test`, but the host drive runs
only its diff-hygiene check and the Mosaic browser oracle. `StubGates` is never
called because the driver intentionally stops after evidence.

## Expected

The host executes the trusted `profile.commands.test` command with bounded time,
captures stdout/stderr and exit status, and refuses readiness when it fails,
times out, cannot start, or is cancelled. A model REPORT cannot replace it.

## Actual

The command appeared in model instructions only. A green behavior oracle could
reach the review gate without any host-owned functional suite result.

## Impact

A source change that fixes the browser behavior while breaking the component
suite could be presented as ready for review with no explicit missing-check
warning.

## Status

Fixed locally. Before `runDriver` can reach a fixer, the host runs the profile
test command and writes `baseline-project-tests.log`; a preexisting failure,
timeout, unavailable command, or cancellation prevents the paid fix call. Each
candidate round then runs the same command after the commit, writes
`project-tests.log`, includes its exit in the job report gates, and turns every
nonzero result into an admitted gap that cannot reach readiness.

## Verification

Focused CLI tests cover pass, nonzero, unavailable command, timeout, and
cancellation; they assert the saved command output and baseline failure
classification. `drive-rounds.test.ts` passes 26/26 after the correction. The
actual MOS-1910 drive will retain the real Mosaic test transcript and status in
its round directory.

Independent reviewer Terra reran the complete CLI command/drive subsets
(76/76), the focused provider subset (21/21), CLI typecheck, and diff hygiene.
The reviewer confirmed that no baseline or candidate failure arm can reach a
ready outcome.
