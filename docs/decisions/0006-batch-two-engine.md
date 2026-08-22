# ADR 0006 — The engine lanes, and cursor's suspension

**Status:** accepted · **Date:** 2026-08-22 · **Amended twice the same day** — read §0 first.

## 0. Where this stands right now (2026-08-22, later the same day)

**Cursor is suspended. Every lane runs on headless Claude.** §1 below records the three-lane split
as it stood earlier today; **lanes 2 and 3 are superseded** by §5, which is the live rule.

§1 is kept rather than deleted, for two reasons. Its *reasons* are still the reasons — the budget
argument and the blind-spot argument both survive their conclusions. And **it held for part of a
single day and was misread once in that time**, which is the kind of thing an ADR exists to make
readable in order. An ADR that silently drops a superseded position teaches nobody. The matching
rule in [`CLAUDE.md`](../../CLAUDE.md) says the same thing in the same words; if the two ever
disagree, that disagreement is the finding.

| Lane | Earlier today (§1) | **Live now (§5)** |
|---|---|---|
| 1 — solving mosaic tickets | headless `claude -p` | headless `claude -p` — **unchanged** |
| 2 — building this repo | cursor-agent | **headless `claude -p`**, write-enabled, in the item's worktree |
| 3 — refutation | cursor, non-Claude family | **headless `claude -p` on a different Claude model** — an **intra-family** bar, and measurably weaker |

## 1. The three lanes, as decided earlier on 2026-08-22 — history, not the live rule for lanes 2 and 3

Shri's directive, given 2026-08-20 and re-confirmed 2026-08-22, in his own words:

> *"use headless Claude to solve these tickets, and let's solve it in as less budget as possible."*

That sentence contains **two** instructions, and reading only the first has already caused one
misread. There are **three lanes**, and they never swap.

### Lane 1 — solving mosaic tickets: **headless Claude, `claude -p`**

The `claude-code` provider built as B1 (`packages/fix-agent/src/claude.ts`, merged in `2604998`).
It replaces `cursor-agent` in the **fix seat** for this window, and it is what "the batch-two
engine" means. It is B3-minimal's `FixerPort`. **Judgment seats run here too** — as fresh
short-context `claude -p` calls fed only the packet
([batch-two plan](../plans/2026-08-15-batch-two-headless.md), §"Judgment seats").

### Lane 2 — building this repo's own machinery: **cursor-agent, unchanged**

B3, B4, B5, B7 and every future change to *this* repository are **cursor-built**, gate-verified,
cross-family refuted, Claude-adjudicated. That is the second half of Shri's sentence — *"as less
budget as possible"* — made operational: **cursor's budget is the abundant subscription one and
Claude Code's is metered**, so every hour of building that can be written as a brief is spent in
cursor ([cursor-playbook](../cursor-playbook.md) §1). The batch-two plan already said so in as many
words at [`2026-08-15-batch-two-headless.md:85`](../plans/2026-08-15-batch-two-headless.md):
*"repo governance is untouched: changes to **this** repo remain cursor-built, gate-verified,
cross-family refuted, Claude-adjudicated."*

**A future reader must not be able to conclude "the engine is Claude, so Claude builds
everything."** Lane 1 changed engines. Lane 2 did not.

### Lane 3 — refutation: **cursor, non-Claude family, read-only, always**

A refuter from the builder's own family shares the builder's blind spots. With Claude in the fixer
seat, a Claude refuter is disqualified for that seat's work; when a **cursor Claude model** builds a
branch in lane 2, the refuter is non-Claude for exactly the same reason. The rule is about the
**pair**, never about which model is better. It is not a preference: seventeen rounds have found
real defects **every time**, always on branches whose gates were green.

### What this amends

`docs/north-star.md` §5, which said *"The engine is **cursor-agent**"*, and
`docs/ticket-calibration.md` §2, which said *"One engine for the whole window: cursor-agent"*. The
sentence those two were protecting is unchanged and still binding: **one engine for the whole
window, so the learning curve measures learning and not engine variance.** Only lane 1's engine
changed.

## 2. Why lane 1 moved to Claude

**1. Only the Claude seat can produce the number batch two exists to produce.** The window's whole
purpose is a per-ticket dollar
(`docs/plans/2026-08-21-ten-ticket-dollar-budget.md`). `claude -p` returns an envelope carrying
`total_cost_usd` and a per-model `modelUsage` breakdown, and B2 measured that
`total_cost_usd` equals `sum(modelUsage[*].costUSD)` exactly, in 7 of 7 runs
([ADR 0005 §A.3](./0005-effective-tokens.md)). **`cursor-agent` reports no cost field at all** —
which is why the dollar plan has to report refutation spend in tokens beside the mean rather than
inside it (§5.2). An engine that cannot state a dollar cannot be the seat in a window whose
headline is a dollar.

**2. A per-call hard budget exists on one engine and not the other.** `claude -p --max-budget-usd`
fires, aborts, and writes no files. It is not a *bound* — B2 measured 1.86×–9.4× overshoot on small
caps, so "$5" means "no ticket continues past $5", never "no ticket exceeds $5" — but a stop that
fires is the difference between a runaway that ends and one that does not. The 2026-08-20 batch
produced a 1.78M-token runaway at $0.3857 that the cap later caught. cursor-agent has no equivalent.

**3. The seat is already built and already measured through the real seam.** B1 shipped the
provider; the 2026-08-20 headless batch ran ten mosaic tickets through it and recorded a fix-seat
mean of **108,087 effective tokens / $0.0538 per ticket** (v2)
([session](../history/sessions/2026-08-20-headless-claude-batch.md)). Two caveats travel with that
number wherever it is cited, and they are in the plan as well: it is **fix-seat only** — no
classify, no verifier loop, no judgment, no sweep — and it was earned on tickets that **carried
their fix in the description**, so it measures cost, not capability.

**4. Refutation must not share the builder's blind spots — and that is measured, not assumed.**
Seventeen adversarial rounds in this repo have found real defects **every time**, always on branches
whose gates were green; on 2026-08-15, six of six branches under refutation came back with real
defects. The two most recent rounds are the argument for keeping the families apart in both
directions: a `gpt-5.3-codex-xhigh` build of B5 was refuted by `claude-opus-5-thinking-high` into
thirteen findings, four sufficient alone, **overturning an adjudication this project had already
made**; and a `claude-opus-5-thinking-high` build of B4 was refuted by `gpt-5.3-codex-xhigh` into
three, one of them a real ordering regression. Neither round would have happened inside one family.

So the rule is symmetric and it is about the *pair*, not about which model is better: **the refuter
is never from the builder's family.** With Claude in the fix seat, the refuter is a non-Claude
cursor model.

## 3. What lane 1's move costs

- **Two engines stay alive, and the seam has to stay real.** `packages/fix-agent` keeps both
  providers. That cost is deliberate: north-star §5 keeps the provider seam pluggable, and the day
  the seat changes again this ADR is the only thing that should need rewriting.
- **The dollar is a list-price equivalent, not an invoice.** B2 measured that `total_cost_usd`
  reproduces the published list schedule over `modelUsage`, and nothing in the envelope names the
  subscription this host is logged in under. Every cost figure this window publishes carries that
  label, or the first person to compare it to a bill finds a gap nobody predicted.
- **The two engines' costs are not comparable.** Cursor spend is subscription tokens with no dollar;
  Claude spend is list-price dollars. A batch mean computed on the Claude seat says nothing about
  what the same work would cost on cursor, and the report must not imply otherwise.
- **Cross-invocation prompt caching is broken on the Haiku seat** — `cache_read` was 0 in all five
  measured conditions, so every fresh `claude -p` call pays the cache-write premium (2.0× input, the
  1-hour rate, measured 7 of 7). Within one agentic session caching works. Until the cross-call
  prefix is stabilized, **more calls is strictly more expensive than longer calls**, and that shapes
  how the driver is allowed to decompose a ticket.

## 4. What lane 1's move does not claim

- **It does not claim Claude fixes tickets better than cursor-agent does.** Nobody has run that
  comparison. No head-to-head exists, on this repo or anywhere in this project's record, and
  n=1 variance here exceeds lever effects — MOS-1901 moved **3.4×** on an unchanged ticket. The
  decision rests on cost observability, on the budget stop, and on Shri's directive. Saying it rests
  on measured fix quality would be inventing a measurement.
- **It does not reopen "no AT in the loop", the verifier's four planes, or anything about
  verification.** This is a fixer-seat decision. Verification never learns, and it does not care
  which model wrote the patch.
- **It does not make the ten 2026-08-20 diffs into fixes.** They are measurement artifacts (D4):
  no oracle ran on any of them, and their tickets re-enter through the real seam like any other.

## 4a. When a lane's engine is unavailable, the lane stops — it does not move

Recorded 2026-08-22, the day it happened: cursor reported
`ActionRequiredError: You've reached your monthly usage limit` and **every** cursor model began
refusing, including the cheapest. That halted lane 2 (B3-minimal was cut off mid-job) and lane 3
(the B5 rebuild could not be refuted at all).

**The correct response is to stop and report, not to move the work into another lane.** Building
lane 2 with Claude because cursor is out would spend the metered budget Shri's directive exists to
protect, and refuting with a Claude model because no other family is reachable would produce a
review that shares the builder's blind spots — a green light with nothing behind it. An unrefuted
branch waits. This is the same rule as everywhere else here: an admitted gap beats a fake pass.

## 5. Cursor is suspended — the live rule for lanes 2 and 3

**Shri, 2026-08-22, later the same day, in his own words:**

> *"From next time onwards, I do not want you to use cursor at all. Use Code only. The headless
> version. Unless and until we fix all the issues that we have, we cannot go back to using cursor.
> We only go back to cursor when we have guaranteed that we are using less than five dollar budget
> to solve each ticket."*

This overrides §1's lanes 2 and 3 and overrides `CLAUDE.md`'s standing "cursor builds, a different
model family refutes" line for the duration.

### 5.1 What is suspended

- **No new `cursor-agent` job of any kind** — not build, not refutation, not read-only research.
- **A cursor job already running is allowed to finish.** *"From next time onwards"* scopes to new
  jobs. Do not kill one and do not discard its output.

### 5.2 Lane 2 during the suspension: headless `claude -p`, write-enabled, in the item's worktree

Same briefs, same gates, same standing rules. [cursor-playbook](../cursor-playbook.md) §4's brief
template still applies verbatim — **only the engine changes.**

### 5.3 Lane 3 during the suspension: an intra-family refutation, and it is weaker

Cursor was the only non-Claude path this project has: **this repo holds no API credential**, so
there is no other route to a different model family. Shri's answer:

**Refute with headless Claude on a *different Claude model from the builder*.** A fresh,
short-context `claude -p` call fed **only the packet** — never the whole branch history — prompted
to REFUTE rather than assess. [cursor-playbook](../cursor-playbook.md) §3's wording still applies
verbatim, including *"Default to 'refuted' when uncertain"* and the four probes: can any new
assertion pass **vacuously**? does any check exist that **cannot fail**? does it weaken an existing
test? is any asserted number one the author did not measure?

**Use a real model gap, not the same id at a different effort.** Builder on Opus → refute on Fable
or Sonnet. **Record both model ids.**

**Every such verdict is labelled `intra-family`** — in the session report, in the evidence
directory, and in any ledger row. **This is not cosmetic, and the cost is not smoothed over.**

Here is what is being given up, in numbers this project measured itself. **Seventeen rounds of
cross-family refutation have found real defects every single time**, always on branches whose gates
were green. On 2026-08-15, **six of six** branches under refutation came back with real defects,
every one having reported green gates. On 2026-08-21 a cross-family round **overturned an
adjudication this project had already made** — thirteen findings, four sufficient alone. A
same-family refuter shares some of the builder's blind spots by construction, so the replacement bar
is **weaker than every one of those rounds**, and nobody knows by how much because nothing has
measured it.

Writing *"refuted and converged"* anywhere without the `intra-family` qualifier is itself a
reporting defect. The record must never read as though a cross-family refutation ran.

### 5.4 The re-entry condition, and why nothing satisfies it yet

Cursor returns **only when per-ticket spend is guaranteed under $5.**

**That condition is not satisfiable today, and the reason is measured.** `--max-budget-usd`
**bounds the work, not the spend**: a call given a $0.02 cap cost $0.037164 — **1.86×** — and
$0.001 caps landed at **5.0×** and **9.4×** ([ADR 0005 §A.7](./0005-effective-tokens.md)). The cap
fires *after* spend crosses it. So "$5" means **"no ticket continues past $5"**, never *"no ticket
exceeds $5"*, and a **guarantee** is a stronger claim than the mechanism can currently make.

Worse, the instrument cannot even *see* the overspend yet: a capped abort returns `usage` with every
counter zero, so `packages/fix-agent/src/claude.ts` reports the cost `unavailable` and **the most
expensive failure mode records no spend at all**. Until **B3-minimal's `modelUsage` read and
capped-abort cost capture land and are verified**, there is no measurement that could support the
word "guaranteed". Closing that gap is the first step toward cursor coming back, not a side quest.

## 6. What would reverse lane 1

- **A cost field appearing on `cursor-agent`**, or a subscription amortization Shri names that makes
  cursor spend expressible in the same unit. Reason 1 is the load-bearing one, and it is the one
  most likely to expire.
- **A measured fix-quality gap**, in either direction, from ledger rows — not from impressions. That
  needs a non-zero denominator first, which is Track A's job.
- **The window ending.** This ADR governs batch two. A later window picks its engine again, on
  whatever the ledger says by then; "one engine per window" is the durable rule, and the engine name
  is not. **Lanes 2 and 3 are not window-scoped** — they are standing governance, and nothing in
  this ADR expires them.
