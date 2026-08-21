# Handoff — starting the ten-ticket dollar-budget plan, 2026-08-21

**[roadmap.md](../../roadmap.md) is the only live queue.** This is a dated snapshot written while
Shri was away for an hour, on the instruction *"let's get started with this build plan"*
([the plan](../../plans/2026-08-21-ten-ticket-dollar-budget.md)). Full evidence:
[the B2 session report](../sessions/2026-08-21-b2-dollar-authority.md).

**Nothing is pushed. No PR is open. No branch is merged.**

## What I did, and why in this order

The plan's §6 lists four deltas: **B2** (dollar authority), **B4** (classify accounting), **B5**
(predicted-cost column), **B3** (ticket dollar ledger). B2 gates the other three — the plan says so
itself, *"before any before/after dollar claim"* — and it is measurement, not build. So it ran
first, in this session. B4 and B5 are builds, so they went to cursor as briefs, in parallel.

## 1. B2 is done, and it changed four numbers in the plan

Eleven `claude -p` runs through the real seam. All of it is in
[ADR 0005 Appendix A](../../decisions/0005-effective-tokens.md).

- **`modelUsage` is the dollar authority.** `total_cost_usd` = `sum(modelUsage[*].costUSD)`,
  exactly, 7 of 7.
- **The "24% gap" is 17%–76%** and grows with prompt size. Cause: an auxiliary `claude-haiku-4-5`
  call that `usage` never reports and `--safe-mode` does not remove. Because `readTokens` reads
  `usage`, **every telemetry row today pairs a complete cost with an incomplete token count.**
- **Cache write is 2.0× input, not 1.25×** — the CLI writes 1-hour entries, 7 of 7.
- **Sonnet bills at list, not the intro rate.**
- ADR 0005's disjointness clause **reproduces** on Claude, so raw-sum stays correct.

## 2. A live defect, found on the way — this is the one to read

**A budget abort spends real money and the bot records none of it.** The envelope reports `usage`
with every counter zero beside a real `total_cost_usd` and a real `modelUsage`;
`packages/fix-agent/src/claude.ts:280` therefore reports the cost `unavailable`. The most expensive
failure mode the driver has is the one that produces no accounting — the exact inversion
`packages/driver/src/budget.ts` was written to prevent.

And **`--max-budget-usd` bounds the work, not the spend**: a $0.02 cap cost $0.037164, 1.86×.
**"$5 per ticket" means "no ticket continues past $5", not "no ticket exceeds $5."**

The fix — reading `modelUsage` — is a code change and rides **B3**. The brief for it is written and
ready to launch: `B3-dollar-ledger.md` (see §4).

## Bottom line, if you read nothing else

| Item | State | Your call |
|---|---|---|
| **B2** | **Done.** Four plan numbers corrected, ADR 0005 gains Appendix A | Confirm the §5 definitions (see §4) |
| **B4** | Built, refuted, **mergeable after a one-line ordering fix** | Approve the fix, then merge |
| **B5** | Built, refuted, **NOT mergeable** — 13 findings, 4 of them sufficient alone | Answer the `resolveTier` question in §3b, then re-brief |
| **B3** | Brief written and linted, **not launched** | Launch when B4 merges |

**Both refutations found real defects in branches whose gates were green — and in B5's case, in a
branch I had already adjudicated as mergeable.** That is now seventeen rounds. The cross-family
refutation is the thing that works; my own hand-checking was not sufficient on its own, and I
should not have offered a merge recommendation before it ran.

## 3. Two cursor jobs, built but NOT adjudicated

| Branch | What | Builder | Refuter (planned) |
|---|---|---|---|
| `work/B4-classifier-accounting` | The `ClassifierResult` accounting field. The plan's stated critical path — until it closes, any run including classify reports INCOMPLETE by design | `claude-opus-5-thinking-high` | `gpt-5.3-codex-xhigh` |
| `work/B5-campaign-scaffolding` | Price-schedule module (carrying B2's two corrected multipliers), predicted-cost with required provenance, scorecard, tier/selection script | `gpt-5.3-codex-xhigh` | `claude-opus-5-thinking-high` |

`B5` is branched from the B2 commit rather than `main`, because its brief tells it to read
Appendix A.

**Neither is verified yet.** Sixteen adversarial rounds in this repo have found real defects in
code with passing gates, six of six on one day. Treat both as unreviewed until the refutation runs
and the gates are re-run by hand.

## 3a. B5 adjudicated — gates verified by hand, three findings

**Gates re-run by me, not taken from the report:** `pnpm test` → **46 successful, 46 total**, exit
0, both doc gates green. The campaign package contributes 9 tests across 5 files. The job stayed
exactly in remit: **0 files touched** in `packages/runner`, `packages/fix-agent`,
`packages/driver` or `packages/a11y-verify`; `DEFAULT_CALL_ESTIMATES` unchanged; no network call;
1,423 insertions, **0 deletions**.

**The strongest check available, and it passes.** I fed the price module every real envelope from
the B2 evidence and compared its output to the `costUSD` the CLI actually reported: **13 of 13
model-rows reproduce exactly**, worst absolute error $8.674e-19 — the four capped aborts included.
The two corrected multipliers landed correctly (cache write 2.0×, Sonnet at list).

The three anti-vacuity properties hold when exercised directly, not just read:

| Property | Result |
|---|---|
| No prior **and** no tier | typed refusal, no number |
| Mean over a set containing an INCOMPLETE row | `unavailable`, naming the ticket keys |
| Mean over an **empty** set | `unavailable` — the `aggregateMetrics([])` trap handled |

`measuredCostUsd` is typed `null` on the INCOMPLETE arm, so summing it is a **type error** rather
than a convention. That is the structural version, and it is the right one.

### Findings — none blocking, one worth fixing before it matters

1. **A measured prior is stamped with today's schedule id, not the one it was measured under**
   (`packages/campaign/src/predicted-cost.ts:58-67`). A prior from 2026-08-20 comes back labelled
   `claude-list-2026-08-21`. That is the exact provenance error the plan's **trap 1** exists to
   prevent — a price change read as a cost regression — so the field defeats its own purpose on the
   one input where it matters most. Cheap to fix: the prior carries its schedule.
2. **The tier default ignores the tier.** `easy`, `medium` and `hard` all return **$0.895**.
   The code says so in a comment, and it is honest — `DEFAULT_CALL_ESTIMATES` genuinely has no tier
   dimension, so there is nothing to discriminate on. But it means the **predicted-cost column
   cannot sort tickets**, which is what §2 step 3 wanted it for. This needs Shri's call: accept it
   and say so in the plan, or give B8 a tier dimension when it recalibrates. Note also that $0.895
   prices all 895,000 estimated tokens at the **input** rate, so it is likely an under-estimate —
   and an under-predicting default makes every ticket look like it will come in under budget.
3. **The ceilings are admitted in the wrong place.** Both of the above are in code comments; the
   report's *"what I could not verify"* section lists neither. A gap admitted where the reviewer
   does not read it is most of the way to an unadmitted gap.

**Also worth having, and not there:** nothing pins the price module against the recorded envelopes.
My 13/13 check was a one-off. As a fixture test it would make that correctness a **gate** — the
cheapest durable win in this branch.

~~**Recommendation: mergeable after finding 1.**~~ **Overturned by the refutation below. Read
§3b instead — this recommendation was wrong.**

## 3b. The refutation overturned my adjudication — B5 is NOT mergeable

`claude-opus-5-thinking-high`, read-only, against a `gpt-5.3-codex-xhigh` build. **Thirteen
findings, every one executed rather than read.** Full transcript, both briefs:
[`docs/history/evidence/2026-08-21-b5-refutation/`](../evidence/2026-08-21-b5-refutation/).
I re-ran the three most severe myself; all three reproduce.

**The one that matters most, and that I got wrong.** I reported that the price module reproduces
13/13 real envelopes, and treated a fixture test as a nice-to-have. The refuter planted the three
exact wrong answers the brief warned about — cache write 1.25×, cache read 0.5×, Sonnet at the
intro rate — and **all nine tests still passed**. I reproduced it: 5 files, 9 passed, with every
warned-about rate wrong.

The rates are correct *and* completely unprotected. Worse, they are unreachable: `priceTokenMix`
has one caller, `priceInputTokenEquivalent`, which hardcodes output, cache-read and cache-write to
zero. **The cache multipliers — the whole point of the B2 measurement — never execute inside the
package.** My 13/13 check was the only thing that has ever exercised them, and it was a one-off I
ran by hand.

**The other severe findings, verified by me where noted:**

| # | Finding | Status |
|---|---|---|
| 3 | `predictCost` returns $0.895 with `provenance: 'tier-default'` for `'catastrophic'`, `''`, `null`, `0`, `{}` — every garbage tier | **I reproduced all six** |
| 4 | Through the real seam the refusal **can never fire** — `resolveTier` falls back to `prediction.difficulty`, which `parseTicket` already requires. The anti-vacuity test I verified calls `predictCost({})` at the module boundary, not the seam | Repo's own rule: every eval must enter through the real seam |
| 5 | The **frozen prediction block is backfilled from the operator's own input** (`cli.ts:162,169`). Prediction-versus-outcome on difficulty then grades the operator against themselves, silently | — |
| 6 | The prediction **underpredicts by ~2×**: it prices 895,000 tokens as 100% input at $1.00/M, below every rate in §A.6. At the mix §A.4 actually measured, the same tokens cost **$1.85**. Also unpriced: the auxiliary Haiku call, and `sweep` is in `STAGE_NAMES` but not in `CallKind` | — |
| 8 | `priceScheduleId?` and `capEvents?` are **optional at the constructor with defaults** — the exact "optional, with a safe-looking default" shape, and the default is the reassuring answer. Old rows re-stamp as current after a price change | **I reproduced** |
| 12 | `assertNonBlank`'s `.trim()` trap re-introduced in three copies, and at `scorecard.ts:126` the return value is **discarded**, so `"MOS-1850 "` and `"MOS-1850"` become two rows | — |

**Finding 2** kills the guard I had counted as protection: `price-literals.test.ts` matches seven
exact decimal spellings, so a planted shadow price table using integers and `1.25` passed
unnoticed. **Finding 9** is my own finding 1, found independently.

**What came back clean:** no network, no forbidden file touched, `DEFAULT_CALL_ESTIMATES`
unchanged — and `meanMeasuredCostUsd` **survived mutation**. The INCOMPLETE-mean protection is
real.

**One thing the refuter caught about the report that I did not.** B5's pasted gate output ends in
`>>> FULL TURBO` at 15–17 ms — a turbo cache replay, not a run, and a brand-new package cannot be a
cache hit on its first build. My own `pnpm test` did execute them (46/46, and I saw the campaign
suite actually run), so the branch is genuinely green. But the *report's* evidence was a replay.
That is exactly why the playbook says run the gates yourself.

**Verdict: not mergeable.** Findings 1, 3, 4 and 5 are each sufficient on their own — a budget
instrument whose rates no test holds, a provenance label that lies, a refusal that cannot fire on
the real path, and a frozen prediction that is not a prediction.

**The open question the refuter raised, which is Shri's to answer:** is
`resolveTier`'s `ticket.tier ?? ticket.prediction.difficulty` deliberate? If gate 0's `difficulty`
and the campaign's `tier` are the same thing, the scorecard cannot measure prediction accuracy on
difficulty and should stop claiming to. If they are different, the fix is to delete the `??`, not
to validate on top of it. Findings 3, 4 and 5 all hang off that one line.

## 3c. B4 built — verified by my own runs, refutation still pending

**Every number below I re-ran myself; none is taken from the report.**

| Check | Result |
|---|---|
| `pnpm test` — turbo tasks | **44 successful, 44 total** |
| `pnpm test` — overall | **FAILS**, on one gate, for one reason — see below |
| `node eval/phase2/run.mjs` | **7 SOLVED / 2 REFUSED / 1 FIX-REFUSED** — expected |
| `node eval/phase5/run.mjs` | **7 PR-READY / 3 escalated / 0 false PASSes** — expected |
| Remit | **0 files** touched in `packages/driver`, `packages/a11y-verify`, `docs/` or `eval/` |
| `accounting` required on both arms | Yes — `types.ts:371` and `:378`, no optional marker |
| Summing across attempts | Exercised in all four directions: measured+measured is measured, **every combination involving an unavailable comes back unavailable** |

**The one gate failure is my fault, not the job's.** My brief told it to write
`SESSION-REPORT-B4.md` at the worktree root, and `check-repo-shape.mjs` fails the build on any root
markdown file. I moved the file aside and re-ran: the shape gate passes and the link gate passes.
**That file is the only failure.** The job also flagged the contradiction itself rather than hiding
it or quietly editing the gate — which is the behaviour the standing rules ask for. The template is
now fixed and the trap is recorded in [traps.md](../../traps.md).

**The report is notably stronger than B5's.** It ran three mutations to prove its tests can fail —
including planting the exact confident-`$0.00` defect the brief named — it explains why one existing
test was rewritten rather than weakened (its premise became false by contract, and the replacements
assert exact values where the old one used `toBeGreaterThan(0)`), and it names four things it could
not verify. **I checked its most self-critical claim and it holds:** runtime imports of `runner`
inside `fix-agent` went from **2 files to 3**, so "pre-existing, deepened slightly" is accurate.
That is still a latent packaging defect — `@wcag-bot/runner` is a **devDependency** of `fix-agent`
while supplying runtime values — and it predates this branch.

**The honest limit, in the job's own words:** no run with a real model happened, so **the first
end-to-end citable dollar is still unmeasured**, and `classifyLive`'s new `accounting` is produced
and tested but consumed by nothing yet.

### The refutation — three findings, one critical, and it is real

`gpt-5.3-codex-xhigh`, read-only, against a `claude-opus-5-thinking-high` build. Transcript:
[`docs/history/evidence/2026-08-21-b4-refutation/`](../evidence/2026-08-21-b4-refutation/). Far
shorter than B5's thirteen, which matches how much more careful this build was — but the critical
one holds, and **I confirmed its mechanism step by step.**

**Critical — the safety net was removed one line too early, and the code's own comment is now
false.** `packages/runner/src/run.ts:487-488`:

```
unmeasuredSegments.splice(...)                              // placeholder removed
classifyTelemetry = telemetryInputFromClassifier(...)       // ...and THIS can throw
```

The original code deliberately pushed that placeholder **before** the call so a classifier that
throws still leaves an unmeasured marker behind. This branch narrows it — correctly, since the new
`accounting` field covers the returning case — but it removes the marker **before** a new throw
site. What I verified:

- `telemetryInputFromClassifier(undefined)`, `(null)` and `({})` **all throw `TypeError`.**
- After the throw, `classifyTelemetry` stays `null`, and `run.ts:386` substitutes
  `{iterations: [], unmeasured: [], zeroCallDeclarations: 0}` — a declaration of *no classify
  spend*, with nothing behind it.
- The comment at `run.ts:360-365` enumerates exactly two cases for `null` and says the second
  "leaves its unmeasured segment behind". **There is now a third case it does not cover**, and in
  that case nothing is left behind. An absent value making a claim — the defect shape CLAUDE.md
  names.

**How reachable is it?** It needs a caller that omits `accounting`, which TypeScript forbids — but
**this repo's own eval harnesses are JavaScript**: `eval/phase5/run.mjs`, `eval/variance/run.mjs`
and `eval/phase5/live-ticket.mjs` all call `runTicket`, and TypeScript cannot protect them. I
checked: **none injects `deps.classify` today**, so the defect is **latent, not firing**. `Classifier`
is a public exported contract, so latent is not the same as safe. The fix is one line — remove the
placeholder *after* the telemetry call, or wrap it.

**High — malformed unavailable telemetry launders into `measured(0)`.** `aggregateMetrics` keys on
the `unmeasuredSegments` counter rather than the `status` field, so an `unavailable` value carrying
`unmeasuredSegments: 0` from an untyped boundary is read as measured zero. I did not reproduce this
one end to end; it appears to be a pre-existing property of `aggregateMetrics` that the new
classifier path now exposes to a second caller.

**Medium — the report claims a green shape gate while the tree is red.** Already covered above, and
caused by my brief.

### Verdict on B4: mergeable after the one-line ordering fix

Unlike B5, nothing here is unprotected or mislabelled. The contract is required on both arms, the
summing poisons correctly in all four directions, both eval instruments reproduce exactly, and the
tests were mutation-checked by the builder and hold. **Three things to land before merge:**

1. Move the placeholder-removal *after* `telemetryInputFromClassifier`, and correct the
   `run.ts:360-365` comment to name the third case. Add the test the refuter asks for: a classifier
   that omits `accounting` must produce **unavailable** telemetry with a reason, never measured
   zero.
2. Move `SESSION-REPORT-B4.md` to `docs/history/sessions/` with an `INDEX.md` line — my brief's
   error, and the template is already fixed.
3. Decide whether the `aggregateMetrics` status-versus-counter question is its own ticket. I
   believe it is pre-existing, and it should not be smuggled into this branch.

## 4. What is ready to go, and what needs Shri

**Ready — briefs written and linted, not launched:**

- `B3-dollar-ledger.md` — the dollar dimension on `BudgetLedger`, the $5 ceiling, and the
  `readTokens` fix that stops capped aborts recording zero spend. Held back deliberately: it
  touches `packages/fix-agent/src/claude.ts`, and running it beside B4 risks a collision.

**Needs Shri — these are decisions, not work:**

1. **The four §5 defaults in the plan are still unconfirmed**, and B2 sharpened two of them. §5.1's
   dollar is a **list-price equivalent**, not an invoice — nothing in the envelope names the
   subscription this host is logged in under. §5.4's "$5 cap" is a stop, not a bound.
2. **Merge decisions on B4 and B5** after refutation. I did not merge.
3. **The intake pull (plan §2 step 1) has not run.** It reaches Jira, so it is human-authorised by
   the plan's own terms, and B5's brief explicitly forbids the job from doing it.
4. Roadmap item 8 — the Phase-A QE session convention — is still the thing that unblocks measuring
   the 90%. Unchanged from the last handoff.

## What I deliberately did not do

- **No `pnpm test` run on the main worktree.** Two cursor jobs were rebuilding concurrently, and
  the playbook's own trap says never measure across a concurrent rebuild. My changes there are
  docs-only; `check-repo-shape.mjs` and `check-doc-links.mjs` were run directly and are green.
- **No code change for the defect in §2.** It has a brief and a home (B3). Fixing it inline while
  B4 held the same package would have been the collision the playbook warns about.
- **No third concurrent cursor job.**
