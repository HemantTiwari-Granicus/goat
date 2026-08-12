# Roadmap — to an autonomous bot that solves a ticket completely

**Rewritten 2026-08-12** after Phases 0–2, G5, and eight adversarial review rounds. `NEXT.md` is the
older short-horizon queue and is now largely superseded by this file.

---

## START HERE — first session in a new chat

**Read [CLAUDE.md](./CLAUDE.md) fully first.** It is short and every line was paid for by a measured
defect. Then read [COMPLETENESS.md](./COMPLETENESS.md) (why Phase 2 is what it is) and
[eval/phase2/RESULTS.md](./eval/phase2/RESULTS.md) (what the bot can and cannot do today).

```bash
pnpm install && pnpm build && pnpm test    # 280 tests, ~2 min
node eval/phase2/run.mjs                   # the 10-ticket run: 7 solved, 3 refused
cd packages/a11y-verify && node scripts/calibrate-full.mjs   # ACT calibration, ~4 min
```

> ### ⚠ THIS SECTION IS STALE BELOW THIS LINE — updated 2026-08-13
>
> Phases 3, 4 and 5 are **built and measured**, and the numbers in the table further down are from before
> that work. Read **[HANDOFF.md](./HANDOFF.md)** first — it is the current entry point. Then
> [DEFECTS.md](./DEFECTS.md) (what is open), [PHASE3.md](./PHASE3.md) and [PHASE5.md](./PHASE5.md).
>
> Current state: branch `integrate-defects`, **840 tests**, `eval/phase2` 7 SOLVED / 2 REFUSED /
> 1 FIX-REFUSED, `eval/phase5` 7 PR-READY / 3 escalated, calibration false-PASS **0.00%**.

---

## 0. What "100%" can and cannot mean

Two different numbers get called accuracy, and conflating them produces an unreachable target.

**Per ticket, 100% is the only acceptable bar, and the system enforces it.** WCAG conformance is
conjunctive — labelling 9 of 10 buttons leaves the tenth user just as blocked. `collapse.ts` fails an
assertion if any matching node fails, so a 90%-complete fix returns FAIL. No partial credit, deliberately.

**Across tickets, 100% is not achievable and is not the target.** Some tickets are irreducibly judgment —
*is this alt text meaningful*. The bot must refuse those.

So: **100% correctness on every ticket the bot accepts, with a deliberately conservative acceptance
filter.** A refusal costs an escalation. A wrong merged fix costs the trust the whole system runs on.

> **The bot opens a PR only on a PASS verdict.** FAIL, INCONCLUSIVE, baseline-did-not-reproduce,
> out-of-scope and no-template all comment on the ticket with evidence and hand it back.

**One correction from Phase 1, measured:** humans do not hit 100% per ticket either — 5 of 10 real tickets
were follow-up fixes to an earlier accessibility fix. Keep the bar, but state it as *stricter than human*,
not parity.

---

## 1. Where this stands (measured 2026-08-12)

| | |
|---|---|
| Oracle false-PASS | **0.00%** over 106 known-failing ACT cases, stable across 8 calibration runs |
| Gates built | **G1, G2a, G2b, G3, G4, G5, G6, G7, G8** — all of them |
| Tests | **280** green, typecheck and build clean — 17 `aria-at-data` · 23 `assertion-spec` · 8 `gate0` · 232 `a11y-verify`. *(Measured 2026-08-12. The figure was recorded as 255; a session verifying against that number would have chased a phantom regression.)* |
| Real tickets solved end-to-end | **7 of 10**, 3 refused with evidence, 0 false PASSes |
| Gate 0 coverage of ACT corpus | 28.1% |
| Adversarial rounds | **8**, 60+ defects fixed, ~35 of them false-PASSes |
| Not built | ticket→rule inference · codemods at scale · runner · orchestrator · SCM/tracker adapters · CLI · MCP |

**Everything the oracle needs is now built.** G5 was the last blocked gate; ADR 0002 is resolved.

---

## Phases 0–2 — DONE

- **Phase 0** — repo committed, 33 unscoreable cases recovered, `verify()` validates its spec.
- **Phase 0c** — calibration passes and has stayed passing. [CALIBRATION.md](./CALIBRATION.md).
- **Phase 1** — the completeness instrument. Measured that **only 2 of 10 real tickets compiled to a spec
  at all**, which redefined Phase 2. [COMPLETENESS.md](./COMPLETENESS.md).
- **Phase 2** — closed the vocabulary gap (5 new behaviour scenarios, `mustExist`, G8), built a
  deterministic fixer, and ran the 10 tickets end to end. [eval/phase2/RESULTS.md](./eval/phase2/RESULTS.md).

---

## Phase 3 — ticket prose → rule id + selector · **NEXT**

Today Gate 0 is handed an ACT rule id by hand. Autonomy requires deriving it from the ticket.

**The only place a model belongs, and its job stays narrow:** identify *which* rule and *which* element,
then hand off to a deterministic template. It never authors assertions and never emits a verdict.

Inputs are better than budgeted for: 59 of 60 tickets have descriptions, most cite the specific WCAG
Understanding page, several name the file and the exact change.

**Build against the existing eval set** — `eval/phase1/tickets/*.json` has 10 real tickets with their
human fixes already extracted, and `eval/phase2/run.mjs` is a working harness to plug the output into.

**Exit:** measured precision and recall on those 10, held out from whatever tuning you do.
**Abstention must be preferred to a guess** — a misidentified rule produces a confident fix to the wrong
problem, the worst output the system can produce.

---

## Phase 4 — codemods over the clean slice (parallel to Phase 3)

`packages/act-corpus/data/derived/codemod-backlog.json` ranks 35 rules by frequency × ease. Start with
the intersection of that backlog and the 15 rules measured clean in both directions.

**Phase 2 established the boundary empirically, and it is sharper than expected:** a codemod handles
*missing* behaviour well and *wrong* behaviour not at all. Of the 10 tickets, 3 were repairs of existing
logic and all 3 refused. Do not try to make transforms repair logic — that is authoring, and it is the
line that keeps a model out of the fix path.

Two carve-outs already decided: contrast codemods always change a brand colour, so they get a PR with
design sign-off and never auto-merge; `23a2a8` (missing alt text) stays human, because ground truth is in
pixels and a wrong "decorative" call silently hides real content.

**Exit:** each codemod flips a real ticket's baseline FAIL to PASS on a component harness, and the diff
follows repo idiom.

---

## Phase 5 — the autonomous loop

Ticket → PR, unattended. Webhook · queue · runner worktree · Jira adapter · SCM adapter.

- **Trigger:** status → In Progress on a labelled ticket. Note that In Progress usually signals *a human*
  started work — assign to a bot user or add a dedicated status, or you get collisions.
- **Refusals must transition the ticket back with a comment.** Otherwise the ~70% the bot declines sit
  silently in In Progress and the board rots.
- **The write boundary is already enforced** — `checkScope()` in `@wcag-bot/assertion-spec`. Wire the
  runner's diff through it; do not reimplement.
- **House style is the last multiplier.** A technically-correct `aria-label` in a codebase that uses
  `<VisuallyHidden>` everywhere passes every gate and gets rejected in review. Resolve deterministically:
  count existing usages, follow the majority.

**Exit:** N tickets end-to-end with no human intervention, PR acceptance rate measured per rule class.

---

## Phase 6 — direct merge

~~Gated on G5.~~ **G5 is built** (ADR 0002 resolved), so the remaining gates are all empirical:

- **≥50 merged PRs at ≥98% acceptance, per rule class.** Rules graduate individually — button-name
  earning trust says nothing about keyboard traps
- automated revert on the rollback path
- component-scoped rules only; page-scoped never auto-merge

**One tension to decide deliberately.** `sv-mosaic` is the right place to *fix* — one component closes N
app tickets — and the wrong place to *auto-merge*, because a bad merge into a shared design system breaks
every consuming app at once. Recommendation: **fix in mosaic, graduate direct-merge in a leaf app first.**

---

## What is broken or limited, honestly

Read this before trusting any number above.

- **The 7/10 runs against reproduced markup, not a live Apex.** The fixtures reproduce each reported
  defect faithfully and the transforms patch real source with vacuity guards, but a fix landing in Apex's
  actual component tree is undemonstrated. **This is the single largest gap between the demo and the
  product.**
- **Keyboard verification is Chromium-only.** Measured: Firefox cannot tab past an iframe from the parent
  document, and WebKit will not Tab to a button at all unless macOS Full Keyboard Access is on. G2b is
  Chromium-only too, because CDP is. Both now abstain with an accurate reason rather than a wrong one.
- **The ACT corpus cannot see most of what review found.** Of 1,134 fixtures, **zero** have custom
  elements, slots, RTL, CSS transitions, `outline-offset`, a native `<dialog>`, a modern colour syntax, or
  an accessible name needing YAML quoting. Round 8's worst finding moves zero ACT cases. **Calibration and
  adversarial review measure disjoint things**; a green calibration after a review round means "no
  regression", never "verified".
- **Assume a ninth review round finds more.** Eight rounds, every one found false-PASSes in code with
  passing tests. Two of this session's fixes were themselves defects introduced while fixing something
  else, and one over-reach was caught only by calibration, not by 217 unit tests.
- **`sv-mosaic` is still not checked out**, so there is no held-out set for a per-ticket completeness rate.

---

## Rules that keep paying for themselves

- **Re-run calibration after every review round.** It caught an over-reach the whole unit suite missed.
- **Fix a class, not an instance.** Shadow-root blindness was fixed gate-by-gate across three rounds
  because nobody swept. When a defect is found in one gate, check every gate.
- **`pnpm build && pnpm test`**, and if a change seems not to take, delete `dist` — tsc's incremental
  build has silently served stale output more than once.
- **Vary which node in the subtree carries the property.** Several false-PASSes lived one level down from
  where the check looked.
- **A number that moves is a finding, not a test to relax.**

---

## Critical path

```
Phases 0-2 ─┬─▶ Phase 3 (ticket→rule) ─┐
            └─▶ Phase 4 (codemods) ────┴─▶ Phase 5 (loop) ──▶ Phase 6 (direct merge)
```

Phases 3 and 4 are independent and can run in either order or together. Phase 5 needs both.
