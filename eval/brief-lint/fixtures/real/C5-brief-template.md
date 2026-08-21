# C5 — Brief template + boilerplate lint (the precondition for the headless driver)

## Situation
This repo drives all implementation through `cursor-agent` briefs. The format was learned the
expensive way and is written down in **CURSOR-PLAYBOOK.md §4**, whose template you should read
first — it is the specification for this ticket.

**TICKET-CALIBRATION.md §9 lever 4** promotes that template from a convention into an artifact,
because a headless per-ticket driver *cannot write bespoke essays*. Its exact words:

> **Template the briefs — ENDORSED as an enabler.** Direct saving is small (~0.1M/ticket); the
> real value is that a headless driver cannot write bespoke essays — templates are a
> precondition for lever 1 — and standing rules (CRLF, ownership fences, gate lists) stop being
> memory-dependent. Guardrail: two fields stay **mandatory-bespoke** — the
> failure-mode-I-fear line (the playbook's measured highest-leverage line) and
> what-NOT-to-touch — lint-rejected when they match template boilerplate.

The measured fact behind the guardrail, from CURSOR-PLAYBOOK.md §4: *"Always name the failure
mode you fear. It is the single highest-leverage line in the brief."* And SESSION-REPORT-cost-critique.md
§3 item 5 lists that line on the **do-not-cut** list: templating it away "re-buys defects
downstream where they cost refute rounds or human comments."

So the template must make everything else mechanical **while making those two fields impossible
to leave generic.**

## What to build
1. **`scripts/brief/template.md`** — the canonical brief template, derived from CURSOR-PLAYBOOK.md §4 with placeholders for the mechanical sections. It must carry the playbook's eight standing rules verbatim as a fixed block (including `git diff --check` clean and the CRLF rule), the gates block, and the deliverable block.
2. **`scripts/brief/render.mjs`** — renders a brief from a JSON/JS input object. Mechanical fields (id, title, situation, what-to-build items, gate list, ownership fences, deliverable path) come from data. Standing rules come from the template.
3. **`scripts/check-brief.mjs`** — the lint. Given a rendered brief file it must **exit non-zero** when: the `## The failure mode I am most worried about` section is missing, empty, or matches template boilerplate; the `## What NOT to do` section is missing, empty, or matches boilerplate; any required section heading is absent; a placeholder token survived rendering (an unsubstituted `<...>` or `{{...}}`). "Matches boilerplate" must be more than an exact-string check — a brief that changes one word of the template's example sentence is still boilerplate. Pick a defensible similarity test, state the threshold you chose **and the measurement that justifies it** in your report, and make the threshold a named constant, not a magic number buried in a condition.
4. **Tests** — a real test file wired into the repo's existing test runner (vitest; see any `packages/*/test/*.test.ts` for the pattern; if a root-level `scripts/` test needs a home, put it wherever the repo's conventions already put non-package tests, and say where in your report). At minimum: a good brief passes; a brief with a boilerplate failure-mode line fails; a brief with a one-word-changed boilerplate line **also** fails; a brief with an unsubstituted placeholder fails; a brief missing `## What NOT to do` fails.
5. **Prove it against reality, not fixtures.** Run your lint against the four briefs actually in use this session — they are in `/private/tmp/claude-502/-Users-Shared-sv-kubernetes/00145909-4c7d-4278-bc8b-6c9205e86a9a/scratchpad/briefs/`. All four should pass (they are hand-written and bespoke). Then round-trip: express **this brief** (C5) as template input, render it, and diff the rendered output against this file. Report what the template could not express. That gap list is the most valuable thing this ticket produces — it is the evidence for whether a driver can actually author briefs.

## What NOT to do
1. **Do not create any file at the repository root.** No root `SESSION-REPORT-*.md`, no root `*.md`. A concurrent job is moving every root markdown file into `docs/`, and a shape gate will fail on a stray root file.
2. Do not touch `packages/**` at all. Other jobs own every package right now.
3. Do not modify `CURSOR-PLAYBOOK.md` or any existing `*.md` in the repo. Read it; do not edit it.
4. Do not add npm dependencies. Node's standard library is enough for this.
5. Do not rewrite or reorganize `scripts/` — only add files.

## The failure mode I am most worried about
**A lint that cannot fail on the case it exists for.** The whole guardrail is "lint-rejected when
they match template boilerplate." If your similarity check is an exact-string comparison, then a
driver that pastes the template's example and changes "silently passes" to "quietly passes" sails
through — and the one measured highest-leverage line in this repo's entire brief format has been
genericized while a green check says otherwise. Write the one-word-changed test **first** and
watch it fail before you make it pass.

The second shape: a lint that is so strict it rejects real hand-written briefs. That gets it
disabled within a day, which is the same outcome as not having it. This is why step 5 runs it
against four real briefs — if it flags them, your threshold is wrong, and the fix is the
threshold, not the briefs.

An honest report saying "my similarity test catches N of the 5 boilerplate variants I tried, and
misses these 2, here they are" beats a claim of completeness.

## Gates — all must pass
1. ```
2. node scripts/check-brief.mjs <each of the four real briefs>   # all exit 0
3. pnpm test                                                      # nothing else regresses
4. pnpm typecheck
5. ```

If a test that already existed fails, that is a finding: report it, do not edit it to go green.

## Standing rules

1. Tests assert measured numbers exactly. A moved number is a finding, never a test to relax.
2. An admitted gap beats a fake pass. A check that cannot fail is worse than no check.
3. Fail closed on anything unverifiable, with a typed refusal carrying evidence.
4. Do not weaken an existing test to make a new one pass.
5. Cross-platform: no `.pathname`-as-path, no Unix-only shell tools, handle CRLF.
6. `git diff --check` must be clean before you commit — no trailing whitespace. Verify it.
   In a target repo, also run `node scripts/check-diff-hygiene.mjs --repo <repo> --base <base ref>`
   and clear every FAIL. Line-ending churn and a whitespace-inflated diff are not style: they
   re-render untouched lines as authored, and that has already cost a human review round.
7. No `git stash`, no rebasing, no touching other branches. Commit on the current branch. Do not push.
8. State what you could not verify. An unverified claim presented as fact is the worst outcome.
9. Match the host repo, not your own style. Read 2–3 neighbouring components and their tests
   first — **and check the neighbour is not stale.** A prop a neighbour still uses can be
   deprecated; MOS-1850 forwarded an accessible name through MUI's `inputProps` because
   `RadioButton` does, and twelve other files in the same package already used `slotProps`.
10. Minimal diff. Touch only files the defect requires. A change to shared types or a second
   component needs explicit justification in the evidence bundle.
11. Comments follow the host's own practice. Add one only where the codebase already comments
   that sort of thing, or where the change touches critical functionality. Never to explain
   yourself to your reviewer — that belongs in the evidence bundle. Never comment out code.
12. Tests only on functional change. New behaviour → test it. Unchanged behaviour → no new test.
   Update an existing test only when the change genuinely breaks it.

## Deliverable
`scripts/brief/template.md`, `scripts/brief/render.mjs`, `scripts/check-brief.mjs`, tests, plus a
report at **`docs/history/sessions/2026-08-15-brief-template.md`** (create the directories; this
path is deliberate — the repo is mid-reorganization and reports live there now).

The report must contain: verbatim gate output; the similarity threshold and the measurement
justifying it; the boilerplate variants you tried and which ones your lint caught; the
round-trip gap list from step 5; and an explicit **"what I could not verify"** section. Commit on
the current branch. Do not push.
