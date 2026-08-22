# Cursor playbook — cursor-agent is the execution engine

**Policy, decided 2026-08-14: cursor-agent does the work. Claude Code orchestrates, adjudicates and
merges.** Cursor's budget is the abundant one; Claude Code's is the scarce one. Every hour of building
that can be expressed as a written brief should be spent in cursor.

This file is the operational how-to. It exists so a session does not re-derive the brief format, the
model routing, or the traps — all of which were learned the expensive way.

---

## 1. The lanes

| Lane | Who | Why |
|---|---|---|
| **Build** — features, tests, fixtures, generators, refactors, migrations, docs | **cursor** | Gate-verifiable. The gates catch errors, so throughput dominates |
| **Adversarial review** — try to refute the build | **cursor, different model family** | See §3. Keeps review tokens in cursor's budget too |
| **Adjudicate** — is this mergeable? does the gap it admits matter? | **Claude Code** | The one thing a brief cannot delegate: deciding whether an admitted gap is acceptable |
| **Merge, branch hygiene, sequencing** | **Claude Code** | Cheap in tokens, high in consequence |
| **Human-only** | **human** | `APEX_STATE` capture (headed, 8-min poll), the review verdict, sv-mosaic access |

**What should stay with Claude Code, and nothing else:** oracle-correctness changes where the
deliverable *is* a judgment call (A0 was one — the obvious fix was wrong in a way no gate would have
caught), the final read of a cursor job's admitted gaps, and merge decisions.

Everything else is a brief.

---

## 2. Model routing

208 ids across ~10 families. Effort is in the id (`-low` / `-high` / `-xhigh` / `-max`), `-thinking`
variants exist for the Claude family, and parameterized overrides work:
`--model 'claude-opus-4-8[context=1m,effort=high,fast=false]'`.

| Task shape | Model | Why |
|---|---|---|
| **Bulk mechanical, gate-verifiable** — fixtures, exact-count updates, adding a template beside an existing one | `composer-2.5`, `gemini-3.7-flash-high`, `gpt-5-mini` | Cheap and fast dominates; the gates are the safety net. **Measured: `composer-2.5` shipped B2 correctly** |
| **Empirical derivation** — measure N cases, derive the policy from the data | `claude-sonnet-5-thinking-high`, `gpt-5.4-high` | Needs bookkeeping discipline over many steps, not brilliance |
| **Repo-grounded build with one judgment call** | `claude-opus-5-thinking-high`, `gpt-5.3-codex-xhigh` | Where a weaker model ships a fake check |
| **Domain judgment** — WCAG/ARIA semantics, SC selection | `claude-opus-5-thinking-high`, `claude-fable-5` | A wrong SC silently escalates every real ticket |
| **Adversarial review** | a **different family** from the builder — `gpt-5.3-codex-xhigh`, `cursor-grok-4.6-xhigh`, `claude-opus-5-thinking-high` | §3 |
| **Read-only research / audit** | any strong model **with `--mode plan` or `--mode ask`** | The mode flag is the guard, not the model |

**`-fast` variants are usually not worth it.** Measured: jobs run 7–12 minutes and the model is a
minority of that — `pnpm install`, a cold build, 1,600 tests with real browsers, and browser-driven
eval gates dominate.

**These assignments are priors, not measurements.** Nobody has A/B'd them on this repo. That is
docs/next-session.md's Ticket 0, and it matters more now that the policy leans on it.

---

## 3. Cross-model adversarial review — do this instead of Claude re-reading everything

The honest tension in a cursor-first policy: **the review is what catches the defects.** On B2,
`composer-2.5` produced a correct, well-commented pin — and it still had a real hole: it proved the
inputs existed and that the two counts were zero, but never proved the counter could *see* an
assertion. A `countKinds` returning `{}` would have passed forever. That was caught by reading it.

So do not drop the review — **move it into cursor, and change the model.**

```bash
# 1. Build (cheap model, writes)
cursor-agent -p --output-format text --force --trust --model composer-2.5 "$(cat brief.md)"

# 2. Refute (different family, READ-ONLY — --mode plan cannot edit)
cursor-agent -p --output-format text --trust --mode plan --model gpt-5.3-codex-xhigh "$(cat refute.md)"
```

A different family fails differently, which is the whole point — a same-model reviewer shares the
builder's blind spots.

> **CURSOR IS SUSPENDED (2026-08-22).** Everything in this file describes cursor, and **no new
> cursor job may be started** — not build, not refutation, not read-only research
> ([ADR 0006 §5](./decisions/0006-batch-two-engine.md), [CLAUDE.md](../CLAUDE.md)). Read the file as
> the **brief-writing and refutation method**, which is unchanged and still binding, running on a
> different engine: **headless `claude -p`, write-enabled, in the item's worktree.** Cursor returns
> only when per-ticket spend is *guaranteed* under $5, which today's cap cannot give.

**The refuter-lane rule, and what the suspension did to it (2026-08-22,
[ADR 0006](./decisions/0006-batch-two-engine.md)).** The rule was always about the **pair**, never
about which model is better: *the refuter is never from the builder's family.* **That rule cannot be
satisfied right now.** Cursor was the only non-Claude path — this repo holds no API credential — so
with cursor suspended there is no second family to reach.

**The replacement bar, and it is weaker.** Refute on a **different Claude model from the builder**,
via a fresh short-context `claude -p` call fed **only the packet**, prompted to refute using §3's
wording verbatim. Use a real model gap, not the same id at a different effort — builder on Opus,
refuter on Sonnet or Fable — and **record both ids**. **Label every such verdict `intra-family`**,
in the session report, the evidence directory and the ledger row. Never write "refuted and
converged" without the qualifier: seventeen cross-family rounds found real defects every time, six
of six on one day, and a same-family refuter shares some of the builder's blind spots by
construction.

The two most recent rounds are why both directions are enforced. A `gpt-5.3-codex-xhigh` build of B5
was refuted by `claude-opus-5-thinking-high` into **thirteen findings, four sufficient alone** —
overturning an adjudication that had already been made. A `claude-opus-5-thinking-high` build of B4
was refuted by `gpt-5.3-codex-xhigh` into three, one a real ordering regression that removed a
safety marker before a call that can throw. Neither round happens inside one family.

**The refute brief must ask for refutation, not assessment.** "Review this" gets praise. Use:

> You are trying to REFUTE this work, not assess it. Find the case where it silently does the wrong
> thing. Specifically: (a) can any new assertion pass **vacuously** — over zero inputs, a swallowed
> exception, a counter that sees nothing? (b) does any check exist that **cannot fail**? (c) does it
> weaken an existing test? (d) is any asserted number one the author did not measure? Default to
> "refuted" when uncertain. Report findings with file:line and a concrete failing scenario.

Then **Claude Code reads only the refutation output and the diff-stat** — not the whole diff. That is
the cheap adjudication step.

---

## 4. The brief is what determines quality — more than the model tier

Every good outcome traced to the brief, not the tier. Astro was refused because the brief said *"a
fake parse that always returns ok is far worse than an honest refusal."*

### Template

```markdown
# Ticket <id> — <one line>

## Situation
<2-5 sentences. Name the exact files and exported symbols. Ground it: "packages/gate0/src/index.ts
exports listTemplates(), listKeys()". Never make the model hunt for the entry point.>

## What to build
<Numbered. Say what to enumerate from the registry rather than hand-write, and why.>

## What NOT to do
<Explicit. Include the files another job owns right now — name them.>

## The failure mode I am most worried about
<THE most important section. Name the specific way this can silently pass while being wrong.
"A pin that passes because it measured nothing." State that an admitted gap beats a fake pass.>

## Gates — all must pass
pnpm build · pnpm typecheck · <scoped package tests> · <named eval gates>
If a test that already existed fails, that is a finding: report it, do not edit it to go green.

## Standing rules
1. Tests assert measured numbers exactly. A moved number is a finding, never a test to relax.
2. An admitted gap beats a fake pass. A check that cannot fail is worse than no check.
3. Fail closed on anything unverifiable, with a typed refusal carrying evidence.
4. Do not weaken an existing test to make a new one pass.
5. Cross-platform: no `.pathname`-as-path, no Unix-only shell tools, handle CRLF.
6. No `git stash`, no rebasing, no touching other branches.
7. State what you could not verify. An unverified claim presented as fact is the worst outcome.

## Deliverable
<Files, plus a session report with measured numbers, real gate output, and an explicit
"what I could not verify" section. Commit on the current branch. Do not push.

**Name the report `docs/history/sessions/YYYY-MM-DD-<id>.md`, and tell the job to add its line to
`docs/INDEX.md`.** Never `SESSION-REPORT-<id>.md` at the repo root: `scripts/check-repo-shape.mjs`
allows exactly `README.md` and `CLAUDE.md` there and runs inside `pnpm test`, so a root report
turns the job's own gate red for a reason that has nothing to do with its work. This template said
"root" until 2026-08-21, when a job caught the contradiction and routed around it by itself.>
```

**Always name the failure mode you fear.** It is the single highest-leverage line in the brief.

---

## 5. Worktree hygiene

```bash
git worktree add .worktrees/<id> -b work/<id> main
cd .worktrees/<id> && pnpm install --prefer-offline
```

- **Reuse a warm worktree** where the branch allows. A fresh one pays a full `pnpm install` and a cold
  build per job — a large fraction of the 7–12 minute wall-clock.
- **Scope the gate list to the blast radius.** A tooltip job does not need phase4 (an ACT-corpus
  transform gate); a parser job does not need phase2. Asking for all of them out of caution costs
  minutes per run.
- **One job per worktree.** Two jobs in one tree produce conflicts that get thrown away.
- **Tell each job which files another job owns.** This session, the DX job was told to stay out of
  `gates/behavior.ts` and did.

### Traps already paid for

- **Never `pgrep -f` on a pattern your own shell command contains.** Two wait loops spun forever
  because `pgrep -f "cursor-agent …"` matched the wait loop's own argv. Use a PID or a marker file.
- **Never measure across a concurrent rebuild.** A k=5 variance run was invalidated mid-flight when a
  parallel job rebuilt `dist`. Hash the build before and after a measurement, and pin it in the report.
- **A single research pass is one reading.** One AT-workstream draft had four wrong claims, all
  corrected by a second pass. For research, run two passes with different models.

---

## 6. Verification protocol — what Claude Code still does, cheaply

Per merged cursor job, in this order, stopping at the first failure:

1. **Read the refutation output** (§3), not the diff.
2. **`git diff --stat`** — did it touch files outside its remit?
3. **Run the gates yourself.** Do not trust the report's claim that they passed. Cheap and decisive.
4. **Calibration hash** for anything near the oracle. Byte-identical is the strongest possible
   evidence of verdict-neutrality: `55902f0174e3…`.
5. **Grep the report for the tell:** "Fixed." followed by "Left open:" — this repo's recurring defect
   shape is a safe path that was not the only path.
6. **Check one anti-vacuity property by hand** on any new test: can it fail? If not obvious in ten
   seconds, ask the refuter model specifically about it.

Steps 3 and 4 are shell commands, not reading. That is the budget-preserving shape: **verify by
running, adjudicate by reading only the refutation.**
