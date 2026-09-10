# Symmetric host acceptance attempt 02

## Protocol

The independently reviewed evidence harness validated the immutable spec, facts, accepted input, target refs, axe source, verifier version, and spec-derived free port before project tests or counter reservation. It then ran the unchanged Mosaic project suite after a frozen install in separate fresh detached worktrees for d088 and e10. Only after both suites passed did it reserve phase slot 2 of 3 and call the production acceptance API with explicit baseline and fix refs, which made both browser arms fresh detached, frozen-install worktrees as well.

## Result

- Baseline project tests: 725 passed, 18 skipped; type test 11.675 seconds.
- Candidate project tests: 729 passed, 18 skipped; type test 13.002 seconds.
- Production result code: 5 (`INCONCLUSIVE`).
- Invocation error: none.
- Integrity failures: none.
- Verifier in both arms: `oracle-46092af7fabe`.
- Axe in both arms: `axe-core` 4.13.0, source SHA-256 `21f1c9ce363ff394c7064446c787b99d21a7bb5332422cb6a5fda6bbfaff5be5`.
- Baseline exact-focus outcome: FAIL; `#email-input` was invalid but exact focus did not remain on it.
- Candidate exact-focus outcome: PASS; trusted Save activation kept exact focus on `#email-input`.
- Regression comparison: measured, no regression.
- Blocking uncertainty: one persistent required-scope Email color-contrast incomplete and two persistent anonymous div color-contrast results with ambiguous identity.
- Baseline limitations retained: five unchanged identifiable results.

The code-5 aggregate is an evidence hold, not a product regression and not an acceptance PASS. No result was exempted or promoted. No model/provider call ran.

## Evidence and accounting

- Raw result: [`attempt-02-raw.json`](attempt-02-raw.json), SHA-256 `b616ea583f7a165104f1310d2c5a0532b18d3c37716f4b9a84e7e3235be7b2db`.
- Preflight provenance: [`attempt-02-preflight.json`](attempt-02-preflight.json), SHA-256 `67aed5791eff9e1592b8c7b139d0eb97bf2b7667bc67fdfb0e6c67e7e7dd9215`.
- Exact command: [`command.txt`](command.txt).
- Wrapper exit: [`host-command-attempt-02.exit-code.txt`](host-command-attempt-02.exit-code.txt).
- Phase accounting: counter 2 of 3. Slot 1 is the preserved pre-arm port mismatch; slot 2 is this completed full invocation. Preflight 02a/02b stopped before reservation. No third attempt ran.

## Cleanup

The parent target remained clean at `e10c23e44689e1bc4ca47f35518df485ec8df584`. Both production temp worktrees, both project-preflight worktrees, the Storybook listener on port 10021, owned test/browser processes, and the active phase lock were removed. The final cleanup manifest is [`../host-acceptance-cleanup-manifest.json`](../host-acceptance-cleanup-manifest.json).
