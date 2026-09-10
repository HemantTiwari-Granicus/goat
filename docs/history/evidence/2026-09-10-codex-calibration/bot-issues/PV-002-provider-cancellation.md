# PV-002 — spawned model processes had no caller cancellation path

## Reproduction

Construct any `ModelInvoker`, start a long-running child with a large `timeoutMs`, and attempt to
cancel it. `ModelInvocation` previously carried no `AbortSignal`; the only bounded stop was the
wall-clock timer. A detached subprocess group could outlive an interrupted orchestration path.

## Expected

The caller can abort a model invocation. The shared lifecycle sends SIGTERM to the process group,
escalates to SIGKILL after the configured grace period, drains bounded output, and reports a typed
`cancelled` result distinct from timeout and provider exit.

## Actual

No cancellation value crossed the invoker seam. The parent could only wait for the timeout or
terminate without asking the shared process-group cleanup to run.

## Impact

An operator interrupt could leave a paid model subprocess or its descendants working after the
bot stopped recording the run.

## Status

Fixed locally. Read-only and write-enabled invocations accept `AbortSignal`; the shared spawn
lifecycle kills and reports cancellation. `wcag drive` maps SIGINT/SIGTERM into that signal and
returns signal-style exit codes after cleanup.

## Verification

`packages/fix-agent/test/codex-cli.test.ts` starts a 30-second child, aborts after 100 ms, asserts
typed `cancelled`, and requires settlement within 3 seconds. Existing timeout/process-tree tests
also remain green.

