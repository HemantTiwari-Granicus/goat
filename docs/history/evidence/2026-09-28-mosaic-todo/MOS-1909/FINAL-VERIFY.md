# MOS-1909 final candidate verification

Candidate: `833cf1022` on top of `e118d85fb`; canonical base: `d4fc3a766`.

The second Goat driver aborted after committing the test amendment because its
round-local changed-file validator rejected the fixer's cumulative seven-file
report against the two files changed in that round. This was a Goat contract
failure after host tests, before the driver could run its post-edit browser
oracle. It is tracked separately as a bot issue and is not counted as an
acceptance pass.

Independent public `wcag verify --spec` runs against the final candidate's
Storybook at port 10021 passed all four narrow browser assertions:

| Spec | Identity | Result |
| --- | --- | --- |
| List selection names | `e01ab2b526c700d1b1d917631af665fb` | PASS |
| Grid selection names | `12df498b3f85dcddbdd2c187e15d24d3` | PASS |
| Initial list header scope, count 8 | `0023f90ed28779a9e67a2a6f7ce3f99a` | PASS |
| Bulk-state header scope, count 3 | `b49fc9419f0d5f098fda9c566a7ac228` | PASS |

These are narrow observations only; each public verify reports task acceptance
PARTIAL and explicitly says regression was not measured on that run. The
driver's pristine baseline previously failed all four scenarios; the first
candidate's primary name oracle changed FAIL to PASS, and independent browser
inspection confirmed initial and bulk-state scope, grid names, and selection
callback. Native screen-reader speech and Apex uptake remain unobserved.

The final candidate host check `CI=true pnpm --filter @simpleview/sv-mosaic
test` passed 121 files and 744 tests (18 skipped), including package source
typecheck and lint. `git -c core.whitespace=cr-at-eol diff --check
d4fc3a766..833cf1022` and Goat diff hygiene passed. Separate `types:tests`
exited 2 on both the d4fc3a766 baseline and candidate, with the *same 83*
TypeScript diagnostics; set comparison found zero added or removed diagnostics.
Terra independently approved the exact final commit and focused tests.
