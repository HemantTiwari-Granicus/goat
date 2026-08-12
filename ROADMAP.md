# Roadmap — to an autonomous bot that solves a ticket completely

**Written 2026-08-12.** Supersedes `NEXT.md`'s ordering. `NEXT.md` remains the short-horizon queue.

---

## START HERE — first session in a new chat

**Next move is Phase 1** (§ below): build the spec-completeness eval set. Everything else is either done,
parallel, or gated behind it. Do not build the fixer first — that measures it with an instrument blind to
its most important failure mode.

Two things were checked on 2026-08-12 and change how Phase 1 starts:

**`sv-mosaic` is not checked out anywhere on this machine.** Phase 1 as written depends on reading its git
history, so either clone it first —

```bash
git clone git@github.com:simpleviewinc/sv-mosaic.git /Users/Shared/sv-kubernetes/applications/sv-mosaic
```

— or take the shortcut below.

**`apex` IS checked out, and already carries the ticket→commit link Phase 1 needs:**

```
/Users/Shared/sv-kubernetes/applications/apex   (git@github.com:simpleviewinc/apex.git)
  536 commits referencing DMSMVR-nnnn in the last 2000
  0 referencing MOS-nnnn — those live in sv-mosaic
  depends on @simpleview/sv-mosaic 46.1.0
```

So **Phase 1 can begin today against apex**, without cloning anything. Cross-reference the closed
`labels = wcag` DMSMVR tickets (84 closed, per `BACKLOG-TRIAGE.md`) against those 536 commits, and each
match is one eval case: ticket text in, human diff as ground truth.

**One caveat to test early, not assume:** `BACKLOG-TRIAGE.md` found 20 of 24 open Apex tickets say
*"confirm when Mosaic has implemented"*, so some apex commits may be version bumps rather than real fixes.
Check a handful before building the whole harness on them. If most are bumps, clone `sv-mosaic` and use
its `MOS-nnnn` history instead — the measurement is the same either way.

**Concretely, session one:**

1. `git log --oneline -3000 | grep -oE 'DMSMVR-[0-9]+'` in apex → candidate ticket keys.
2. Pull those tickets from Jira (credentials in `~/.cursor/.env`, `JIRA_PERSONAL_TOKEN`, host
   `jira.granicus.com`, Bearer auth — read-only; see `BACKLOG-TRIAGE.md` for the working query shape).
3. Keep the ones whose commit actually changes markup or styles. Target 20–30.
4. For each: compile a spec with `compileFromRule`, then diff what it asserts against what the human
   changed. Every human change the spec did not assert is a completeness gap.
5. Write the taxonomy. **Phase 2 is defined by what this finds, not by what is written below.**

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
| Real DMSMVR tickets classed compilable | 17 of 24 (71%) |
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

## Phase 1 — the instrument. Build this before the fixer.

**The gap that matters is not a sloppy fix. It is a complete fix of an incomplete specification.** The
oracle says PASS, the PR merges, and the component is still unusable — because Gate 0 asserted less than
the ticket described.

Nothing currently measures this, and **the ACT corpus structurally cannot**: every ACT case tests exactly
one rule in isolation, so spec completeness there is 100% by construction. All 319 cases say nothing
about it.

**Build:** an eval set of 20–30 closed `sv-mosaic` accessibility tickets where the human fix is in git
history. For each — compile a spec from the ticket text, then diff what the spec asserts against what the
human actually changed. **Every change the human made that the spec did not assert is a completeness gap.**

Note the label problem first: `BACKLOG-TRIAGE.md` found `labels = wcag` returns **no MOS tickets at all**,
so these must be found another way — commit messages, `aria`/`a11y`/`accessibility` in ticket text. Settle
the taxonomy while doing it; the deck's "63 open" still does not reproduce against any query.

**Exit:** a measured per-ticket completeness rate on held-out tickets, plus a taxonomy of what specs miss.

**This phase is expected to change the plan.** The hypothesis is that gaps cluster in predictable places
— state as well as role, focus management as well as markup, the keyboard path as well as the ARIA — but
that is a guess, and Phase 2 is defined by what this finds, not by what is written here.

---

## Phase 2 — close the completeness gaps

Driven entirely by Phase 1's taxonomy. Likely to need richer templates, possibly new assertion kinds.

This is also where **G3 and G4 finally get corpus evidence.** They are built, reviewed, and have never
been exercised by a single corpus case, because no template emits `announcement` or `aria-at` assertions.
Real tickets about announced state are what will route to them. Expect defects — every previous expansion
of scope has produced them.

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

**Do not reorder Phase 1 after the fixer.** Building the fixer first means measuring it with an
instrument that cannot see its most important failure mode.
