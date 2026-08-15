# Repo reorganization plan

**Status: PROPOSED — nothing has been moved yet.** Written 2026-08-15. Implement phase by phase;
every phase ends with the same acceptance check (§8). Implementation follows the house rule:
cursor agents execute the mechanical work, a different-family verifier checks it, the orchestrator
never edits bot code directly.

## 1. Verdict first

- **The code is not the problem.** ~58k lines of TS across 13 focused packages, 1536 tests,
  ADRs in `decisions/`, exact-number eval gates. `packages/` does not move in this plan.
- **The shell around the code is the problem.** 57 markdown files sit at the root — 26 session
  reports, 3 handoffs, 3 generation docs, and **four competing "what's next" files**
  (`ROADMAP.md`, `ROADMAP-NEXT.md`, `NEXT.md`, `NEXT-SESSION.md`). `docs/` exists and contains
  two files. There is no `README.md`. A newcomer (or a fresh agent session) cannot tell the
  living documents from the sediment.
- **This is already a monorepo** — pnpm workspace, 22 members (13 `packages/*` + 9 `eval/*`).
  It is not a monolith. What's missing is the *task layer*: `pnpm -r build` / `pnpm -r test`
  rebuild everything every time, and the known trap "tests import built `dist/`, so a `src` edit
  is invisible until `pnpm build`" has already produced two false test failures.
- **Terminology:** *Turborepo* is the monorepo task runner (task graph + caching). *Turbopack*
  is a bundler for Next.js apps — not applicable here (these are Node libraries; nothing is
  bundled). We adopt **Turborepo**, in Phase 4, because it layers onto the existing pnpm
  workspace with one JSON file and no file moves.
- **Two genuine risks found while surveying, fixed in Phase 0:** the repo has **no git remote**
  (the entire project exists on one disk), and `NORTH-STAR.md` + `TICKET-CALIBRATION.md` are
  **untracked** — the project charter is one `rm -rf` from gone.

## 2. Why the sprawl happened (fix the generator, not just the state)

The root files were written by agent sessions following the repo's own conventions: CLAUDE.md
says "read ROADMAP.md / NEXT.md at root", so every session wrote its report, handoff, and plan
at root too. Sweeping the files once will not keep the root clean — **the conventions file must
tell future sessions where files go, and a check must fail when they land elsewhere.** That is
Phase 2 (rewrite CLAUDE.md) and the guardrail in §7. Without those two, the root regrows.

## 3. Target end state

```
wcag-bot/
├── README.md                  ← NEW: for humans; what this is, how to run, where things live
├── CLAUDE.md                  ← ~120 lines: rules, commands, file-placement contract, pointers
├── package.json / pnpm-workspace.yaml / pnpm-lock.yaml
├── turbo.json                 ← NEW (Phase 4)
├── tsconfig.base.json / .gitignore / .gitattributes / .mcp.json
├── packages/                  ← UNCHANGED (13 packages)
├── eval/                      ← UNCHANGED (specIds are path-dependent; see §6)
├── probe/                     ← UNCHANGED (one-off measurement scripts)
├── docs/
│   ├── INDEX.md               ← the map: every doc, one line each (checked by shape gate)
│   ├── architecture.md, north-star.md, plan.md, roadmap.md   ← living documents
│   ├── traps.md               ← the invariants/traps ledger extracted from CLAUDE.md
│   ├── calibration.md, ticket-calibration.md, defects.md, learning.md,
│   │   build.md, completeness.md, backlog-triage.md, unique-cases.md,
│   │   cursor-playbook.md, demo.md, install.md   ← living reference
│   ├── decisions/             ← ADRs (moved from /decisions, numbering kept)
│   ├── plans/                 ← phase specs & proposals (phase3, phase5, ux, capabilities, this file)
│   ├── history/
│   │   ├── sessions/          ← 2026-MM-DD-<slug>.md (the 26 session reports, date-prefixed)
│   │   ├── handoffs/          ← the 3 handoff docs
│   │   └── generations/       ← GENERATION-2/3/4, REPORT-INTEGRATE, MOS-TICKET-DRAFT
│   ├── research/              ← research-scrapes/ (72K; grep for path refs before moving)
│   └── assets/                ← oracle-architecture.svg
└── scripts/
    ├── check-repo-shape.mjs   ← NEW: fails on stray root *.md, docs missing from INDEX.md
    └── check-doc-links.mjs    ← NEW: fails on any dead relative link in *.md
```

Root goes from 57 markdown files to 2. Every document keeps its git history (`git mv` only;
verify with `git log --follow`).

## 4. File disposition (all 57 root .md files)

| Group | Files | Destination |
|---|---|---|
| Session reports (26) | `SESSION-REPORT-*.md` | `docs/history/sessions/<date>-<slug>.md` — date from `git log --diff-filter=A --format=%as -1 -- <file>`; drop the `SESSION-REPORT-` prefix (the directory says it) |
| Handoffs (3) | `HANDOFF.md`, `HANDOFF-2026-08-15.md`, `HANDOFF-2026-08-15-bugs.md` | `docs/history/handoffs/`, date-prefixed |
| Generations (5) | `GENERATION-2/3/4.md`, `REPORT-INTEGRATE.md`, `MOS-TICKET-DRAFT.md` | `docs/history/generations/` |
| Next-queues (4) | `ROADMAP.md`, `ROADMAP-NEXT.md`, `NEXT.md`, `NEXT-SESSION.md` | **Merge into one `docs/roadmap.md`** (judgment work — Phase 2); superseded text → `docs/history/` |
| Phase specs (2) | `PHASE3.md`, `PHASE5.md` | `docs/plans/phase3.md`, `docs/plans/phase5.md` (PHASE5 is cited as a spec — "PHASE5 §0's twelve steps" — it stays living) |
| Plans (3) | `PLAN.md`, `UX-PLAN.md`, `CAPABILITIES-PLAN.md` | `docs/plan.md` (founding rationale, heavily cross-referenced); others → `docs/plans/` |
| Living reference (13) | `ARCHITECTURE`, `NORTH-STAR`, `TICKET-CALIBRATION`, `CALIBRATION`, `COMPLETENESS`, `LEARNING`, `DEFECTS`, `BUILD`, `CURSOR-PLAYBOOK`, `BACKLOG-TRIAGE`, `UNIQUE-CASES`, `edgecases`, `DEMO` | `docs/<lowercase>.md`; merge `edgecases.md` into `unique-cases.md` |
| Stays at root (1) | `CLAUDE.md` | Root, rewritten in Phase 2 |

## 5. Phases

### Phase 0 — Safety net (~15 min, do before anything else)
1. `git add NORTH-STAR.md TICKET-CALIBRATION.md && git commit` — the charter is currently untracked.
2. Create a private remote and push: `gh repo create <org>/wcag-bot --private --source . --push`
   (needs the user's GitHub auth). Push all unmerged branches too.
3. `git tag pre-reorg-2026-08-15 && git push --tags` — the rollback point for everything below.

### Phase 1 — Root sweep (mechanical, ~2–3 h, cursor-agent work)
1. Create the `docs/` tree of §3; `git mv` per the disposition table (§4).
2. **Reference sweep** — for each old name, update references in: all `*.md`, **and**
   `eval/**/*.mjs` (confirmed: `eval/resolve-live/run.mjs`, `eval/phase2/run.mjs`,
   `eval/phase4/verify-transforms.mjs`, `eval/phase5/live-apex.mjs` mention root docs),
   `packages/aria-at-data/scripts/build-data.ts` (comment cites "PLAN.md §7"), and `.cursor/`.
3. Add `README.md` (humans: what/why/quickstart/map) and `docs/INDEX.md` (every doc, one line).
4. Ship `scripts/check-doc-links.mjs`; run it; zero dead links.
5. **Number-neutrality check:** none of this touches `eval/` paths or code, so all four gates
   must print byte-identical numbers before/after. If any number moves, stop — that's a finding.

### Phase 2 — CLAUDE.md diet + one roadmap (judgment work, ~2–4 h, review with the user)
1. Extract the traps/invariants ledger (~80% of the current 570 lines) to `docs/traps.md`,
   organized by subsystem, keeping every measured claim. CLAUDE.md shrinks to ~120 lines:
   what this is, the five standing rules, how to run, **the file-placement contract** (§7),
   and pointers into docs/.
2. While extracting, fix what the survey caught: `probe/meta-refresh.mjs` is referenced but
   does not exist; "208 tests green" and "1536 tests" coexist; two struck-through stale claims.
   Every file reference in the new CLAUDE.md must resolve (link checker covers it).
3. Merge the four next-queues into one `docs/roadmap.md` with a "now / next / later / done"
   shape. One live queue, forever.

### Phase 3 — Workspace + git hygiene (~1–2 h)
1. `pnpm-workspace.yaml`: remove the `adapters/*` and `services/*` globs (the dirs don't exist),
   and resolve the three literal placeholders — `accessibility-checker`, `chromedriver`,
   `puppeteer` still say `set this to true or false`. Decide per package (does anything invoke
   its postinstall?) and write `true`/`false`.
2. Branch GC: delete only `git branch --merged main` (27 branches) and their worktrees.
   **Do not bulk-delete the 10 unmerged branches** — `learn/L0-ledger` and `learn/S0-skills`
   hold built-but-unmerged deliverables; `docs/expert-plans`, `learn/FP-abstain`, `learn/L1-recall`,
   `learn/L2-replay`, `learn/S1-skills`, `work/D1-refusal-falsifier`, `work/jira-tiers`,
   `work/live-apex-rungb` each get a one-line triage verdict (merge / keep / archive-tag) first.
3. Document the worktree protocol in CLAUDE.md: a worktree is removed when its branch merges.

### Phase 4 — Turborepo (~1–2 h)
1. `pnpm add turbo --save-dev --workspace-root`, then `turbo.json`:
   ```json
   {
     "$schema": "https://turborepo.dev/schema.json",
     "tasks": {
       "build":     { "dependsOn": ["^build"], "outputs": ["dist/**"] },
       "typecheck": { "dependsOn": ["^build"] },
       "test":      { "dependsOn": ["build"] }
     }
   }
   ```
2. Root scripts become `turbo run build` / `test` / `typecheck`. Two wins: caching (untouched
   packages never rebuild/retest), and **`test` now depends on `build`, which structurally kills
   the stale-`dist/` trap** — the class of failure that cost two false diagnoses in round 3.
3. **The four eval gates stay outside turbo** (`node eval/*/run.mjs`, uncached). They are
   measurement instruments; their exact numbers are findings, and a cache replay is not a
   measurement.
4. Measure and record cold vs warm times in README. Remote caching: not now; revisit if CI appears.

### Phase 5 — Optional: rename the folder (`Wcag bot` → `wcag-bot`)
The space in the path bites every shell command and config. But the rename moves every absolute
path, and **phase5 specIds are path-dependent — a moved specId is NOT a finding** (this exact
misreading has cost two jobs). If done:
1. Rename; run `git worktree repair`.
2. Update the 6 files with hardcoded absolute paths: `packages/mcp-server/test/server.test.ts`,
   `packages/mcp-server/test/resolve-fixer-real-codemod.test.ts`, `eval/demo/make-run-input.mjs`,
   `eval/demo/README.md`, `eval/phase3/strip.mjs`, `probe/d9-adversarial.mjs`.
3. Re-run every gate **twice and diff run-vs-run** (never run-vs-recorded); re-pin moved specIds
   in one dedicated commit that says why. Update Cursor/Claude MCP registrations if they hold
   absolute paths, and the orchestrator's memory pointers.
Skip it if the appetite isn't there — everything else works with the space.

## 6. Landmines (why this plan is shaped this way)

1. **`eval/` does not move.** SpecIds hash paths; the exact-number gates would all "move" and
   drown real findings in renames. Reorg value there is near zero anyway.
2. **Every phase must be number-neutral** (except Phase 5's declared re-pin). The four gates
   are the acceptance instrument: `eval/phase2` (7/2/1), `eval/phase5` (7 PR-ready, 0 false
   PASS), `eval/phase4` (38/38), calibrate-full (0/106 false-PASS).
3. **Links live in code too**, not just markdown — the sweep list in Phase 1.2 was verified
   by grep, not assumed.
4. **Unmerged learning branches are deliverables**, not clutter. GC deletes merged-only.
5. **`.mcp.json` / `.cursor/mcp.json` use relative paths** into `packages/` — unaffected
   because `packages/` doesn't move.
6. Session reports are the project's institutional memory (external notes point into them by
   filename) — they move and get date prefixes, but are never deleted or squashed.

## 7. Guardrails (what keeps it fixed)

1. **File-placement contract in CLAUDE.md** (the generator fix): session reports →
   `docs/history/sessions/YYYY-MM-DD-slug.md` · handoffs → `docs/history/handoffs/` · plans →
   `docs/plans/` · ADRs → `docs/decisions/` · **never create a root `.md`** · new doc ⇒ new
   line in `docs/INDEX.md`.
2. **`scripts/check-repo-shape.mjs`**, wired into the root `test` task: fails if a root `.md`
   other than `README.md`/`CLAUDE.md` exists, or a `docs/**/*.md` is missing from `INDEX.md`.
   In this repo conventions only hold when a gate enforces them — make the shape a gate.
3. **`scripts/check-doc-links.mjs`** in the same place: no dead relative links, ever again
   (the survey found CLAUDE.md citing a probe file that no longer exists).

## 8. Acceptance criteria (run after every phase)

- [ ] `pnpm build && pnpm test` (later `turbo run test`): 1536 green, typecheck clean.
- [ ] All four eval gates print numbers identical to pre-reorg (Phase 5 excepted, re-pinned deliberately).
- [ ] Root contains exactly 2 markdown files; shape + link checks green.
- [ ] Exactly one "what's next" document exists.
- [ ] CLAUDE.md ≤ ~120 lines with zero unresolvable references.
- [ ] `git log --follow` shows history on 5 spot-checked moved files.
- [ ] Remote exists; `main`, tags, and unmerged branches pushed.
- [ ] Branches: `main` + triaged unmerged only; worktrees only for live work.

## 9. Sources

- Turborepo: [add to an existing repository](https://turborepo.dev/docs/getting-started/add-to-existing-repository) ·
  [structuring a repository](https://turborepo.dev/docs/crafting-your-repository/structuring-a-repository) ·
  [Turborepo vs Nx vs plain workspaces](https://www.devlume.com/insights/typescript-monorepo-turborepo-vs-nx) ·
  [caching & task pipelines](https://dev.to/whoffagents/turborepo-20-remote-caching-task-pipelines-and-what-actually-speeds-up-ci-52if)
- Docs conventions: [ADRs (Red Hat)](https://www.redhat.com/en/blog/architecture-decision-records) ·
  [ADR best practices (AWS)](https://aws.amazon.com/blogs/architecture/master-architecture-decision-records-adrs-best-practices-for-effective-decision-making/) ·
  [ADR examples repo](https://github.com/architecture-decision-record/architecture-decision-record)
