# Phase 1 — spec completeness against real tickets

**Measured 2026-08-12** against 10 closed Apex accessibility tickets whose human fix is in git history.
Harness: `eval/phase1/measure.mjs`. Ground truth: the human diff on `origin/develop`.

The question Phase 1 exists to answer: **when Gate 0 compiles a spec from a real ticket, does that spec
assert everything the human had to change?** The ACT corpus structurally cannot answer it — every ACT case
tests one rule in isolation, so completeness there is 100% by construction.

The answer is worse than the roadmap's hypothesis, and the reason is not the one it predicted.

---

## The headline

| | |
|---|---|
| Tickets that compile to a spec at all | **2 of 10** |
| Tickets where Gate 0 refuses (no template) | **8 of 10** |
| Properties the real fixes establish | 13 |
| — statable in today's IR | 6 |
| — **not statable at all** (schema gap, not template gap) | **7** |
| Behaviour scenarios in the enum | 8 |
| — exercised by any real ticket | 4 |
| — **never needed by any real ticket** | **4** |

The roadmap framed Phase 1's risk as *a complete fix of an incomplete specification* — the oracle says
PASS while the component stays unusable. That failure mode is real but secondary. **The dominant failure
is that 8 of 10 real tickets produce no specification at all.** Gate 0 refuses, correctly and safely, and
the loop never starts.

This is a coverage result, not a safety result. Nothing here threatens the 0.00% false-PASS figure —
Gate 0 refusing is the system working as designed. But it caps end-to-end autonomy at 20% on this
backlog regardless of how good the fixer, the codemods or the runner become.

---

## Why the earlier 71% and this 20% are both true

`docs/backlog-triage.md` classed **17 of 24 (71%)** open Apex tickets "component-scoped, compilable." That was
a classification by reading tickets and naming the gate that *would* decide each. It was not a measurement
against templates that exist.

Of those 17, **8 route to G6 behaviour assertions that no template emits**, and the behaviour scenarios
several of them need are not in the IR's enum. The 71% describes the backlog's *shape*; the 20% describes
today's *reach*. Both belong in the plan — but only the second one gates Phase 5.

---

## Taxonomy of what specs miss

Ordered by how many of the 10 tickets each affects. This is the input to Phase 2.

### 1. The vocabulary gap — 7 of 13 needed properties cannot be stated (dominant)

`BehaviorScenarioSchema` has 8 scenarios. Real tickets need these, and **none exists**:

| Needed property | Tickets | Nearest existing scenario | Why it does not substitute |
|---|---|---|---|
| Arrow keys traverse a composite | 5055, 5110 | `single-tabbable-in-composite` | Asserts the tab-stop count. Says nothing about whether arrows move anything. A component with one tab stop and dead arrow keys passes. |
| Arrow key does **not** escape at the boundary | 5192 | — | The defect is over-reach, not absence. Every "does it move" assertion passes on the broken version. |
| Focus moves *into* a region when it opens | 4195 | `focus-returns-to-invoker` | Asserts the opposite direction. |
| Activating a skip link moves focus to the target | 4196 | — | — |
| Pointer activation does not destroy the focus target | 5071 | — | A mouse bug *caused by* focus handling. No keyboard assertion sees it. |

The four scenarios that do exist and **no real ticket needed**: `tab-order-matches-dom`,
`focus-visible-at-every-stop`, `expanded-state-flips`, `no-keyboard-trap`.

**Phase 2 therefore starts as a schema change, not a template-writing exercise.** Writing templates first
would produce templates that cannot say what they need to say.

### 2. One reported instance, N-site fix — 2 of 2 name tickets

`DMSMVR-4569` names the Notes "+" button. The human changed **4 files** — the same unlabelled icon button
in notes, tasks, approval_activities and task_activities.
`DMSMVR-4913` names Restore. The human changed **10 button definitions**.

Both name tickets in the set exhibit it. **The ticket text systematically understates the fix.**

Gate 0 handles this better than expected: `97a4e1`'s selector is *all* buttons, not the one the ticket
named, so the spec's breadth is already right. The gap moves to the substrate — see §5.

### 3. The fix is not where a codemod would look — 2 of 10

`4569`'s fix is `tooltip: "Add Note"` inside a `ConfigCardEJSON` object in
`containers/graphql-v1/lib/helpers/moduleDefs/`. `4913`'s is in `containers/shared/src/buttons/`.
Neither is JSX. The accessible name is derived downstream by sv-mosaic from a config property.

A codemod that rewrites JSX to add `aria-label` finds **neither of the two tickets Gate 0 can compile.**

### 4. Fixes must update test selectors in lockstep — 5 of 10

`4209` removed `aria-label="record-title"` (used as a Playwright hook, and announced verbatim by screen
readers — a real defect) and had to rewrite `containers/test-ui/src/pages/NutshellContent.ts` in the same
commit. 5 of 10 tickets touch test selectors.

Nothing in the architecture models this. A bot that changes an `aria-label` and leaves the selector
breaks CI, and **the PR is rejected on a red build regardless of the oracle's verdict.**

### 5. Spec breadth ≠ substrate coverage

`97a4e1` asserts over every button on the substrate. On a full-page substrate that catches all 4 of
`4569`'s buttons. On a **component harness — Storybook, the chosen first-adopter surface — it renders one
component at a time and catches one.**

A generously-scoped spec verified against a narrow substrate is exactly as incomplete as a narrow spec,
and the verdict looks identical. Substrate selection is part of the specification and is currently
unmodelled.

### 6. Two latent scope defects, both fatal on first run

Schema-validated, **enforced nowhere** — no consumer exists outside tests, because the runner is not built.
They become real the moment it is.

- **`allowedWritePaths: ['src/**']` forbids 16 of 16 files** the humans touched across both compilable
  tickets. Apex's layout is `containers/react/src/…`, which does not start with `src/`. Gate 0 would
  compile a valid spec, the fixer would produce a correct patch, and the write boundary would refuse
  all of it — on 100% of the tickets it can handle.
- **`maxFilesChanged: 5`** is below what 4 of 10 real fixes needed (9, 12, 13, 14 files).

---

## The finding the roadmap did not anticipate: humans do not achieve 100% either

**5 of 10 tickets are follow-up fixes to an earlier accessibility fix**, and two chains are measurable:

| Chain | Relationship |
|---|---|
| `4195` (Jun 2) → `5055` (Jun 17) → `5071` (Aug 12) | 5055 **deletes 70 of the 138 lines 4195 added — 51% of the first fix reworked** |
| `5110` (Jun 26) → `5192` (Jun 30) | **100% of 5192's 39 deleted lines were added by 5110** — a pure partial revert |
| skip link `#1522` → `4196` `#1526` | "fixed flawed skip to main content logic" — the first fix put `id="main-content"` on a wrapper `div`; the second moved it to the real main region |

Three consequences:

1. **ROADMAP §0's "100% per ticket is the only acceptable bar" is a bar the human baseline does not clear.**
   It remains the right bar for a bot — a wrong merged fix costs the trust the system runs on — but it
   should be stated as *stricter than human*, not as parity.
2. `5192` is an accessibility fix that **broke another accessibility feature**, and both states are
   axe-clean: the difference is keyboard behaviour only. This is exactly the case G5 exists to catch, and
   **G5 is blocked** (ADR 0002). The eval set now contains a real instance of the failure mode.
3. `4196` is a **shipped false-PASS in the wild**. A spec asserting "a skip link exists and targets an
   element with `role=main`" passes the flawed first version — the wrapper div had both. Structural
   assertions cannot decide this; only *effect* can.

---

## What this changes

1. **Phase 2 opens with a schema change** — add the five missing behaviour scenarios before writing any
   template. Retire or justify the four scenarios no real ticket needs.
2. **Fix the two scope defects now.** They are one-line changes and they void the only two tickets that
   currently work.
3. **Model the substrate as part of the spec.** Component-harness verification silently under-verifies
   the N-site fixes that §2 shows are the norm.
4. **Model test-selector co-changes**, or budget for PRs that fail CI while passing the oracle.
5. **Re-derive the backlog with the right label.** The real label is `Apex-Accessibility` (43 total, 28
   open, 15 closed), which `docs/backlog-triage.md` never found — it searched `labels = wcag` (148/60).
   Neither query alone finds the set: 3 of these 10 carry no accessibility label at all, and the label
   query missed them while commit-message search found them.
6. **G5 moves up the priority order.** It was ranked last because ~30% of *LLM patches* introduce
   regressions. The stronger argument is now local and measured: 2 of 10 human fixes regressed something,
   and one was a pure revert.

---

## Eval set

`eval/phase1/cases/*.diff` (human diffs) · `eval/phase1/tickets/*.json` (Jira text) ·
`eval/phase1/measure.mjs` (the instrument).

**Committed deliberately.** `tickets/*.json` is internal Jira prose and
`cases/*.diff` is proprietary Apex source. Both are committed because the eval set *is* the evidence and
the measurement must be reproducible — the same reasoning as pinning the ACT corpus. **The decision this
paragraph called for was never made — it happened by default.** A remote was added and pushed on
2026-08-25, and `git ls-tree -r --name-only origin/main | grep eval/jira-tiers/tickets/` returns **37
files** of internal Jira prose now sitting on it. The mitigating fact is that `origin`
(https://github.com/shrishah05/goat.git) is **private**, so this is a change of trust boundary, not a
disclosure. The open question is unchanged and now concrete: do these artifacts stay in a private
GitHub repo, or move to a private store — and who else can read that repo?

`DMSMVR-3227` was pulled from the set on inspection — it is Playwright coverage work, not an
accessibility fix, and was surfaced only by a keyword false positive.

**Held-out set: none yet.** These 10 are all the closed Apex tickets with recoverable fixes. The
per-ticket completeness *rate* the roadmap asks for needs a held-out set, which needs `sv-mosaic`
(`MOS-nnnn` history, not cloned on this machine). The taxonomy above does not depend on it; the rate does.
