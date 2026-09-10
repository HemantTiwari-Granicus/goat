# MOS-1910 contrast-resolution validation plan

Prepared 2026-09-10T02:26:04.459Z; updated 2026-09-10T02:48:43.555Z; **planned; combined attempted**. The combined suite ran once and failed before instruments; no instrument, browser, or model call was run. Execute only after root confirms the post-diagnosis source freeze. The retained 4.12.1 oracle scans and the 02:22 DR-007 replay are pre-engine-provenance-schema legacy evidence; they lack injected-source SHA and must remain immutable.

- Bot: `work/codex-calibration-2026-09-10` at `46a021ee970278477d62091505fe0e6244f0cdb8`, with 442 dirty status lines preserved.
- Target: clean `MOS-1910-codex-calibration-2026-09-10` at `e10c23e44689e1bc4ca47f35518df485ec8df584`; baseline `d088069214f0b70e2fdd34b506132b81d180d401`.
- Combined command (repo root, uncached): `pnpm exec turbo run build typecheck test --concurrency=2 --force`. Save a new raw log; retained post-DR-010 reference is ../2026-09-10-codex-calibration/combined-validation-2026-09-10-post-DR010.raw.log with 72/72 Turbo tasks; 3,295 tests across 170 files (post-DR-010 reference).

## Combined attempt outcome

The source-frozen combined command was attempted and preserved at [combined-run-result.json](./validation-runs/post-freeze-2026-09-10/combined-run-result.json). It failed before instruments: **48 successful / 59 total, 0 cached**, with one `@wcag-bot/eval-mosaic#test` failure. The test expected `/axe threw/`; current output was `scan-invalid: scan-completion at the fix arm regression scan has no axe engine identity`. Exit code was 1. Generated outputs were backed up under `validation-runs/post-freeze-2026-09-10/before-generated/`; no instrument was started. Hold the four instruments for the narrow expectation review.

## Exact instrument commands

Run serially after the combined suite, preserving each raw log, exit file, candidate JSON, and generated-output audit.

- **phase2** — cwd `.`: `node eval/phase2/run.mjs`; expected 7 SOLVED / 2 REFUSED / 1 FIX-REFUSED across 10 rows. Raw: ../2026-09-10-codex-calibration/instruments-2026-09-10/phase2.raw.log.
- **phase5** — cwd `.`: `node eval/phase5/run.mjs`; expected prior observed 6 PR-READY / 4 escalated / 0 false PASS; published harness expectation remains 7 / 3 / 0 and DMSMVR-4569 hold stays REGRESSION-NOT-MEASURED. Raw: ../2026-09-10-codex-calibration/instruments-2026-09-10/phase5.raw.log.
- **phase4** — cwd `.`: `node eval/phase4/verify-transforms.mjs`; expected 38/38 decidable ACT failures handled correctly: 34 fixed, 4 refused; 0 wrongly refused/fixed/not fixed; 10 oracle-inconclusive excluded. Raw: ../2026-09-10-codex-calibration/instruments-2026-09-10/phase4.raw.log.
- **act-calibrate-full** — cwd `packages/a11y-verify`: `cd packages/a11y-verify && node scripts/calibrate-full.mjs`; expected Gate 0 compiled 319/1134; 106 failed, 123 passed, 90 inapplicable, 0 unscoreable; false-PASS 0/106 and false-FAIL 9/123. Raw: ../2026-09-10-codex-calibration/instruments-2026-09-10/act-calibrate-full.raw.log.

Phase2 and ACT have no `process.exit`; printed counts are authoritative. Phase5 specIds are path-dependent. Never relax a moved number.

## Hermetic safeguards and generated outputs

Future host observations must explicitly use axe-core 4.13.0 and record the exact injected source SHA-256 for each arm; do not retrofit or merge those observations with the old 4.12/no-SHA packet.

DR-010’s test path explicitly chooses offline mode, refuses default/malformed forms, and poisons ambient live/provider settings. Keep `RUN_CURSOR_INTEGRATION=1` absent, do not call the direct Phase5 integration route, and retain pre/post process audits. Before instruments, copy each tracked output into a unique run backup under `validation-runs/<timestamp>/before-generated/`, hash it, and restore byte-for-byte afterward. Current hashes and retained prior-correct restore sources are recorded in `validation-plan.json`; the existing audit is [restored-generated-hashes.tsv](../2026-09-10-codex-calibration/instruments-2026-09-10/restored-generated-hashes.tsv).

The current exact hashes are: Phase2 `a764f1a812cd4edd71a14b2f48bdd6155d9c7b7025420fc9b54d74020998a630`, Phase5 `4ddec4d63d5986c4f5336ff33c1a27dbdf8cc84b1f468bd71a1b3b767d188133`, Phase4 `9364336cc0f84098bfc6732e3b4bad27f64ea583c1b06c43c05d0adeed0fbb32`, and ACT derived `55902f0174e3df9f3c64dc0fd51db32b6d8ec0345e5a91a108e87b33ff501566`.

## Accounting to preserve

The retained classifier calls 02/03/04 measured 14,999/15,294/15,832 input, 10,624 cached each, and 79/171/39 output tokens; completed totals are 145,843 non-cached input, 1,523,968 cached input, and 9,053 output, with USD unmeasured. Two of three fixer calls started: the first was cancelled with unknown usage; Drive02 reported 1,591,814 inclusive input (1,492,096 cached; 99,718 adapter non-cached), 8,764 output and 2,179 reasoning output; the third was unused. The original host oracle used 3/3 slots; the renewed contrast phase has a separate budget and currently used 0. No counters may be reset.

See [validation-plan.json](./validation-plan.json) for all paths, hashes, safeguards, expected counts, hazards, and provenance references.
