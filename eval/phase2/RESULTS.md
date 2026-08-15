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
| DMSMVR-4209 | FAIL | PASS | **SOLVED** | aria-label used as a test hook on wrappers |
| DMSMVR-4196 | FAIL | PASS | **SOLVED** | No skip to main content link |
| DMSMVR-4195 | FAIL | PASS | **SOLVED** | Focus does not move into the search overlay |
| DMSMVR-5055 | FAIL | PASS | **SOLVED** | Arrow keys do not navigate search results |
| DMSMVR-5110 | FAIL | PASS | **SOLVED** | Arrow keys do not navigate main nav |
| DMSMVR-5192 | FAIL | — | refused | ArrowDown on last nav item escapes the nav |
| DMSMVR-5071 | FAIL | — | refused | Mouse click on result closes overlay first |
| DMSMVR-4584 | FAIL | — | refused | Native browser dialog cannot be focus-managed |

**7 solved · 3 refused with evidence · 0 false PASSes.** Every refusal hands the ticket back rather than
opening a PR, which is the safety property ROADMAP §0 gates autonomy on.

*(First run was 5 solved / 2 blocked on the IR. `mustExist` and the G8 DOM gate closed both blocks; the
sections below record what each was.)*

**Caveat: this runs against reproduced markup, not against a live Apex.** The fixtures reproduce each
reported defect faithfully (`eval/phase2/fixtures/tickets.html`), and the transforms patch that source and
re-verify — but a fix landing in Apex's real component tree is not demonstrated. That step needs a running
substrate and is untested.

---

## The near-miss worth keeping in view

DMSMVR-4569's transform first derived its accessible names by singularising the card heading. Against the
human's actual commit that was right three times and confidently wrong the fourth:

| Card | Bot (first version) | Human | |
|---|---|---|---|
| Notes | `Add Note` | `Add Note` | match |
| Tasks | `Add Task` | `Add Task` | match |
| Activities | `Add Activity` | `Add Activity` | match |
| Approvals | `Add Approval` | `Add Activity` | **wrong** |

The "Approvals" card's "+" adds an *Activity*. **Every gate passed the wrong name** — `namePattern: '.+'`
verifies that a name exists, never that it describes the control, and no assertion in the IR can express
the difference. A wrong name is worse than a missing one: unreviewable at a glance, and it silences the
reviewer's own suspicion.

**Fixed by removing the guess, not by improving it.** The transform now derives the noun from what the
button *creates* — in apex, the `common.navigate` callback names the drawer type it opens — and where
that signal is absent it **refuses the whole ticket** rather than naming three of four. WCAG is
conjunctive, so a partial fix FAILs anyway, and an escalation costs less than a plausible lie. All four
names now match the human's commit verbatim, and the refusal path is exercised.

The general lesson stands regardless: **the oracle can verify that a name exists and never that it is
right.** Keep the PR gate on name-class fixes far longer than their pass rate suggests.

---

## Two properties the IR could not state — found by fixing, then closed

docs/completeness.md found the vocabulary gap by diffing specs against human fixes. Attempting the fixes found
two more that reading could not, and both are now fixed.

### The oracle could not reproduce a baseline for an *absence* — DMSMVR-4196

Every gate treats a missing element as `inapplicable` or `inconclusive`. That is right for verification —
"I could not look" is never a pass — but it meant **a ticket whose defect is that something does not
exist could never produce a baseline FAIL.** The skip-link ticket returned INCONCLUSIVE and escalated,
which is safe and useless. A whole class sits here: bypass blocks (SC 2.4.1), missing landmarks, missing
headings.

**Closed by `mustExist` on an `ax-node` assertion.** Opt-in, and only the spec author may set it, so
ordinary missing-selector abstention is untouched — a stale selector still escalates rather than being
reported as a defect. Tested in both directions.

### "Has no accessible name" was not statable through an AX-tree gate — DMSMVR-4209

The correct property is that a generic wrapper exposes *no* accessible name, so a screen reader reads its
content instead of announcing `record-title`. But an element with no name and no role **is not a node in
the accessibility tree**, so the AX gate could not evaluate it in either direction.

**Closed by G8 (`kind: 'dom'`)**, which asserts on markup — `attributeAbsent`, `attributePresent`,
`count` — where the answer is unambiguous. It is deliberately narrow: anything the AX tree *can* express
stays in G2a/G2b, where the browser computes semantics rather than this gate inferring them from markup.

**And it exposed a real false-FAIL on the way.** The AX gate reported `fail` with *"no element matched the
selector"* for these wrappers — but the DOM selector had matched; the element was simply absent from the
accessibility tree. That is CLAUDE.md's listed open defect ("a confident lie that misdirects the fixer")
firing in practice: it sends a fixer hunting for a missing element instead of an unexposed one. The
message is now accurate, and an expectation that asserts *only* absence abstains instead of failing,
because this gate genuinely cannot tell "correctly not exposed" from "wrongly not exposed".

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
all. Of the ten, three were repairs of existing logic — and all three refused.

---

## What was built to get here

- **5 new behaviour scenarios** in `BehaviorScenarioSchema` and G6, closing the vocabulary gap
  docs/completeness.md measured: `arrow-keys-traverse-composite`, `arrow-key-stays-within-composite`,
  `focus-moves-into-region-on-open`, `activation-moves-focus-to-target`,
  `pointer-activation-reaches-target`.
- **22 adversarial tests** (`packages/a11y-verify/test/composites.test.ts`), each scenario attacked in
  three directions — detect, confirm, abstain.
- **6 deterministic transforms**, no model on the path. *(They lived in
  `eval/phase2/fix.mjs`, which took an HTML string and returned one. Phase 5 Track B moved them to
  `packages/codemod` as file-based codemods — read, transform, report a patch, apply under `checkScope` —
  and deleted the string version rather than keeping two copies of six transforms to drift apart. The
  refusals below are carried forward unweakened and are tested in three directions each.)*
- **`mustExist`** on `ax-node`, and **G8** — a DOM-attribute gate — closing the two classes above.
- **9 more adversarial tests** for those (`test/dom-gate.test.ts`). Suite is **208 green**, up from 174.

Four defects outside this run were fixed alongside, each carried in CLAUDE.md's open list:

- **`expectedAssertionIds` was optional and defaulted to `[]`** — fail-open, the pattern this codebase
  refuses everywhere else. Now required. Three test call sites were silently skipping the check, which is
  exactly the exposure.
- **22 ARIA-AT priority-1 assertions were routed to a gate that cannot see them.** Playwright's
  `AriaNode` has no posinset, setsize, editable, `aria-required`, `aria-current` or `aria-invalid` field,
  so those assertions could not fail — they passed vacuously. The true CDP floor is **78 of 395 (19.7%)**,
  not the 56 recorded. It survived because the only guard was `toBeGreaterThan(0)`; it is now pinned
  exactly, plus a structural test that catches the whole class on a future corpus refresh.
- **Gate 0's default scope forbade 16 of 16 files** the human fixes touched (`src/**` does not match
  Apex's `containers/react/src/…`), with ceilings below the observed distribution.
- **The AX gate's "no element matched" false-FAIL**, described above.

Two defects were caught in the new gate code by attacking it, before it was ever run on a ticket:

- `activation-moves-focus-to-target` originally passed DMSMVR-4196's *shipped* bug, where
  `id + tabindex + role="main"` sat on a wrapper that still contained the nav. Focus moved, so the
  structural check passed, and the next Tab went straight back into the block being skipped. The scenario
  now takes a `bypasses` param and checks the next tab stop. Without it, the bot would have reproduced the
  exact regression the human had to fix twice.
- `arrow-keys-traverse-composite` sampling only `document.activeElement` reports every correctly-built
  `aria-activedescendant` widget as broken — a false-FAIL that sends a fixer to rewrite working code.
  `currentItem()` handles both idioms.
