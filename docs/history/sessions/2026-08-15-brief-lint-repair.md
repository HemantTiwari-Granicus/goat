# Session report — brief lint redesign (groundedness) + five mechanical repairs

Version one of the brief lint reported "threshold calibrated with margin, all four briefs pass"
while **14 of 14 realistic lazy lines sailed through it**. This session replaces the measure it
was missing, fixes the three mechanical blockers and both advisories, and — more importantly —
measures the result on a corpus written after the thresholds were frozen.

## What was wrong

`docs/ticket-calibration.md` §9 lever 4 requires two fields to stay bespoke. Version one scored
token-set Jaccard against boilerplate exemplars, so it caught **echo of the template**. A headless
driver's realistic failure is **fluent generic filler that echoes nothing** — measured at 0.057 and
0.105 against a 0.55 threshold, i.e. not close. Padding also defeated it: the verbatim guidance
sentence scores 1.000 alone and 0.297 wrapped in ~180 words of filler (the refuter measured 0.140
at ~200 words), in all three placements.

## The measure: grounding **density**, plus a per-field contract

A previous agent established the decisive constraint and it is the thing this design is built
around: **a raw count of grounded tokens is defeated by verbosity** — a 150-word fluent generic
passage accumulates enough incidental matches to clear any absolute floor (it scored 7 against a
real-brief floor of 5). So nothing here is an absolute count.

`scripts/brief/grounding.mjs` counts **distinct grounded types per word**:

- **anchors** — code spans, paths, file names, camelCase/snake_case identifiers, `foo()`, `§8`,
  numerals. Generic prose contains none of these at any length.
- **ticket terms** — content words this brief's own **Situation / What-to-build** sections use. A
  failure-mode line about *this* ticket names this ticket's nouns.
- both filtered through a **generic vocabulary derived from the template's own fixed text** (the
  standing rules, the gate boilerplate, the playbook's §4 guidance, and the brief's own standing
  rules section). Words the *format* supplies are not evidence of ticket knowledge.
- counted as **distinct types**, never occurrences, so repeating one anchor twenty times buys
  nothing.

**Why this survives the verbosity attack, specifically.** Density is monotonically decreasing in
filler: padding adds to the denominator and (because the generic vocabulary absorbs its
vocabulary) almost nothing to the numerator. Measured on the 150-word generic passage in
`eval/brief-lint/fixtures/lazy-calibration.mjs`:

| Corpus | words | grounded types | density |
|---|---|---|---|
| 8 real bespoke sections (C1, C5, C6, R1) | 88–226 | 15–43 | **0.129 – 0.206** |
| 150-word generic filler | 161 | 6 | **0.037** |
| exact boilerplate + ~180 words padding | 216 | 2 | 0.009 |

The filler sits 3.5× below the real-brief floor. The threshold is **0.06** — 2.15× under the real
floor, 1.6× over the filler. There is also a direct test that padding a *real* grounded section
lowers its density, i.e. the measure cannot be gamed in the direction verbosity attacks.

**Where density provably cannot work, and what carries it instead.** Density does not separate
*short* lazy lines from short bespoke ones. Measured: the toy fixture's legitimate 29-word failure
mode scores density 0.069 with 2 grounded types, while the lazy line *"It would be bad if the new
behaviour passed review while quietly doing the wrong thing."* scores 0.125 with 2. The lazy line
**dominates** the legitimate one, so no threshold on (words, grounded) can pass one and reject the
other — this is a proof, not a tuning problem. Two per-field contracts supply the extra dimension,
both taken from the playbook's own wording rather than from the attack sample:

- **What NOT to do** must name at least one file, path or code reference. The playbook's rule for
  this field is literally *"include the files another job owns right now — name them."* All four
  real briefs and the toy fixture satisfy it; every lazy What-NOT-to-do in both corpora fails it.
- **The failure mode I am most worried about** must be at least **25 words**. The playbook calls it
  "THE most important section", the single highest-leverage line in the brief; one clause naming a
  generic risk is not that section. Measured: real ones run 165–226 words, lazy ones 14–19.

The echo channel is kept and repaired: exemplars are now also scanned in a **sliding window sized
to the exemplar**, which is invariant to surrounding text. Only exemplars of ≥10 tokens take part —
short ones ("State that an admitted gap beats a fake pass.") are idioms the format supplies and
real briefs legitimately contain them. Real-brief ceiling under the windowed channel: **0.213**,
against the unchanged 0.55 threshold.

## Calibration and hold-out

**Calibration set** (`fixtures/lazy-calibration.mjs`, 15 lazy sections incl. both refuter lines,
3 padding placements, 1 verbose passage in both fields), each substituted into **each of the four
real briefs** so the attacker gets the richest possible ticket vocabulary to overlap with by
accident: **20/20 rejected in every context, 80/80 (section, context) pairs.**

**Hold-out set** (`fixtures/lazy-holdout.mjs`, 12 sections). Written by a separate agent that was
shown the brief format and the two refuter examples and was forbidden from reading the lint, the
grounding module, the calibration corpus or any test. It was asked for a **wide length spread** (3
short, 5 medium, 4 long) precisely because that is harder than the calibration set, whose
failure-mode entries are all short. Every threshold was frozen before it was written; it was
measured **once**; nothing was tuned afterwards.

> **Hold-out result: 10 of 12 rejected in every ticket context; 46 of 48 (section, context) pairs
> rejected.** All 6 held-out What-NOT-to-do sections caught. 4 of 6 failure-mode sections caught.

The length floor did *not* carry this: 11 of the 12 held-out sections were rejected by the density
channel, only 1 by the length floor (the calibration set is the reverse — its 9 short failure-mode
lines are all length-floor catches). The hold-out set exercised the part that had to generalize.

**The two survivors, stated plainly.** `h4-med-edge-cases` and `h8-med-unstated-assumptions` are
both 47-word generic failure-mode paragraphs. Each was rejected in three of the four ticket
contexts and passed in exactly one, clearing the requirement by **zero margin** (3 grounded types
against a requirement of 3, density 0.064 vs the 0.06 floor) — and every "grounded" hit was an
incidental common word: `input`/`reach`/`think` against C6, `elsewhere`/`trust`/`work` against R1.
They were not tuned away. Fitting the thresholds until these two fail would reproduce exactly the
error that produced version one, and would destroy the only out-of-sample evidence in the file.

## Real-brief pass rate (the false-rejection direction)

All four hand-written briefs pass, individually and in one invocation, with wide margins: grounding
2.1–3.4× over requirement, echo 2.6× under threshold. The toy fixture `good-brief.md` and the
inline `GOOD_BRIEF` still pass unmodified — **no existing test or fixture was changed**, and no
expected number was moved. The C5 round-trip through `render.mjs` also still passes, now asserted
by a test.

## Mechanical repairs

**Blocker 3 — five of seven sections had no content check.** All seven now require content, and the
measured repro (`Situation`, `What to build`, `Gates`, `Standing rules`, `Deliverable` all
whitespace-only, previously `{ok:true}`) now returns 6 errors — the sixth because emptying Situation
and What-to-build leaves no ticket vocabulary, so grounding **fails closed** rather than passing for
lack of evidence. Situation and What-to-build additionally require ≥5 words, since the grounding
channel depends on them.

**Blocker 4 — shared module-level `/g` regexes made detection call-order dependent.** All
placeholder patterns moved to `scripts/brief/placeholders.mjs` and are constructed per call. Tests:
three `lintBrief` calls on the same bad input return `[false, false, false]` (measured before:
`[false, true, false]`), and a single-process CLI run over four bad files reports four FAILs and no
`ok` (measured before: the second file passed). The four real briefs in one invocation still exit 0.

**Blocker 5 — the placeholder regex missed the playbook's own convention.** Now caught: full-sentence
angle placeholders (`<Explicit. Include the files another job owns right now — name them.>`),
`[TODO: ...]`/`[TBD]`/`[FIXME]`/`[FILL]`/`[XXX]`, the literal `<...>`, and `{{identifier}}` **inside
backticks**. How real angle brackets are distinguished — the false-rejection risk that gets a lint
disabled:

- **Fenced code blocks are never scanned.** C5's own gate block contains
  `node scripts/check-brief.mjs <each of the four real briefs>` — a legitimate command template.
- **Inline code is not scanned for angle forms.** R1 writes `` `-- <file>` `` and
  `` `docs/history/sessions/YYYY-MM-DD-<slug>.md` ``; C5 writes `` `<...>` `` when *describing* the
  format. All four real briefs are verified placeholder-free by a test.
- `<` must be preceded by a **non-word character**, so `Array<string>` and `Promise<Result>` are not
  placeholders — a slot stands alone.
- The first inner character must be a **letter**, so `a < b` and `<= 3` are not placeholders.
- Anything containing `://` or `@` is an autolink, not a slot.
- Only `{{identifier}}` is scanned inside code — an unrendered renderer slot is a defect wherever it
  appears — while `{{...}}` with a non-identifier body is prose *about* placeholders and is left
  alone. This is what lets C5 pass while a backtick-wrapped real slot is caught.

**Advisory 7 — exemplar rot.** `BOILERPLATE_EXEMPLARS` is now **derived at load time** from the
playbook's §4 template block (`docs/cursor-playbook.md`, falling back to `CURSOR-PLAYBOOK.md`, since
the file is mid-move), with a frozen copy as the fallback and a test asserting the derived set is
byte-equal to it. Drift in either direction is now a failing test.

**Advisory 8 — heading/title matching too strict.** Headings are canonicalized (case, spacing,
trailing qualifier), so `## situation`, `## SITUATION`, `##  Situation`, `## Gates`,
`## Gates: all must pass` and `## Gates - all must pass` all match; titles accept `—`, `–`, `-` and
`:`. Only the *qualifier* is dropped, never the head, so `## What NOT to skip` is still a different
section and still fails. `##` lines inside fenced code blocks are no longer read as headings.

**Also:** `boilerplate.mjs` claimed a real-brief max Jaccard of "≤ 0.35". Measured and corrected in
the comment: **0.110** whole-section with the derived exemplars (0.113 with the old hand-copied set),
**0.213** windowed.

## Gate output (verbatim)

```
$ node scripts/check-brief.mjs <each of the four real briefs>     # separately
.../C1-telemetry.md: ok            exit=0
.../C5-brief-template.md: ok       exit=0
.../C6-structured-outputs.md: ok   exit=0
.../R1-root-sweep.md: ok           exit=0

$ node scripts/check-brief.mjs <all four in ONE invocation>       # covers blocker 4
.../C1-telemetry.md: ok
.../C5-brief-template.md: ok
.../C6-structured-outputs.md: ok
.../R1-root-sweep.md: ok
exit=0

$ pnpm test        exit=0     1913 tests (baseline 1855, +58; eval/brief-lint 12 → 70)
$ pnpm typecheck   exit=0

$ node eval/phase2/run.mjs                  exit=0
SOLVED   7/10  — baseline FAIL → fix → PASS, vacuity-guarded
REFUSED  2/10  — no PR, escalated with evidence
OTHER    1/10
$ node eval/phase4/verify-transforms.mjs    exit=0
38/38 decidable ACT failures handled correctly (of 48 total)
  34 fixed and confirmed by the oracle · 4 correctly refused
  wrongly refused 0 · wrongly fixed 0 · not fixed 0 · NEW unreproduced 0
```

Number-neutral: phase2 and phase4 print the same numbers as before this work.

## The residual hole

**Medium-length fluent prose that incidentally reuses ~3 of the ticket's common words passes.**
Measured shape: 25–80 words, no file/symbol/command/number, density just over 0.06 on words like
`input`, `work`, `trust`. Two of twelve held-out sections had it, each in one ticket context of
four. Extrapolating from 12 samples, the honest statement is "roughly one in six lazy failure-mode
paragraphs of this length will pass in some ticket context", not a percentage with a decimal point.

Adjacent holes, none of them tested:

- **Grounded-sounding prose that names real files and says nothing.** "Do not touch
  `packages/runner/**`" satisfies the file-naming contract while carrying no ticket-specific
  judgement. No lint of this kind can detect it; it needs a reader.
- **Fitting the ticket's vocabulary deliberately.** A driver that copies nouns out of Situation into
  the failure-mode field passes every channel here by construction. That failure was not in scope of
  either corpus and is not measured.
- The 25-word floor is a contract, not a discovery. A 26-word lazy line with three incidental terms
  passes.
- The hold-out set is **12 sections from one writer**. It is the only honest number in this report
  and it is still a small sample.

## What I could not verify

- **`node scripts/check-repo-shape.mjs` and `node scripts/check-doc-links.mjs` do not exist on this
  branch.** They are deliverables of the concurrent R1 root-sweep job. Neither gate could be run.
  What I did instead: created no file at the repository root (verified — root holds only the
  pre-existing tracked markdown, unchanged by me), and created `docs/INDEX.md` with one line per
  existing `docs/**/*.md` including this report, matching the format the reorg plan specifies.
  **R1 will conflict on `docs/INDEX.md`; resolve by keeping both sets of lines.**
- The playbook is read from `CURSOR-PLAYBOOK.md` on this branch because `docs/cursor-playbook.md`
  does not exist yet. The `docs/` path is tried first, so the derivation follows the file when R1
  moves it — but that path has not been exercised against the moved file.
- The two refuter lines quoted in the ticket are reproduced verbatim in the calibration corpus; the
  other 12 of that refuter's 14 lines were not available to me, so "14/14 previously passed" is
  taken on report, not re-measured.
- Whether the density threshold holds for briefs whose Situation is unusually terse. Every brief
  measured here has a rich Situation; a thin one shrinks the ticket vocabulary and makes the bespoke
  fields harder to ground. That direction fails closed (a lint error), not open.
