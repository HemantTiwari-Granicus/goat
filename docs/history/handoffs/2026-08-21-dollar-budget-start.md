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
