# PV-004 — Codex CLI could not reach the real drive fix seat

## Reproduction

Before this repair, `WCAG_BOT_PROVIDER=codex-cli wcag provider` reported an unknown provider,
and `wcag drive` constructed `createClaudeWriteInvoker` directly. There was no CLI argument that
could select Codex for the worktree fixer.

## Expected

An explicit `--provider codex-cli --model <supported-id>` selection reaches the real
drive → Mosaic acceptance → fix-seat route. The subprocess receives the prompt on stdin, works
only in the target workspace, emits machine-readable events, and leaves no resumable session.

## Actual

The provider was absent from the registry and the live drive seat was hard-coded to Claude.
Changing the generic provider environment could therefore affect `wcag classify --live` while
leaving `wcag drive` on Claude, producing false provider provenance for a campaign.

## Impact

The requested Codex calibration could not be run through the public bot path. A hand-spawned
Codex process would have bypassed the driver, acceptance harness, accounting, and round controls.

## Status

Fixed locally. `codex-cli` is built in the registry. `wcag drive` accepts explicit provider,
model, timeout, oracle-run and accounting-cap controls. Codex uses `exec --json --ephemeral`,
stdin prompt transport, `--sandbox workspace-write`, explicit model and cwd. The drive adds only
the current round transcript directory as another writable root; the read-only classifier has
neither that grant nor network access. Browser acceptance is host-owned for Codex because the
live sandbox could not safely run the inner Git-worktree/Chromium oracle; see OR-001. `wcag classify --live`
uses the same provider registry; drive consumes its accepted artifact and performs deterministic
`StaticTriage` with zero model calls.

## Verification

- `packages/fix-agent/test/codex-cli.test.ts` checks JSONL parsing, prompt transport, model/cwd,
  workspace scope, edit visibility, unknown dollars, malformed/failed output and cancellation.
- `packages/cli/test/drive-rounds.test.ts` drives the actual worktree fixer through a stub Codex
  binary and checks the committed file, explicit `gpt-5.6-sol`, sandbox, stdin and raw JSONL.
- The focused Codex/provider tests pass 56/56; the focused drive suite passes 26/26. Independent
  reviewer Terra also passed provider/driver subsets after the sandbox and functional-gate changes.
