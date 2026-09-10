# OR-001 — Codex write seat could not run the inner oracle

## Reproduction

Select `codex-cli` in `wcag drive`. The fix seat runs in the target worktree,
while `WCAG_FIX_RUN_DIR` points at the bot ledger's round directory and the
Mosaic oracle starts local build servers and browser clients. The initial Codex
argv used `--sandbox workspace-write` with no additional writable root and no
network access.

## Expected

The seat can write only the target worktree and its own bounded round transcript
directory, and can bind/connect to the oracle's local servers. The read-only
classifier remains read-only with no extra root or network grant.

## Actual

The target worktree was writable, but the external round directory and local
network were outside Codex workspace-write's default policy. A real seat could
edit source but could not complete the required inner oracle contract.

The first corrected live MOS-1910 round confirmed the remaining boundary after
the round directory and network grants were added. `git worktree add` exited
128 because Codex could not create metadata below the target checkout's common
`.git/worktrees` directory. The fix-arm Chromium process also exited on macOS
MachPort bootstrap permission. The inner oracle returned exit 6. Raw evidence:

- `../MOS-1910/drive-run-02/round-01/oracle-01.log`
- `../MOS-1910/drive-run-02/round-01/oracle-runs.jsonl`

## Impact

Every Codex fix round could fail or time out after editing, with no complete
oracle transcript, making the new provider route operationally incomplete.

## Status

Fixed by making browser verification host-owned for Codex. The write adapter's
round-directory and network grants remain narrow, and the read-only classifier
is unchanged. The Codex fix brief no longer exposes an inner oracle command: it
states that the candidate remains unverified, requires `oracle-exit: NOTRUN`,
and explains that the driver will run the browser oracle after the reply and
return its exact transcript to any bounded next round. Under this policy the
inner Git-worktree/browser oracle is deliberately unsupported inside the Codex
sandbox. No broader filesystem or process grant was added.

## Verification

Codex adapter tests assert default isolation and the exact opt-in arguments.
The CLI worktree-fixer test asserts `--add-dir <runDir>/round-01` and
`sandbox_workspace_write.network_access=true`. The fix-brief and public
DriveBriefRenderer controls require host-owned wording and prove the inner
command is absent for Codex. The Claude path retains its existing command and
cap. The live negative transcript remains evidence for why the policy changed.
