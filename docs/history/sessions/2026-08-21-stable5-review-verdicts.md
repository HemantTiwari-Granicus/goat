# 2026-08-21 — Shri reviewed the five STABLE-5 branches

**The first human verdicts on bot output in the project's history.** Shri reviewed all five
STABLE-5 branches (roadmap item 9, Safari + VoiceOver). This record captures the verdicts, the
review comments, and the two standing directives that came out of it.

## Verdicts

**5 of 5 implementations approved on substance.** Shri's words: "all the implementations are on
point. The results are actually aria compatible."

**Zero false passes found.** The reviewer confirmed the ARIA outcomes the verifier had passed.
The verifier's PASS verdicts survived their first human contact. This is a review-level result,
not a QE verdict — the ledger denominator still moves only at QE (north-star §2).

| Ticket | Verdict | Comments |
|---|---|---|
| MOS-1850 | approved, needs rework | one unnecessary component change; trivial tests |
| MOS-1912 | approved | style/culture comments apply batch-wide |
| MOS-1913 | approved | " |
| MOS-1917 | approved | " |
| MOS-1929 | approved | " |

## The three review findings

1. **Coding-culture mismatch.** The agent writes in its own style, not the host repo's. The
   diff should read like the surrounding code wrote it.
2. **Trivial tests.** Tests were added for changes that did not alter functionality needing
   coverage. Shri's rule, verbatim intent: *do not write or update tests unless the functional
   change requires tests to be updated or written.*
3. **MOS-1850 scope creep.** An unnecessary change in a component. The likely surface is the
   large churn: `CheckboxList.tsx` (−83 lines) and `types/index.ts` (−79 lines) are heavy
   rewrites for an accessible-name defect.
   *Corrected 2026-08-21, same day, in three steps:* the review first reported commented-out
   code, Shri withdrew it, then re-reported it with the exact hunk — a `buttons={[{…}]}`
   block in MOS-1913's `Section.tsx`. Traced: that block is already commented out on
   `develop @ 5a5bad07` (`Section.tsx:85`), so it predates the agent. The agent rewrote the
   enclosing return block, git re-rendered the region as added lines, and pre-existing code
   read as authored. A sweep of all five diffs finds zero agent-authored disabled-code lines.
   Lesson attached to rule 2: the larger the rewritten region, the more host code masquerades
   as the agent's — one more reason for minimal diffs.

## The two standing directives

### D-budget: $5 hard cap per ticket now, glide to below $1

**Amended same day by Shri:** the cap is **$5 per ticket for now**. The standing goal is to
drive the batch mean **below $1 over time**. The $5 buys escalation headroom while the bot is
still learning; the reduction happens between batches, from measured means — never by moving a
cap mid-window (the B8 freeze rule: a cap that moves mid-window is a finding).

What is already measured (2026-08-20 headless batch): fix seat at **$0.0538/ticket mean** (v2,
Haiku, one call, no verifier loop) — on unusually prescriptive tickets.

What the cap must absorb, honestly stated:

- **Iterations.** Each verifier-loop round is another fix-seat call. Haiku iterations are
  cents; $5 also fits a Sonnet rung and a bounded Opus rung when a gate verdict demands one.
- **Judgment seats.** Short-context `claude -p` calls; small.
- **Classify.** Currently drops at the seam (roadmap B4); a complete dollar number needs B4.
- **Refutation.** cursor-agent reports no cost field, so refute spend is token-denominated and
  cannot enter a dollar figure today. The enforceable form of the directive is therefore:
  **Claude-side spend per ticket < $5, enforced by `--max-budget-usd` as a hard cap.** The cap
  mechanism already works — it fired on MOS-1907 and aborted with an honest refusal.
- **Escalation policy.** Escalation happens only on a gate verdict, never on model confidence,
  and only within remaining budget — otherwise the run abstains. Abstention is free and
  honest; a blown budget is neither.
- **The glide path.** Each batch publishes its mean and decomposition on the scorecard; the
  next window's cap ratchets down toward $1 from that measurement, not from hope.

### D-culture: match the host repo, and no trivial tests

These land on the **authoring side** (verification never learns). Draft standing rules for the
brief template — a cursor task, gated and refuted like any change.

**Amended same day on Shri's directive**, with the rationale stated: a human reviews every PR
at ladder stage 0. Explanation therefore lives in the evidence bundle and the PR description.
Code comments that explain the agent to its reviewer are noise in the host repo.

1. Before editing, read 2–3 neighbouring components and their tests. Match idiom and naming.
   The diff must be indistinguishable in style from the surrounding code.
2. Minimal diff. Touch only files the defect requires. A change to shared types or a second
   component needs explicit justification in the evidence bundle.
3. **Comments follow the host's own practice.** Add a comment only when the codebase already
   comments that sort of thing in similar places, or when the change touches critical
   functionality. Never to explain the agent to its reviewer — that lives in the evidence
   bundle. The STABLE-5 diffs carried docblocks and prose explanations the host code does not
   use, and that is the visible half of the culture mismatch. This supersedes the earlier
   "match comment density" phrasing.
4. Never comment out code. Delete it, or leave it alone. (Preventive — traced: the one
   observed block pre-exists on `develop`; see the correction above.)
5. **Tests only on functional change.** New behaviour → test it. Unchanged behaviour → no new
   test, ever. Update an existing test only when the change genuinely breaks it.

Enforcement beyond the brief:
- **Refuter checklist** gains four items: flag added tests that assert unchanged behaviour;
  flag added comments with neither a host precedent nor a critical-functionality
  justification; flag commented-out code in added lines; flag files touched beyond the
  defect's scope.
- **Scripted sweep**: count added comment lines per diff and warn above a near-zero
  threshold; warn-only heuristic for added lines that look like disabled code.
- **sv-mosaic profile/dossier** records the host's test conventions, so briefs carry them
  per-component (north-star §6: project knowledge lives in profiles).

This is the batch-two plan §7 lever working as designed: a correction-cause seen once becomes a
standing rule before the next ticket runs.

## GATE A status

The bar ([batch-two plan](../../plans/2026-08-15-batch-two-headless.md) §8): ≥4/5 first-pass,
zero false passes, zero unresolved incidents, rework loop demonstrated. Today's review gives
5/5 approved-with-comments and zero false passes. **The missing element is the rework drill —
and MOS-1850's comments are exactly it:** one real review comment, ingested, fixed through the
loop, re-verified. After the drill plus the Phase-A QE convention (roadmap item 8, still open),
real PRs can open on Shri's authorization.

## Next actions

| # | Action | Owner |
|---|---|---|
| 1 | MOS-1850 rework round: remove the unnecessary change, strip agent-added comments, drop trivial tests, re-verify FAIL→PASS, re-refute | bot loop, on Shri's go |
| 2 | Apply rules 3 and 5 (no added comments, tests only on functional change) across the other four branches in the same pass | " |
| 3 | Phase-A QE convention (~30 min) | Shri |
| 4 | Authorize push + PRs for the five | Shri |
| 5 | Brief-template rules + refuter checklist + sweep heuristic (D-culture) | cursor, before batch two |
| 6 | B4 classifier accounting, so the per-ticket dollar number is complete | cursor, per roadmap |
