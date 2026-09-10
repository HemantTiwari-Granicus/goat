# Axe engine and verifier provenance result

The verifier now injects one exact axe-core 4.13.0 source into both G1 and G5, records its version and SHA-256, refuses a live result that reports another engine, refuses before/after scans with missing or different engine identity, and includes the external engine identity in `VERIFIER_VERSION`.

This is an engine-selection and provenance repair. It does not resolve or suppress the Mosaic Email field's `bgOverlap` result. The bounded controls show:

- axe 4.12.1 returns `bgOverlap` for the upstream nested stacking-context high- and low-contrast cases;
- axe 4.13.0 passes the high-contrast control and reports a violation for the low-contrast control;
- both engines return `bgOverlap` for Mosaic Email and for isolated outlined-input high- and low-contrast controls;
- the Mosaic stack starts with a painted MUI fieldset even though Chromium `elementsFromPoint` starts with the input;
- exact full-raster sibling-reorder probes leave the relevant axe result incomplete, so that experiment is diagnostic only and cannot promote a result to PASS.

Evidence:

- [`axe-version-calibration.json`](axe-version-calibration.json)
- [`reader-axe-4.12.1-bg-overlap-probe-result.json`](reader-axe-4.12.1-bg-overlap-probe-result.json)
- [`reader-mosaic-axe-stack-probe-result.json`](reader-mosaic-axe-stack-probe-result.json)
- [`mosaic-email-decorative-paint.json`](mosaic-email-decorative-paint.json)
- [`same-raster-reorder-probe.json`](same-raster-reorder-probe.json)
- [`baseline-color-contrast-incomplete-nodes.json`](baseline-color-contrast-incomplete-nodes.json)

Focused validation passed: the final a11y verifier packet 106/106, a11y verifier typecheck/build, maintained calibration-script syntax checks, and freshly rebuilt Mosaic acceptance 80/80. The browser controls report the injected engine as axe-core 4.13.0; the built identity is source SHA-256 `21f1c9ce363ff394c7064446c787b99d21a7bb5332422cb6a5fda6bbfaff5be5`, and the final rebuilt verifier is `oracle-46092af7fabe`. Independent source review passed and is recorded in [`reader-engine-provenance-review.md`](reader-engine-provenance-review.md). The post-CR003 combined repository run passed 72/72 tasks and all four instruments retained their calibrated outcomes.

The final symmetric full two-arm host call completed with the exact identities above. Fresh detached, frozen-install project preflights passed at baseline 725/18 and candidate 729/18 before slot 2 of 3 was reserved. Production then used explicit d088/e10 refs, measured no regression, reproduced baseline exact-focus FAIL and candidate exact-focus PASS, and returned code 5 because one required Email contrast uncertainty and two anonymous div uncertainties remain. The raw result had no invocation or integrity failure. [`RESULT.md`](RESULT.md), [`attempt-02-raw.json`](host-acceptance-run/attempt-02-raw.json), and CR-004 retain the full history, including the earlier port refusal and reused-worktree test timeouts. No model call or incomplete-result relaxation occurred in this phase.
