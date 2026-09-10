# DR-008 — driver state-table test missed the started-call cap edge

## Reproduction

The source transition table currently contains 35 edges. The combined
validation command

    pnpm exec turbo run build typecheck test --concurrency=2 --force

failed only in `packages/driver/test/states.test.ts`, where the structural
test still asserts `TRANSITIONS.length === 34` (159/160 driver tests passed).

## Evidence

- `../combined-validation-2026-09-10.raw.log`
- `../combined-validation-2026-09-10.exit-code.txt`
- `../../../../../packages/driver/src/states.ts`
- `../../../../../packages/driver/test/states.test.ts`

The additional edge is the explicit DR-003 safety transition:

    FIXING --fix-call-cap-hit--> ESCALATED

`packages/driver/src/driver.ts` reaches it when the persisted
`fixCallsStarted` count has reached `maxFixCalls`. The focused driver tests
already exercise cap exhaustion; the table test does not assert this edge by
name and retains the pre-DR-003 count/comment.

## Classification

This is a missed test integration/documentation expectation, not a reason to
remove or weaken the cap edge. The correction should update the structural
count to 35 and add an explicit `transition('FIXING', 'fix-call-cap-hit')`
assertion plus the expected source/meaning check. Terra review is required
before the combined suite is rerun.

## Status

Observed in the source-frozen combined run on 2026-09-10. Terra independently
reviewed the correction and the final full suite passed: 72/72 Turbo tasks,
including 161/161 driver tests. The original failed raw run and the corrected
rerun are both preserved.
