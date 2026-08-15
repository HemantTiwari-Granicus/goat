# Handoff — SUPERSEDED

> **Read [docs/roadmap.md](../roadmap.md).** It is the current handoff: what to run, what to build next, and
> what is honestly broken.
>
> **This file is stale as of 2026-08-12** and kept only for its history. Everything it lists as pending
> is done: G5 is built (ADR 0002 resolved), G3/G4 have been adversarially reviewed, and the defect list
> below was closed across eight review rounds. Do not plan from it.

Written 2026-08-12 at the end of a long session. Everything below is actionable without that
conversation. Start a new chat in `/Users/shrinivas.shah/goat` and `CLAUDE.md` loads automatically.

**Orientation, in reading order:** `CLAUDE.md` (constraints, traps, invariants — read fully, it is short)
· `docs/calibration.md` (where quality actually stands) · `docs/backlog-triage.md` (what the real Jira backlog says)
· `docs/plan.md` §2–3 (why no screen readers) · `docs/architecture.md` §4 (the IR) · `docs/decisions/`.

---

## 0. DO THIS FIRST — the repo has zero commits

`git init` was run; **nothing has ever been committed.** Five packages, 149 tests, four research
documents, two vendored corpora and ~50 minutes of agent analysis exist only as untracked files. One
`rm -rf` and it is gone.

```bash
cd "/Users/shrinivas.shah/Wcag bot"
git add -A && git commit -m "WCAG oracle: gates G1-G4/G6/G7, Gate 0, ACT calibration passing"
```

Check `.gitignore` covers `node_modules/`, `dist/`, and decide deliberately about
`packages/act-corpus/data/cases/` (1,134 files, ~4MB) — it is a *pin*, so committing it is defensible,
but say so on purpose rather than by accident.

---

## 1. ~~Audit every `engineRule` template~~ — DONE 2026-08-12

Found **4 of 17 delegating to axe rules that never fire**: `e6952f`/`3ea0c8` (`duplicate-id`, which axe
ships *disabled* — deprecated with WCAG 2.2's removal of SC 4.1.1), `307n5z`
(`presentation-role-conflict` reports every failing case inapplicable) and `d0f69e`
(`th-has-data-cells` only ever returns `incomplete`). All four retired to `KNOWN_ENGINE_GAPS`.

Coverage 31.9% → **28.1%**; abstention on failures 22.0% → **13.2%** (half of run 5's abstention was
these templates declining to decide anything). False-PASS still **0.00%**, now over 106 cases.

`scripts/audit-engine-rules.mjs` is the measurement; `test/engine-rules.test.ts` is the standing guard
(17 tests, 0.7s), and it was verified to fail by reintroducing a `duplicate-id` template.

**Why five runs of a false-PASS gate never saw this:** a rule that never fires *abstains*, and
abstention is safe at the verdict. It is a coverage lie, not a safety failure — and only the safety
column was being watched. Worth generalising: **the metric you gate on is the only one that gets
audited.** Ask what a defect would look like in the columns nobody is reading.

Two traps recorded in `CLAUDE.md`: rule *existence* is not rule *enablement* (axe ships 9 rules
disabled but lists all 105), and the `axe-core` on the import graph (4.13.0) is not the axe that runs
(4.12.1, bundled inside `@axe-core/playwright`).

---

## 2. G3 and G4 have never been exercised by calibration — now the largest hole

No Gate 0 template emits `announcement` or `aria-at` assertions, so the 0.00% false-PASS figure covers
neither gate. Both have unit tests; neither has corpus evidence.

**Do:** add templates that emit `aria-at` assertions for APG-pattern rules, then re-run
`calibrate-full.mjs`. Expect it to find defects — every previous expansion of scope has.

---

## 3. Known defects, none currently reachable through `verify()`

Listed in `CLAUDE.md` under "Open defects". In rough priority:

- **CDP does not pierce shadow roots** while Playwright's locator does, so G2b reports "no element
  matched" on web components. Safe direction, but a confident lie that sends a fixer to the wrong file.
  Matters a lot if the first adopter uses web components.
- **Focus-visibility samples only the focused element**, so a ring drawn on a child or via an ancestor
  `:focus-within` reads as absent. False-FAIL. A screenshot diff of the focused bounding box would be
  sound where a property sample is not.
- ~~**`computeVerdict`'s `expectedAssertionIds` is optional**~~ — **fixed**: now required. Three test
  call sites were silently skipping the check, which was exactly the exposure.
- **33 of 319 in-scope calibration cases are unscoreable** — the fixture navigates away during
  `page.goto`, mostly `meta refresh`/`meta viewport`. **6 are labelled `failed`**, so they leave the
  false-PASS denominator silently. Same shape as the defect that corrupted run 4. It also misattributes:
  read through calibration `bc659a` looks like 3-of-4 detection, but measured against axe directly it is
  4 of 4 — a fix aimed at the engine would have hit the wrong layer.
- **False-FAIL is 8.9%** in calibration. Cheap by the gate's definition, real reviewer friction at volume.
  All 11 are unchanged from run 5; the rate rose only because the denominator shrank.
- `calibrate-full.mjs` still imports `pathToFileURL` after switching to HTTP. Trivial.

---

## 4. G5 is blocked on a decision, not on effort

`docs/decisions/0002-fingerprint-identity-blocks-g5.md`. axe node identity is positionally unstable — adding
any sibling renumbers `:nth-child` and changes the fingerprint of every finding in that container, so a
regression gate built on it produces either a false-FAIL storm or a false-PASS depending only on how the
diff is written.

**The measurement that unblocks it:** IBM Equal Access ships `getDiffResults`/`assertCompliance` keyed on
xpath + ruleId. Attack it with the same sibling-insertion test. If xpath breaks the same way, build
content-addressed identity (element's stable attributes + accessible name + rule id) with rule-level
counting as the backstop.

This matters more than it looks: research puts **~30% of LLM patches introducing new violations**, so G5
is the gate guarding the most common failure mode. Do not write a fixer before it exists.

---

## 5. Then Phase 1 — codemods, no model involved

`packages/act-corpus/data/derived/codemod-backlog.json` holds all 35 CODEMOD-tier ACT rules ranked by
frequency × ease, each with a concrete transform. `codemod_table.md` is the readable version. Start with
`b5c3f8` (html lang), `e086e5` (form labels), `afw4f7` (contrast), `5f99a7`/`674b10` (ARIA validity).

Two carve-outs already decided: **contrast codemods always change a brand colour** — auto-generated PR
with design sign-off, never auto-merge; and `23a2a8` (missing alt text) **stays human** despite being the
most common failure in the wild, because a wrong "decorative" call silently hides real content.

---

## 6. Only then: Gate 0's model path, the fixer, the loop, the MCP server

`compileFromRule` handles the deterministic half. The model's job is narrower than it first appears —
identify *which* rule and *which* selector a prose ticket means, then hand off to a template. Resist
letting it author assertions directly.

---

## Decisions that need you

1. **First adopter.** `docs/backlog-triage.md` found that **20 of 24 Apex tickets say "confirm when Mosaic has
   implemented"** — the fixes belong in the **sv-mosaic design system**, not Apex. Confirm that, and
   check whether sv-mosaic has Storybook (adoption gate #1 — no component harness, no fix loop).
2. **Backlog size.** The deck's "63 open" does not reproduce against any Jira query. `labels = wcag`
   gives 148 total / 60 open across 12 projects, with no MOS or GUB at all. Settle the label taxonomy
   before anyone sizes the programme.
3. **Product shape** — internal, sellable, or OSS. Does not block anything before Phase 3; decides
   multi-tenancy and packaging.
4. **The optional quarterly real-AT pass** over the ~40 pattern library (PLAN §8). In or out.

---

## How to work in this repo

Earned the hard way over three adversarial review rounds — 37 defects, 25 of them false-PASSes:

- **Run an adversarial reviewer after every gate.** Prompt it to *refute*, demand executed
  proof-of-concepts, and give it the prime directive: never report PASS for something not actually
  checked. Every round found real false-PASSes in code that had passing tests. Round 3 caught a
  regression where a shared helper silently bypassed a guard a previous round had fixed.
- **`pnpm build && pnpm test`.** Tests import the built `dist/`, so a `src` edit in a dependency package
  is invisible until rebuild. Two apparent failures in round 3 were stale builds.
- **Tests green is not evidence.** All 25 false-PASSes were green when written.
- **Assert measured numbers exactly.** If one moves, that is a finding to investigate, not a test to relax.
- **Abstain rather than guess.** Every INCONCLUSIVE path in this codebase exists because an earlier
  version called "I did not look" a pass.
- **Look at the output before believing it.** Calibration's first run reported 99.1% false-FAIL and its
  fourth hid 10 unscored failures behind navigation errors. Both looked like results.

---

## State

166 tests green · typecheck and build clean · Phase 0c passing at 0.00% false-PASS over 106 known-failing
cases, 28.1% corpus coverage.

Read the middle column, not the left one — "done" and "verified" are different claims, and this project
has already shipped 25 false-PASSes that were green when written.

| Package | Built | Evidence behind it |
|---|---|---|
| `act-corpus` | Vendored — 1,134 cases + assets, 91 rules, 35-rule codemod backlog | It *is* the evidence |
| `aria-at-data` | 40 patterns, 395 P1 assertions, per-assertion gate routing | Unit only. **Routing undercounts — 76 of 395 need CDP, not 56** |
| `assertion-spec` | IR, zod validation, tamper-evident hash | Unit only. Two schema-valid no-ops void their own guards |
| `gate0` | 23 deterministic templates (13 delegating to axe), refuses what it cannot decide | **Corpus-measured, per template, run 6** |
| `a11y-verify` G1/G2a/G6/G7 | Built and adversarially reviewed | Corpus-measured across 319 cases |
| `a11y-verify` G2b | Built and reviewed | Corpus-measured; blind to shadow roots |
| `a11y-verify` G3/G4 | Built and reviewed | **Unit only — zero corpus runs. No template emits their assertion kinds** |
| `a11y-verify` G5 | Not built | **Blocked** — ADR 0002 |

**Stale:** the diagram in `docs/architecture.md` predates the code — it shows G5 as live, no `gate0` package,
and no read-only/mutating gate split. Replace it before trusting it.
