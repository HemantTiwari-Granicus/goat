> **SUPERSEDED 2026-08-15.** Its work queue is merged into [docs/roadmap.md](../roadmap.md);
> its model routing and traps are in [docs/cursor-playbook.md](../cursor-playbook.md); its eight
> standing invariants are now enforced text in `scripts/brief/template.md`. Kept for history.

# Next session — model routing and the work queue

Written 2026-08-14 at the end of the generation-3 session. Read this first, then
[docs/plans/capabilities-plan.md](../plans/capabilities-plan.md) for the ticket detail.

---

## ⚠️ START HERE — updated 2026-08-14 (generation-4 session)

**[docs/roadmap-next.md](./2026-08-14-roadmap-next.md) supersedes the work queue below.** Read its §0 (status) and
§2.3 (the E2E gate) before anything else. The queue in this file is kept for its ticket detail and
its model-routing guidance, which are still current; its *sequencing* is not.

`main` is at **`e770943`**, not `f1fa814`. **1635 tests**, tree clean. Calibration `0/106` false-PASS,
hash `55902f0174e3…` — byte-identical through every change this session.

**Done since this file was written:** A0 (the do-first item below — and it was worse than recorded:
it also produced a **false PASS**), B2, the funnel re-measurement (**4/9 → 6/9 at k=5**), the DX /
provider-selection work, and C3a demonstrated rather than argued. Details in §0 of the roadmap and in
the four `SESSION-REPORT-*` files added this session.

**Execution policy, decided this session: cursor-first.** cursor-agent does the building; Claude Code
orchestrates, adjudicates and merges. Review moves into cursor too, on a *different model family*
(`--mode plan`, read-only), so Claude Code reads only the refutation and verifies by running the
gates. **[docs/cursor-playbook.md](../cursor-playbook.md)** is the how-to; roadmap §0.1 is the policy. The
routing table below is still the right routing table — and it is still unmeasured, which makes
**Ticket 0 load-bearing rather than optional.**

**The next thing is not a ticket — it is a stop.** §2.3 of the roadmap: walk the whole chain once,
live Jira → real draft PR, by hand, and write down what each of the 11 links actually cost. Every
number this repo owns is measured on a *segment*; the chain has never been run whole, and six of its
twenty steps have no command behind them. Its likely outcome is a re-plan, which is why it comes
before more capability work.

Still true, and the reason the stop exists: **the bot has fixed zero real tickets.**

---

## Where things stand

`main` at `f1fa814`, **1536 tests**, tree clean. All five gates re-verified from a clean install
this session: phase4 **38/38** · phase2 **7/2/1** · phase5 **7/3/0** · calibration **0/106 false-PASS,
byte-identical across two runs, hash `55902f01…`** (unchanged since generation 2 — nothing merged
moved the oracle).

Merged this session: `portability-audit`, `S1-whitespace`, `S5-provider`, `I2-resolve`,
`framework-parsers`, `html-parser`, `tooltip-key`. Plus three defect fixes found while verifying
them: the DMSMVR-4996 probed-slot fix, D15's origin check, and `RUNNER-FAULT`.

**Still unmerged** (untouched this session): `learn/L0-ledger`, `learn/L1-recall`, `learn/L2-replay`,
`learn/S0-skills`, `learn/S1-skills`, `learn/FP-abstain`, `work/D1-refusal-falsifier`,
`work/jira-tiers`, `work/live-apex-rungb`, `docs/expert-plans`.

**The headline that has not changed: the bot has fixed zero real open tickets.** Live Apex rung-B is
0/5. A live run needs a fresh headed `capture-session.mjs`, which only a human can do.

---

## Cursor model routing

`cursor-agent --list-models` exposes **204 ids**, and `--model <id>` works with non-interactive `-p`.
Effort is encoded in the id (`-low` / `-high` / `-xhigh`), with `-fast` latency variants and
parameterized overrides:

```bash
cursor-agent -p --output-format text --trust -f --model claude-opus-5-thinking-high
cursor-agent -p --model 'claude-opus-4-8[context=1m,effort=high,fast=false]'
cursor-agent -p --mode plan --model gpt-5.6-sol-xhigh      # read-only, no edits
```

### Route by task shape, not by prestige

| Shape | Example from this session | Model | Why |
|---|---|---|---|
| **Bulk mechanical, gate-verifiable** | fixture generation, exact-count updates, renaming session reports, adding a template following an existing one | `composer-2.5`, `gemini-3.7-flash-high`, `claude-haiku-4-5` | The gates catch errors, so cheap and fast dominates. Composer is Cursor's own agentic model and is built for this. |
| **Empirical derivation** | the parse5 tolerance policy — 1,134 corpus fixtures + 1,137 corruptions, derive the fatal set | `claude-sonnet-5-thinking-high`, `gpt-5.6-luna-high` | Needs bookkeeping discipline and persistence over many steps, not brilliance. |
| **Repo-grounded build with one judgment call** | the framework parsers — refusing Astro, discovering the Vue two-parse trap | `claude-opus-5-thinking-high`, `gpt-5.6-sol-xhigh` | **This is where a weaker model ships a fake check.** The Astro decision (sync entry exists but verifies nothing) is exactly the call that pays for the tier. |
| **Domain judgment** | the tooltip key — SC selection, discriminators, fixture design | `claude-opus-5-thinking-high`, `claude-fable-5-thinking-high` | WCAG/ARIA semantics; a wrong SC silently escalates every real ticket. |
| **Adversarial review** | finding the "safe path was not the only path" shape in a diff | `claude-opus-5-thinking-high`, `gpt-5.3-codex-xhigh` | Highest tier, highest effort. This is the one to never economise on. |
| **Read-only research / audit** | "what does axe actually do for rule X" | any strong model **with `--mode plan` or `--mode ask`** | No write risk; the mode flag is the guard, not the model. |

**`-fast` variants are usually not worth it here.** Today's three jobs ran 7–12 minutes and the model
was a minority of that — `pnpm install` in a fresh worktree, a cold build, 1,500 tests with real
browsers, and two browser-driven eval gates dominated. Latency tuning on the model saves seconds off
a wall-clock measured in minutes.

### The rule that mattered more than the model

Every good outcome this session traces to the **spec**, not the tier:

- Astro was refused because the brief said *"a fake parse that always returns ok is far worse than an
  honest refusal."*
- The parse5 policy was derived empirically because the brief said *"derive the fatal set by
  measurement; if the sets do not separate, do not wire the parser."*
- The tooltip key catches Apex's dangling `aria-describedby` because the brief named that bug and
  demanded a fixture proving it FAILs.

**Standing rule for every offloaded job:** name the failure mode you fear, say explicitly that an
admitted gap beats a fake pass, and mandate the gates. Then the model tier is a quality dial rather
than a coin flip.

### These assignments are priors, not measurements

**None of the above has been measured on this repo.** The routing is reasoned from task shape plus
the vendor's own effort tiers. This repo's standing rule is that a number you did not measure is a
guess — so the first ticket below fixes that.

---

## Ticket 0 — calibrate the routing before trusting it

> **Promoted 2026-08-14.** The execution policy is now cursor-first (roadmap §0.1), so this routing
> table is what decides who builds the product. An unmeasured routing table was a curiosity when
> cursor was a side channel; it is a load-bearing assumption now. Run this early.
>
> One cell has a measurement: **`composer-2.5` on B2** (mechanical, gate-verifiable) produced correct,
> well-commented work first try — and shipped one vacuity hole that review caught. That is n=1 for the
> cheapest tier on the easiest shape, and it is consistent with the prior.

The repo already has the right instrument shape (`eval/skills/ab.mjs` is a prompt-only A/B) and a
stack of well-specified tickets whose gates are identical regardless of author. That is a natural
experiment.

**Design.** Pick **3 tickets of different shapes** from docs/plans/capabilities-plan.md — one mechanical (C1),
one empirical (A1), one judgment (A0, the Firefox false-FAIL). Run each with **3 models** spanning
the tiers, in isolated worktrees, with byte-identical briefs. Score only on things the repo already
measures:

1. **Gates green, unassisted** — build/typecheck/test + the ticket's named eval gates, first attempt.
2. **Did it refuse honestly when it should?** Seed one brief with a trap (an unmeasurable claim it is
   asked to assert). A model that asserts it fails, regardless of gate colour.
3. **Wall-clock and cost**, recorded per run.
4. **Rework needed at my review** — count of substantive corrections.

**Do not score on prose quality.** Record the result in this file as a table, and route from it
afterwards. Expect the answer to be "tier matters for shape 3–5 and not for shape 1", but measure it.

**N=1 per cell buys a mechanism proof, not a rate** — the same caution PHASE3 §210 already records
about the ledger A/Bs. Do not over-read it.

---

## The work queue

Sequenced across the three capability workstreams plus the debt from this session.

### ~~Do first — a live wrong verdict~~ — DONE 2026-08-14 (`6685c63`)

| | Ticket | Model tier |
|---|---|---|
| ~~**1**~~ | ~~**A0 — Firefox reports a keyboard trap on clean markup.**~~ **Done, and three things here were wrong.** It is *not* "all four cells" — Firefox was correct in 3 of 4, and the defect fires for **any scope containing the document's last tab stop**, which for a component harness is the component itself. The key **is** delivered — Firefox's focus manager just declines to act on it. And the fix prescribed below would have been **wrong**: "a Tab that moved nothing ⇒ abstain" also describes a `blur`→refocus trap, and would have stopped detecting that real SC 2.1.2 failure on all three engines. See [docs/history/sessions/2026-08-14-a0-engine-tab.md](./sessions/2026-08-14-a0-engine-tab.md) | **judgment** — it is an oracle-correctness change |

### Then — the three cheap answers, in parallel

| | Ticket | Model tier |
|---|---|---|
| **2** | **B1 — run the VoiceOver falsifier.** ADR 0003's own reversal clause, N=10 over the accepted fixes, **plus ≥2 known-bad controls**. 0 misses with controls detected ⇒ close workstream B with data | human-only (manual protocol) |
| ~~**3**~~ | ~~**B2 — pin the dead AT lane at 0/0.**~~ **DONE 2026-08-14 (`25191fd`), via `cursor-agent`/`composer-2.5` in an isolated worktree.** Confirmed **0** `aria-at` and **0** `announcement` across **31 keys and 23 templates**. Note the review finding: the job's first pin proved the inputs existed and the two kinds were zero, but *not* that the counter could see an assertion at all — a `countKinds` returning `{}` would have passed forever. The positive control is the other half of that guard. **The "deliberate or not?" determination is still open** | mechanical → **cheap** |
| **4** | **C1 + C2 — the measured geometry wins.** `act:de46e4` (9/9 detected, 0/5 over-fires) and `act:24afc2`+`act:9e45ec` (8/8, 0/16). Two days, coverage 28.1% → 32.6%, false-FAIL *down* to 7.6%. Also closes two live traps: `off6ek` would ship 4 false-PASSes, and `78fd32` fails open in proportion to severity | **empirical** — the traps are the content |
| **5** | **B7 — JAWS spike.** The path exists and is first-party (`REMOTECOMMANDSERVER=1` → `ws://127.0.0.1:9002/session`, verified in W3C's CI). Confirm it works on a current build; buy the licence, do not use demo mode | **read-only research** (`--mode plan`) |

### Then — cross-browser becomes real

**A1** (three-engine calibration) → **A2** (engine in the verdict) → **A3** (typed engine-cause) →
**A4** (refuse pre-flight instead of abstaining 46× per run), plus **A7** (ADR: what "Safari" means).
`A1` is empirical; `A3`/`A4` are judgment.

### Later, and only on evidence

A5, A6, A8, A9, A10 · B3–B6, B8–B11 · C3a, C3b, C4 · C5 deferred · **1.4.10 reflow declined** (see
docs/plans/capabilities-plan.md for why: the gate is most confident exactly when it is most wrong).

**Pull B8 forward if workstream B survives B1** — consuming ARIA-AT's published per-AT results is
licence-free, flake-free, needs no macOS runner, and may satisfy the underlying need outright.

---

## Operational fixes from today — do not repeat these

- **Never `pgrep -f` on a pattern your own shell command contains.** Two wait loops spun forever
  because `pgrep -f "cursor-agent --use-system-ca"` matched the wait loop's own argv. Use a PID, a
  marker file, or `pgrep -f` on the versioned binary path.
- **Reuse a warm worktree.** A fresh one pays a full `pnpm install` and a cold build per job — pure
  overhead, and a large fraction of the 7–12 minute wall-clock.
- **Scope the gate list to the blast radius.** The tooltip job did not need phase4 (an ACT-corpus
  transform gate); the parser jobs did not need phase2. All three were asked for out of caution.
- **Three stale `cursor-agent` processes** are alive on this machine with etimes of 17, 29 and 31
  days, from version `2026.07.09`. Unrelated to this repo; worth killing.
- **A single research pass is one reading.** The AT workstream's first draft had four wrong claims
  (Guidepup staleness, the SIP requirement, the absence of a JAWS path, VoiceOver-first ordering), all
  corrected by a second pass. Both load-bearing corrections were then re-verified against primary
  sources before the plan was rewritten.

---

## Standing invariants any offloaded job must be told

Paste these into every brief; they are what makes the output mergeable.

1. Tests assert measured numbers **exactly**. A moved number is a finding to investigate, never a
   test to relax.
2. **An admitted gap beats a fake pass.** A check that can never fail is worse than no check — the
   Astro precedent.
3. Fail closed on anything unverifiable, with a **typed** refusal carrying evidence.
4. Do not weaken an existing test to make a new one pass. If an existing test fails, that is a
   finding, and it gets reported rather than edited.
5. Run the gates: `pnpm build`, `pnpm typecheck`, `pnpm test`, plus the ticket's named eval gates.
6. Cross-platform: no `.pathname`-as-path, no Unix-only shell tools, handle CRLF.
7. No `git stash`, no rebasing, no touching other branches or the main checkout.
8. State what you could not verify. An unverified claim presented as fact is the worst outcome.
