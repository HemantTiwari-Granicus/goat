# ADR 0005 — Effective tokens are raw-sum

**Status:** accepted · **Date:** 2026-08-15

## Decision

`effectiveTokens` is defined as the raw sum:

`inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens`

Primitive counters stay raw in telemetry records. Any normalized view is a
separate derived metric, not a rewrite of the primitive fields.

## Why

The cost ladder in `TICKET-CALIBRATION.md` is currently estimated, and this
ticket's instrument exists to make before/after claims measurable. A frozen
definition has to be:

1. **Computable from provider output alone.** `cursor-agent` reports raw token
   counters; no model-pricing metadata is required to compute this sum.
2. **Version-stable and auditable.** Recomputing from stored raw fields is
   deterministic, and disagreements are explainable by arithmetic rather than
   pricing-table drift.
3. **Compatible with fail-closed accounting.** When one segment is unmeasured,
   totals are typed unavailable with explicit unmeasured counts; no silent
   normalization fills gaps.
4. **The four counters are disjoint, which is what makes raw summation correct.**
   Measured on `cursor-agent` across three runs of the same prompt:
   `inputTokens` and `cacheReadTokens` are constant-sum — a cache hit moves
   tokens from the first into the second rather than adding them to both, so no
   token is counted twice and the sum is *cache-neutral*: a cached and an
   uncached run of the same prompt score identically. This was assumed and never
   written down; recording it here is what a future reader needs before deciding
   the metric double-counts and "fixing" it.

## What This Forecloses

- **No implicit cache normalization in `effectiveTokens`.** Discounting cache
  reads/writes by policy or provider pricing tiers is out of scope for this
  metric.
- **No silent migration of stored token fields.** Historical records remain raw;
  any future normalized metric must be additive and named separately.
- **No inferred costs from token counts alone.** `costUsd` remains unavailable
  unless a provider (or an explicitly configured pricing table) supplies a
  measurable USD basis.

---

## Appendix A — the Claude envelope, measured (B2, 2026-08-21)

**Status of this appendix:** it does not change the decision above. It records what the four
counters mean on the *second* provider, and it names the authority for a dollar. Roadmap item B2
required both before any before/after cost claim. The measurement is **eleven** `claude -p` runs on
CLI **v2.1.237**, through the exact flag set `CLAUDE_BASE_ARGS`
(`packages/fix-agent/src/claude.ts:116`), each in a fresh empty cwd: **seven** uncapped runs at two
prompt sizes and two models (§A.1–A.6), plus **four** varying `--max-budget-usd` (§A.7). The seven
returned `is_error: false`. **All eleven left the cwd empty**, which re-confirms the write-isolation
claim `--tools ""` rests on. Raw envelopes:
[`docs/history/evidence/2026-08-21-b2-dollar-authority/B2/`](../history/evidence/2026-08-21-b2-dollar-authority/B2/).

### A.1 Disjointness holds on Claude, so raw-sum stays correct

The reason clause §Why.4 gives for raw summation was measured on `cursor-agent`. It reproduces
here. In 7 of 7 runs the `usage.iterations` counters sum to exactly the top-level counters, and a
cached prefix **moves out of** `input_tokens` rather than being counted in both places: the 40 KB
prompt reports `input_tokens: 10` beside `cache_creation_input_tokens: 12201`. No token is counted
twice. `effectiveTokens` as a raw sum is correct on this provider.

### A.2 A raw-sum token is not a unit of cost, and on Claude the spread is 20×

Measured rates below: a cache-**write** token costs **2.0× the input rate** and a cache-**read**
token **0.1×**. Both are summed into `effectiveTokens` with equal weight, so two runs with
identical `effectiveTokens` can differ in price by up to twentyfold. This is not a defect in the
metric — §What This Forecloses already bans inferring cost from token counts. This paragraph is the
Claude-side receipt for why that ban has to hold.

### A.3 The dollar authority is `modelUsage`, not `usage`

`total_cost_usd` equals `sum(modelUsage[*].costUSD)` **exactly in 7 of 7 runs**, to within floating
point (< 1e-12). It has no arithmetic relationship to `usage`.

The gap between the two objects was first seen on 2026-08-20 (`usage.input_tokens 3752` vs
`modelUsage.inputTokens 4649`, 897 tokens) and recorded as "a 24% gap". **It is not a constant, and
24% is one point on a curve.** Measured across prompt sizes:

| run | prompt | `usage` sum | `modelUsage` sum | gap | gap as % of `usage` |
|---|---:|---:|---:|---:|---:|
| haiku-small ×3 | 41 chars | 3,798 / 3,840 / 3,844 | 4,712 / 4,750 / 4,756 | +914 / +910 / +912 | 24.1% / 23.7% / 23.7% |
| haiku-large ×2 | 40,285 chars | 12,277 / 12,280 | 21,599 / 21,602 | +9,322 | **75.9%** |
| sonnet-small | 41 chars | 5,260 | 6,169 | +909 | 17.3% |
| sonnet-large | 40,285 chars | 19,672 | 28,994 | +9,322 | 47.4% |

**The cause: a second, auxiliary model call that `usage` does not report.** `usage` describes the
requested model's assistant turn. `modelUsage` describes every model call the CLI made. The
difference is a `claude-haiku-4-5` call that is present in all seven runs, is **not** removed by
`--safe-mode`, and is billed:

- 900 input tokens on the 41-character prompt — **identical in all three repeats**.
- 9,310 input tokens on the 40,285-character prompt — identical in both repeats.
- 9 to 14 output tokens throughout.

It receives the prompt text **uncached**, so its cost scales with prompt size while the main call's
copy of the same text goes into the cache-write counter. That is why the gap grows from 24% to 76%.

**The identity is exact, and it took two models to see it.** `modelUsage` aggregates **by model
id**. When the requested model is Sonnet, the auxiliary Haiku call lands under its own key and
`modelUsage["claude-sonnet-5"]` is then **byte-identical to `usage`** — `2 / 4 / 3289 / 16377` on
one run, `2 / 4 / 3289 / 1965` on the other. When the requested model is Haiku, the auxiliary call
shares the key and the two are **summed into one entry**, which is what makes the gap look like
noise in the requested model's own counters. The auxiliary amounts are the same either way (900
input on the short prompt, 9,310 on the long one), so it is the same call in both cases.

So the rule is: **`usage` is the requested model's turn; `modelUsage` is every call, grouped by
model id.** A Haiku-only measurement cannot separate the two, which is why the 2026-08-20 session
could see the 897-token gap but not its cause. What this auxiliary call is *for* was not determined
and is not asserted here.

**The consequence for this repository.** `packages/fix-agent/src/claude.ts:227` `readTokens` reads
`usage`, while `costUsd` comes from `total_cost_usd`. So a telemetry row pairs a **complete** cost
with an **incomplete** token count. Any "dollars per million effective tokens" computed from those
two fields is inflated by the gap — by 1.24× on a small prompt and 1.76× on a 40 KB one. The
recorded `effectiveTokens` is the right *definition* applied to the wrong *object*.

**Decision:** for the Claude provider, `effectiveTokens` must be summed from `modelUsage`, which is
the object the charge is computed from. `usage` stays recorded beside it as the main-turn view.
Neither is deleted; a row that carries only `usage` is INCOMPLETE, not merely imprecise. Changing
what `readTokens` reads is a code change and is **not** made by this ADR — it rides B3.

### A.4 What `total_cost_usd` charges under this host's login

It is a **list-price computation over `modelUsage`**, and two of the rates differ from what
[the ten-ticket budget plan](../plans/2026-08-21-ten-ticket-dollar-budget.md) §4 assumed.

Fitting the cache rates from the observations, taking the published input/output rates as given:

| model | assumed input/output | fitted cache read | fitted cache write |
|---|---|---:|---:|
| `claude-haiku-4-5` | $1.00 / $5.00 | not exercised (no reads) | $2.0000/M = **2.0000× input** |
| `claude-sonnet-5` | list $3.00 / $15.00 | $0.3000/M = **0.1000× input** | $6.0000/M = **2.0000× input** |
| `claude-sonnet-5` | intro $2.00 / $10.00 | $0.3067/M = 0.1533× input | $6.0000/M = 3.0000× input |

Both Sonnet rows fit their observations exactly, and they must — two equations, two unknowns always
do. **The residual is therefore not the discriminator; the multipliers are.** Only the list
assumption lands on published round numbers: cache read at exactly 0.1× is the published multiplier
on every Anthropic model, and 0.1533× is not a rate anyone publishes. Haiku confirms the write
multiplier independently at exactly 2.0000×, from a different model on a different run.

Two corrections follow:

1. **The CLI writes 1-hour cache entries, not 5-minute ones.** In 7 of 7 runs
   `usage.cache_creation.ephemeral_5m_input_tokens` is **0** and every cached token sits in
   `ephemeral_1h_input_tokens`. So the applicable cache-write multiplier is **2.0×** input, not the
   1.25× that applies to 5-minute entries. Plan §4 quoted the 5-minute rate. Every cache-write
   token therefore costs **1.6× more** than that table predicts.
2. **The Sonnet introductory rate is not being applied.** `total_cost_usd` reproduces Sonnet at
   list ($3.00/$15.00). Plan §4 assumed the intro rate ($2.00/$10.00) held through 2026-08-31. It
   does not hold for what this meter reports.

**What this number is, stated exactly.** It is the list-price equivalent of the tokens
`modelUsage` reports. Whether Shri's account is *invoiced* that amount depends on the subscription
this host is logged in under, and **nothing in the envelope reveals that**. This measurement cannot
close the question and does not claim to. Every dollar this repository publishes is therefore a
*list-price-equivalent* dollar, and must be labelled as one.

### A.5 Cross-invocation cache reads are not always zero

Plan §4 records "`cache_read` was 0 in all five measured conditions". That is not general: both
Sonnet runs report `cache_read_input_tokens: 3289`, including the first Sonnet invocation in the
batch. The three Haiku runs did report 0. **What wrote the prefix those runs read was not
established**, so this is a counter-example to the universal claim and nothing more. The planning
consequence — that more calls cost more than longer calls — still holds on the Haiku seat where the
batch's spend actually lands.

### A.6 Blended rate, measured, on both token bases

| run | $/M on `usage` | $/M on `modelUsage` |
|---|---:|---:|
| haiku-small ×3 | 1.300 / 1.292 / 1.303 | 1.048 / 1.045 / 1.053 |
| haiku-large ×2 | 2.779 / 2.780 | 1.579 / 1.580 |
| sonnet-small | 2.621 | 2.235 |
| sonnet-large | 5.525 | 3.749 |

These do not contradict the 2026-08-20 anchor of ≈$0.50/M on Haiku; they are a different mix. That
run's tokens were mostly **cache reads** at 0.1× inside long agentic sessions. These are
single-shot calls dominated by **cache writes** at 2.0×, which is the expensive end of the same
schedule. The lesson is that a blended $/M is a property of the call shape, not of the model, and
quoting one without its shape is not a measurement.

### A.7 The budget abort zeroes `usage` while spending real money — and the parser then discards the cost

**This is a live defect in `packages/fix-agent/src/claude.ts`, found while measuring A.4.** Four
further runs, same seat, varying `--max-budget-usd`
(`cap-*.json` in the evidence directory):

| run | cap | outcome | `usage` sum | `modelUsage` sum | `total_cost_usd` |
|---|---:|---|---:|---:|---:|
| cap-tiny-small | $0.001 | abort, exit 1 | **0** | 4,782 | $0.005010 |
| cap-tiny-large | $0.001 | abort, exit 1 | **0** | 9,321 | $0.009365 |
| cap-mid-large | $0.02 | abort, exit 1 | **0** | 22,225 | **$0.037164** |
| cap-ample-large | $1.00 | success, exit 0 | 12,295 | 21,618 | $0.034147 |

Three findings, in descending order of cost.

**1. An aborted call reports `usage` with every counter zero, and it did reach the model.**
`subtype: "error_max_budget_usd"`, `is_error: true`, `terminal_reason: "budget_exhausted"`, and
`usage` is `{input: 0, output: 0, cache_read: 0, cache_creation: 0}` — beside a `modelUsage` that
bills 9,310 input tokens. The comment at `claude.ts:212-226` reasons that an all-zero `usage`
"is not a measurement of zero, it is the absence of a measurement" because "a call that reached the
model always spends input tokens". The refusal it returns is still the right answer for *tokens*.
But the stated cause is now measurably wrong in one direction: **an all-zero `usage` does not imply
the call never reached the model.** A budget abort produces the same shape after real spend.

**2. The parser then throws the cost away too, and the cost was the one credible number in the
envelope.** `claude.ts:280-289` returns `unavailableCostUsd` whenever `rawTokens` is unavailable,
reasoning that "a cost with no token count behind it is not accounted spend". On this envelope
there *is* a token count behind it — in `modelUsage`, which A.3 established is the object the charge
is computed from. So the most expensive failure mode the driver has produces a row reading "spend
unknown". `packages/driver/src/budget.ts` names this exact hazard: *"an engine that reports no usage
is the exact condition under which unbounded spend is possible, so treating it as free disables the
alarm precisely when it is needed."* A ticket that aborts on budget repeatedly would spend real
dollars and record none of them.

This is the second, sharper reason for A.3's decision. Reading `modelUsage` is not only more
accurate on a healthy call — it is the difference between accounting and not accounting on a capped
one. **The code change rides B3 and is not made here**, but it is now a defect with a measurement
behind it, not a refinement.

**3. `--max-budget-usd` bounds the work, not the spend.** A call given a $0.02 cap cost
**$0.037164** — 1.86× its cap. The $0.001 runs landed at 5.0× and 9.4×. The cap fires *after* spend
crosses it, so the real bound is the cap plus roughly one call's worth of overshoot, and the
overshoot is larger in relative terms the smaller the cap. It is still a hard abort — exit 1,
`is_error: true`, and the scratch cwd was empty in 4 of 4 — so nothing about the write-isolation
claim changes. What changes is the arithmetic: a **$5 per-ticket ceiling enforced this way is not a
$5 guarantee.**

*(A `Warning: no stdin data received in 3s` on stderr in these runs is an artifact of the
measurement shell, not of the product: `packages/fix-agent/src/spawn-invoker.ts:92` already spawns
with `stdio: ['ignore', 'pipe', 'pipe']`.)*
