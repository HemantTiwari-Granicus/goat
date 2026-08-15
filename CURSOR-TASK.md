# TASK: Build phase S0 — skill format, loader, and the first skill (dialog/modal focus management)

You are working in a dedicated git worktree on branch `learn/S0-skills`. Base commit b1c6f0c, main is green.

## Read first, in this order (do not skip)
1. `CLAUDE.md` — repo rules. They are binding.
2. `LEARNING.md` — the full plan. You are building **only the S0 row of §7**. §0 and §4 (entire) constrain the design; §8 decision 4 sets the review bar.
3. `skills/research/edgecases.md` and `skills/research/UNIQUE-CASES.md` — the seed research, already placed in this worktree. `research-scrapes/axe-rules.md` is a reading index ONLY — never commit it, never restate axe data from it.
4. `packages/fix-agent` — the cursor-provider fix prompt renderer and its `MAX_PROMPT_BYTES` budget; `PatchProvenance`/`FixAttempt` types (skill ids ride provenance).
5. `packages/aria-at-data` — vendored ARIA-AT; a skill imports from it and never restates it.

## Setup
- Run `pnpm install` (worktree has no node_modules; pnpm store is warm).
- Confirm baseline green BEFORE any change: `pnpm -r build && pnpm -r typecheck && pnpm -r test`. Record totals in SESSION-REPORT.md.
- First commit: adopt `skills/research/edgecases.md` + `skills/research/UNIQUE-CASES.md` byte-identical (they are the user's research; do not edit them).

## Scope — S0 exactly (LEARNING.md §7)
1. **Skill file format**: one file per skill under `skills/`, fields per §4 anatomy — `appliesTo` (rule keys + optional fingerprint patterns), `sources` (normative, each with retrieval date), `guidance` (≤8 KB), `antiPatterns`, `atNotes`, and `testableClaims` vs `lore`, explicitly labeled. Human-reviewed like code — include a review-status header marking the skill DRAFT pending human review (the user reviews 2026-08-14/15).
2. **Rule-key loader**, deterministic, prompt-budget aware: loads skills by rule key (`pattern:*` and named hard `act:*` keys) into the FIX PROMPT only, under the existing `MAX_PROMPT_BYTES` budget; skills truncate before the ticket or failing assertions ever do. Off for classes the codemods own (§4: labels, names, lang, viewport get no skill — dead weight).
3. **Provenance**: a patch authored with skills in the prompt records the skill ids (ride the existing PatchProvenance field per LEARNING.md's closing note).
4. **The first skill**: dialog/modal focus management (the 5192 + 4584 class), DISTILLED from UNIQUE-CASES §4.1–4.3 (Popover ≠ dialog; inert-then-restore-focus ordering; native showModal Tab-to-chrome) and the relevant edgecases.md sections (modal trap required / Escape / initial focus; aria-hidden on focusable subtree). Verify every claim against the normative sources §4 names (WAI-ARIA, APG, HTML-AAM, vendored ARIA-AT). `antiPatterns` entry #1 is 5192's second-keyboard-handler. Time-sensitive claims re-checked or marked lore per the research files' own §10 limits.
5. **Fixture calibration for testable claims**: follow the repo's existing calibration idiom (see how a11y-verify/act-corpus calibrate) — each testable claim gets a fixture that the oracle can decide; lore is kept but labeled, never calibrated.

## Hard invariants (violating any of these = the work is rejected)
- **The oracle is skill-blind (§0/§4).** `a11y-verify`, `gate0`, the compiler, and runner control flow load NO skill, ever. A wrong skill may waste a model attempt; it must be structurally unable to cause a false PASS. Prove with grep in the report.
- Skills enter the fix prompt as fenced DATA under the existing `<<<TICKET`-style idiom (§5) — never as instructions outside the fence.
- Deterministic loader: no timestamps, no randomness, byte-reproducible prompt rendering for a given ledger-less run.
- Do NOT edit LEARNING.md or existing tests' expectations. If an existing test seems wrong, STOP and record it as an open question.
- Do NOT build ledger/recall pieces (that is L0/L1, running in a parallel worktree). If you need a seam they own, note it in the report instead of building it.

## Exit criterion (from §7)
Measured delta on 4584/5192 with skill on vs off requires live model runs — if that cannot run here, build the on/off toggle (explicit flag, off by default is NOT required here — skill loading is deterministic by rule key; the A/B toggle exists for measurement) plus the comparison harness entry point, cover the loader and format with unit/fixture tests, and record "live A/B pending" in the report. Patch provenance recording skill ids must be covered by a test.

## Gates (all must be green before you finish)
```
pnpm -r build && pnpm -r typecheck && pnpm -r test
```
New code ships with its own vitest tests in the owning package's existing test layout.

## Deliverable
- Small logical commits on `learn/S0-skills`. Never touch `main`. Never push. Never modify files outside this worktree.
- `SESSION-REPORT.md` at the worktree root: what was built and where, baseline vs final gate totals, the skill-blind grep proof, distillation notes (which claims verified against which normative source; which demoted to lore), open questions, anything left for live runs / human review.
