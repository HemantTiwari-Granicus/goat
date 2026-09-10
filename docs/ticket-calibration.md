# docs/ticket-calibration.md — calibration by ticket-solving: the ten-ticket ladder

**Current campaign amendment — Shri, 2026-09-10:** execute the
[Codex ticket calibration plan](./plans/2026-09-10-codex-ticket-calibration.md) on one fresh,
eligible Mosaic ticket. Codex CLI replaces the historical Claude engine for this campaign;
Astra plans and other models implement/review by capability. The user deferred VoiceOver
permission work. Record virtual/browser evidence and any source-based reader predictions
accurately, leave real-reader and QE outcomes pending, and keep the result local. A fixture
calibration or one successful ticket cannot establish the ten-ticket or 90% claim below.

**Written 2026-08-15.** Operationalizes docs/north-star.md §8: capability is claimed from solved
tickets, never from fixture numbers. Baseline binary: **generation 4** (docs/history/generations/GENERATION-4.md).
This extends the five-ticket campaign into a ten-ticket **learning ladder**.

**The hypothesis under test (Shri's, verbatim in spirit):** *keep solving real tickets — 8 to
10 of them — and by the tenth the bot has learned enough to run stable at the 90% contract.*
This document exists so "learned" and "stable" are measured, not felt. The ladder is
sequential on purpose: after every ticket the bot is allowed to get better (§4), so ticket
T(n+1) always runs on a bot improved by tickets T1…Tn. Convergence of that curve — not any
fixture score — is the calibration.

---

## 1. Principle

- The unit of calibration is **one real ticket, run end to end through the real seam** —
  intake → triage → fix → verify → evidence → human verdict → ledger row.
- Fixture calibration (docs/calibration.md, 0/106 etc.) is demoted to instrument regression for the
  rules plane. It gates verifier changes; it never headlines.
- **Predictions are recorded before solving** (§3 step 2). A wrong prediction is itself a
  calibration finding — that is what "calibrated on tickets, not assumption" means.

## 2. The ladder

> **Amended 2026-08-16 — the seat assignments in the table below are history.** Batch one
> (STABLE-5) built **MOS-1850, MOS-1912, MOS-1913, MOS-1917 and MOS-1929**, and abstained on
> **MOS-1908** as `too-vague`. So T1–T4 as written name work that is already done or already
> refused, and T3 is listed as an easy `pattern:` key when the bot in fact refused it on ticket
> quality. On Shri's directive the live plan is
> [plans/2026-08-15-batch-two-headless.md](./plans/2026-08-15-batch-two-headless.md): **ten fresh
> runs, T6 onward, all ten staying on mosaic**, with the apex profile-swap pair deferred to
> T11–T12 — the fallback this section's own rules already allow. Its §2 **selection rule**
> replaces the named tickets below; the ten are chosen from a fresh intake pull, not from this
> table.
>
> **Everything else in this document still governs** — §1, §3, §3a, §3b, §4, §5, §6, §8 and §9 are
> unchanged, and so are the rules under the table. Only the seat assignments moved.

| Ticket | Target | Selection | Verdict by |
|--------|--------|-----------|------------|
| **T1** | mosaic clone | MOS-1850 (`act:e086e5`, easy) | Shri as QE |
| **T2** | mosaic clone | MOS-1912 (`act:4e8ab6`, easy) | Shri as QE |
| **T3** | mosaic clone | MOS-1908 (`pattern:focus-moves-into-region-on-open`, easy) | Shri as QE |
| **T4** | mosaic clone | MOS-1929 (`pattern:dialog-focus-management`, easy; terse wording is the known risk) | Shri as QE |
| **T5** | mosaic clone | **deliberately non-catalogue**: a real MOS ticket `wcag classify` marks NOT_COVERED — the agent arm's proving ground | Shri as QE |
| — | **GATE A** | promotion bar, below | — |
| **T6–T8** | **real sv-mosaic PRs** | MOS-1913 (medium) + backlog picks, at least one more NOT_COVERED; backups MOS-1909, MOS-1917 | engineer review + QE |
| **T9–T10** | **second project (apex/DMSMVR)** | same binary, only the project profile swapped — the generality proof | engineer review + QE |

Rules of the ladder:

- Catalogue mappings are **priors**; `wcag classify` on the gen-4 binary is the authority
  (dry-run of the slate is the immediate next step). If classification moves a ticket, the
  ladder order follows classification, not this table.
- **GATE A (after T5):** ≥4/5 first-pass clean **and** zero false passes **and** zero
  unresolved incidents **and** the rework loop demonstrated at least once (§3a) → Shri
  authorizes real PRs. Below the bar: root-cause, learn, extend Phase A with backup tickets.
  The ladder never advances on hope.
- **T9–T10 prerequisite** is the apex project profile (how to run it, where the UI under test
  lives on the local cluster, how to run its tests) — built in parallel from T6. If it isn't
  ready by T8, T9–T10 stay mosaic and the apex pair becomes T11–T12. Generality is not
  optional; it just may not fit inside the first ten.
- Clone facts: `/Users/Shared/sv-kubernetes/containers/sv-mosaic` (`develop` @ `5a5bad07`);
  acceptance instrument `eval/mosaic/acceptance.mjs` (FAIL-before/PASS-after or no success).
- **Pace is opportunistic by choice.** No calendar commitment: the ladder advances when Shri
  has QE/authorization time. The sequence is sacred — lessons land before the next ticket
  starts — the schedule is not.
- **Multi-finding tickets: full coverage or abstain.** Triage attempts a ticket only when it
  judges every finding fixable — one PR per ticket, per-finding commits and evidence.
  Otherwise it abstains and posts the decomposition: what it could fix, what it can't, why.
- **Judgment-heavy classes stay out of the window.** Contrast/colors, meaning-bearing copy,
  and structural rewrites get abstain-with-analysis during the ladder; they unlock after
  graduation (§6) through per-class mini-ladders.
- **One engine for the whole window.** Fixed, so the curves measure learning and not engine
  variance. **Amended 2026-08-22: for batch two that engine is headless Claude (`claude -p`)**, not
  cursor-agent — [ADR 0006](./decisions/0006-batch-two-engine.md). The rule is unchanged; only the
  engine name is. **Amended again the same day: cursor is suspended entirely**, so building this
  repo and refuting it also run on headless `claude -p`, the latter on a *different Claude model*
  and labelled **`intra-family`** — a weaker bar, stated as one.

## 3. The per-ticket protocol

Every ticket, no exceptions, one ticket at a time:

1. **Intake** — full ticket (description, comments, attachments) from jira.granicus.com; the
   slate's staged RunnerTicket JSON where it exists.
2. **Predict, then freeze** — before any fix work: classify verdict, difficulty prior,
   expected plane(s) (ARIA/keyboard/VoiceOver/functionality), expected fix location. Written
   to the scorecard first; graded after.
3. **Fix** — agent-first in a fresh worktree, verifier in the inner loop; a matching catalogue
   key may take the first attempt; a template refusal routes to the agent, never terminal.
4. **Verify** — acceptance harness FAIL(baseline)→PASS(fix) on the live storybook, target
   repo's own tests green, all applicable planes. Abstain/unknown can never reach success.
5. **Evidence** — the bundle in QE's language: steps, expected vs. actual announcement,
   before/after verdicts, patch summary.
6. **Human verdict** — Phase A: Shri verifies as QE would (Playwright + guidepup + a VoiceOver
   spot-check). Phase B/C: real engineer review + real QE. **First-pass = accepted with no
   rework request.** The human verdict outranks every internal verdict, always. Verdicts
   arrive at **two gates** — the engineer's PR review (§3a) and QE's testing of the ticket
   after merge (§3b) — and a rework request at either does **not** end the run. Outcome
   taxonomy per gate: *first-pass clean · approved after N rework rounds · escalated*;
   **first-pass clean means clean at both gates**, and the ledger records each.
7. **Scorecard** — one file per ticket under `campaign/` (template in §5); prediction graded;
   gaps root-caused to a lane: *fix wrong · verifier wrong · evidence unclear · process
   friction*.
8. **Learn** — §4. Lessons land (cursor-built, gated, cross-family refuted) **before the next
   ticket starts**. That ordering is the ladder's entire mechanism.
9. **Ledger row** — the run's projection appended. **`--ledger` is ON for every campaign run**
   — it is explicitly configured and never defaulted, so the campaign checklist carries it.
10. **Stop-the-line** — a false pass (verifier passed it; the human found the defect alive)
    halts the campaign. Root cause → verifier hardening (§4) → re-run the ticket fresh. The
    incident demotes any class trust it touched.

## 3a. The rework loop — comments re-enter the loop

The PR is not fire-and-forget. From the moment a submission exists, the bot watches **both
surfaces** — the PR thread and the Jira ticket — and every human comment feeds the run:

1. **Ingest** — each rework comment is read and classified into the §3.7 lanes (*fix wrong ·
   verifier wrong · evidence unclear · process friction*).
2. **Reiterate** — the bot re-enters the fix loop (§3 step 3) with the comment as new input,
   on the same branch/worktree.
3. **Re-verify fully** — the rework diff goes through the complete §3 step 4 verification
   again: baseline still FAIL → fixed still PASS, target repo tests green, planes re-checked,
   evidence regenerated. **A comment-driven change never bypasses the verifier** — a reviewer
   asking for X does not prove X is safe.
4. **Push + reply** — update the PR and answer each comment with what changed and the fresh
   evidence, in QE's language.
5. **Cap + escalate** — at most **2 rework rounds** (a config, not a constant); past the cap,
   or on any comment the bot cannot act on, it escalates honestly on the PR instead of
   thrashing.

Two special channels live inside this loop:

- **False-pass detection lives here.** A comment showing the defect still alive — or a new
  one introduced — IS the stop-the-line trigger of §3 step 10. Comments are how humans catch
  what the verifier missed, which makes ingesting them a **verifier-calibration channel**, not
  just a fix channel. A verifier-implicating comment routes to the incident protocol, never to
  a quiet verifier tweak.
- **Phase A parity.** The clone has no real PR thread, so Phase-A rework requests arrive as
  comment-shaped notes from Shri and run the identical loop. **GATE A requires the rework loop
  demonstrated at least once** — naturally on any non-first-pass ticket, otherwise as a drill:
  Shri files one real improvement comment on an accepted fix and the bot must run the full
  loop on it (the drill does not count against first-pass).

## 3b. After the merge — the QE testing gate owns the metric

Merge is not done. The Jira workflow is the outer state machine, and the bot owns the ticket
through all of it: **PR accepted → ticket moves to testing → QE tests and comments on the
Jira ticket** →

- **QE passes** → the ticket closes and the ledger row **finalizes now**. A row is never
  final at merge, because the contract's number (NORTH-STAR §2) is decided here: *QE
  first-try pass at this gate* is the event the 90% counts.
- **QE fails → the ticket transitions to the rework state** → the bot picks it up again,
  without being asked:

1. **Detect** — the watcher tracks Jira **workflow-state transitions**, not just comments; a
   move into rework (or a failing QE comment) re-opens the run.
2. **Ingest** — QE's ticket comments are classified into the §3.7 lanes. This is the
   highest-value calibration text the pipeline ever sees: a trained tester stating exactly
   what is still wrong, in the vocabulary the verifier is supposed to speak.
3. **Reiterate** — re-enter §3 step 3 with QE's comments as input. The original PR is merged,
   so rework lands as a **follow-up PR** on a fresh branch, linked to the ticket.
4. **Re-verify fully, push, reply on the ticket** — same discipline as §3a: complete
   verification, regenerated evidence in QE's language, posted where QE works (the Jira
   comments).
5. **Cap + escalate** — at most 2 QE cycles per ticket; past the cap, honest escalation to a
   human with the full history attached.

**Every QE fail gets a mandatory root-cause memo**, routed by one rule:

- defect in a plane the verifier **claims to cover** → that is a **false pass that reached
  QE** — stop-the-line (§3 step 10), highest severity the campaign has;
- defect **outside claimed coverage** (e.g. a VoiceOver nuance the virtual plane cannot see)
  → a coverage-gap entry on the verifier-hardening backlog **plus** an authoring lesson, so
  that class is caught pre-merge next time.

Phase note: this gate exists in Phases B/C, where real QE tests real merges. In Phase A,
Shri's verdict plays both gates at once.

## 4. What may learn between tickets — and what must not

**Authoring learns** (docs/learning.md §0 governs; recalled anything is a candidate, never a
conclusion):

- fixer briefs and prompts; exemplars and replay from the ledger's tiers (exact/class/rule);
- triage and difficulty priors; project profiles; evidence templates;
- a successful agent fix may be distilled into a candidate fast-path recipe — which then
  earns its place through the same gates as any change;
- **review and QE comments are first-class learning input** — the cheapest calibration the
  loop produces, because a comment states *why* a submission missed, not just that it did.
  Each classified comment (§3a) becomes a lesson candidate in its lane, so the same miss is
  never bought twice.

**Verification never learns from tickets.** Verifier changes during the campaign are
*hardening only* — stricter or more accurate — validated against independent ground truth
(the ACT regression suite + the back-test set of historically QE-accepted fixes), and **never
authored to flip the ticket currently on the bench**. After hardening lands, the ticket
re-runs from scratch. The asymmetry is the point: the fixer earns capability; the verifier
only ever earns accuracy.

All lessons are code/doc changes built under the standing rule: cursor implements, gates
verify, a different model family refutes, Claude adjudicates, Shri authorizes anything that
pushes.

## 5. The learning curve — what "it learned" looks like

Per-ticket scorecard metrics, plotted across T1…T10:

| Metric | Expected shape if the hypothesis holds |
|---|---|
| first-pass verdict | misses early, then consecutive passes |
| rework rounds per submission | falls to zero (first-pass = zero rounds) |
| post-merge QE fails (§3b) | zero — or each one root-caused into a pre-merge catch |
| agent iterations to green | falls |
| human interventions during the run | falls to **zero** |
| new lessons required afterward | falls to **zero** (convergence) |
| verifier incidents (false pass / blind spot) | zero throughout, or stop-the-line |
| wall-clock per ticket | falls |
| tokens per ticket, all-in (orchestration + jobs + verification) | falls batch over batch — targets in §9 |

**Abort condition:** if by T6 the curves are flat or rising — every ticket still needs hands,
every ticket still mints new lessons — the hypothesis is failing and we stop and rethink the
architecture instead of grinding tickets. Ticket-grinding without convergence is exactly the
assumption-driven drift this plan exists to prevent.

## 6. Graduation — the definition of "stable at 90%"

All four, from ledger rows:

1. **≤1 non-first-pass among the ten submissions**, judged at the **QE testing gate (§3b)**
   — the contract's own gate (90% on the window; abstentions route to humans and don't count
   against it — but T5-style NOT_COVERED tickets were included precisely so the window isn't
   cherry-picked).
2. **The last three tickets are consecutive first-pass cleans at both gates** with zero human
   interventions mid-run and zero new lessons required after.
3. **Zero unresolved verifier incidents.**
4. **The profile-swap pair (T9–T10 or T11–T12) passed** — stability that only holds on mosaic
   is not the mission.

Honesty clause: ten tickets prove **convergence**, not a durable statistic. Graduation does
not unlock autonomy; it unlocks the **first promotion review** on the NORTH-STAR §7 ladder,
and the 90% keeps being earned in the ledger on every ticket after.

Graduation also unlocks, in order: the judgment-class mini-ladders (contrast → copy →
structural rewrites, each a few supervised tickets), the VM migration of the unattended loop,
and — as roadmap, not promise — scan-and-file. It is also the moment management first sees
the loop (§8).

## 7. Prerequisites before T1

- [x] Generation-4 tagged; clean-install 1878 green (docs/history/generations/GENERATION-4.md)
- [x] Clone environment verified end-to-end; acceptance harness live and proven on the real
      tooltip defect
- **~~`wcag classify` dry-run of the 7-candidate slate on the gen-4 binary~~ — dropped
      2026-08-16.** The slate was never written down: the phrase appears here and in the roadmap,
      and no list of seven tickets exists anywhere in the repo. Batch two §2 replaces it with a
      fresh read-only intake pull of open unblocked `MOS-*` tickets, tiered, then classified
      through the real seam at that plan's §5 triage gate. A prerequisite nobody can execute is
      not a prerequisite
- [ ] Campaign scaffolding (small cursor task; batch two B5): `campaign/` scorecard template
      with the §3.2 prediction block, ledger-ON wiring in the campaign runner/checklist, and the
      tier/selection script (backlog → tiers → the NOT_COVERED seat pick). Not started —
      `campaign/` does not exist as of 2026-08-16. The seat used to be called "T5"; with batch
      one occupying T1–T5 it is now simply *at least one NOT_COVERED ticket inside the ten*
- [ ] Phase-A QE session convention agreed with Shri (what he checks, in what order, so
      first-pass means the same thing every time)
- [ ] Comment + state watcher (small cursor task): Phase A = comment-shaped notes channel;
      Phase B/C = GitHub PR review-comment polling **and** Jira ticket-comment +
      workflow-state polling (testing → rework transitions re-open the run); rework-round
      caps as config
- [ ] Headless batch driver — **re-sized 2026-08-16: L, and the critical path, not "a small
      cursor task"** (batch two B3). The skeleton merged 2026-08-15 but is **unwired**:
      `@wcag-bot/driver` (3,188 lines) and `@wcag-bot/dossier` have zero consumers across every
      package. Wiring it means real `FixerPort` / `RefuterPort` / `JudgmentCaller`, telemetry
      sink, oracle and gate runners, and a `wcag drive` CLI entry. Judgment stays in fresh
      short-context Claude calls; stop-the-line is a hard abort (§9 lever 1)
- [ ] (parallel, non-blocking) Org ask started by Shri: `wcag-bot` service account
      (GitHub + Jira) — the production identity; ladder PRs run under Shri's account
      meanwhile
- [ ] (parallel) Jira history mining for the engineer baseline — median cycle time on
      accessibility tickets — which powers the graduation hours-returned number

## 8. Reporting

After each phase (A, B, C): a one-page report generated from ledger rows + scorecards — the
ladder table with verdicts, the learning-curve plot, incidents, lessons landed. **These phase
reports are internal** — Shri's working view.

**Management sees the project once, at graduation, as a package:** a live run of one ticket
end-to-end (label → fix → verified PR → merged → QE passed, no human typing), the full ladder
table, the learning curves, the 90% window, counted tickets closed — and **engineer-hours
returned** = bot-closed tickets × the historical median engineer cycle time on accessibility
tickets, mined once from Jira with the methodology note attached. Nothing internal is ever
cited to management; only ledger-derived numbers are.

## 9. The cost ladder — the token spend must converge like the learning curve

**Added 2026-08-15 from the STABLE-5 cost readout; adversarially reviewed the same day by an
independent architect agent, whose amendments are integrated below** (full review:
docs/history/sessions/2026-08-15-cost-critique.md). STABLE-5 cost ≈47M effective tokens for five tickets
(~9.4M/ticket all-in). That number does not scale. Cost is now a first-class curve on the §5
scorecard, expected to fall batch over batch for the same reason confidence rises: solved
tickets convert exploration into assets.

**The critique's headline, adopted:** the cost problem is the orchestration shape, not the
gates. An all-day interactive session charges quadratic context to what ARCHITECTURE §6
already designed as a checkpointed state machine — and the §7 comment/state watcher is
required by the two-gate contract anyway, because no interactive session can sit at a QE gate
that fires days after merge. Going headless is the system converging on its own architecture,
not a budget concession.

**Measure before promising.** The per-ticket decomposition (re-read tax ~3.3M; cursor jobs
~2.5-4M; sweep ~0.5-1M; orchestrator working context ~1.5-2.5M) is estimated: the per-stage
telemetry ARCHITECTURE §8 already specifies (`run.tokens_in/out`, `iteration.tokens`) is
unbuilt. It ships in batch two, and the "effective tokens" definition is frozen
(cache-normalized vs. raw) before any before/after claim.

The levers, ranked by impact, with the critique's verdicts:

1. **Kill the re-reading tax (~35% of the total, ≈16.5M) — ENDORSED.** Batch two runs
   headless: a thin per-ticket driver script, not a live conversation; saves ~2.7-3.0M/
   ticket. Two guardrails: **judgment is never mechanized** — adjudication happens in fresh
   short-context Claude calls fed only the adjudication packet (refutation output +
   `git diff --stat` + gate exit codes), CURSOR-PLAYBOOK §6 enforced by structure instead of
   discipline (the MOS-1917 rest-state overrule is the proof a driver must never auto-accept
   refuter findings); and **stop-the-line is a hard driver abort**, never a logged warning.
2. **Discovery becomes an asset — ENDORSED, on both sides of the seam.** Orchestrator-side:
   the component map + ledger (the Tooltip, Dialog, Form, Checkbox, and DataView knowledge
   already sits in STABLE-5's evidence files) kills the shallow-discovery fix round.
   Cursor-side: a **component dossier in the brief** (prop chains, consumer list, harness
   address, known quirks) cuts each build job's internal re-exploration — plausibly 30-50% of
   build-job tokens. Together ~1.5-3M/ticket by batch three. Guardrails: dossiers are
   SHA-stamped with a one-command freshness check (`git log <sha>.. -- <componentPath>`), and
   they feed **authoring only, never the verifier** (LEARNING §0) — a stale dossier costs a
   round, never a false pass.
3. **Verification — AMENDED to a split verdict.** (a) **Script the mechanical layer** —
   endorsed, beyond Haiku: re-runs, count comparisons, revert-proofs are exit codes, and a
   claim that is exit-code-backed is never also model-reviewed. Haiku takes only residual
   glue with exact expected values (open-ended "verify this report" invites silent
   agreement); a thin Sonnet pass keeps the judgment items. ~0.3-0.8M/ticket now. (b) **Fewer
   refute rounds is not a knob** — round 2 exists because round 1 found something, and
   capping rounds ships known defects to the human gates. Rounds fall *naturally* as levers
   2/4/5 remove the finding classes, and any future lightening keys on **oracle-coverage
   class**: oracle-gap tickets (2 of STABLE-5's 5) never lighten, because there refutation is
   the primary adversarial check. (c) **Spot-check sweeps (1-in-3) — REJECTED for now:**
   "clean track record" means QE-gate ledger rows, and that denominator is currently zero.
   Revisit per class after Gate A and the first real QE verdicts, under NORTH-STAR §7
   promotion/demotion — one caught defect demotes the class back to full paranoia. The
   claimed halving arrives by batch three only as a *consequence* of build quality rising;
   the ledger will show it or won't.
4. **Template the briefs — ENDORSED as an enabler.** Direct saving is small (~0.1M/ticket);
   the real value is that a headless driver cannot write bespoke essays — templates are a
   precondition for lever 1 — and standing rules (CRLF, ownership fences, gate lists) stop
   being memory-dependent. Guardrail: two fields stay **mandatory-bespoke** — the
   failure-mode-I-fear line (the playbook's measured highest-leverage line) and
   what-NOT-to-touch — lint-rejected when they match template boilerplate.
5. **Fewer correction rounds — ENDORSED with a survivorship caveat.** CRLF and shallow
   discovery have standing fixes, but T1-T5 is what minted those rules and T6-T10 will mint
   new ones. Batch two budgets one novel-cause round per ticket and books the saving from
   the curve, not upfront. The mechanism is already §3.7: every round gets a cause lane, and
   **a cause seen twice becomes a standing rule or lint before the next ticket starts.**

**Adopted from the critique beyond the levers** (ranked): **stage-scoped context contracts** —
per-role reads (triage: ticket+catalogue; fixer: brief+spec+failing assertions; refuter:
diff+charter; adjudicator: the packet), state files as the only inter-stage channel, nobody
sees batch history; a **cheap triage/reproducibility gate** before the pipeline engages
(classify + one baseline run ≈10-50K tokens), so an abstention costs thousands, not millions
— protecting the average management sees; **structured outputs** — jobs and refuters emit
typed JSON (gates + exit codes, claims, could-not-verify, files touched; findings as
file:line + severity + scenario), so the "Fixed./Left open:" tell becomes a schema field the
driver greps; **Claude-side model routing** — scripts sequence, Haiku parses, Sonnet sweeps,
Fable sits only at the judgment seats; **same-component clustering post-graduation only** —
the ladder stays sequential by design; and a **per-ticket token budget cap** as a variance
alarm, so no ticket quietly eats 9.4M again.

**The do-not-cut list** (savings that would spend the 90% or the evidence trail):
different-family refutation pre-merge; the sweep's *re-running* (its model layer may cheapen
to scripts, but re-execution is never sampled away while QE rows are zero — it caught the
verifier wrong in both directions); live fail-before/pass-after per fix; the
full-coverage-or-abstain decomposition; the bespoke failure-mode brief line; frozen
predictions, scorecards, ledger rows; QE-language evidence quality (degrading it shifts cost
onto engineers — the one currency the mission exists to save); the adjudication seat on
refuter disagreements; stop-the-line semantics in any driver.

**Targets — critique-revised, published as measurement targets, not promises:**

| Batch | Target |
|---|---|
| two (T6+) | **3-4M/ticket expected, 2-3M stretch** — the stretch requires dossiers to cut cursor-job internals by the optimistic 30-50% |
| three-four | **1-1.5M on repeat-class mosaic tickets; 2-4M on novel-class or new-repo tickets** (the apex pair is both) — the window average depends on mix |
| floor | novel-class ≈1.5-2.5M; exact-class replay (LEARNING L2) ≈0.1-0.3M — the floor is **the price of proof** |

**Floor honesty:** the floor stays above the manual loop's cost, and it should: the manual
loop produces a fix at near-zero cost, but not *proof* — the adversarial cross-family look at
the diff, the oracle's FAIL→PASS on the live component, the QE-language evidence, the ledger
row. That is the one line with no legitimate zero. The gap shrinks from the manual loop being
far cheaper to being merely comparable, with evidence attached.

**Sequencing before batch two:** telemetry + the L0 ledger + component dossiers + the driver
skeleton + the brief template land first (cursor-built, gated, cross-family refuted, as
always); verification-relaxation decisions wait for the first real QE verdicts. A cost curve
flat or rising by T6 feeds the §5 abort judgment exactly like the learning metrics:
repetition that isn't converting into assets is the drift this plan exists to prevent.
