# Calibration evidence harness attempt 01 — pre-arm operator refusal

Classification: evidence-harness/operator defect. Production spec validation behaved correctly; this is not a product gate defect.

Attempt 01 ran the required baseline and candidate project tests successfully, reserved phase counter slot 1 of 3, and then stopped before creating either acceptance arm. The immutable compiled spec names port 10021, while the prepared evidence script passed port 10025. Production `parseCliArgs` refused the mismatch before `runAcceptance` could create a worktree, build, start Storybook, or run a gate.

The raw refusal is preserved in `attempt-01-raw.json`; its `logs` array is empty and its `result` is absent. Both project-test logs and results are adjacent. The baseline test worktree was removed, the candidate remained clean at e10c23e4, the exclusive lock was released, and no port 10025 listener remained.

The outer zsh command then encountered a separate operator error because `status` is a read-only zsh parameter. The unified command returned 1 after the Node script had already written its raw refusal. No `host-command.exit-code.txt` was created. Attempt 02 uses `run_status` and retains separate stdout/stderr/exit files.

Neither error is a model/provider call or a product-oracle outcome. The counter remains at 1; it was not reset or rewritten. The correction changes only the evidence script port to the exact compiled-spec port and the outer shell variable.
