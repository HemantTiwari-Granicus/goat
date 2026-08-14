# Next session — model routing and the work queue

Written 2026-08-14 at the end of the generation-3 session. Read this first, then
[CAPABILITIES-PLAN.md](./CAPABILITIES-PLAN.md) for the ticket detail.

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

The repo already has the right instrument shape (`eval/skills/ab.mjs` is a prompt-only A/B) and a
stack of well-specified tickets whose gates are identical regardless of author. That is a natural
experiment.

**Design.** Pick **3 tickets of different shapes** from CAPABILITIES-PLAN.md — one mechanical (C1),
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

### Do first — a live wrong verdict

| | Ticket | Model tier |
|---|---|---|
| **1** | **A0 — Firefox reports a keyboard trap on clean markup.** Verified: Firefox headless never moves focus off the last focusable element, so the walk sees a revisit and `no-keyboard-trap` FAILs correct markup. Returns `trapped` in all four cells of {clean, real-trap} × {inner, body}. Fix: a cycle proves a trap; a Tab that moved nothing proves the engine did not deliver the key and must abstain | **judgment** — it is an oracle-correctness change |

### Then — the three cheap answers, in parallel

| | Ticket | Model tier |
|---|---|---|
| **2** | **B1 — run the VoiceOver falsifier.** ADR 0003's own reversal clause, N=10 over the accepted fixes, **plus ≥2 known-bad controls**. 0 misses with controls detected ⇒ close workstream B with data | human-only (manual protocol) |
| **3** | **B2 — pin the dead AT lane at 0/0.** Gate 0 emits `announcement`/`aria-at` zero times, so G3 and G4 are unreachable from the product path. Pin it so a change is a finding, then decide deliberately | mechanical → **cheap** |
| **4** | **C1 + C2 — the measured geometry wins.** `act:de46e4` (9/9 detected, 0/5 over-fires) and `act:24afc2`+`act:9e45ec` (8/8, 0/16). Two days, coverage 28.1% → 32.6%, false-FAIL *down* to 7.6%. Also closes two live traps: `off6ek` would ship 4 false-PASSes, and `78fd32` fails open in proportion to severity | **empirical** — the traps are the content |
| **5** | **B7 — JAWS spike.** The path exists and is first-party (`REMOTECOMMANDSERVER=1` → `ws://127.0.0.1:9002/session`, verified in W3C's CI). Confirm it works on a current build; buy the licence, do not use demo mode | **read-only research** (`--mode plan`) |

### Then — cross-browser becomes real

**A1** (three-engine calibration) → **A2** (engine in the verdict) → **A3** (typed engine-cause) →
**A4** (refuse pre-flight instead of abstaining 46× per run), plus **A7** (ADR: what "Safari" means).
`A1` is empirical; `A3`/`A4` are judgment.

### Later, and only on evidence

A5, A6, A8, A9, A10 · B3–B6, B8–B11 · C3a, C3b, C4 · C5 deferred · **1.4.10 reflow declined** (see
CAPABILITIES-PLAN.md for why: the gate is most confident exactly when it is most wrong).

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
