# docs/ index

This branch (`learn/S0-skills`) forked before `main`'s root-markdown reorg
(`main`'s `9aaae34` / merge-base `b1c6f0c` — see
`docs/history/sessions/2026-08-15-skills-repair.md` for the detail), so this
file is new here and only indexes what exists under `docs/` on *this*
branch, not a repo-wide sweep. The plan and process docs
(`LEARNING.md`, `ARCHITECTURE.md`, `HANDOFF.md`, etc.) are still at the
repository root on this branch, not under `docs/`.

## docs/

- `INSTALL.md` — macOS, Linux, and Windows-via-WSL2 setup.
- `oracle-architecture.svg` — as-built architecture diagram.

## docs/history/sessions/

- `2026-08-15-skills-repair.md` — resumed a terminated repair agent on
  `learn/S0-skills`; closed out the skill-schema fail-open fix, the
  unescaped-skill-content-in-prompt fix, and the silent skills-on-by-default
  eval-baseline fix (three refuter findings from an earlier review of this
  branch's S0 skills work).
