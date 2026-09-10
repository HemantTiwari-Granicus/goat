# CR-004 — Candidate host preflight repeatedly exceeded the target's type-test deadline

## Reproduction

Run the frozen host acceptance preflight against clean Mosaic candidate e10c23e4. It runs the project's unchanged command `CI=true pnpm --filter @simpleview/sv-mosaic test` before reserving an oracle call. The d088 baseline passed twice at 725 tests with 18 skipped. On both candidate runs, every ordinary candidate test passed, but `src/__tests__/quality/types.test.ts` exceeded its own explicit 30-second Vitest timeout:

- preflight 02a: 32.34 seconds; 728 passed, 18 skipped, 1 timed out;
- preflight 02b: 32.50 seconds; 728 passed, 18 skipped, 1 timed out.

Raw stdout, stderr, command results, and hashes are retained under `../host-acceptance-run/preflight-02a-*` and `preflight-02b-*`.

## Expected

The real candidate project suite must exit 0 within its declared test deadlines before a fresh two-arm acceptance run can begin. A preflight failure must not consume an oracle slot or be reported as product acceptance evidence.

## Actual

The candidate suite's nested `pnpm types` command crossed the hard 30-second per-test limit twice. The fresh detached baseline suite's type check completed in about 11 seconds, while the candidate ran from its reused campaign worktree. The candidate had passed the complete suite in earlier campaign runs. These observations establish a repeatable host preflight hold, but do not yet distinguish a source problem from checkout/install/cache state or another runtime cause.

## Impact

The fresh pinned-engine two-arm replay could not start. The host correctly withheld acceptance rather than treating earlier test output or 728 passing tests as a substitute for the required current suite result.

## Status

Open checkout-state issue with a completed symmetric-host validation route. The permitted identical retry reproduced the timeout. A separately authorized fresh detached e10 checkout with frozen install then passed the unchanged suite at 729/18 and completed the type test in 11.12 seconds. That supports a checkout/install-state confound but does not explain its exact cause or clear the two reused-worktree failures.

No timeout, worker configuration, test source, product source, or verifier policy was relaxed. Both project-test refusals happened before reservation. The independently reviewed host route used fresh detached, frozen-install checkouts for both d088 and e10 project checks and passed both refs explicitly to the production two-arm harness. Those fresh project checks passed at 725/18 and 729/18. The full browser acceptance completed without an invocation or integrity failure; it measured baseline exact-focus FAIL, candidate exact-focus PASS, no regression, and an honest aggregate INCONCLUSIVE because contrast uncertainty remains. This route supplied a symmetric validation substrate without claiming to repair or explain the reused-worktree timeout. The phase counter is now 2 of 3: the first slot remains the earlier port refusal and the second is the completed full replay.

The existing candidate commit, earlier 729-pass host suite, independent browser focus evidence, and unresolved contrast evidence remain preserved. Resolving this hold requires a separately reviewed test-runtime contract; it must not be bypassed to force a two-arm result.

## Verification

After both refusals, process and port checks found no owned Vitest/typecheck/Storybook process and no listener on port 10021. The temporary baseline worktrees were removed, the exclusive lock was released, and the target remained clean at `e10c23e44689e1bc4ca47f35518df485ec8df584`. No model/provider call or acceptance arm ran.

The clean-candidate diagnostic passed once and was not repeated. Its exact result and boundary are recorded in [`../clean-candidate-diagnostic/RESULT.md`](../clean-candidate-diagnostic/RESULT.md). Final host evidence is retained in [`../host-acceptance-run/attempt-02-raw.json`](../host-acceptance-run/attempt-02-raw.json).
