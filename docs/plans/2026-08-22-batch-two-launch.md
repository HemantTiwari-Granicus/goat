# docs/plans/2026-08-22-batch-two-launch.md — the launch order for the next ten tickets

**Written 2026-08-22 on Shri's ask:** solve ten more mosaic tickets — easy, medium and hard —
with headless Claude, at the lowest budget that still buys the proof; analyse each solution and
its cost as we go; end with one report that says how far we are. A separate agent will execute
this plan; §12 is its start button.

**This file adds no machinery and no queue.** [roadmap.md](../roadmap.md) stays the only queue.
Three standing plans already define this work: [batch-two-headless](./2026-08-15-batch-two-headless.md)
(the ten-ticket protocol), [ten-ticket-dollar-budget](./2026-08-21-ten-ticket-dollar-budget.md)
(the money rules), and [close-the-circuit](./2026-08-20-close-the-circuit.md) (the sequencing and
the B3-minimal descope). This file binds those three to the measured state of 2026-08-22 and puts
the remaining steps in launch order. When the batch report (§9) lands, this file is history.

**The engine directive is re-confirmed by Shri today: headless Claude (`claude -p`) solves the
tickets.** That is the amendment ADR 0006 must record (§4, B7). Refutation stays cursor-side and
non-Claude, because a refuter from the builder's own family shares the builder's blind spots.

---

## 1. Where we stand — verified 2026-08-22 in the tree, not quoted from memory

| Item | State | Evidence |
|---|---|---|
| Engine (B1, `claude-code` provider) | **merged** | `packages/fix-agent/src/claude.ts`; commit `2604998` |
| Dollar authority (B2) | **done** — `modelUsage` is the authority; cache write 2.0×; Sonnet at list | [ADR 0005 App. A](../decisions/0005-effective-tokens.md) |
| Classify accounting (B4) | built + refuted; **mergeable after a one-line ordering fix** in `packages/runner/src/run.ts:487` plus its test, and the report file moved off the worktree root | [handoff §3c](../history/handoffs/2026-08-21-dollar-budget-start.md) |
| Campaign scaffolding (B5) | built + refuted; **NOT mergeable** — 13 findings, 4 sufficient alone; rebuild blocked on Shri's `resolveTier` answer (§3.2) | [handoff §3b](../history/handoffs/2026-08-21-dollar-budget-start.md), [evidence](../history/evidence/2026-08-21-b5-refutation/) |
| Driver wiring (B3) | descoped to **B3-minimal** by close-the-circuit Move 2: wire FixerPort → oracle → evidence → `wcag drive`, plus the dollar ledger. The dollar-ledger brief is written, linted, preserved | [brief](../history/evidence/2026-08-21-b4-refutation/brief-B3-dollar-ledger-READY.txt) |
| Watcher (B6) | **built, unrefuted, unmerged** on `build/B6-watcher` (`packages/watcher`, Phase-B form). Needed before the first real PR opens — not before clone tickets | branch `098c34c` |
| Doc amendments (B7 / ADR 0006) | not written; `docs/decisions/` stops at 0005 | — |
| GATE A (real-PR authorization) | 5/5 approved on substance, zero false passes, rework drill run. **Open: the Phase-A QE convention (~30 min, Shri) and Shri's authorization** | [verdicts](../history/sessions/2026-08-21-stable5-review-verdicts.md) |
| The five STABLE-5 fixes | reviewed, unpushed, un-QE'd — **the ledger denominator is still zero** | roadmap §"Still open" |
| The ten 2026-08-20 headless diffs | **measurement artifacts, not fixes** (D4) — no oracle ran on any of them; six tickets carried the fix as literal code | [session §6](../history/sessions/2026-08-20-headless-claude-batch.md) |
| Measured cost anchors | fix seat, Haiku, v2: **$0.0538/ticket mean**; one Sonnet call $0.0664; caps overshoot (a stop, not a bound) | same session; [dollar plan §4](./2026-08-21-ten-ticket-dollar-budget.md) |

## 2. Three gates, not one — what actually blocks what

Less blocks the batch than it looks, because the batch runs on the clone first. "The clone" is
the local sv-mosaic copy at `/Users/Shared/sv-kubernetes/containers/sv-mosaic`
(`develop @ 5a5bad07`), where fixes are verified without opening a PR.

| Gate | What it blocks | What it needs |
|---|---|---|
| **Ticket 1 on the clone** | the batch starting | B4 merged · B3-minimal built, refuted, merged · B5 rebuilt, refuted, merged · intake pull run · slate confirmed (§5) |
| **First real PR** | PRs only — never the batch | **Closed for this window by Shri (2026-08-22, §3.4):** fix branches stay local for manual review. Reopening later needs the QE convention, B6 refuted + merged, and per-PR authorization |
| **The report's contract claims** | the report's headline only | Track A is deferred with the PR gate (§3.4, §8); the report states the unchanged QE denominator instead |

The PR gate **is** closed for this window (§3.4), so the batch completes as a Phase-A
extension — same machinery, same measurements, PRs wait. That is the batch-two plan's own §8
fallback, not a new rule.

## 3. Decisions — asked and answered by Shri, 2026-08-22 (D2 and the slate stay open)

Numbered so the executing agent can cite them by number. The answers are recorded inline,
verbatim in meaning; only §3.6 and the §5.5 slate confirmation still need Shri mid-run.

1. **The four dollar defaults** ([dollar plan §5](./2026-08-21-ten-ticket-dollar-budget.md)):
   the metric is Claude-side list-price dollars from COMPLETE rows · refutation reported in
   tokens beside the mean, not inside it · abstentions and capped aborts count in the mean ·
   $5 stays the per-ticket stop for this window. **Default-accept is available:** the batch can
   launch with all four labeled *provisional* and the report says so. A later "no" changes the
   definition, not the machinery.
   **Answered: yes — all four confirmed.** The definitions are no longer provisional.
2. **`resolveTier`** (from the B5 refutation): is `ticket.tier ?? ticket.prediction.difficulty`
   deliberate? If tier and difficulty are the same thing, the scorecard stops claiming to
   measure difficulty-prediction accuracy. If different, the `??` is deleted. **Blocks the B5
   rebuild brief**, and findings 3, 4 and 5 of the refutation hang on it.
   **Answered: difficulty — one concept.** There is no separate campaign tier.
   `prediction.difficulty` is the single source, the `??` fallback disappears because the `tier`
   field does, and the scorecard stops claiming difficulty-prediction accuracy (the refutation's
   stated consequence of unification). The slate's easy/medium/hard labels *are* difficulty. The
   B5 rebuild brief carries this answer.
3. **Authorize the intake pull** — a read-only Jira query for open, unblocked `MOS-*`
   accessibility tickets. It touches jira.granicus.com, so it is human-authorized by the plans'
   own terms. Blocks §5.
   **Answered: yes.** The read-only pull is authorized.
4. **The Phase-A QE convention** (~30 min): what Shri checks on a finished fix, in what order,
   so "first-pass" means the same thing every time. Blocks GATE A and the report's first-pass
   line — not ticket 1.
   **Answered: deferred by choice.** Shri's words: keep the branch on local, he will review
   them manually. No formal convention this window. Every finished fix stays on a local branch
   in its sv-mosaic worktree, and Shri reviews by hand as he did for STABLE-5. Consequence: the
   PR gate (§2) is closed for the whole window, the batch runs entirely as the Phase-A
   extension, and the report's contract line states the QE denominator is unchanged — by
   decision, not by accident. His verdicts are recorded as *manual review*, never as QE.
5. **Merge approvals — split by the answers above.** This repo's build branches (B4,
   B3-minimal, the B5 rebuild) merge under the standing rule: gates green, cross-family
   refutation converged, Claude adjudicates and merges, nothing pushed. sv-mosaic fix branches
   merge nowhere: they stay local, one per ticket, for Shri's manual review (§3.4).
6. **D2 — one real-VoiceOver pass at the submission gate** (close-the-circuit §5): minutes per
   ticket, on the reader that decides the QE verdict, and it produces the ordering recordings
   at-vocab is blocked on, free. Still open; a "no" leaves the submission gate as it is.

## 4. Build before ticket 1 — cursor builds, gates verify, a different family refutes, Claude adjudicates

| # | Item | Scope — nothing more | Size |
|---|---|---|---|
| 1 | **Finish B4** | The one-line placeholder-ordering fix at `run.ts:487` + the comment correction + the refuter's requested test (a classifier omitting `accounting` must yield *unavailable*, never measured zero) + move `SESSION-REPORT-B4.md` into `docs/history/sessions/`. The `aggregateMetrics` status-vs-counter question is **pre-existing and stays out of this branch** | S |
| 2 | **B3-minimal** | Exactly close-the-circuit Move 2 plus the preserved dollar-ledger brief: real `FixerPort` (headless `claude -p`, write-enabled, cwd = the ticket's worktree), OracleRunner (`eval/mosaic/acceptance.mjs`), evidence writer, `wcag drive` CLI entry — **plus** `readTokens` reading `modelUsage` (fixes the 17%–76% low token counts), capped-abort cost capture (§A.7), and the $5-per-ticket dollar ledger. **No RefuterPort, no JudgmentCaller, no dossier wiring** — refutation and judgment stay with the orchestrating agent this window | M–L, **critical path** |
| 3 | **Rebuild B5** | Fresh brief carrying all 13 refutation findings as named requirements — the envelope-fixture pin test first (the rates must be unfakeable), the real-seam refusal, the prediction block that is not backfilled, tier handling per Shri's §3.2 answer | S–M |
| 4 | **B7 docs** | ADR 0006 (batch-two engine is `claude-code`), the engine lines in north-star §5 and ticket-calibration §2, the playbook refuter-lane note. Doc-only; the executing agent writes it and runs the doc gates | S |
| 5 | **B6 refutation** | **Parked (2026-08-22):** the PR gate is closed this window (§3.4), and B6 exists only to watch PRs and Jira states. Refute + adjudicate before any future PR window opens; spend nothing on it now | M, parked |

B8 (recalibrating `DEFAULT_CALL_ESTIMATES`) runs *during* the batch, off tickets 1–2, then
freezes — a cap that moves mid-window is a finding.

**Expect the refutations to find real defects.** Seventeen rounds have, every time, always on
green gates. Budget one to two fix rounds per item and do not offer a merge verdict before the
refutation runs — that mistake is on record from B5.

## 5. Choosing the ten — the selection rule, made concrete

Per batch-two §2 and dollar plan §2, with the mix Shri asked for today:

1. Run the authorized **intake pull** (read-only, jira-tiers method). The 2026-08-20 pull found
   32 open tickets; pull fresh, the queue moves.
2. **Tier** every ticket easy / medium / hard, reason recorded. **Predict dollars** per ticket
   (measured prior where one exists, tier default otherwise), frozen on the scorecard.
3. **Target mix: 3–4 easy, 3–4 medium, 2–3 hard** — Shri's "easy, medium to difficult" made
   countable. Constraints that outrank the mix: at least one deliberately NOT_COVERED ticket
   stays in the window (the anti-cherry-pick seat), and **at most four** tickets from the
    2026-08-20 prescriptive ten — they carry their fix in the description, so they measure cost,
   not capability. MOS-1909 is the named backup; MOS-1908 re-enters only if its prose changed.
4. **Order easy → medium → hard, strictly one at a time.** Lessons land between tickets; that
   ordering is the ladder's entire mechanism.
5. Fewer than ten open tickets is a finding, not a failure — run what the queue holds and
   report the true count. Shri confirms the final slate before ticket 1.

## 6. The per-ticket loop — batch-two §5, with this window's two amendments

The loop itself is unchanged: triage gate first (classify through the real seam + one baseline
reproduction, ≈10–50K tokens, so an abstention costs cents) → predict-and-freeze → fix headless
in a fresh worktree from `develop @ 5a5bad07` → verify (acceptance FAIL→PASS live, repo tests
green, all applicable planes) → refute → evidence → ledger row with `--ledger` explicitly ON →
lessons committed before the next ticket starts.

The two amendments for this window:

- **`wcag drive` covers fix→verify→evidence only** (B3-minimal). The orchestrating agent runs
  refutation itself (cursor, non-Claude family, read-only, playbook §3) and judgment as fresh
  short-context `claude -p` calls fed only the packet. Nothing else from the full driver vision
  gets built this window.
- **Evidence homes follow CLAUDE.md, which supersedes close-the-circuit step 1 on this point:**
  what a reviewer reads goes in the PR description (or the scorecard, pre-PR); the full
  transcript goes to `docs/history/evidence/<start-date>-batch-two/<TICKET>/` — **never the
  target repo.** The `.refute/`-in-sv-mosaic incident put a 34,166-line vendored axe-core into a
  one-line fix's diff.

**Budget rails, all standing:** Haiku is the default seat. Escalation happens **only on a gate
verdict**, never on reviewer unease — the measured counter-example cost $0.0664 and bought
nothing. Per-call `--max-budget-usd`; the $5 per-ticket ceiling is a **stop, not a bound**
(overshoot measured at 1.86×–9.4× on small caps); a breach is a typed refusal, re-runnable or
escalatable. An INCOMPLETE-accounting row is never averaged into the headline mean.

## 7. "Analyse the solution, analyse the cost" — the two artifacts every ticket leaves

1. **The solution analysis** — a short section in the ticket's evidence directory, written in
   QE's language: what was broken, what changed (files and lines), which planes proved it
   (ARIA / keyboard / reader / functionality), how many iterations the agent needed, what was
   escalated or abstained and why, and the one lesson the next ticket inherits.
2. **The cost row** — the B5 scorecard row: predicted-$ vs measured-$, tokens and dollars by
   stage (triage / fix / refute / adjudicate / sweep), cap events, wall-clock, COMPLETE or the
   named reason it is not. Refute spend is token-denominated (cursor reports no dollar) and sits
   beside the mean, never inside it.

Both exist **before the next ticket starts** — they are the ladder's checkpoint, not paperwork
at the end.

## 8. Track A — deferred with the PR gate, and the report says so

Nothing in this batch moves the contract number. The 90% is decided at QE, and its denominator
moves only when fixes reach QE through real PRs. **Shri closed that path for this window
(§3.4):** the five reviewed STABLE-5 fixes and every new batch fix stay on local branches for
his manual review. The deferred sequence, unchanged for whenever he reopens it: QE convention →
B6 refuted and merged → push + PRs on per-PR authorization → QE verdicts → the first real
ledger rows. The report never dresses manual review as QE, and it lists the local branches
waiting for review.

## 9. The report — "how far are we", from instruments, not memory

One file in `docs/history/sessions/`, generated from scorecards + telemetry + ledger rows after
ticket 10 (or the honest earlier stop):

- **Dispositions:** per ticket — fixed-and-verified / typed abstention / capped abort, with tier
  and the NOT_COVERED seat labeled.
- **Cost:** the per-ticket table and the batch mean vs the sub-$1 goal and the 3–4M token band,
  with the stage decomposition and every INCOMPLETE row named. Run-vs-run comparisons only;
  the $0.0538 anchor stays labeled fix-seat-only.
- **Learning curves:** the §5 ladder metrics ticket by ticket — iterations to green, rework
  rounds, human interventions, new-lessons-required, tokens. **Mid-batch abort check stands:**
  flat or rising curves by ticket 5–6 means stop and rethink, not grind.
- **Prediction grading:** frozen predictions vs outcomes, including the predicted-$ column.
- **The contract line, stated honestly:** clone-verified count (this batch) vs QE-passed count
  (Track A). If Track A has not landed, the report says the denominator is still what it is —
  it never dresses internal verification as the 90%.
- **Distance to graduation** per ticket-calibration §6, criterion by criterion.

## 10. Budget for the window — predictions, not promises

Claude-side, per ticket, from measured anchors: triage ≈ cents · full loop with no escalation
≈ **$0.10–0.35** · one Sonnet rung adds $0.07–0.50 · a hard ticket living on Sonnet can burn
$1–2 alone. **Batch projection ≈ $2–8 total Claude-side spend** if most tickets hold on Haiku —
which is exactly what the gate-verdict-only escalation rule is for. Sub-$1 mean: plausible,
unproven; this window measures it. Cursor-side (build items, refutations) is
subscription-token spend, reported in tokens. The build phase (§4) is the price of admission
and is not charged to any ticket, per dollar plan §5.1.

## 11. Traps this launch must not re-buy

- **Do not run tickets before B3-minimal merges.** Until `readTokens` reads `modelUsage`, a
  capped abort — the most expensive failure mode — records **no spend**, and the cost report
  the batch exists to produce is wrong at its worst data point.
- The ten 2026-08-20 diffs are **measurements, never candidate fixes** (D4); their tickets
  re-enter through the real seam like any other.
- "$5" means "no ticket continues past $5", never "no ticket exceeds $5".
- **n=1 variance exceeds lever effects** (MOS-1901 moved 3.4× on an unchanged ticket) —
  attribute nothing to a prompt or model change from a single run.
- Prescriptive tickets measure cost, not capability — the report labels them.
- Fresh worktree per ticket; a worktree is removed only after `git status` in it is *checked*
  clean; never `git stash`.
- specIds are path-dependent; instruments are judged by printed headlines, never exit codes.
- Watch for **optional-with-a-safe-default** in every new line of wiring — eleven fields have
  now paid for it; the tell is a default that is the reassuring answer.
- D-culture stands in every fix brief: match the host repo's idiom, minimal diff, no
  agent-explaining comments, tests only on functional change.

## 12. Kickoff checklist for the executing agent

1. Read, in order: [north-star](../north-star.md) · this file · [dollar plan](./2026-08-21-ten-ticket-dollar-budget.md)
   §§3–5 · [cursor-playbook](../cursor-playbook.md) §§2–6 · [traps.md](../traps.md).
2. The §3 answers are already recorded inline (2026-08-22). Only D2 (§3.6) and the slate
   confirmation (§5.5) still need Shri mid-run.
3. Finish B4 on its branch (§4.1), re-run the gates and both instruments, merge per §3.5.
4. Launch B3-minimal (§4.2) from the preserved brief plus the Move-2 wiring scope; refute
   cross-family; adjudicate; merge per §3.5.
5. Launch the B5 rebuild (§4.3); refute; adjudicate; merge per §3.5.
6. Write B7 (§4.4); run the doc gates. B6 stays parked (§4.5) — spend nothing on it.
7. Run the intake pull; tier, price and order the slate (§5); get Shri's confirmation.
8. **Ticket 1, easiest first.** After it: check accounting is COMPLETE, recalibrate
   `DEFAULT_CALL_ESTIMATES` off tickets 1–2 (B8), then freeze.
9. Tickets 2–10, sequential, lessons between each. Run the mid-batch curve check at 5–6.
10. Write the §9 report; hand it to Shri with the list of local fix branches waiting for his
    manual review, and the unchanged QE denominator stated beside it.

Standing rules the checklist never overrides: nothing is pushed and no PR opens without Shri's
authorization; a false pass halts everything until root cause is known; abstention is honest
and cheap; the verifier never learns.

## 13. Honest limits

- Clone-verified is not QE-passed. This batch can prove convergence and cost; only Track A
  moves the 90%.
- Ten tickets prove a trend, not a durable statistic; nothing here is management-facing.
- The queue's real depth and tier mix are unknown until the pull runs; the plan survives a
  shallow queue by reporting the true count.
- The build phase precedes the first ticket, so "how fast to ticket 1" depends on refutation
  rounds nobody can promise away — the seventeen-round record says plan for findings.
- The QE denominator stays zero through this window by Shri's explicit §3.4 choice. The
  confidence this batch buys is manual-review-grade plus oracle-grade, never QE-grade.
