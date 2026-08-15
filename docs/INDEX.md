# Docs index

The map of every document under `docs/` on this branch (`learn/L0-ledger`), one line each, grouped by
directory.

**Branch note:** this worktree's branch point (`b1c6f0c`) predates `main`'s repo-reorg (root markdown
swept into `docs/`, `scripts/check-repo-shape.mjs` added as the enforcement gate for this file). That
script does not exist on this branch, so nothing here is gate-enforced yet — this file exists because
`docs/history/sessions/2026-08-15-ledger-repair.md` needed an index entry, and starting one honestly
(scoped to what this branch actually has under `docs/`) is better than a full index that describes files
that live at the repo root instead, or that copies `main`'s entries for files this branch does not have.
When this branch merges with the reorg, this file should be reconciled with `main`'s `docs/INDEX.md`
rather than kept as a second source of truth.

## docs/ (living reference)

- [`docs/INSTALL.md`](./INSTALL.md) — install instructions.
- [`docs/oracle-architecture.svg`](./oracle-architecture.svg) — oracle architecture diagram.

## docs/history/sessions/ (chronological session reports)

- [`docs/history/sessions/2026-08-15-ledger-repair.md`](./history/sessions/2026-08-15-ledger-repair.md) — L0 ledger repair, resumed from a session-limit-killed agent and verified: every FIX item (F3-F9, F11) was already fixed and is confirmed real by mutation testing; F1/F2 correctly left unfixed and its defect pin confirmed sensitive; F10 and concurrent-append noted as open gaps.
