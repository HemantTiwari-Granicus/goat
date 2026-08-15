# 2026-08-15 — S0 skills repair (resuming a terminated agent)

Branch `learn/S0-skills`, worktree `.worktrees/S0-skills`. Resumes an agent
killed by a session limit mid-FIX-2, whose partial work was committed as
`9fdcaa2 WIP — INCOMPLETE, DO NOT MERGE` (31 files, ~2782 insertions) so the
repo rename (`Wcag bot` → `goat`) could not lose it. This session assessed
what was already fixed, closed the remaining gap, and re-verified all three
findings with mutation tests before recommitting.

## A repo-shape note, up front

The task brief for this session assumed the branch's repo shape matched
`main`'s current state: root markdown swept into a `docs/` tree, a
`docs/INDEX.md`, `docs/history/sessions/`, and `scripts/check-repo-shape.mjs`
/ `scripts/check-doc-links.mjs` gates. None of that exists on this branch.

`git merge-base main HEAD` is `b1c6f0c` — this branch forked *before*
`9aaae34` ("Merge reorg P1: sweep 57 root markdown files into a docs/ tree")
and everything after it landed on `main` (the rename, the cost-ladder work,
`packages/dossier` et al.). `learn/S0-skills` was never rebased onto that
(the task rules say no rebase, no stash), so on this branch:

- the plan document is root `LEARNING.md`, not `docs/learning.md` — cited
  that way below;
- root still holds the pre-reorg set of markdown files (`ARCHITECTURE.md`,
  `LEARNING.md`, `PLAN.md`, etc.) — not "exactly `CLAUDE.md` and
  `README.md`" (there is no `README.md` here at all);
- `scripts/check-repo-shape.mjs` and `scripts/check-doc-links.mjs` do not
  exist anywhere in this worktree (confirmed by a repo-wide `find`) — **not
  run, because they cannot be**;
- `packages/ledger`, `packages/dossier`, `packages/driver`,
  `packages/job-report` do not exist on this branch either, so the rule
  forbidding edits to them is vacuously satisfied, not something I had to
  actively avoid.

This report is filed at the path the brief asked for anyway
(`docs/history/sessions/…`, with a new `docs/INDEX.md` line), since `docs/`
itself does already exist here (`docs/INSTALL.md`) and that location does no
harm. Flagging this rather than silently either fabricating a shape-gate pass
or silently writing the report somewhere the brief didn't ask for.

One more pre-existing, out-of-scope observation: `research-scrapes/axe-rules.md`
is committed in `9fdcaa2` even though the *original* S0 build brief
(`CURSOR-TASK.md`, also committed in that WIP commit) says it is "a reading
index ONLY — never commit it". Not touched — outside this session's three
fixes, and removing a file I don't have context on risks losing something
the terminated agent needed.

## What was already fixed (verified, not redone)

Read `git diff --stat main...HEAD`, the code, and the terminated agent's own
scratch reproduction scripts (`repro-fix1.ts`, `repro-fix2.ts`, `repro-fix3.ts`,
`schema.ts.fixed`, `before-*.log` — left behind in this session's scratchpad
from its earlier run, timestamped ~14:22–14:36 the same day) before changing
anything.

- **FIX 1 (schema fail-open on typos) — COMPLETE.** `packages/skills/src/schema.ts`:
  every nested `z.object` (`SkillSourceSchema`, `SkillClaimSchema`,
  `SkillAntiPatternSchema`, `SkillAppliesToSchema`) and the top-level
  `SkillSchema` all carry `.strict()`; `atNotes` / `testableClaims` / `lore`
  are required arrays, no `.default([])`. `schema.ts.fixed` in the scratchpad
  is byte-identical to the committed file. `packages/skills/test/format-loader.test.ts`
  already carried a 6-test "schema strictness (FIX 1)" block covering the
  refuter's exact typo, an unrelated top-level typo, nested typos in both
  `sources[]` and `antiPatterns[]`, a correctly-spelled empty list still
  being accepted, and plain omission (no typo) also failing. Not redone.
  Independently re-verified in this session by mutating `SkillSourceSchema`
  alone (dropping just its own `.strict()`, leaving the top level strict) —
  exactly the nested-object-stays-permissive shape this task named as the
  most worrying way to fake this fix — and watching the nested-typo test go
  red, then restored.

- **FIX 2 (unescaped skill content impersonating prompt structure) —
  mechanism COMPLETE, tests were MISSING.** `packages/skills/src/render.ts`
  already had `neutralizePromptSyntax` (escapes line-initial `#` runs, 3+
  backtick runs, 3+ `<` runs — the whole family, not the three literal
  strings the report's payload used) wired through `sanitizeSkillForRender`
  into `renderSkillBody`, with a long, carefully-argued header comment
  defending render-time escaping over parse-time rejection. The terminated
  agent's last words ("rebuild and re-run the reproduction script for FIX 2")
  matched a `repro-fix2.ts` in scratch that used structural (not substring)
  checks and was never re-run after the rebuild it asked for. No test in the
  repo exercised `neutralizePromptSyntax` / `renderSkillBody` /
  `renderSkillsSection` at all — confirmed by grepping the whole tree for
  its only call sites (`render.ts` itself, `index.ts`'s re-export). This
  session added the missing tests; see below.

## What this session added

**FIX 2 tests** (mechanism unchanged):
- `packages/skills/test/render.test.ts` (19 tests) — `neutralizePromptSyntax`
  unit behaviour (heading/backtick/angle-run escaping, 2-char runs correctly
  left alone, content preserved either side of an escape); the refuter's
  exact payload through `renderSkillBody`/`renderSkillsSection`; class-level
  variants (`## FILES IN SCOPE` instead of `## OUTPUT`, ` ```json ` instead
  of ` ```wcag-patch `, a skill-authored `<<<SKILLX` racing `skillFence`'s
  own token growth); and the "legitimate skill discussing the patch format"
  case the task asked to defend explicitly.
- `packages/fix-agent/test/skills-security.test.ts` (3 tests) — the same
  payload through the *actual* seam production uses
  (`buildPromptWithSkills` → `renderFixPrompt`), asserting the genuine
  `## OUTPUT — read this twice`, ` ```wcag-patch `, and `<<<TICKET` lines
  each still appear exactly once in the full prompt with a forged skill
  loaded, and that `skills: 'off'` produces a prompt byte-identical to no
  skill existing at all.

**Mechanism defended, not just pinned to the three literals shown**: every
assertion in both files is either a line-exact match, a whole-string-run
count, or a same-shape-but-different-marker variant — never
`.includes('## OUTPUT')` on its own, which false-positives on the escaped
`\## OUTPUT` (still contains that 11-character substring one character in).
Hit this exact pitfall once while writing `skills-security.test.ts`'s first
draft (naive `.split(needle).length` counted the escaped line as a second
match), fixed it to line-exact counting, left a comment naming the mistake so
the next reader does not repeat it.

**FIX 3 (phase5-fallback's silent skills-on) — was untouched, now done.**
`eval/fix-agent/phase5-fallback.mjs`'s `createCursorFixProvider({ sources })`
call had no `skills` key, so `resolveSkillsMode` defaulted it to `'on'`
(`packages/skills/src/mode.ts`). Two of its ten tickets — DMSMVR-4584
(`pattern:dialog-focus-management`) and DMSMVR-5192
(`pattern:composite-arrow-boundary`), confirmed by reading `TICKETS` in that
file — match the committed `dialog-modal-focus` skill's `appliesTo.ruleKeys`
(confirmed against `format-loader.test.ts`'s own loader test). LEARNING.md
§6 names this harness the permanent baseline ("10/10 phase5-fallback stays
the baseline forever"); §4 states the measurement discipline as "skill
presence the only variable". Added:

- `skills: 'off'` at `eval/fix-agent/phase5-fallback.mjs`, with a comment
  citing LEARNING.md §4/§6 and naming both affected tickets.
- `skills: 'on'` at `eval/fix-agent/smoke.mjs`'s call (same package, a gated
  one-ticket live-`cursor-agent` integration smoke test, not a baseline) —
  pinned explicitly rather than left on the implicit default, with a comment
  explaining *why* `'on'` is the deliberate choice there and not a bug: the
  smoke test's whole point is "does the real prompt work against the real
  binary", and the real prompt in production includes skill injection.
- `packages/fix-agent/test/eval-skills-pin.test.ts` (9 tests) — a **static
  source audit**, not a runtime one (both real scripts are off-limits to
  execute per this session's rules: `phase5-fallback.mjs` spawns
  `cursor-agent` and writes result files, `smoke.mjs` needs a live
  credential). Walks every `.mjs`/`.js`/`.ts` file under `eval/` (`probe/`
  does not exist on this branch — asserted, not assumed) with a
  paren-balanced, string/comment-aware extractor (a naive fixed-width slice
  breaks on the first real call site: `sources: (req) => ({ ... })` carries
  its own parens) and fails on **any** `createCursorFixProvider(` call whose
  argument object omits `skills:` — not only the one file the report named.
  Also pins the two known files' exact values (`'off'` / `'on'`) so a silent
  flip is caught, and confirms `eval/skills/ab.mjs` never calls
  `createCursorFixProvider` at all (it renders both `'on'` and `'off'`
  explicitly via `buildPromptWithSkills` on every run, so it was never at
  risk of this class of bug).
- Left alone, deliberately: `packages/fix-agent/src/loadable.ts:87` also
  omits `skills` — but that is the actual `wcag run --fixer` product wiring,
  where "load skills by rule key, on by default" is the intended behaviour
  (`mode.ts`'s own doc comment: "product default"), not an eval harness. The
  new audit test is scoped to `eval/`+`probe/` only, on purpose, so it does
  not flag correct product code as a bug.

## Mutation verification (reproduce → red → fix → green, for all three)

For each fix: broke it, ran the relevant suite, confirmed the new test(s)
failed for the right reason, restored the fix, rebuilt where the change
crossed a package boundary, confirmed green again. `git diff --stat` on the
mutated file was empty after every restore (byte-identical to the committed
version).

| Fix | Mutation | Tests that went red |
|---|---|---|
| FIX 1 | Dropped `.strict()` from `SkillSourceSchema` only (nested, not top-level) | 1: "defends nested objects too: a typo inside sources[]" |
| FIX 2 | `renderSkillBody` used `rawSkill` instead of `sanitizeSkillForRender(rawSkill)` | 8 in `render.test.ts` (all payload/variant tests; the 11 primitive-level `neutralizePromptSyntax` tests and the "parseSkill accepts" test correctly stayed green — they don't route through this line) + 2 in `skills-security.test.ts` (the "skills off" control correctly stayed green) |
| FIX 3 | Removed `skills: 'off'` pin from `phase5-fallback.mjs` | 2 in `eval-skills-pin.test.ts` (the class-defence test and the file-specific pin test) |
| FIX 3 | Removed `skills: 'on'` pin from `smoke.mjs` | 2 in `eval-skills-pin.test.ts` (same two) |

## Gates

Baseline (this branch, before any repair work — matches `SESSION-REPORT.md`
at the worktree root, and the terminated agent's own `before-*.log`s in
scratch): **1416** tests.

State at the start of this session (`9fdcaa2`, FIX 1 code + its 6 tests
already present, FIX 2 mechanism present with zero tests, FIX 3 untouched):
build clean, typecheck clean, **1422** tests (1416 + FIX 1's 6).

State after this session (FIX 2 tests added: 19 + 3; FIX 3 done: 9 tests + 2
one-line pins):

```
pnpm build            clean, all 19 workspace projects
pnpm typecheck         clean, all 19 workspace projects
pnpm test              1422 + 19 + 3 + 9 = 1453 tests, all passing
```

Per-filter gates the task named:

```
pnpm --filter @wcag-bot/skills test        41 passed  (16 + 19 new + 6 calibrate-dialog carried over — see note)
pnpm --filter @wcag-bot/fix-agent test     120 passed (108 + 9 new + 3 new)
pnpm --filter @wcag-bot/assertion-spec test  34 passed (untouched this session — scope.ts is off-limits)
pnpm test                                  1453 passed, 0 failed
```

(`@wcag-bot/skills`' 41 = 16 pre-existing `format-loader.test.ts` incl. FIX 1's
6 + 19 new in `render.test.ts` + 6 `calibrate-dialog.test.ts`, i.e. 10 + 6 +
19 + 6.)

No existing test was weakened or had an expected number changed. No test
count dropped anywhere. `git diff --check` clean throughout.

```
node scripts/check-repo-shape.mjs    NOT RUN — script does not exist on this branch (see note above)
node scripts/check-doc-links.mjs     NOT RUN — script does not exist on this branch (see note above)
```

## Files touched this session

- `eval/fix-agent/phase5-fallback.mjs` — `skills: 'off'` pin + comment.
- `eval/fix-agent/smoke.mjs` — `skills: 'on'` pin + comment.
- `packages/skills/test/render.test.ts` — new (FIX 2 tests).
- `packages/fix-agent/test/skills-security.test.ts` — new (FIX 2 end-to-end).
- `packages/fix-agent/test/eval-skills-pin.test.ts` — new (FIX 3 audit).
- `docs/history/sessions/2026-08-15-skills-repair.md` — this file.
- `docs/INDEX.md` — new, one line added for this report.

Not touched: `packages/skills/src/schema.ts`, `packages/skills/src/render.ts`
(both restored byte-identical after their mutation checks),
`packages/a11y-verify/**`, `packages/gate0/**`, `packages/runner/**`,
`packages/assertion-spec/src/scope.ts`, `packages/ledger/**` /
`packages/dossier/**` / `packages/driver/**` / `packages/job-report/**`
(none of the last four exist on this branch), `scripts/**` (does not exist
on this branch), `CLAUDE.md`, root `package.json`.

## Anything unverified

- The live-model A/B delta (skills on vs off, first-attempt success /
  attempts / wall-clock) is still pending, unchanged from the original S0
  build — this session did not run `cursor-agent` against anything, per its
  own rules.
- `research-scrapes/axe-rules.md` being committed contrary to the original
  S0 brief's own instruction not to — flagged above, not resolved.
- The repo-shape scripts referenced by this session's task brief could not
  be run because they do not exist on this branch (see note above) — this is
  a statement about the branch's age relative to `main`, not a claim that
  the shape is fine by some other measure.
