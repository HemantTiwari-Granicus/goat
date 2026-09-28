# Goat report contract: rework file list ambiguity

Observed on MOS-1909 draft PR #1016. Round 1 committed five component files.
Round 2 edited only two test files, but the Sol fixer reported all seven files
in its final `REPORT files:` line. Goat's driver correctly compared that claim
with the round-local observed diff and refused the fix stage after target tests,
before the post-edit browser oracle. This is a prompt ambiguity and model report
error, not a reason to weaken the strict write guard.

Repair: `packages/fix-agent/src/fix-brief.ts` now tells every fixer to report
only repository-relative files edited **in this round**, excluding previously
committed rounds. The strict equality guard is unchanged. Controls in
`packages/driver/test/driver.test.ts` exercise a two-round run where round 2
correctly reports B, wrongly reports cumulative A+B, reports unexpected X, or
omits unexpected actual X. Only the round-local B case proceeds. A fix-brief
round-history test checks the prompt wording. Focused tests passed: fix-agent
35/35, driver 89/89; both package typechecks passed, and fix-agent dist rebuilt.
Terra independently reviewed and approved this narrow repair. The driver still
needs a later live two-round confirmation; MOS-1909's final candidate was
verified independently after the guarded driver aborted and its draft PR
discloses the resulting formal acceptance limit.
