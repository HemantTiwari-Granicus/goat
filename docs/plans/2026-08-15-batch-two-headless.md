# docs/plans/2026-08-15-batch-two-headless.md — batch two: ten mosaic tickets, headless Claude Code, smarter every commit

**Written 2026-08-15 on Shri's three directives:** solve **ten more mosaic tickets**; run them
**headless on Claude Code** as the test of the generation-5 cost work; and make the bot
**smarter with each commit** — every ticket must leave assets behind before the next one starts.

This plan operationalizes what [roadmap.md](../roadmap.md) already schedules ("batch two runs
headless on the driver merged 2026-08-15, at the §9 cost target") under
[ticket-calibration.md](../ticket-calibration.md) §§2–9. Where it amends a standing decision it
says so explicitly (§3). It invents no tickets: the queue defines the work.

---

## 1. Position — what exists on 2026-08-15

- **Batch one is STABLE-5** ([session report](../history/sessions/2026-08-15-stable5-run.md)):
  MOS-1850, MOS-1912, MOS-1913, MOS-1917 (the no-key seat), MOS-1929 fixed and
  oracle-verified; MOS-1908 honestly abstained (too vague). The branches live only in
  `/Users/Shared/sv-kubernetes/containers/sv-mosaic-worktrees/*`, unreviewed, unpushed,
  un-QE'd — **the ledger denominator is zero** and stays zero until Shri's review (§8).
- **Cost baseline:** ≈47M effective tokens / 5 tickets ≈ **9.4M/ticket**, interactive
  orchestration + cursor seats, ~100 minutes wall
  ([cost critique](../history/sessions/2026-08-15-cost-critique.md)). The number is prose from
  the session readout, not an instrument record — telemetry was built after the run.
- **Every generation-5 cost lever is merged but the two biggest are unwired:**
  `packages/driver` (headless per-ticket state machine, budget cap, rework caps,
  stop-the-line latch) and `packages/dossier` are ports and fakes — nothing implements
  `FixerPort`/`RefuterPort`, no process is spawned, no CLI reaches them.
- **The only model-spawning code path** is `packages/fix-agent/src/cursor.ts`
  (`spawn(binary, ['-p', prompt, ...])`), reached via `deps.fix` in
  `packages/runner/src/run.ts` — and it is the read-only *patch-as-data* shape, which is
  **not** what built STABLE-5. STABLE-5's fixer was write-mode `cursor-agent` typed by an
  interactive orchestrator, i.e. the shape `FixerPort` was designed to mechanize.
- **Headless-Claude support today: none.** No `claude -p`, no `@anthropic-ai/*` in the
  lockfile. The seam expects a second provider: `PROVIDERS` registry + the switch point in
  `packages/fix-agent/src/provider-select.ts` ("the only place in the package that needs to
  learn about it"), plus the capability probe and identity stamping to imitate.
- **Learning stack:** L0 ledger and S0 skills are live (`ledger/` writer behind explicit
  `--ledger`; `skills/dialog-modal-focus.json`). L1 recall is frozen — blocked by the
  degenerate node fingerprint — and every learning *claim* requires a ledger-off baseline
  ([learning.md](../learning.md) §6).

## 2. Ticket supply — which ten

The bot never invents work, so this plan names a **selection rule**, not a final list:

1. **Fresh intake pull** of open, unblocked `MOS-*` accessibility tickets from
   jira.granicus.com, read-only, by the same method as the
   [jira-tiers session](../history/sessions/2026-08-14-jira-tiers.md); tier each
   easy/medium/hard with the tier reason recorded.
2. **Known pool first:** MOS-1909 (named backup, untouched). MOS-1908 re-enters **only if**
   its prose changes (its abstention cause is ticket quality; a classification refusal is
   terminal per run, and re-running an unchanged ticket buys the same abstention).
3. **Order:** easy → medium → hard, sequential, one ticket at a time — lessons land between
   tickets (§7). At least one deliberately NOT_COVERED ticket stays in the window so the
   batch isn't cherry-picked (the T5/MOS-1917 principle).
4. **Fewer than ten open MOS tickets is a finding, not a failure** — run what the queue
   holds and report the true count. Abstentions are honest outcomes and, with the triage
   gate (§6), cheap ones.
5. The five STABLE-5 fixes are **not** batch-two tickets. They ride the human path in
   parallel (§8): review → real PRs on Shri's authorization → QE. Batch two is ten **fresh
   runs**; in ladder numbering it is T6 onward, and the apex pair (T9–T10) takes its
   documented fallback: **all ten stay mosaic** per Shri's directive, apex becomes the batch
   after ([ticket-calibration.md](../ticket-calibration.md) §2). Generality is deferred, not
   dropped.

## 3. The engine change — headless Claude Code, recorded as an amendment

North-star §5 and ticket-calibration §2 pin "one engine for the whole window:
cursor-agent". **Shri's directive today changes the engine for batch two to headless Claude
Code (`claude -p`).** That is an amendment to two standing docs plus a new ADR, not a quiet
swap:

- **ADR 0006 (to write): the batch-two engine is `claude-code`.** Rationale: (a) the batch's
  primary instrument is cost, and the Claude CLI reports raw token counters **and**
  `total_cost_usd` in its result envelope — closing the roadmap's admitted gap that no
  dollar figure is derivable from cursor-agent; (b) going headless is the system converging
  on its own architecture (§9 lever 1), and the provider seam was built for a second entry;
  (c) the one-engine-per-window rule is *kept*, with the engine re-pinned: all ten tickets
  run on the same engine, so the curves still measure learning, not engine variance
  **within** the window.
- **What the amendment does not change:** cursor-agent keeps two seats. **Refutation stays
  cross-family and therefore stays non-Claude** (codex/grok via `cursor-agent --mode plan`,
  read-only) — with Claude now building, a Claude refuter would share the builder's blind
  spots, so the different-family rule does real work here. And **repo governance is
  untouched**: changes to *this* repo remain cursor-built, gate-verified, cross-family
  refuted, Claude-adjudicated.
- **Judgment seats** (adjudication packets, brief authoring) run as **fresh short-context
  `claude -p` calls** fed only the packet — CURSOR-PLAYBOOK §6 enforced by structure, per
  the critique's lever-1 guardrail. Model routing within the engine: Haiku parses, Sonnet
  sweeps residue, Fable/Opus only at judgment seats (`--model` per call).
- **Credential policy holds:** the `claude` CLI is logged in on the host and owns its
  credential; this repo starts a process — the same shape as cursor-agent. The
  `anthropic-api` raw-key provider stays `status: 'planned'`, deliberately unbuilt.
- **Cost-delta honesty:** batch one → batch two changes orchestration shape, engine, and
  measurement method at once. The batch is judged against the **§9 absolute targets**
  (3–4M/ticket expected, 2–3M stretch), which were set for the headless shape; the delta vs
  9.4M is reported as indicative, never as a single lever's attribution. The first
  instrument-grade before/after is batch two vs batch three. *Optional, Shri's call:* one
  A/B control — re-run one already-fixed ticket (e.g. MOS-1850, fresh worktree from
  `develop @ 5a5bad07`, no PR, labeled eval-not-ledger) once per engine under the driver to
  isolate engine effect; price ≈ two ticket-runs of tokens.

## 4. Build list before T6 — all cursor-built, gated, cross-family refuted

| # | Item | Where it lands | Size |
|---|---|---|---|
| B1 | **`claude-code` provider**: `createClaudeInvoker` beside `cursor.ts` (reusing its spawn hygiene: settle-on-exit, SIGTERM→SIGKILL to the group, `shell:false`, stdout/stderr as refusal evidence), `PROVIDERS` entry + switch branch, capability probe, identity stamp, result-envelope parser feeding the fail-closed telemetry (`usage` + `total_cost_usd`, absent ⇒ unmeasured, never 0), provenance `model:claude-code:<model>` from the *resolved* provider | `packages/fix-agent` | M |
| B2 | **ADR 0005 re-measurement on the new envelope**: three runs, same prompt — verify `input` and `cacheRead` are disjoint/constant-sum for Claude as they measured for cursor; append the finding to the ADR before any before/after claim | `docs/decisions/0005-effective-tokens.md` | S |
| B3 | **Wire the driver**: real `FixerPort` (headless `claude -p`, write-enabled, cwd = the ticket's sv-mosaic worktree, `--output-format json`, `--max-turns` from config; harvest `{jobId, diff, diffStat}` + typed JobReport), real `RefuterPort` (cursor, non-Claude family, read-only), `JudgmentCaller` (fresh short-context `claude -p`), plus the rest of the wiring checklist in [headless-driver.md](../history/sessions/2026-08-15-headless-driver.md): TelemetrySink, report readers, BriefRenderer (+ the structural bespoke-fields lint already in the driver), OracleRunner (`eval/mosaic/acceptance.mjs`), SpecCompiler, GateRunner, DiffPort — surfaced as a CLI entry (`wcag drive --ticket <KEY> --ledger <dir>`) | `packages/driver`, `packages/cli` | **L — the critical path** |
| B4 | **`ClassifierResult` accounting field** (contract change): classify's model spend currently drops at the seam, so any run including classify reports INCOMPLETE by design — batch two cannot produce a clean §9 number until this closes | `packages/fix-agent`, `packages/runner` | S |
| B5 | **Campaign scaffolding**: `campaign/` scorecard template with the frozen §3.2 prediction block, per-ticket cost/curve rows (§6, §7), ledger-ON wiring in the checklist, tier/selection script (backlog → tiers → NOT_COVERED seat pick) | `campaign/`, `scripts/` | S |
| B6 | **Comment + state watcher, Phase-A form**: the comment-shaped-notes channel that re-opens a run and counts rework rounds (caps are config, already in the driver). The Phase-B form (GitHub PR review polling + Jira comment/workflow-state polling) must exist **before the first real PR opens**, not before T6 | `packages/` (new), wired to the driver | M |
| B7 | **Doc amendments**: ADR 0006; the engine lines in north-star §5 and ticket-calibration §2; cursor-playbook gains the refuter-lane note | `docs/` | S |
| B8 | **Budget estimate recalibration**: `DEFAULT_CALL_ESTIMATES` are placeholders from the critique's estimated decomposition — recalibrate from tickets 1–2's measured telemetry, then freeze for the window (the cap is a variance alarm; a moved cap mid-window is a finding) | `packages/driver/src/config.ts` | S |

Order: B1 → B2 → B3 (B4, B5, B6, B7 parallel to B3) → B8 during the batch. Nothing here
relaxes an eval or touches the verifier; the import-graph guard keeps dossiers/ledger/skills
on the authoring side.

## 5. The per-ticket run — §3 of the ladder, headless

Per ticket, sequential, no exceptions — the driver executes, humans watch the checkpoints:

1. **Intake** — full ticket from Jira (read-only pull; RunnerTicket JSON).
2. **Triage gate, cheap, first** — classify through the real seam + one baseline
   reproduction (≈10–50K tokens). An abstention here costs thousands, not millions, and
   protects the batch average. Typed refusal + Jira-ready comment = a complete, honest
   outcome.
3. **Predict, then freeze** — scorecard prediction block (classify verdict, difficulty,
   planes, fix location) written before any fix work; graded after.
4. **Fix** — headless Claude Code seat in a fresh sv-mosaic worktree from
   `develop @ 5a5bad07`; brief rendered from the template with dossier + applicable skill
   injected (authoring-only assets); the two mandatory-bespoke fields lint-enforced;
   verifier in the inner loop; iteration cap and token budget from driver config;
   **budget breach or stop-the-line = hard abort**, never a logged warning.
5. **Verify** — `acceptance.mjs` FAIL(baseline)→PASS(fix) on live Storybook (exit codes are
   the contract), target repo's own suite green, revert-proof, all applicable planes;
   `checkScope` on every patch; abstain/unknown can never reach success.
6. **Refute** — different family (non-Claude), read-only, to convergence; findings and the
   fix round are part of the ticket's cost, not overhead to trim (§9 do-not-cut list).
7. **Evidence** — bundle in QE's language in the worktree + scorecard row + **ledger row
   with `--ledger` explicitly ON** + telemetry record (COMPLETE accounting or the run says
   INCOMPLETE and why).
8. **Learn, then commit** — §7. The next ticket does not start until the lessons land.

## 6. The cost test — what "we reduced token costs" must mean

- **Definition:** ADR 0005 raw-sum effective tokens, unchanged; B2's disjointness
  measurement gates any comparison. Dollar figures now exist per run (Claude envelope) and
  are reported beside tokens, never substituted for them.
- **Instrument:** the per-stage telemetry at the provider seam, fail-closed — empty input is
  `unavailable`, a declared zero must be credible, unmeasured segments are named, the CLI
  prints NOT RECORDED rather than 0. A batch-two cost number is citable **only** from runs
  whose accounting is COMPLETE (B4 is therefore on the critical path).
- **Per-ticket record:** effective tokens by stage (triage / brief / fix / refute /
  adjudicate / sweep), costUsd, agent iterations, rework rounds, wall-clock — one row per
  ticket on the scorecard, plotted across the batch.
- **Targets** (measurement targets, not promises): **3–4M/ticket expected, 2–3M stretch**;
  the stage decomposition is reported so lever 1's claim (the ~3.3M/ticket re-read tax
  gone) is checked against measurement, not asserted.
- **Variance alarm:** per-ticket budget cap, hard abort. No ticket quietly eats 9.4M again.
- **Comparisons are run-vs-run** within the batch and batch-vs-batch after it; the STABLE-5
  47M stays labeled as the prose-grade baseline it is.

## 7. Smarter with each commit — the learning contract

The ladder's mechanism *is* Shri's directive: lessons land as gated commits **between**
tickets, so T(n+1) always runs on a bot improved by T1…Tn. Batch two makes that measurable
and enforced:

**Every ticket must leave these behind before the next starts** (the driver's checklist,
not good intentions):

| Asset | Feeds | Guard |
|---|---|---|
| **Ledger row** (outcome, patch, gate evidence, attempts — failures and refusals first-class) | classify few-shot and fix exemplars *when L1 unfreezes*; anti-exemplars | authoring-only import guard; `--ledger` explicit, never defaulted |
| **Dossier update** for every component touched | the next brief on that component (lever 2's 30–50% build-job cut) | SHA-stamped freshness; never read by the verifier |
| **Skill material** on hard-tier tickets (VO oddities, anti-patterns discovered) | `skills/*` packs, S1 wave | reviewed like code; oracle stays skill-blind |
| **Standing rule or lint** for any correction-cause seen twice (§9 lever 5) | briefs, `scripts/check-brief.mjs`, driver config | a rule is a commit, refuted like any change |
| **Scorecard + graded prediction** | difficulty priors, triage | frozen before the fix; grading is the calibration |

**"Smarter" is a curve, not a feeling** — the §5 scorecard metrics plotted T-by-T:
first-pass verdicts, rework rounds → 0, agent iterations to green falling, human
interventions → 0, new-lessons-required → 0, tokens/ticket falling. **Abort condition
unchanged:** flat or rising curves by mid-batch = the hypothesis is failing; stop and
rethink, don't grind tickets.

**What stays frozen, and what unfreezes it:** L1 recall (exemplar injection) stays off
during the window — it is blocked by the degenerate node fingerprint, and learning claims
need the ledger-off A/B harness built first ([learning.md](../learning.md) §6: instrument
before feature). Batch two *produces* what the freeze has been waiting for: oracle-verified
outcomes on open tickets plus human verdicts. After GATE A, the unfreeze sequence is its own
gated work: fingerprint fix (own ticket, number-neutrality proof — it touches the oracle's
`summarise()`), then the A/B harness, then L1; L2 replay is where "solved once, recurring
solved seamlessly" cashes out. **The boundary never moves: verification never learns —
verifier changes during the campaign are hardening only, validated against independent
ground truth, never authored to flip the ticket on the bench.**

## 8. Phases, gates, humans — who does what, in what order

| Step | Owner | Notes |
|---|---|---|
| 1. Phase-A QE convention agreed | **Shri** | "First-pass" must mean the same thing every time |
| 2. Review the five STABLE-5 branches (Safari + VoiceOver) | **Shri** | Grades batch one → the first ledger denominators; the rework-loop drill requirement lands here (one real comment, full loop) |
| 3. **GATE A verdict** | Shri + ledger | ≥4/5 first-pass, zero false passes, zero unresolved incidents, rework loop demonstrated → real PRs authorized. Below the bar: batch two runs on the **clone** as Phase-A extension — same machinery, same measurements, PRs wait |
| 4. Build list B1–B7 | cursor builds, Claude adjudicates | Can start **now**, parallel to 1–3; B3 is critical path |
| 5. Batch two: ten tickets, sequential, headless | the driver; Shri at checkpoints | Real PRs only if GATE A passed, each opened only on Shri's authorization; the Phase-B watcher must be live before the first PR opens |
| 6. Batch report | generated from scorecards + ledger + telemetry | Cost curve, learning curves, dispositions; internal (Shri's view), never management-facing before graduation |

Stop-the-line stands above all of it: one false pass — verifier said pass, a human found
the defect alive — halts the campaign until root cause is known, and the driver enforces it
as a hard abort.

## 9. Success criteria

1. **Ten honest dispositions** through the real seam: fixed-and-verified or typed
   abstention with evidence. No invented work, no stretched tickets.
2. **Zero false passes** (the number the 90% rests on), zero unresolved verifier incidents.
3. **Cost measured, not estimated:** COMPLETE-accounting telemetry on every non-abstained
   run; batch mean inside — or honestly outside — the 3–4M band, with the stage
   decomposition published.
4. **Learning visible in the curves** and in the assets: every ticket's lessons committed
   before its successor started; zero repeat correction-causes without a standing rule.
5. **The denominator finally moves** (with §8 steps 1–3): STABLE-5 reviewed, first real PRs
   under Shri's authorization, first QE verdicts into the ledger.

## 10. Traps this plan must not re-buy

- **Optional-with-a-safe-default** in any new adapter/wiring code — an absent usage field is
  `unmeasured`, never 0; `couldNotVerify` never defaults to "verified". Eleven fields have
  now made this mistake; the tell is a default that is the reassuring answer.
- **CRLF/whitespace**: 4 of 5 STABLE-5 builders emitted it; `git diff --check` is standing
  brief rule 6 and stays in every gate list.
- **Worktree hygiene**: one job per worktree; a worktree is removed only after `git status`
  in it is *checked* clean; never `git stash`; never `pgrep -f` a pattern your own command
  contains.
- **specIds are path-dependent** — compare run-vs-run, never run-vs-recorded; the eval
  harnesses are exact-number instruments, uncached, judged by printed headlines not exit
  codes.
- **Oracle-gap tickets never lighten refutation** (2 of 5 in STABLE-5): where the oracle
  can't decide, the cross-family refute is the primary adversarial check.
- **A bot that "repairs" correct markup is the worst output it can produce** — the
  `learn/FP-abstain` safety work (3 of 7 `pattern:` keys would have failed a correct
  widget) should land before the batch reaches hard-tier tickets; it is on the roadmap's
  safety list, not this plan's build list, but T6+ raises its stakes.
- **Don't measure across a concurrent rebuild**; pin build hashes in any measurement report.

## 11. Honest limits

- The 9.4M baseline and the 3–4M target were produced by different methods; batch two
  establishes the first instrument-grade cost row, and only batch three gets a clean
  before/after.
- Ten tickets prove convergence, not a durable statistic; graduation language stays out of
  reach of this batch, and nothing here is management-facing.
- The open-MOS queue depth is unverified until the intake pull runs; the plan survives a
  shallower queue by reporting the true count.
- The ledger schema carries no token fields; cost lives in telemetry + scorecards this
  batch, and a ledger contract change is deliberately out of scope.
- Engine variance between batches is real and disclosed (§3); within the window it is
  controlled by the re-pinned one-engine rule.
