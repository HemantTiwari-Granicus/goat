# WCAG Fix Bot

A standalone bot that fixes WCAG accessibility tickets and verifies the fixes without running a
real screen reader. It ships as an MCP server (Cursor, Claude Code, Codex, …) and a CLI.

The full rationale, architecture, and current state live in [`docs/`](./docs/INDEX.md) — start
with [`CLAUDE.md`](./CLAUDE.md) (rules and pointers for anyone, human or agent, working in this
repo), then [`docs/plan.md`](./docs/plan.md) (why) and [`docs/architecture.md`](./docs/architecture.md)
(how).

## What it does

Given a WCAG ticket, the bot classifies it against a fixed, deterministic key space (ACT rule ids
and APG interaction patterns — no RAG, no vector store), compiles a verification spec from that
key, applies a codemod, and re-verifies the fix against the same spec before it ever reaches a PR.
Verification runs through a stack of gates (axe, IBM Equal Access, a browser accessibility-tree
reader over CDP, and a keyboard-behaviour simulator) rather than a real assistive technology — see
[`docs/architecture.md`](./docs/architecture.md) and
[`docs/decisions/0002-fingerprint-identity-blocks-g5.md`](./docs/decisions/0002-fingerprint-identity-blocks-g5.md)
for why, and [`docs/decisions/0001-node-typescript.md`](./docs/decisions/0001-node-typescript.md)
for why the stack is Node/TypeScript.

## Repo layout

```
wcag-bot/
├── README.md              this file
├── CLAUDE.md               rules, commands, and pointers for anyone working in this repo
├── packages/               13 library packages — the oracle, the fixer, the adapters, the CLI, the MCP server
├── eval/                   13 measurement harnesses — exact-number gates, never renamed or moved
├── docs/                   everything else: plans, decisions, defect ledger, and session history
│   ├── INDEX.md            map of every doc under docs/
│   ├── decisions/          ADRs
│   ├── plans/              phase specs and proposals
│   ├── research/           external reference material (e.g. an axe rules scrape)
│   └── history/            session reports, handoffs, and generation logs — institutional memory,
│                           never edited or merged after the fact
└── scripts/                repo-wide checks (doc links, repo shape) wired into `pnpm test`
```

`packages/` is a pnpm workspace of 13 focused packages (`aria-at-data`, `act-corpus`,
`assertion-spec`, `gate0`, `a11y-verify`, `inference`, `runner`, `codemod`, `mcp-server`, `cli`,
`fix-agent`, `jira-adapter`, `scm-adapter`); `eval/` holds 13 more workspace members that measure
the pipeline end to end. Both are declared in [`pnpm-workspace.yaml`](./pnpm-workspace.yaml).

`eval/` in particular does not move or get restructured by casual reorganization: several of its
harnesses (`eval/phase5` in particular) hash file paths into spec identifiers, so a moved path
reads as a measurement finding, not a refactor.

## Running it

```bash
pnpm install
pnpm build          # tests import built dist/, not src/ — build before test
pnpm test           # runs every package's tests, plus the doc-link and repo-shape checks below
pnpm typecheck
```

The eval harnesses are exact-number instruments, run individually and asserted against their own
recorded numbers rather than folded into `pnpm test`:

```bash
node eval/phase2/run.mjs                                     # ticket-to-PR pipeline, phase 2
node eval/phase5/run.mjs                                     # ticket-to-PR pipeline, phase 4+5
node eval/phase4/verify-transforms.mjs                        # codemods against the ACT corpus
cd packages/a11y-verify && node scripts/calibrate-full.mjs    # oracle false-PASS calibration
```

See [`docs/build.md`](./docs/build.md) and [`docs/calibration.md`](./docs/calibration.md) for what
these numbers mean and how to read a change in them.

## Repo shape gates

Two scripts under [`scripts/`](./scripts/) are wired into `pnpm test` and fail the build if the
repo's documentation shape regresses:

- `scripts/check-doc-links.mjs` — fails on any dead relative link in any `*.md` file.
- `scripts/check-repo-shape.mjs` — fails if a stray `*.md` file appears at the repo root, or if a
  document under `docs/` is missing from [`docs/INDEX.md`](./docs/INDEX.md).

## Contributing docs

New documents should not go at the repo root — `scripts/check-repo-shape.mjs` fails the build on
any stray root `*.md` other than this file and `CLAUDE.md`. Session reports go under
`docs/history/sessions/YYYY-MM-DD-slug.md`, dated from their own git history; every new document
under `docs/` needs a line in `docs/INDEX.md`, or the same check fails.
