# M0 affected gates and reader-claim guard replay

This replay covers the current calibration changes and selected preserved M0
behavior paths. It is not a live Mosaic ticket verdict and does not update the
earlier M0 evidence.

## Browser gates

```sh
pnpm --filter @wcag-bot/a11y-verify exec vitest run \
  test/behavior.test.ts test/expanded-state.test.ts \
  test/contrast-simulator.test.ts test/regression-g5.test.ts \
  test/failed-submit-focus.test.ts test/setup-fill.test.ts \
  test/adversarial-round9.test.ts test/standard-gates.test.ts
```

Observed 2026-09-10: 8 files, 132 tests passed. This includes the compiled
MOS-1910 focus controls, the bounded fill setup controls, disclosure
correlation, behavior reset/order controls, contrast simulator cases, and G5
regression identity checks.

Exact output: [m0-and-failed-submit-regression.log](./m0-and-failed-submit-regression.log).

## Source-claim guards

```sh
pnpm --filter @wcag-bot/at-vocab exec vitest run \
  test/fail-closed.test.ts test/nvda-source.test.ts \
  test/jaws-artifacts.test.ts test/export-graph.test.ts
```

Observed 2026-09-10: 4 files, 250 tests passed. The guard continues to
demote unknown or unsourced reader claims and prevents advisory JAWS binary
behavior from entering the decision path. The NVDA snapshot is also covered by
the exact pinned-checkout byte comparison recorded in
[the source inventory](./at-vocab-source-inventory.md).

Exact output: [reader-source-claim-guards.log](./reader-source-claim-guards.log).
