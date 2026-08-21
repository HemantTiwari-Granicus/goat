# 2026-08-21 — B2: what a dollar is, measured

**Started from** [the ten-ticket dollar-budget plan](../../plans/2026-08-21-ten-ticket-dollar-budget.md).
Its §6 puts **B2 — dollar authority** first: settle the `usage` vs `modelUsage` gap, say what
`total_cost_usd` charges under this host's login, and append both to
[ADR 0005](../../decisions/0005-effective-tokens.md) *before any before/after dollar claim*. That is
measurement work, and it gates everything else in the plan, so it ran first.

**Instrument:** eleven `claude -p` runs on CLI **v2.1.237**, through the exact flag set
`CLAUDE_BASE_ARGS` (`packages/fix-agent/src/claude.ts:116`), each in a fresh empty cwd, at two
prompt sizes (41 and 40,285 characters) and two models. Raw envelopes, the measurement script and
the fitting scripts are in
[`docs/history/evidence/2026-08-21-b2-dollar-authority/B2/`](../evidence/2026-08-21-b2-dollar-authority/B2/).
Every finding below is in ADR 0005 Appendix A with its arithmetic. **No code changed.**

---

## What was found

**1. The dollar authority is `modelUsage`.** `total_cost_usd` equals `sum(modelUsage[*].costUSD)`
exactly, in 7 of 7 healthy runs. It has no arithmetic relationship to `usage`.

**2. The 24% gap is real, explained, and it is not 24%.** It is **17%–76%**, and it grows with
prompt size. The cause is a second `claude-haiku-4-5` call that the CLI makes, that `usage` never
reports, that `--safe-mode` does **not** remove, and that receives the prompt text **uncached** —
900 input tokens on a 41-character prompt (identical across three repeats), 9,310 on a
40,285-character one. A `--model claude-sonnet-5` call bills **two** models.

Because `readTokens` reads `usage` while cost comes from `total_cost_usd`, **every telemetry row
today pairs a complete cost with an incomplete token count.** Any $/M derived from that pair is
inflated by 1.24×–1.76×. The definition in ADR 0005 is right; it is being applied to the wrong
object.

**3. Two prices in the plan were wrong, both in the expensive direction.**

- **Cache write is 2.0× the input rate, not 1.25×.** The CLI writes **1-hour** cache entries: in
  7 of 7 runs `ephemeral_5m_input_tokens` is 0 and `ephemeral_1h_input_tokens` carries every cached
  token. 1.25× is the 5-minute rate. Every cache-write token costs **1.6× more** than §4 predicted.
- **Sonnet is charged at list, not the introductory rate.** $3.00/$15.00, not $2.00/$10.00.

Both were identified by fitting the cache rates from the observations rather than assuming them.
Two equations in two unknowns always fit exactly, so **the residual is not the discriminator — the
multipliers are.** Only the list assumption lands on published round numbers (cache read at exactly
0.1000× input); the intro assumption forces 0.1533×, which nobody publishes. Haiku confirms the
2.0000× write multiplier independently from a different model.

**4. ADR 0005's disjointness clause reproduces on Claude.** In 7 of 7 runs the `usage.iterations`
counters sum to exactly the top-level counters, and a cached prefix **moves out of** `input_tokens`
(`input_tokens: 10` beside `cache_creation_input_tokens: 12201`). Raw-sum is correct here. But a
cache-write token costs 2.0× input and a cache-read token 0.1× — **a 20× spread inside one summed
counter** — which is the Claude-side receipt for why the ADR bans inferring cost from tokens.

## The defect this turned up on the way

Measuring the price schedule needed `--max-budget-usd`, and testing it found a live defect in the
shipped provider. **On a budget abort the envelope reports `usage` with every counter zero, beside a
real `total_cost_usd` and a real `modelUsage`.**

`claude.ts:245` refuses an all-zero `usage` — correctly, for tokens. But `claude.ts:280` then
discards the **cost** as well, reasoning that a cost with no token count behind it is not accounted
spend. On this envelope there *is* a token count behind it, in `modelUsage`. So **the most expensive
failure mode the driver has is the one that records no spend** — precisely the hazard
`packages/driver/src/budget.ts` was written to name.

Two further corrections fall out of the same four runs:

- **An all-zero `usage` no longer implies the call never reached the model.** The comment at
  `claude.ts:212-226` says it does. A budget abort produces that shape after billing 9,310 input
  tokens. The refusal stays right; the stated reason is now wrong in one direction.
- **`--max-budget-usd` bounds the work, not the spend.** A $0.02 cap cost **$0.037164** — 1.86× its
  cap. The $0.001 caps landed at 5.0× and 9.4×. **A $5 per-ticket ceiling enforced this way is $5
  plus one call's overshoot, not a $5 guarantee.** The abort itself is honest: exit 1,
  `is_error: true`, and the scratch cwd was empty in 4 of 4.

The write-isolation claim is unaffected and was re-confirmed: **no cwd residue in 11 of 11 runs.**

## What changed in the repo

- [ADR 0005](../../decisions/0005-effective-tokens.md) gains **Appendix A** (§A.1–A.7): the Claude
  disjointness measurement, the `modelUsage` decision, the fitted price schedule, the
  cross-invocation cache counter-example, the blended-rate table, and the budget-abort defect.
- The [dollar-budget plan](../../plans/2026-08-21-ten-ticket-dollar-budget.md) is corrected **in
  place** at §1, §4 and §7, each correction citing the measurement. Trap 3 is struck as settled;
  two new traps are added.
- Evidence: eleven raw envelopes plus `measure.sh`, `cap.sh`, `analyse.mjs` and `solve.mjs`, so
  every number here is re-derivable.

## What this does NOT settle — read before citing a dollar

- **Whether Shri's account is invoiced these amounts.** `total_cost_usd` reproduces the published
  list-price schedule exactly, so it is a **list-price-equivalent meter**. Nothing in the envelope
  names the subscription this host is logged in under, and this measurement cannot see it. Every
  dollar this repo publishes must be labelled *list-price-equivalent* until Shri says otherwise.
- **The `readTokens` fix is not made.** Repointing it at `modelUsage` is a code change and rides
  **B3**. Until then, recorded token counts stay 17%–76% low on the Claude seat.
- **The blended $/M is a property of the call shape, not the model.** The 2026-08-20 anchor of
  ≈$0.50/M and this session's $1.05–1.58/M are the same schedule at two ends: mostly cache **reads**
  at 0.1× in long sessions, versus mostly cache **writes** at 2.0× on single-shot calls. Neither is
  quotable without its shape.
- **What the auxiliary haiku call is for.** Not determined, and not asserted.
- **What wrote the prefix the Sonnet runs read.** Both Sonnet runs report `cache_read: 3289`,
  including the first. That is a counter-example to "cache_read was 0 in all five measured
  conditions" as a universal claim, and nothing more.
- **n is small.** Three repeats at one prompt size, two at another. Run-to-run variance on real
  tickets exceeds lever effects at n=1 (plan §7 trap 5); these are single-shot calls on a fixed
  prompt, which is a much tighter instrument, but it is still not a ticket.

## In flight when this was written

Two cursor jobs, both gate-verified and cross-family refuted before any merge is proposed:

- **B4** — the `ClassifierResult` accounting field, on `work/B4-classifier-accounting`. It is the
  plan's stated critical path: until it closes, any run including classify reports INCOMPLETE by
  design and batch two cannot publish a citable cost.
- **B5** — campaign scaffolding: the dated price-schedule module (carrying the two corrected
  multipliers above), the predicted-cost column with required provenance, the scorecard and the
  tier/selection script. Branched from the B2 commit rather than `main`, because its brief tells it
  to read Appendix A.

**Nothing is pushed. No PR is open.**
