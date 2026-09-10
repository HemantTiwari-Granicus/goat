# Attempt 02 preflight 02b — repeated candidate project-test timeout

The one authorized identical preflight retry reproduced the same candidate failure. The d088 baseline again passed 725 tests with 18 skipped. The clean e10 candidate completed 728 passing tests with 18 skipped, while `src/__tests__/quality/types.test.ts` took 32.50 seconds and crossed its explicit 30-second timeout. The suite exited 1.

No timeout, worker count, test configuration, source, or gate was changed. The harness again stopped before reserving attempt 02 or starting an acceptance arm. Counter 1 of 3 still represents only the earlier port-refusal reservation. The lock and temporary worktree were removed, port 10021 is free, no owned test/browser process remains, and the target is clean at e10c23e4.

The repeated operational hold is recorded in `../bot-issues/CR-004-host-preflight-repeated-target-types-test-timeout.md`. Per the bounded retry policy, no further preflight or oracle run was started.
