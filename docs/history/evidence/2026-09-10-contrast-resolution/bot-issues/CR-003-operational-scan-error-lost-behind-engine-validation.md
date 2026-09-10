# CR-003 — Operational scan error was hidden by completed-scan engine validation

## Reproduction

After the pinned-engine schema was built, run the Mosaic acceptance test whose fix-arm gate throws. Production `runGateReal` catches that error and emits the deliberate operational-failure envelope `{ scanError: 'axe threw' }`. `compareRegressionScans` validated the new mandatory `engine` field before inspecting `scanError`, so it replaced the actual cause with `the fix arm regression scan has no axe engine identity`.

The focused Mosaic run immediately before the full suite imported stale pre-build `@wcag-bot/a11y-verify` output, so its 80/80 result did not exercise the newly built validation order. The combined build refreshed the package output and exposed the production fallback regression. Both logs are retained; the earlier focused pass is not presented as post-build proof.

## Expected

A nonempty operational `scanError` must remain unmeasured and blocking while retaining its original cause. A scan that claims successful completion with `scanError: null` must still provide the complete engine and evidence schema. Missing, empty, or non-string status must refuse.

## Actual

The validator treated an error-only envelope as a malformed completed scan and lost the underlying failure message. This weakened diagnostics without allowing a PASS: the comparison remained unmeasured, but no longer said why the scan failed.

## Impact

An unattended run could stop correctly while reporting a misleading metadata error instead of the actionable browser/axe failure. That makes recovery and bounded retry decisions unreliable.

## Status

Fixed locally. The validator first recognizes only a nonempty string `scanError` as an operational-failure envelope and returns its cause. Every such comparison remains `measured: false` with `scan-invalid` uncertainty. A `null` completion status proceeds to mandatory axe engine and full scan-schema validation; malformed or missing statuses refuse.

## Verification

Local focused verification passed:

- the six-file a11y verifier packet passed 106/106, including the exact production error-only envelope, successful completion without engine identity, malformed status values, pinned-engine controls, and G1/G5 browser cases;
- `pnpm --filter @wcag-bot/a11y-verify exec tsc --noEmit` and package build passed;
- the freshly rebuilt Mosaic acceptance suite passed 80/80, including the public error-only envelope and preserved `scan failed: axe threw` cause;
- host replay script syntax and `git diff --check` passed.

Independent review passed. The reviewer reran G5 39/39, a11y typecheck, and the freshly rebuilt Mosaic acceptance suite 80/80, confirming that the operational cause remains exact while completed-scan engine validation stays strict. See [`../reader-engine-provenance-review.md`](../reader-engine-provenance-review.md).

The final post-correction repository run passed 72/72 tasks (3,317 tests across 171 files). The later CR-004 project-test hold occurred before a fresh two-arm scan and did not exercise or weaken this error-envelope path.
