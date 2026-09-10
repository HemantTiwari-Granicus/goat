# CL-001 — Codex classifier rejected its non-Git scratch directory

The first MOS-1910 public classifier attempt on 2026-09-10 exited
1 before model inference. The public command and explicit provider/model were:

```sh
WCAG_BOT_PROVIDER=codex-cli WCAG_BOT_CODEX_MODEL=gpt-5.6-sol \
pnpm exec wcag classify --live --ticket-key MOS-1910 \
  --ticket docs/history/evidence/2026-09-10-codex-calibration/MOS-1910/classify-ticket.txt \
  --json
```

The public result is preserved in
`../MOS-1910/classify-stdout.json`; stderr was empty in
`../MOS-1910/classify-stderr.log`. The returned nested provider error was:

```text
Not inside a trusted directory and --skip-git-repo-check was not specified.
```

Codex emitted no JSONL usage event, so no model spend was observed. The public
result is `model-failed` with `attemptsUsed: 0`; no accepted classifier result
was produced. This is a provider adapter startup failure, not a classifier
abstention or ticket judgment.

## Bounded correction

`packages/fix-agent/src/codex.ts` now adds the installed Codex CLI's documented
`--skip-git-repo-check` flag only to the read-only argument list. The existing
read-only sandbox remains `--sandbox read-only`; `--ask-for-approval never`,
`--ephemeral`, `--ignore-user-config`, `--ignore-rules`, explicit `--model`,
stdin prompt transport, and process timeout/kill handling remain unchanged.
The write-enabled drive argument list does not receive this flag because its
worktree is required to be a Git checkout.

Focused evidence:

- `pnpm --filter @wcag-bot/fix-agent exec vitest run test/codex-cli.test.ts` — 9/9.
- `pnpm --filter @wcag-bot/fix-agent exec vitest run test/provider-probe.test.ts test/provider-select.test.ts test/codex-cli.test.ts` — 58/58.
- `pnpm --filter @wcag-bot/fix-agent typecheck` — pass.

A second public classifier attempt was authorized after independent
review and is preserved under `../MOS-1910/classify-attempt-02-*`. It exited 0
with accepted `abstain:no-key`, measured token usage, and USD unavailable. The
adapter exposes the parsed public result rather than the provider's successful
JSONL event stream; this limitation remains explicit and was not bypassed with
a non-public command. Later changed-context attempts are recorded separately
in CL-002 and CL-003; they do not change this startup failure or attempt 02.
