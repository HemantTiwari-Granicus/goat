# Roadmap — to an autonomous bot that solves a ticket completely

**Written 2026-08-12.** Supersedes `NEXT.md`'s ordering. `NEXT.md` remains the short-horizon queue.

---

## START HERE — first session in a new chat

**Phase 1 is DONE (2026-08-12). Read [COMPLETENESS.md](./COMPLETENESS.md) — it redefines Phase 2.**

**Next move is Phase 2, and it opens with a schema change, not with templates.** The measured blocker is
that the IR cannot *state* what real fixes establish: 7 of 13 needed properties have no expressible form,
and 4 of the 8 behaviour scenarios that do exist were needed by no real ticket. Writing templates first
produces templates that cannot say what they need to say.

**In priority order:**

1. **Add the five missing behaviour scenarios** (COMPLETENESS §1): arrow-traverses-composite,
   arrow-does-not-escape-at-boundary, focus-moves-into-region-on-open, activation-moves-focus-to-target,
   pointer-activation-preserves-focus-target. Retire or justify the four unused ones.
2. **Fix the two latent scope defects** (COMPLETENESS §6) — one-line changes that currently void 100% of
   the files both compilable tickets need. `allowedWritePaths: ['src/**']` does not match Apex's
   `containers/react/src/…` layout, and `maxFilesChanged: 5` is below what 4 of 10 real fixes needed.
3. **Then** write templates for the newly-expressible scenarios, and re-run `eval/phase1/measure.mjs` —
   the 2-of-10 compile rate is the number to move.

**Do not treat 20% as the ceiling on the backlog.** It is the ceiling on *today's reach*. See the
reconciliation of 71% vs 20% in COMPLETENESS.

**Still open:** a held-out set for a per-ticket completeness *rate*. These 10 are all the closed Apex
tickets with recoverable fixes, so the rate needs `sv-mosaic`, which is **not checked out**:

```bash
git clone git@github.com:simpleviewinc/sv-mosaic.git /Users/Shared/sv-kubernetes/applications/sv-mosaic
```

The taxonomy does not depend on that clone. The rate does.

Read `CLAUDE.md` fully first — it is short, and every line in it was paid for by a measured false-PASS.

The goal, stated precisely: **a WCAG ticket moves to In Progress, and the bot solves it and opens a PR
with no human in the loop — and the fix is complete, not partial.** The PR is a temporary trust
mechanism, removed once acceptance is measured rather than felt.

---

## 0. What "100%" can and cannot mean

Two different numbers get called accuracy, and conflating them produces an unreachable target.

**Per ticket, 100% is the only acceptable bar, and the system already enforces it.** WCAG conformance is
conjunctive — a criterion is met only if met for *all* applicable content. Labelling 9 of 10 buttons
leaves the tenth user just as blocked. `collapse.ts:34` fails an assertion if any matching node fails,
so a 90%-complete fix returns FAIL. There is no partial credit in the verdict path, deliberately.

**Across tickets, 100% is not achievable and is not the target.** Some tickets are irreducibly judgment
— *is this alt text meaningful, is this heading descriptive*. The bot must refuse those.

So the shape is: **100% correctness on every ticket the bot accepts, with a deliberately conservative
acceptance filter.** Coverage grows; correctness never trades against it. A refusal costs an escalation.
A wrong merged fix costs the trust the whole system runs on.

This makes the safety property, not the success rate, the thing that gates autonomy:

> **The bot opens a PR only on a PASS verdict.** FAIL, INCONCLUSIVE, baseline-did-not-reproduce and
> no-template all comment on the ticket with evidence and hand it back. No PR, no partial commit.

Under that rule a bot that solves 40% of tickets can run unattended today. A bot that solves 90% but
ships a wrong fix 1 time in 10 can never run unattended.

---

## 1. Where this actually stands (measured, 2026-08-12)

| | |
|---|---|
| Oracle false-PASS | **0.00%** over 106 known-failing ACT cases |
| Rules clean in **both** directions | **15 of 23** — detect *and* confirm, no false-FAILs |
| Corpus covered by those 15 | 112 of 229 scored cases (49%) |
| Gate 0 coverage of ACT corpus | 28.1% |
| Real DMSMVR tickets classed compilable *by reading* | 17 of 24 (71%) |
| Real closed tickets that **actually compile** | **2 of 10 (20%)** — COMPLETENESS.md |
| Needed properties the IR cannot state | **7 of 13** |
| Built | 5 libraries, 174 tests |
| Not built | fixer, codemods, orchestrator, runner, SCM/tracker adapters, CLI, MCP |
| Blocked | G5 non-regression (ADR 0002) |

**The clean 15:** `97a4e1` button name · `ffd0e9` heading name · `m6b1q3` menuitem name · `59796f`
image-button name · `c487ae` link name (10/11) · `5f99a7` ARIA attr defined · `5c01ea` ARIA attr
permitted · `674b10` role valid · `4e8ab6` required states · `a25f45` table headers · `b5c3f8` page
lang · `bf051a` lang valid · `2779a5` page title · `b4f0c3` meta viewport · `oj04fd` focus visible.

**First adopter — resolved.** `sv-mosaic` has a dedicated `packages/storybook` workspace
(`storybook dev -p 10001 --no-open`), so adoption gate #1 passes. Its commits reference `MOS-nnnn`
keys, so **git history links human fixes to tickets** — which is the ground truth Phase 1 needs.

---

## Phase 0 — unblock. ~~One day.~~ **DONE 2026-08-12.**

1. **Repo committed.** 1,360 files in an initial commit; `.git` is 6.6M. ACT video fixtures are
   gitignored — 85M of the 91M of assets, belonging to caption and audio-description rules no template
   references. Everything else in `test-assets` is committed deliberately: those scripts and stylesheets
   are the code *under test*, and running without them corrupted 20% of calibration run 3.
2. **The 33 navigation errors are 0.** The obvious diagnosis was wrong and would have produced the wrong
   fix: only 7 of the 33 had a meta refresh, and one victim was a plain `<input role="searchbox">`.
   The mechanism is cross-contamination — several refreshes carry a *delay*, a worker reuses one page
   across cases, and a refresh armed by one case interrupts a later, unrelated one. Fixed by blocking
   off-origin requests at the browser context.
   **The recovered cases were real signal:** correctly-FAILed 81.1% → 86.8%, correctly-PASSed
   69.9% → 78.1%, false-PASS unchanged at 0.00%. And **four rules were hidden entirely** — `674b10`
   read 0-of-2 detection purely because 9 of its cases errored; it is 2/2 and always was.
   *A measurement artefact was masquerading as four broken rules.*
3. **`verify()` now validates its spec.** Both layers earn their place: the schema counts keys, the gate
   counts *checkable* properties, and `state: {}` passes the first and fails the second.

**Exit met:** repo committed · unscoreable 0 · clean rules **11 → 15**.

---

## Phase 1 — the instrument. ~~Build this before the fixer.~~ **DONE 2026-08-12.**

Built against **10 closed Apex tickets** with the human fix in git history — `eval/phase1/`, full results
in [COMPLETENESS.md](./COMPLETENESS.md). The apex-vs-mosaic caveat resolved in apex's favour: the commits
are real markup and behaviour changes, not Mosaic version bumps.

**The hypothesis was wrong in an instructive way.** The predicted failure — a complete fix of an
incomplete specification — is real but secondary. The dominant one is that **8 of 10 tickets produce no
specification at all.** Gate 0 refuses, correctly and safely, and the loop never starts. That is a
coverage result, not a safety result: the 0.00% false-PASS figure is untouched, and refusal is the system
working as designed. But it caps end-to-end autonomy at 20% regardless of the fixer.

Beneath it, four gaps in descending order: the **vocabulary gap** (7 of 13 needed properties are not
statable in the IR), **one-reported-instance/N-site fixes** (2 of 2 name tickets), **fixes outside JSX**
where no codemod would look (2 of 10), and **test-selector co-changes** (5 of 10).

**Exit partially met.** Taxonomy: delivered. Per-ticket completeness *rate*: needs a held-out set, which
needs `sv-mosaic` cloned.

**One finding that revises §0.** 5 of 10 tickets are follow-up fixes to an earlier accessibility fix —
`5055` reworked 51% of `4195`'s lines; `5192` is a 100% partial revert of `5110`. **Humans do not hit
100% per ticket either.** The bar stays, but state it as *stricter than human*, not parity.

---

## Phase 2 — close the completeness gaps

**Now defined by COMPLETENESS.md, and it opens with a schema change.** Templates cannot be written for
properties the IR cannot state — add the five missing behaviour scenarios first, fix the two scope
defects, then write templates and re-measure with `eval/phase1/measure.mjs`.

This is also where **G3 and G4 finally get corpus evidence.** They are built, reviewed, and have never
been exercised by a single corpus case, because no template emits `announcement` or `aria-at` assertions.
Phase 1 confirms the demand is there — `5055` alone establishes announcement, state, keyboard and
focus-management properties in one fix. Expect defects; every previous expansion of scope has produced them.

**Exit:** spec completeness at or above the bar set in Phase 1, on tickets held out from Phase 2's work.

---

## Phase 3 — ticket prose → rule id + selector

Today Gate 0 is handed an ACT rule id. Autonomy requires deriving it from the ticket.

**The only place a model belongs**, and its job stays narrow: identify *which* rule and *which* element,
then hand off to a deterministic template. It never authors assertions and never emits a verdict.

Ticket quality is better than budgeted for — 59 of 60 have descriptions, most cite the specific WCAG
Understanding page, several name the file and the exact change.

**Exit:** measured precision and recall on the Phase 1 eval set. **Abstention must be preferred to a
guess** — a misidentified rule produces a confident fix to the wrong problem, which is the worst output
the system can produce.

---

## Phase 4 — codemods over the clean slice

Deterministic AST transforms, no model. `codemod-backlog.json` already ranks 35 rules by frequency × ease.
Start with the intersection of that backlog and the clean-rule list.

Why codemods rather than a model, beyond correctness: **a scoped AST transform does not introduce
unrelated violations**, whereas ~30% of model patches do. That is what lets Phase 5 ship before G5 exists.
Putting a model in the loop first would cap end-to-end at 70% regardless of everything else built.

Two carve-outs already decided: contrast codemods always change a brand colour, so they get a PR with
design sign-off and never auto-merge; `23a2a8` (missing alt text) stays human, because ground truth is in
pixels and a wrong "decorative" call silently hides real content.

**Exit:** each codemod flips a real ticket's baseline FAIL to PASS on the mosaic Storybook harness, and
the diff follows repo idiom (see Phase 5).

---

## Phase 5 — the autonomous loop

Ticket → PR, unattended. Webhook · queue · runner worktree · Jira adapter · SCM adapter.

- **Trigger:** status → In Progress on a labelled ticket. Note that In Progress usually signals *a human*
  started work — assign to a bot user or add a dedicated status, or you get collisions. Cheap now.
- **Refusals must transition the ticket back with a comment.** Otherwise the ~70% the bot declines sit
  silently in In Progress and the board rots.
- **House style is the last multiplier.** A technically-correct `aria-label` in a codebase that uses
  `<VisuallyHidden>` everywhere passes every gate and gets rejected in review. Resolve deterministically:
  count existing usages in the repo, follow the majority.

**Exit:** N tickets end-to-end with no human intervention, PR acceptance rate measured per rule class.

---

## Phase 6 — G5, then direct merge

`decisions/0002` blocks G5 on identity: axe node fingerprints are positionally unstable, so a regression
gate built on them produces either a false-FAIL storm or a false-PASS depending only on how the diff is
written. **The measurement that unblocks it:** IBM Equal Access ships `getDiffResults`/`assertCompliance`
keyed on xpath + ruleId — attack it with the same sibling-insertion test. If xpath breaks the same way,
build content-addressed identity (stable attributes + accessible name + rule id) with rule-level counting
as the backstop.

Direct merge is gated on measured facts, not on confidence:

- G5 exists and is proven against sibling insertion
- **≥50 merged PRs at ≥98% acceptance, per rule class.** Rules graduate individually — button-name earning
  trust says nothing about keyboard traps
- automated revert on the rollback path
- component-scoped rules only; page-scoped never auto-merge

**One tension to decide deliberately.** `sv-mosaic` is the right place to *fix* — one component closes N
app tickets — and the wrong place to *auto-merge*, because a bad merge into a shared design system breaks
every consuming app at once. Recommendation: **fix in mosaic, but graduate direct-merge in a leaf app
first.** Mosaic keeps the PR gate longest.

---

## Critical path

```
Phase 0 ─┬─▶ Phase 1 ──▶ Phase 2 ──▶ Phase 3 ─┐
         └─▶ Phase 4 (codemods, in parallel) ─┴─▶ Phase 5 ──▶ Phase 6
```

Phase 4 does not depend on Phases 1–3 and can run alongside them — the clean 11 are already measured.
Phase 5 needs both branches. Phase 6 is the only phase gated on G5.

~~**Do not reorder Phase 1 after the fixer.**~~ Phase 1 is done, and it earned its place: the instrument
found that the fixer had nothing to be measured against on 8 of 10 tickets.

**G5 should move earlier than Phase 6.** It was ranked last on the strength of an external number
(~30% of LLM patches introduce regressions). Phase 1 replaces that with a local, measured one: **2 of 10
human fixes regressed something, and `5192` is a pure partial revert of `5110`.** Both states are
axe-clean — the difference is keyboard behaviour only — so G5 is the only gate that could have caught it,
and it does not exist. Codemods (Phase 4) reduce this risk but do not remove it: `5110` → `5192` was a
scoped, deliberate change by a human that still over-reached.
