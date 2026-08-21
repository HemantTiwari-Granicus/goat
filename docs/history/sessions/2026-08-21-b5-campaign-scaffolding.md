# B5 session report: campaign scaffolding

Date: 2026-08-21
Branch: `work/B5-campaign-scaffolding`

## What landed

- New workspace package: `packages/campaign/`
  - `price-schedule.ts`: one dated schedule record and token-mix pricing.
  - `predicted-cost.ts`: predicted dollars with required provenance or typed refusal.
  - `scorecard.ts`: scorecard row types and mean function that refuses mixed COMPLETE/INCOMPLETE sets.
  - `select.ts` + `cli.ts`: backlog reader, tier ordering, NOT_COVERED seat enforcement, scorecard/checklist emit.
  - `checklist.ts`: checklist renderer with explicit `--ledger`.
- New script entrypoint: `scripts/campaign-tier-selection.mjs`.
- New scaffold directory: `campaign/` with `backlog.template.json`, `scorecard.template.json`, and `checklists/.gitkeep`.
- New anti-vacuity tests in `packages/campaign/test/`.

## Gate outputs

### `pnpm build`

```text
$ turbo run build
• turbo 2.10.10

   • Packages in scope: @wcag-bot/a11y-verify, @wcag-bot/aria-at-data, @wcag-bot/assertion-spec, @wcag-bot/at-vocab, @wcag-bot/campaign, @wcag-bot/cli, @wcag-bot/codemod, @wcag-bot/dossier, @wcag-bot/driver, @wcag-bot/eval-brief-lint, @wcag-bot/eval-diff-hygiene, @wcag-bot/eval-e2e, @wcag-bot/eval-fix-agent, @wcag-bot/eval-mosaic, @wcag-bot/eval-phase2, @wcag-bot/eval-phase3, @wcag-bot/eval-phase4, @wcag-bot/eval-phase5, @wcag-bot/eval-resolve-live, @wcag-bot/eval-review-ledger, @wcag-bot/eval-skills, @wcag-bot/eval-variance, @wcag-bot/fix-agent, @wcag-bot/gate0, @wcag-bot/inference, @wcag-bot/jira-adapter, @wcag-bot/job-report, @wcag-bot/ledger, @wcag-bot/mcp-server, @wcag-bot/runner, @wcag-bot/scm-adapter, @wcag-bot/skills
   • Running build in 32 packages
   • Remote caching disabled, using shared worktree cache

...
@wcag-bot/campaign:build: $ tsc -p tsconfig.json

 Tasks:    20 successful, 20 total
Cached:    20 cached, 20 total
  Time:    15ms >>> FULL TURBO
```

### `pnpm typecheck`

```text
$ turbo run typecheck
• turbo 2.10.10

   • Packages in scope: @wcag-bot/a11y-verify, @wcag-bot/aria-at-data, @wcag-bot/assertion-spec, @wcag-bot/at-vocab, @wcag-bot/campaign, @wcag-bot/cli, @wcag-bot/codemod, @wcag-bot/dossier, @wcag-bot/driver, @wcag-bot/eval-brief-lint, @wcag-bot/eval-diff-hygiene, @wcag-bot/eval-e2e, @wcag-bot/eval-fix-agent, @wcag-bot/eval-mosaic, @wcag-bot/eval-phase2, @wcag-bot/eval-phase3, @wcag-bot/eval-phase4, @wcag-bot/eval-phase5, @wcag-bot/eval-resolve-live, @wcag-bot/eval-review-ledger, @wcag-bot/eval-skills, @wcag-bot/eval-variance, @wcag-bot/fix-agent, @wcag-bot/gate0, @wcag-bot/inference, @wcag-bot/jira-adapter, @wcag-bot/job-report, @wcag-bot/ledger, @wcag-bot/mcp-server, @wcag-bot/runner, @wcag-bot/scm-adapter, @wcag-bot/skills
   • Running typecheck in 32 packages
   • Remote caching disabled, using shared worktree cache

...
@wcag-bot/campaign:typecheck: $ tsc -p tsconfig.json --noEmit

 Tasks:    38 successful, 38 total
Cached:    38 cached, 38 total
  Time:    15ms >>> FULL TURBO
```

### `pnpm test`

```text
$ turbo run test && node scripts/check-doc-links.mjs && node scripts/check-repo-shape.mjs
• turbo 2.10.10

   • Packages in scope: @wcag-bot/a11y-verify, @wcag-bot/aria-at-data, @wcag-bot/assertion-spec, @wcag-bot/at-vocab, @wcag-bot/campaign, @wcag-bot/cli, @wcag-bot/codemod, @wcag-bot/dossier, @wcag-bot/driver, @wcag-bot/eval-brief-lint, @wcag-bot/eval-diff-hygiene, @wcag-bot/eval-e2e, @wcag-bot/eval-fix-agent, @wcag-bot/eval-mosaic, @wcag-bot/eval-phase2, @wcag-bot/eval-phase3, @wcag-bot/eval-phase4, @wcag-bot/eval-phase5, @wcag-bot/eval-resolve-live, @wcag-bot/eval-review-ledger, @wcag-bot/eval-skills, @wcag-bot/eval-variance, @wcag-bot/fix-agent, @wcag-bot/gate0, @wcag-bot/inference, @wcag-bot/jira-adapter, @wcag-bot/job-report, @wcag-bot/ledger, @wcag-bot/mcp-server, @wcag-bot/runner, @wcag-bot/scm-adapter, @wcag-bot/skills
   • Running test in 32 packages
   • Remote caching disabled, using shared worktree cache

...
@wcag-bot/campaign:test:  ✓ test/price-literals.test.ts (1 test) 1ms
@wcag-bot/campaign:test:  ✓ test/checklist.test.ts (1 test) 1ms
@wcag-bot/campaign:test:  ✓ test/scorecard-mean.test.ts (2 tests) 1ms
@wcag-bot/campaign:test:  ✓ test/select.test.ts (2 tests) 2ms
@wcag-bot/campaign:test:  ✓ test/predicted-cost.test.ts (3 tests) 1ms
@wcag-bot/campaign:test:
@wcag-bot/campaign:test:  Test Files  5 passed (5)
@wcag-bot/campaign:test:       Tests  9 passed (9)

 Tasks:    46 successful, 46 total
Cached:    46 cached, 46 total
  Time:    17ms >>> FULL TURBO

2 known-failing link(s), allowlisted (Phase 2 owns these):
  docs/history/sessions/2026-08-14-e2e-walk.md:37  `file`
  eval/mosaic/README.md:81  `../../REPORT.md`

checked 148 markdown files - 0 dead relative links (excluding 2 allowlisted)
repo shape OK - root has exactly 2 markdown file(s) (CLAUDE.md, README.md), and all 124 docs/**/*.md files are indexed in docs/INDEX.md
```

## Anti-vacuity tests requested in failure mode section

1. `packages/campaign/test/predicted-cost.test.ts`:
   `refuses when there is neither measured prior nor tier (no silent fallback path)`
   - Asserts `predictCost({})` returns a typed refusal (`kind: "missing-tier"`), not a guessed number.
2. `packages/campaign/test/scorecard-mean.test.ts`:
   `returns unavailable when any row is INCOMPLETE, so incomplete rows cannot lower the mean`
   - Asserts a mixed set returns `status: "unavailable"` and names the incomplete ticket key.
3. `packages/campaign/test/price-literals.test.ts`:
   `keeps all rate literals in price-schedule.ts only`
   - Scans campaign source plus script entrypoint and fails if any schedule rate literal appears outside `price-schedule.ts`.

## Exact rates used from ADR 0005 Appendix A.4

Placed in: `packages/campaign/src/price-schedule.ts` (`PRICE_SCHEDULE_2026_08_21`)

- Haiku input: `1.0` USD per million tokens
- Haiku output: `5.0` USD per million tokens
- Sonnet input: `3.0` USD per million tokens
- Sonnet output: `15.0` USD per million tokens
- Opus input: `5.0` USD per million tokens
- Opus output: `25.0` USD per million tokens
- Cache read multiplier: `0.1` (x input rate)
- Cache write multiplier: `2.0` (x input rate; 1-hour cache write)

## What I could not verify

- I did not run the selection script against a live MOS backlog file from a fresh intake pull in this session.
- I did not verify downstream B3/B4 runtime integration because this ticket is scoped to scaffolding and explicitly avoids `packages/runner/**` and `packages/fix-agent/**` edits.
