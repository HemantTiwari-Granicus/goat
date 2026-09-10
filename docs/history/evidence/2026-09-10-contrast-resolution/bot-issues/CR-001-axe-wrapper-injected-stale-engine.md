# CR-001 — G1 and G5 did not inject the package's declared axe engine

## Reproduction

Before this correction, `packages/a11y-verify` declared a direct `axe-core` dependency at 4.13.0, but G1 (`gates/rules.ts`), G5 (`gates/regression.ts`), the standing engine-rule test, and the maintained ACT calibration/audit scripts constructed `new AxeBuilder({ page })`. `@axe-core/playwright` 4.12.1 therefore injected its own nested axe-core 4.12.1. The scans did not record which engine bytes produced their evidence.

The bounded comparison in [`../axe-version-calibration.json`](../axe-version-calibration.json) confirms the engine split. Direct axe 4.13.0 resolves the upstream stacking-context control that 4.12.1 leaves `bgOverlap`, proving the versions can produce different evidence for the same page.

## Expected

Every G1 and G5 scan must use one explicit, pinned axe source. The scan must reject a result whose reported engine disagrees with the injected source, and persisted gate evidence must identify the source version and SHA-256. Before/after regression comparison must refuse missing, malformed, or different engine identities.

## Actual

The wrapper selected its nested 4.12.1 source implicitly even though the package declared 4.13.0. Results and regression scans did not retain engine provenance, so scans from different engine bytes could be treated as comparable.

## Impact

An installation or dependency update could change accessibility outcomes without a visible run-level provenance change. A regression comparison could also pair baseline and candidate evidence produced by different rule engines.

## Status

Fixed locally. One shared `createPinnedAxeBuilder` passes the exact direct axe-core 4.13.0 source to G1, G5, the engine-rule guard, and both maintained ACT calibration scripts. The source is pinned exactly in the package manifest. Runtime results must report `axe-core` 4.13.0, G1 and G5 publish the version and source digest, G5 refuses legacy, malformed, or cross-engine comparisons, and generated calibration rows/results retain the selected engine identity.

This repair does not convert axe incomplete results into passes. The Mosaic Email field still produces `bgOverlap` under both 4.12.1 and 4.13.0, so that required-scope uncertainty remains blocking. The same-raster reorder experiment in [`../same-raster-reorder-probe.json`](../same-raster-reorder-probe.json) also remained incomplete and is retained as diagnostic evidence only.

## Verification

Local focused verification:

- `pnpm --filter @wcag-bot/a11y-verify exec vitest run test/axe-engine.test.ts test/engine-rules.test.ts test/regression-g5.test.ts test/standard-gates.test.ts test/verifier-version.test.ts test/gates.integration.test.ts` — 100/100 passed. This includes actual browser engine reporting and nested transform/opacity high- and low-contrast controls through both G1 and G5.
- `pnpm --filter @wcag-bot/a11y-verify exec tsc --noEmit` — passed.
- `node --check packages/a11y-verify/scripts/calibrate-act.mjs` and `node --check packages/a11y-verify/scripts/audit-engine-rules.mjs` — passed.
- `pnpm --filter @wcag-bot/eval-mosaic exec vitest run test/acceptance.test.mjs` — 80/80 passed.

Independent review passed. The reviewer reran the frozen six-file focused packet (100/100) and a11y typecheck, confirmed the shared builder is the only maintained default construction path, and found the G1/G5 result identity and comparison controls sound. See [`../reader-engine-provenance-review.md`](../reader-engine-provenance-review.md).

After CR-003, the final combined repository run passed 72/72 tasks (3,317 tests across 171 files) and all four calibrated instrument outcomes were preserved. A fresh two-arm Mosaic host replay was withheld by the separately recorded CR-004 project-test timeout; no aggregate PASS is claimed.
