# MOS-1910 contrast-resolution result

## Outcome

The verifier's axe engine selection and provenance are repaired and independently reviewed. G1, G5, the standing engine-rule guard, and the maintained ACT calibration scripts now inject the same exact axe-core 4.13.0 source. G1/G5 evidence records engine version and source SHA-256, regression comparison refuses missing or different completed-scan engine identities, and the verifier fingerprint includes the external axe source digest.

The reviewed runtime identity is:

- verifier: `oracle-46092af7fabe`
- axe-core: `4.13.0`
- injected source SHA-256: `21f1c9ce363ff394c7064446c787b99d21a7bb5332422cb6a5fda6bbfaff5be5`

This correction does not resolve Mosaic Email's contrast measurement. Direct 4.13.0 fixes the upstream nested transform/opacity controls: high contrast passes and low contrast fails through both production G1 and G5. The real Mosaic Email input and isolated outlined-input controls remain `bgOverlap` under both axe 4.12.1 and 4.13.0. The paint stack contains a real painted MUI fieldset, and the exact-raster reorder experiment also remained incomplete. No fieldset exemption, pointer-events shortcut, raster-based PASS promotion, custom contrast guess, or target exception was added.

The final fresh two-arm host replay is **INCONCLUSIVE**. It measured no regression, the baseline failed the exact Email-focus assertion, and the candidate passed it. One identifiable required-scope Email incomplete and two anonymous div incompletes remain blocking uncertainty. Five other identifiable unchanged results remain explicit baseline limitations. Real VoiceOver evidence also remains pending under the prior OS-permission deferral.

## Source and review validation

Focused source validation passed:

- a11y verifier engine/regression/G1/G5/version packet: 106/106;
- freshly rebuilt Mosaic acceptance: 80/80;
- a11y typecheck and build;
- maintained calibration-script syntax checks;
- `git diff --check`.

Independent review passed for CR-001/002 and CR-003. The reviewer independently reran the pinned-engine packet at 100/100, G5 at 39/39, a11y typecheck, and freshly rebuilt Mosaic acceptance at 80/80. The review is retained in [`reader-engine-provenance-review.md`](reader-engine-provenance-review.md).

The final post-CR003 repository validation passed 72/72 tasks without cache: 3,317 tests across 171 files. The four instrument outcomes were preserved: Phase 2 `7 SOLVED / 2 REFUSED / 1 FIX-REFUSED`; Phase 5 `6 PR-READY / 3 FIX-REFUSED / 1 REGRESSION-NOT-MEASURED`; Phase 4 `38/38 handled`; ACT calibration `0/106` false-PASS and `9/123` false-FAIL. See [`validation-report-post-cr003.md`](validation-runs/post-cr003-2026-09-10/validation-report-post-cr003.md) and the adjacent source/verifier manifest.

## Fresh host replay history

The exact prepared command is retained in [`host-acceptance-run/command.txt`](host-acceptance-run/command.txt). It invokes no provider or model. It requires immutable e10/d088/spec/facts/accepted-input hashes, the reviewed verifier and axe identities, a free spec-derived port, clean target state, and real baseline and candidate project suites before reserving an oracle slot.

The bounded replay history is:

1. Host attempt 01 passed both project suites, reserved counter slot 1 of 3, and then production argument validation refused before either arm because the prepared port 10025 disagreed with the immutable spec's port 10021. The raw refusal is [`attempt-01-raw.json`](host-acceptance-run/attempt-01-raw.json). The outer zsh wrapper then exited 1 because it assigned the reserved shell parameter `status`; this is preserved in the attempt-specific shell artifacts. [`attempt-01-operator-refusal.md`](host-acceptance-run/attempt-01-operator-refusal.md) classifies both as evidence-harness/operator errors. They are not product-oracle outcomes.
2. The reviewed attempt-02 harness derived port 10021 from the spec and validated the complete public input before side effects. Preflight 02a passed the d088 suite at 725 tests with 18 skipped. The reused e10 campaign worktree completed 728 passing tests with 18 skipped, but its nested type test crossed its explicit 30-second deadline at 32.34 seconds; the harness stopped before counter reservation.
3. One identical preflight retry was authorized. Preflight 02b again passed d088 at 725/18 and again stopped on the reused candidate worktree's type test at 32.50 seconds after 728/18. No timeout, worker count, test configuration, product source, or verifier policy was changed.
4. One distinct checkout-state diagnostic ran in a fresh detached e10 worktree with a frozen install. The unchanged suite passed at 729/18 and the type test completed in 11.12 seconds. This supports a checkout/install-state confound without explaining its cause or erasing the two reused-worktree failures.
5. The independently reviewed symmetric attempt-02 protocol then ran both project preflights in fresh detached, frozen-install worktrees. Baseline d088 passed at 725/18 with the type test at 11.675 seconds; candidate e10 passed at 729/18 with the type test at 13.002 seconds. Only then did the harness reserve slot 2 and invoke the production acceptance API with explicit `--baseline-ref d088... --fix-ref e10...`, so both browser arms also used fresh detached, frozen-install worktrees.

The two test refusals and raw outputs are retained under [`host-acceptance-run`](host-acceptance-run/), with run notes [`preflight-02a-project-test-refusal.md`](host-acceptance-run/preflight-02a-project-test-refusal.md) and [`preflight-02b-project-test-refusal.md`](host-acceptance-run/preflight-02b-project-test-refusal.md). CR-004 records the unresolved reused-worktree operational hold. The clean diagnostic is retained in [`clean-candidate-diagnostic/RESULT.md`](clean-candidate-diagnostic/RESULT.md).

The final production result is retained in [`attempt-02-raw.json`](host-acceptance-run/attempt-02-raw.json) with SHA-256 `b616ea583f7a165104f1310d2c5a0532b18d3c37716f4b9a84e7e3235be7b2db`. It completed with code 5, `invocationError: null`, and no integrity failures. Both arms reported verifier `oracle-46092af7fabe` and the pinned axe identity above. The d088 arm failed the exact focus assertion because focus did not remain on `#email-input`; the e10 arm passed because trusted Save activation kept exact focus on the first visible invalid Email control. The regression comparison was measured and found no regression. It nevertheless retained one required Email `color-contrast` incomplete and two anonymous div `color-contrast` uncertainties, so the aggregate correctly remained INCONCLUSIVE. Five other unchanged results stayed visible as baseline limitations.

The phase counter is 2 of 3: slot 1 is the preserved pre-arm port refusal and slot 2 is this completed full replay. Preflights 02a/02b did not reserve slots. No third attempt ran. The prior ticket result remains [`../2026-09-10-codex-calibration/MOS-1910/RESULT.md`](../2026-09-10-codex-calibration/MOS-1910/RESULT.md).

## Preserved evidence and remaining hold

- [`axe-version-calibration.json`](axe-version-calibration.json) and the independent reader probes retain the 4.12.1/4.13.0 controls and Mosaic refutation.
- [`same-raster-reorder-probe.json`](same-raster-reorder-probe.json) retains the diagnostic-only raster experiment; it never converted an incomplete result to PASS.
- [`baseline-color-contrast-incomplete-nodes.json`](baseline-color-contrast-incomplete-nodes.json) retains the seven original incomplete nodes.
- [`engine-provenance-results.md`](engine-provenance-results.md) records the repaired engine boundary and validation.
- CR-001, CR-002, and CR-003 are fixed and independently reviewed. [`CR-004`](bot-issues/CR-004-host-preflight-repeated-target-types-test-timeout.md) remains an unresolved reused-worktree test-runtime issue; the symmetric fresh-worktree route supplied the required final host measurement without claiming its cause was fixed.

## Target and cleanup

The target remains clean on local branch `MOS-1910-codex-calibration-2026-09-10` at Codex-authored commit `e10c23e44689e1bc4ca47f35518df485ec8df584`. `Form.tsx` SHA-256 remains `0bfba86536a15ff8c8300cb3d60f48bd9d15dd3d878756651ed773945c463ee5`; the focus test remains `3573852fb78c2390680ec652508b91901b71c1bae7e01ecc3a5ceb6d4267da44`.

Final cleanup found no port 10021 or 10025 listener, no owned host runner/test/Storybook process, no temporary acceptance/project-test worktree registration, and no active phase lock. [`host-acceptance-cleanup-manifest.json`](host-acceptance-cleanup-manifest.json) binds this state to the engine/source hashes and counter. No model call, PR, push, merge, Jira mutation, native assistive-technology setup, or target edit occurred in this phase.
