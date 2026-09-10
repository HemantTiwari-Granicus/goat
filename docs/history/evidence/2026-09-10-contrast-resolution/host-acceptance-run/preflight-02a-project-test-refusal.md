# Attempt 02 preflight 02a — candidate project-test timeout

The reviewed attempt-02 harness ran its pre-counter project checks. The detached d088 baseline passed 725 tests with 18 skipped. The clean e10 candidate completed 728 passing tests with 18 skipped, but `src/__tests__/quality/types.test.ts` finished in 32.34 seconds after its explicit 30-second Vitest timeout and the suite exited 1.

The harness failed closed before reserving attempt 02 or starting either acceptance arm. The counter stayed at 1 of 3, the temporary baseline worktree was removed, the target stayed clean at e10c23e4, the lock was released, and no Storybook/browser/provider process started. The exact generic logs were copied to immutable `preflight-02a-*` names with `preflight-02a-artifact-sha256.txt` before retry.

No test timeout, product source, verifier rule, or acceptance policy was relaxed. One identical preflight retry is used to distinguish transient runtime contention from a repeatable candidate failure; an actual two-arm call remains attempt 02 because no oracle slot was reserved here.
