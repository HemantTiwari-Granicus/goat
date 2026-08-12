# Solving 10 real tickets — measured 2026-08-12

Ten closed Apex accessibility tickets, run end to end through the bot. Reproduce the run with
`node eval/phase2/run.mjs`.

A ticket counts as **SOLVED** only if all five hold:

1. a spec exists 2. the **baseline FAILs** (the spec reproduces the reported defect) 3. a
**deterministic transform** — no model — produces a patch 4. the patched page **PASSes** 5. a
**vacuity guard** re-runs the same spec against the untouched baseline and it still FAILs, proving the
PASS was caused by the fix.

| Ticket | Baseline | Fixed | Outcome | |
|---|---|---|---|---|
| DMSMVR-4569 | FAIL | PASS | **SOLVED** | Notes "+" button has no label |
| DMSMVR-4913 | FAIL | PASS | **SOLVED** | Summary toolbar actions lack labels |
| DMSMVR-4195 | FAIL | PASS | **SOLVED** | Focus does not move into the search overlay |
| DMSMVR-5055 | FAIL | PASS | **SOLVED** | Arrow keys do not navigate search results |
| DMSMVR-5110 | FAIL | PASS | **SOLVED** | Arrow keys do not navigate main nav |
| DMSMVR-5192 | FAIL | — | refused | ArrowDown on last nav item escapes the nav |
| DMSMVR-5071 | FAIL | — | refused | Mouse click on result closes overlay first |
| DMSMVR-4584 | FAIL | — | refused | Native browser dialog cannot be focus-managed |
| DMSMVR-4209 | FAIL | FAIL | **not expressible** | aria-label used as a test hook on wrappers |
| DMSMVR-4196 | INCONCLUSIVE | — | **not expressible** | No skip to main content link |

**5 solved · 3 refused with evidence · 2 blocked on the IR.** No false PASSes: every refusal hands the
ticket back rather than opening a PR, which is the safety property ROADMAP §0 gates autonomy on.

**Caveat: this runs against reproduced markup, not against a live Apex.** The fixtures reproduce each
reported defect faithfully (`eval/phase2/fixtures/tickets.html`), and the transforms patch that source and
re-verify — but a fix landing in Apex's real component tree is not demonstrated. That step needs a running
substrate and is untested.

---

## The result that should be read most carefully

DMSMVR-4569's transform derived four accessible names. Against the human's actual commit:

| Card | Bot | Human | |
|---|---|---|---|
| Notes | `Add Note` | `Add Note` | match |
| Tasks | `Add Task` | `Add Task` | match |
| Activities | `Add Activity` | `Add Activity` | match |
| Approvals | `Add Approval` | `Add Activity` | **wrong** |

The Approvals card's "+" button adds an *Activity*, not an Approval. The bot derived the noun from the
card heading, which is right three times out of four and confidently wrong the fourth.

**Every gate passes it.** `namePattern: '.+'` verifies that a name exists, never that it is correct, and
no assertion in the IR can express "this name describes what the control does." A wrong name is worse
than a missing one — it is unreviewable at a glance and it silences the reviewer's own suspicion.

So the honest reading of 5/10 is: **5 tickets verified fixed, of which one carries a naming error the
oracle is structurally incapable of catching.** This is the strongest argument in the repo for keeping the
PR gate on name-class fixes far longer than their pass rate suggests.

---

## Two properties the IR cannot state (new, found by fixing rather than reading)

COMPLETENESS.md found the vocabulary gap by diffing specs against human fixes. Attempting the fixes found
two more that reading could not.

### The oracle cannot reproduce a baseline for an *absence* — DMSMVR-4196

Every gate treats a missing element as `inapplicable` or `inconclusive`. That is correct for verification
— "I could not look" is never a pass — but it means **a ticket whose defect is that something does not
exist can never produce a baseline FAIL.** The skip-link ticket returns INCONCLUSIVE and is escalated,
which is safe and useless.

This is a whole class: bypass blocks (SC 2.4.1), missing landmarks, missing headings, missing labels on
absent elements. The IR needs an existence assertion whose failure mode is FAIL, not inapplicable.

### "Has no accessible name" is not statable through an AX-tree gate — DMSMVR-4209

The correct property is that a generic wrapper exposes *no* accessible name, so a screen reader reads its
content instead of announcing `record-title`. But an element with no name and no role **is not a node in
the accessibility tree**, so the gate reports "no element matched" and the assertion cannot be evaluated
in either direction.

`expect: { name: '' }` is schema-valid and unsatisfiable. The property is real, and deciding it needs a
DOM-level assertion or G3's announcement path, not the AX-node gate.

---

## The refusals are the load-bearing part

**DMSMVR-5192 — an additive transform cannot repair wrong logic.** The APG roving-tabindex recipe is
boundary-holding by construction, so it fixes 5055 and 5110 outright. On 5192 the defect *is* an existing
handler, and injecting a second listener leaves the first one still moving focus wherever it did — both
run. The first version of this transform did exactly that and **reported success while focus escaped
exactly as before.** It now detects an existing `keydown` binding on the composite and refuses.

Repairing existing behaviour means rewriting logic of unknown shape. That is authoring, not applying a
recipe, and it is the line that keeps a model out of the fix path.

**DMSMVR-5071 and -4584** are refused for the same reason: app-specific overlay teardown ordering, and a
`ConfirmDialog` component written across 14 files. Neither is a bounded pattern.

**This split is the real finding.** Codemods handle *missing* behaviour well and *wrong* behaviour not at
all. Of the ten, three were regressions or repairs of existing logic — and all three refused.

---

## What was built to get here

- **5 new behaviour scenarios** in `BehaviorScenarioSchema` and G6, closing the vocabulary gap
  COMPLETENESS.md measured: `arrow-keys-traverse-composite`, `arrow-key-stays-within-composite`,
  `focus-moves-into-region-on-open`, `activation-moves-focus-to-target`,
  `pointer-activation-reaches-target`.
- **22 adversarial tests** (`packages/a11y-verify/test/composites.test.ts`), each scenario attacked in
  three directions — detect, confirm, abstain. Suite is 196 green, up from 174.
- **6 deterministic transforms** (`eval/phase2/fix.mjs`), no model on the path.

Two defects were caught in the new gate code by attacking it, before it was ever run on a ticket:

- `activation-moves-focus-to-target` originally passed DMSMVR-4196's *shipped* bug, where
  `id + tabindex + role="main"` sat on a wrapper that still contained the nav. Focus moved, so the
  structural check passed, and the next Tab went straight back into the block being skipped. The scenario
  now takes a `bypasses` param and checks the next tab stop. Without it, the bot would have reproduced the
  exact regression the human had to fix twice.
- `arrow-keys-traverse-composite` sampling only `document.activeElement` reports every correctly-built
  `aria-activedescendant` widget as broken — a false-FAIL that sends a fixer to rewrite working code.
  `currentItem()` handles both idioms.
