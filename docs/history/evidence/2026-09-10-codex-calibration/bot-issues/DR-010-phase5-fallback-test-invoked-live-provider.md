# DR-010 — Phase-five baseline test invoked the live Cursor provider

## Reproduction

Run the pre-correction `eval/fix-agent/test/phase5-fallback-baseline.test.ts` entrypoint test in an environment where Cursor is available. Its `runPhase5Fallback` helper inherited the parent environment and invoked `phase5-fallback.mjs` without an offline selection. The entrypoint unconditionally constructed `createCursorFixProvider`; three codemod refusals reached that secondary provider.

The 2026-09-10 combined run passed 72/72 in 2m46s, while this one test took about 99.6s. Process evidence then showed three orphaned `worker-server` process groups for DMSMVR-5192, DMSMVR-5071, and DMSMVR-4584. See [`../DR-010-live-provider-test-leak-processes.txt`](../DR-010-live-provider-test-leak-processes.txt) and [`../DR-010-test-live-invocations.json`](../DR-010-test-live-invocations.json).

## Expected

An ordinary test run must be hermetic. The baseline drift/no-rewrite control must exercise all ten real runner paths with deterministic provider refusals, regardless of ambient provider or live-integration environment variables. A live Cursor evaluation must require a separate explicit opt-in.

## Actual

The test launched three real Cursor workers. The entrypoint did not require live opt-in, the test did not select an offline provider, and the harness retained no request-completion, token-usage, or cost accounting. Those values therefore remain unknown; the worker processes alone do not prove completion or quantify usage.

## Impact

A normal test suite could make model calls outside the planned live-run budget and without retained usage accounting. It also leaked provider worker and language-server processes after the test finished. The passing result was not evidence of a hermetic regression check.

## Status

Fixed locally. `phase5-fallback.mjs` now refuses before ticket execution unless `RUN_CURSOR_INTEGRATION=1`, or runs a deterministic refusal secondary when given `--offline`. The offline branch never constructs or selects the model provider. The entrypoint regression test explicitly selects `--offline`, poisons the Cursor executable, sets ambient live/provider variables, retains the ten-ticket drift/no-rewrite behavior, and proves the marker executable was not invoked. The live route remains available only through explicit opt-in.

The three proven test-owned process groups were terminated after provenance capture. External Claude processes and pre-existing Cursor PID 16233 were not touched. The canonical phase-five result artifact and four instrument outcomes were not rewritten.

## Verification

Local focused verification passes:

- `pnpm --filter @wcag-bot/eval-fix-agent exec vitest run test/phase5-fallback-baseline.test.ts` — 24/24 passed in 13.30s. This includes default refusal, both malformed offline forms, poisoned ambient live/provider configuration, all ten offline runner paths, baseline drift, and no rewrite.
- `pnpm --filter @wcag-bot/eval-fix-agent exec tsc --noEmit` — passed.
- `git diff --check` — passed.
- Post-test process inspection at 2026-09-10T00:53:12Z found none of the three owned worker PIDs or scratch identities.

Independent review passed. The reviewer also manually exercised `--offline=true` and `--offline=0` under `RUN_CURSOR_INTEGRATION=1` with an unusable Cursor executable; both exited 2 before provider selection. The reviewer confirmed lazy bare-offline selection, truthful output, poison controls, unchanged baseline behavior, and a clean diff.

The pre-correction 72/72 run is retained as non-hermetic evidence and must not be presented as the post-correction result.
