# ADR 0003 — The fix path: auto-merge, fallback order, and the AT simulator

**Status:** accepted · **Date:** 2026-08-13

## Decision

Three product calls, open since HANDOFF/ROADMAP first named them ("the three decisions that gate
building" step 3), now made — all three fixed on the same day the model fix path itself merged:

1. **AI-authored patches never auto-merge.** Always a human PR (draft, when published).
2. **The model fix path is fallback-only.** Codemod stays primary; the model fires only on a typed
   codemod refusal.
3. **The AT simulator stays.** No real NVDA/JAWS/VoiceOver enters the loop.

---

## 1. AI-authored patches never auto-merge

### Why

- **Phase 6's own evidence bar has not been met by anything.** ROADMAP Phase 6 requires ≥50 merged
  PRs at ≥98% acceptance, *per rule class*, before direct merge is even considered — and that bar
  was written for the deterministic codemods, which have a longer, better-understood review history
  than a model-authored patch has had a single day of.
- **The codemods already carry this precedent for a narrower reason, so the wider case is not a
  stretch.** `strengthen-text-contrast` is a fully deterministic, oracle-verified transform and its
  diff still "goes to a PR with design sign-off and never auto-merges" (ROADMAP §Phase 4), because it
  always changes a visible brand colour — a correctness-verified fix that is still not a
  rubber-stamp. A model-authored patch, with no comparable acceptance history at all, does not clear
  a bar the deterministic case doesn't clear either.
- **`PR-READY` is the oracle's verdict, not a merge decision, and the two are being kept structurally
  separate on purpose.** Measured this session: `eval/fix-agent/phase5-fallback.mjs` reaches **10/10
  PR-READY**, 3 of them model-authored (DMSMVR-5192, 5071, 4584) — all nine gates, the vacuity guard,
  and G5 regression passed exactly as they do for a codemod's patch. None of that machinery answers
  "should a human's name be the only one on this merge," which is what this decision answers.

### What this costs

Every model-authored fix pays for a human review cycle even after clearing every gate the oracle has
— there is no volume discount, because volume is exactly what §Phase 6 wants measured before this
reopens.

### What would reverse this

Phase 6's own bar being met — ≥50 merged PRs at ≥98% acceptance, per rule class — and even then this
would need its own revisit specific to the model-authored subset, since Phase 6 was scoped and
measured against codemod output, not against `provenance: 'model:*'`.

---

## 2. The model fix path is fallback-only

### Why

- **The three refusals that triggered it this session were all genuine, typed, and evidence-carrying**
  — visible directly in `phase5-fallback.mjs`'s own output, not asserted after the fact:
  `codemod=refused (existing-behaviour: #t5192-nav already binds keydown. This transform only ADDS
  …)`, `codemod=refused (the fix is app-specific overlay state management — deciding *when* the
  overlay m…)`, `codemod=refused (a browser-supplied confirm() is not an element in the page, so
  there is nothing …)`. The model is invoked only where a deterministic transform has already looked
  and structurally cannot proceed — never as a first opinion.
- **The safe floor stays the majority path.** 7 of the same 10 tickets resolve with zero model
  involvement, each under 1.3 seconds. Codemod-first keeps the common case deterministic,
  diff-reviewable by shape, and free of model latency: this session's own measured model-fallback
  timings were **38–107s per ticket** across runs (the demo run: DMSMVR-5192 43.0s, 5071 38.1s, 4584
  78.0s) against sub-1.3s for a codemod. Making the model the default would put that latency, and its
  wider failure surface, on every ticket instead of the ~3-in-10 that need it.
- **This was never an open question about intent, only about order.** docs/architecture.md has specified
  "fixer (codemod **or** model)" since before either path was built. Codemod-first was always the
  design; what stayed undecided until today was whether the model would ever be promoted past
  fallback.
- **The founding defect of this whole project lived in exactly the failure mode a default-model path
  would invite.** DMSMVR-5192's original codemod-shaped fix added a second keyboard handler beside an
  existing one, left focus escaping exactly as before, and reported success — an *additive* patch
  layered over logic it should have replaced. `apply-roving-tabindex` now refuses rather than risk
  that shape; keeping the model as fallback-only, invoked only after a typed refusal, means it is
  reached precisely in the cases the safe floor has already decided it cannot layer over.

### What would reverse this

If codemod coverage plateaus — Phase 4 already covers every rule the oracle can currently decide, and
the remaining 22 need bespoke checks, not more transforms — and a live-Apex measurement (HANDOFF §5,
next moves) shows the wild refusal rate running far above the 3-in-10 measured on the fixture set, the
cost/benefit of model-first is worth re-examining. No such measurement exists yet.

---

## 3. The AT simulator stays — no real NVDA/JAWS/VoiceOver in the loop

### Why

- **This was always a cost decision, not a capability gap, and nothing this session found changes
  that framing.** `docs/plan.md` descoped the Dual-AT gate (real NVDA + VoiceOver via Guidepup) in favour
  of the Virtual Screen Reader simulator plus CDP's native accessibility tree, and CLAUDE.md's own
  opening constraint states the measured reason: **393 of 395 (99.5%) ARIA-AT priority-1 assertions
  are satisfiable without a real AT.**
- **The verification thesis is unaffected by which AT executes it.** The oracle's 0 false-PASSes
  across 106 known-failing W3C cases, and the 10/10 PR-READY result above, have nothing to do with
  whether NVDA or a simulator asked the question.

### What's new since the decision was first made

docs/learning.md §4 (written this session, plan-only) documents a **manual Safari+VoiceOver review
protocol** that a reviewer runs over already-accepted fixes — explicitly *not* verification (§0 of
docs/learning.md restates the rule: "verification never learns"), but a standing evidence channel sitting
outside the oracle entirely. Every "VO reads this oddly" observation, and every real miss a real AT
catches that the simulator's PASS did not, becomes both a rejection label for the future ledger
(docs/learning.md §2) and a skill's `atNotes` (docs/learning.md §4) — and, if such misses accumulate, the
measured evidence that would justify reopening this decision with data instead of re-litigating it
from priors. The decision itself is unchanged; what is new is that there is now a defined channel for
evidence to challenge it, where previously the question just sat closed with nothing watching it.

### What would reverse this

Accumulated findings from the manual VO review protocol (HANDOFF §5) showing the simulator passing
cases a real AT fails, at a rate that matters — not a single anecdote, the same standard every other
reversal clause in this document holds to.

---

## Reversibility, stated together

All three are reversible, and each was flagged that way at the point of decision rather than argued
open after the fact: (1) and (2) reverse on Phase 6 evidence or a measured wild refusal rate; (3)
reverses on the docs/learning.md §4 manual-VO channel accumulating misses that matter. None of the three is
a belief about what AI or a simulator can never do — each is a statement about what has not yet been
measured.
