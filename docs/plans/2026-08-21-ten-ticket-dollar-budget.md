# docs/plans/2026-08-21-ten-ticket-dollar-budget.md — sort the next ten tickets, and price every one

**Written 2026-08-21 on Shri's ask:** the budget constraints are not confirmed yet, so plan how the
next ten tickets get sorted, and check the cost of each ticket, so a ticket lands below one dollar.

**The standing directive this plan operationalizes is D-budget**
([review verdicts](../history/sessions/2026-08-21-stable5-review-verdicts.md)): **$5 hard cap per
ticket now, glide the batch mean below $1 over time.** This plan does not replace that directive.
It binds it to the ten tickets of batch two: which tickets, in what order, what each may spend, how
the spend is measured, and which number decides "below a dollar". It invents no new machinery —
every mechanism named here already exists or is already a roadmap item.

---

## 1. What already stands — do not rebuild it

| Piece | Where | Status |
|---|---|---|
| Selection rule for the ten | [batch-two plan](./2026-08-15-batch-two-headless.md) §2 | standing; the intake pull has to run |
| $5 → sub-$1 directive | D-budget, 2026-08-21 | standing |
| Dollar observability — `total_cost_usd`, parsed fail-closed | `packages/fix-agent/src/claude.ts` (B1) | built; used by the first measurement |
| Per-call hard dollar cap | `claude -p --max-budget-usd` | fires, aborts hard, writes no files — **but see §3: it bounds the work, not the spend, and its abort is currently unaccounted** |
| Per-ticket token cap + call estimates | `packages/driver/src/config.ts` (`budgetCapTokens`, `DEFAULT_CALL_ESTIMATES`) | built, unwired until B3 |
| Effective-token definition | [ADR 0005](../decisions/0005-effective-tokens.md) | frozen; two open items in §7 below |
| First measured cost row | [headless batch session](../history/sessions/2026-08-20-headless-claude-batch.md) | fix seat, Haiku: **$0.0538/ticket mean (v2)** on ten prescriptive tickets |
| What still blocks a complete dollar | B2, B3, B4 | roadmap Now |

## 2. The sort — batch-two §2, plus one new column

The selection rule is unchanged. This plan adds a **predicted-cost column** and nothing else.

1. **Fresh intake pull**, read-only, of open unblocked `MOS-*` accessibility tickets from
   jira.granicus.com, by the [jira-tiers method](../history/sessions/2026-08-14-jira-tiers.md).
   The 2026-08-20 pull found 32; the queue may have moved, so pull again.
2. **Tier each ticket** easy / medium / hard, with the tier reason recorded.
3. **Predict the cost of each ticket, in dollars, before any fix work.** Two sources, in order:
   the **measured prior** where one exists — ten of the queue's tickets already carry a fix-seat
   measurement from 2026-08-20 — otherwise the **tier default** derived from
   `DEFAULT_CALL_ESTIMATES` at the ladder's model prices (§4). The prediction is written to the
   scorecard prediction block and frozen, then graded after the run, like every other prediction.
4. **Order: easy → medium → hard**, sequential, one ticket at a time. At least one deliberately
   NOT_COVERED ticket stays in the window so the batch is not cherry-picked. MOS-1909 is the named
   backup; MOS-1908 re-enters only if its prose changed. The ten measured tickets are cheap-risk
   candidates *because* their cost prior is measured — but they are unusually prescriptive, so
   they cannot fill the whole window without gaming the batch. One of them, MOS-1920, prescribes
   a suspect behaviour in the ticket itself; it goes through the triage gate like any other and an
   abstention there is a complete outcome.
5. **The triage gate runs first on every ticket** (batch-two §5 step 2): classify + one baseline
   reproduction, ≈10–50K tokens. An abstention costs cents, not dollars, and protects the mean.

## 3. The budget check on each ticket — before, during, after

- **Before.** Predicted dollars on the frozen scorecard block (§2 step 3).
- **During.** Two caps, both hard aborts, never logged warnings: the per-call
  `--max-budget-usd` and the per-ticket ceiling — **$5 Claude-side spend** per D-budget — enforced
  by the driver across a ticket's calls once B3 wires it. The driver's token cap
  (`budgetCapTokens`) stays on as the variance alarm; a breach of either is a typed refusal that
  can be re-run at a higher cap or escalated to a human.

  > **Measured 2026-08-21, and it changes what the $5 means**
  > ([ADR 0005 §A.7](../decisions/0005-effective-tokens.md#a7-the-budget-abort-zeroes-usage-while-spending-real-money--and-the-parser-then-discards-the-cost)).
  > **(a) `--max-budget-usd` bounds the work, not the spend.** A call given a $0.02 cap cost
  > $0.037164 — 1.86× its cap; $0.001 caps landed at 5.0× and 9.4×. The cap fires after spend
  > crosses it, so a $5 per-ticket ceiling enforced this way is **$5 plus one call's overshoot**,
  > not a $5 guarantee. Say that, or the published mean rests on a bound that does not hold.
  > **(b) A capped abort is currently recorded as unaccounted.** It returns `usage` with every
  > counter zero beside a real `total_cost_usd` and a real `modelUsage`, and
  > `packages/fix-agent/src/claude.ts:280` therefore reports the cost `unavailable`. The most
  > expensive failure mode the driver has is the one that records no spend. Fixing it means reading
  > `modelUsage` (ADR §A.3) and rides **B3**.
- **After.** Measured `costUsd` summed per stage (triage / brief / fix / refute / adjudicate /
  sweep), one scorecard row per ticket: effective tokens by stage, dollars, cap events, verdict
  against the prediction. A dollar figure is citable **only** from a run whose accounting is
  COMPLETE — which is why B4 (classify's missing accounting field) sits on the critical path. Runs
  before B4 print INCOMPLETE, and an INCOMPLETE row is never averaged into the headline mean.

## 4. The arithmetic — prices, anchors, and what a dollar buys

**List prices, checked 2026-08-21, per million tokens.** Cache read is 0.1× the input rate.

> **Corrected 2026-08-21 by the B2 measurement** ([ADR 0005 §A.4](../decisions/0005-effective-tokens.md#a4-what-total_cost_usd-charges-under-this-hosts-login)).
> This paragraph used to say cache write is 1.25× the input rate, which is the **5-minute** rate.
> Measured on seven runs: the CLI writes **1-hour** entries — `ephemeral_5m_input_tokens` is 0 and
> `ephemeral_1h_input_tokens` carries every cached token, in 7 of 7 — so the applicable multiplier
> is **2.0× the input rate**. Every cache-write token costs **1.6× more** than this section
> originally predicted. The Sonnet **intro** rates below are also *not* what `total_cost_usd`
> charges: it reproduces Sonnet at list. Both corrections are measured, not inferred.

| Model | Input | Output | Cache read | Cache write |
|---|---:|---:|---:|---:|
| `claude-haiku-4-5` | $1.00 | $5.00 | $0.10 | $2.00 *(1-hour write, measured)* |
| `claude-sonnet-5` | $3.00 *(intro $2.00 not applied — measured)* | $15.00 *(intro $10.00 not applied)* | $0.30 | $6.00 *(1-hour write, measured)* |
| `claude-opus-5` | $5.00 | $25.00 | $0.50 | $10.00 *(1-hour write, by ratio — unmeasured)* |

Every Sonnet rate is exactly 3× the Haiku rate and every Opus rate exactly 5× — so a run with the
same token-mix shape costs exactly 3× or 5× its Haiku dollar. **The intro window is struck from
this claim:** the meter charges Sonnet at list, measured, so there is no 2× regime to plan around.

**Measured anchors (2026-08-20, `usage`-based, fix seat only):**

- Mean **108,087 effective tokens / $0.0538 per ticket** (v2) across ten prescriptive tickets;
  v1 was 290,250 / $0.0834 with one 1.78M-token runaway at $0.3857 that the cap later caught.
- Implied blended rate: **≈$0.50 per million effective tokens on Haiku** for that mix shape.
- One Sonnet escalation call: **$0.0664**.
- Cross-invocation prompt caching is broken **on the Haiku seat** — `cache_read` was 0 in all five measured conditions,
  so every fresh `claude -p` call pays the cache-write premium. Within one agentic session caching
  works (101,745 tokens read on one ticket). Until the cross-call prefix is stabilized, more calls
  is strictly more expensive than longer calls.

**What a dollar buys, at the measured mix shape.** The Haiku and Sonnet rows are now measured;
only the Opus row is still a price-ratio derivation.

| Model | ≈ $/M effective | $1 buys | The $5 cap buys |
|---|---:|---:|---:|
| Haiku (measured, cache-read-heavy mix) | $0.50 | ≈2.0M tokens | ≈10M |
| Haiku (measured 2026-08-21, cache-write-heavy mix) | $1.05–$1.58 | ≈630K–950K | ≈3.2M–4.8M |
| ~~Sonnet, intro~~ — **the meter does not apply it** | — | — | — |
| Sonnet, list (measured 2026-08-21) | $2.24–$3.75 | ≈270K–450K | ≈1.3M–2.2M |
| Opus (by price ratio — unmeasured) | $2.50 | ≈400K | ≈2.0M |

**A blended $/M is a property of the call shape, not of the model.** The $0.50 anchor and the
$1.05–1.58 measurement are the same schedule at two ends of it: the first is mostly cache **reads**
at 0.1× inside long sessions, the second mostly cache **writes** at 2.0× on single-shot calls.
Quoting either without its shape is not a measurement. **And both sides of any token→dollar
conversion must use the same token basis** — see the correction to trap 3 below. The 3–4M token
target is a `usage`-basis number, so it converts only with a `usage`-basis rate.

**The honest feasibility statement.** The batch-two token target
([ticket-calibration](../ticket-calibration.md) §9) is 3–4M effective tokens per ticket — on the
Haiku blend that is **$1.50–2.00, above the dollar goal**. So the two targets are not the same
claim: sub-$1 needs a ticket's Claude-side spend under ≈2M Haiku-blend tokens, and under ≈670K if
it goes Sonnet-heavy at list price. The measured fix-seat mean sits ~18× below that line, but it
excludes classify, the verifier loop, judgment and the sweep, and it was earned on tickets that
carry their fix in the description. A projected full-loop ticket with no escalation is roughly
**$0.10–0.35**; one Sonnet rung adds **$0.07–0.50**; a hard ticket that runs its whole loop on
Sonnet can burn $1–2 alone, which the mean survives only if most tickets stay on Haiku — exactly
what the gate-verdict-only escalation rule is for. **Verdict: a sub-$1 batch mean is plausible and
unproven.** This plan's job is to measure it per ticket under the $5 cap and publish the
decomposition — not to promise it.

## 5. What "below a dollar" means — defaults for Shri to confirm

The ask says the budget constraints are not confirmed. These four defaults make the target
measurable now; each is a yes/no for Shri, and a "no" changes the definition, not the machinery.

1. **The metric is the batch mean of Claude-side dollars per ticket** — every seat that reports
   `total_cost_usd` (classify, brief if it ever calls a model, fix, adjudicate, sweep residue),
   from COMPLETE-accounting runs only. **Measured 2026-08-21: that dollar is a *list-price
   equivalent*.** `total_cost_usd` reproduces the published list schedule exactly over
   `modelUsage`, and nothing in the envelope names the subscription this host is logged in under.
   So the headline number answers "what would these tokens cost at list", not "what was Shri
   invoiced". Those differ under any subscription plan. Label it, or the first person to compare it
   to a bill will find a gap nobody predicted.
2. **Refutation stays outside the dollar figure.** cursor-agent reports no cost field, so refute
   spend is reported in tokens *beside* the mean, never silently inside or outside it. If the
   confirmed budget must include refutation, the only honest denominators today are tokens, or a
   subscription amortization Shri names.
3. **Abstentions and capped aborts count in the mean.** Their spend is real and small — the
   triage gate is cents — and excluding them would cherry-pick the denominator.
4. **The per-ticket bound stays $5 for this window; sub-$1 binds the mean, not each ticket.**
   The cap ratchets down only between windows, from the published mean — a cap that moves
   mid-window is a finding (B8 freeze rule). **Measured 2026-08-21: "$5" means "no ticket continues
   past $5", not "no ticket exceeds $5".** The overshoot was 1.86× on a $0.02 cap (§3). At $5 the
   overshoot is one call's spend rather than a multiple, so the practical bound is tighter — but
   the sentence still has to be written the true way.

## 6. Work items — deltas riding existing roadmap numbers

Nothing here gets a new letter. All cursor-built, gated, cross-family refuted, as always.

| Delta | Rides on | What it adds |
|---|---|---|
| Dollar authority | **B2** | Settle the measured 24% `usage` vs `modelUsage` gap; state what `total_cost_usd` charges under this host's login; append both to ADR 0005 before any before/after dollar claim |
| Predicted-cost column | **B5** | Tier/selection script emits predicted dollars per ticket (measured prior where one exists, tier default otherwise); scorecard gains predicted-$, measured-$, and cap-event fields; every run records which price schedule was in force |
| Ticket-level dollar ledger | **B3** | The driver sums stage `costUsd` per ticket and enforces the $5 Claude-side ceiling across calls; per-call `--max-budget-usd` is already proven; without B4 the row prints INCOMPLETE |
| Estimate recalibration | **B8** | Unchanged — recalibrate `DEFAULT_CALL_ESTIMATES` from tickets 1–2 and freeze; at that moment also record the dollar equivalent of `budgetCapTokens` |

## 7. Traps this plan must not re-buy

1. **The price schedule changes inside the window.** Sonnet intro pricing ends **2026-08-31** —
   plausibly mid-batch. The same tokens then cost ~1.5× the dollars, and `total_cost_usd` is
   computed at call time. Record the schedule per run; a run-vs-run dollar comparison across that
   date that ignores it reports a regression that is actually a price change.
2. **An all-zero usage object is the absence of a measurement, not a cheap call.** Measured: a
   not-logged-in envelope declares `total_cost_usd: 0` beside `subtype: "success"`. The fail-closed
   parser already refuses it; never hand-sum raw envelopes around it.
3. ~~**`usage` and `modelUsage` disagree by 24% in one measured envelope.**~~ **Settled
   2026-08-21 by B2** ([ADR 0005 §A.3](../decisions/0005-effective-tokens.md#a3-the-dollar-authority-is-modelusage-not-usage)).
   The authority for a dollar is **`modelUsage`**: `total_cost_usd` equals `sum(modelUsage[*].costUSD)`
   exactly, in 7 of 7 runs. **And the gap is not 24% — it is 17%–76%, and it grows with prompt
   size.** Its cause is a second, auxiliary `claude-haiku-4-5` call that `usage` never reports,
   that `--safe-mode` does not remove, and that receives the prompt text uncached: 900 input tokens
   on a 41-character prompt, 9,310 on a 40,285-character one. A `--model claude-sonnet-5` call
   bills two models. Because `readTokens` reads `usage` while cost comes from `total_cost_usd`,
   every telemetry row today pairs a **complete** cost with an **incomplete** token count, and any
   $/M derived from that pair is inflated by 1.24×–1.76×. Fixing which object is summed is a code
   change that rides B3; the ADR records the decision.
4. **The $0.0538 anchor is not a full-loop or capability number** — fix seat only, no oracle
   verification, tickets that name their own files. Cite it as an anchor, never as the achieved
   cost.
5. **Run-to-run variance exceeds lever effects at n=1** — MOS-1901 moved 3.4× on an unchanged
   ticket. A per-ticket dollar delta needs repeats before it is attributed to anything.
6. **A cap that moves mid-window is a finding.** The glide to $1 happens between windows, from
   published means, never during one.
7. **An all-zero `usage` no longer means "the call never reached the model".** Measured 2026-08-21:
   a budget abort produces that exact shape after billing 9,310 input tokens. The fail-closed
   parser's refusal is still correct for tokens; its stated *reason* is not, and its decision to
   discard the cost as well is a defect. Do not reason from an all-zero `usage` to "nothing
   happened" anywhere else.
8. **A dollar cap that aborts is not a dollar cap that bounds.** Overshoot measured at 1.86×–9.4×.
   Any statement of the form "no ticket can exceed $X" is false as written; the true statement is
   "no ticket continues past $X".

## 8. What this plan does not change

- **The §9 token targets stay the abort/continue authority for the batch.** The dollar is a
  second instrument beside tokens, never a replacement — ADR 0005 forbids inferring cost from
  token counts, and tokens stay the primitive record.
- **The do-not-cut list stands.** Sub-$1 is never bought by trimming cross-family refutation, the
  sweep's re-execution, live FAIL→PASS, evidence quality, or stop-the-line semantics.
- **Verification never learns.** Cost telemetry feeds authoring and reporting only.
- **Nothing is pushed and no PR opens without Shri's authorization.**
