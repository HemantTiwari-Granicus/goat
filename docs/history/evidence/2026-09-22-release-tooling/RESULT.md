# Release tooling validation — 2026-09-22

The final composed command was:

```bash
pnpm release:check -- --mosaic-repo /Users/Shared/sv-kubernetes/containers/sv-mosaic \
  --out-dir .release/final-20260922-20260922-141214
```

Its structured summary at
`.release/final-20260922-20260922-141214/release-summary.json` reports
`ok: false`, `requestedScope: "full"`, and `releaseScope: "partial"`.
Implementation and review are complete, but this is not a qualified release.

Fresh build, source typecheck, strict test typecheck, offline-provider controls,
documentation, repository-shape, both package-boundary checks, and diff checks
passed. The strict checker covered 189 TypeScript test files and explicitly
reported 24 JavaScript eval/test exclusions. Phase2 measured 10/10 cases,
phase4 48/48, phase5 10/10, calibration 319/319, and the contained browser
corpus 12/12, all with zero false passes. Historical Mosaic host replay was 9/9
and browser replay 36/36, complete and matching expectations.

The only failing lane was workspace tests: Turbo completed 48/49 tasks. The
Firefox exact-engine control in `test/adversarial-round12.test.ts` timed out at
180002ms, then its package task remained alive. At the wrapper's 20-minute
deadline it captured only descendant groups `28217`, `31686`, `31798`, `49444`,
and `49477`, sent TERM and then KILL to those groups, and they were all absent
afterward. Pre-existing unrelated groups `3037` and `11197` were preserved. The
raw workspace log records the targets and timeout.

Phase5 is intentionally 6 `PR-READY`, 3 `FIX-REFUSED`, and 1
`REGRESSION-NOT-MEASURED`. The latter is a measured outer negative control for
DMSMVR-4569; its inner G5 result remains the reviewed identity-ambiguous
non-measurement. It is neither a missing instrument nor a release green waiver.

The negative validation record proves that a syntactically valid Phase2 outcome
drift and a same-total case-identity replacement both fail the validator; its
local artifact path is `.release/final-console-20260922-141214/negative-validation.json`.

Earlier attempts remain historical evidence only. The baseline
`.release/baseline-20260922-121257` ended exit 137 after task-owned manual
cleanup before this wrapper hardening existed. The pre-fix
`.release/final-20260922-20260922-134121` automatically timed out at 48/49 and
also found the then-unreviewed test-only CLI/Mosaic boundary import. Neither is
a full-release claim.

The pinned Firefox v1538 launch still fails locally before `newPage` with
plugin-container sandbox and SWGL framebuffer errors; the retained diagnostic
path is `.release/final-20260922-20260922-141214/raw/firefox-sandbox-off-debug.log`.
It is a prior 06:58 diagnostic copied after this run without a reprobe, not a
raw lane artifact produced by the 141214 composition.
No browser expectation was weakened.
Native reader speech/cursor evidence remains outside this validation. The QE
denominator is zero. Two contained CI jobs are configured, but no remote CI
execution is claimed here.
