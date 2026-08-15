# docs/history/sessions/2026-08-15-cost-critique.md — adversarial architecture review of the token spend

**2026-08-15.** Produced by an independent architect agent (Fable, fresh context), briefed with
the STABLE-5 cost readout (≈47M effective tokens / five tickets), the five proposed cost
levers, the standing constraints, and the campaign's defect record; it read docs/north-star.md,
docs/ticket-calibration.md, docs/history/sessions/2026-08-15-stable5-run.md, docs/learning.md, docs/cursor-playbook.md,
docs/architecture.md, and docs/history/generations/GENERATION-4.md. Its amendments are integrated into
**docs/ticket-calibration.md §9 (the cost ladder)**; the review is reproduced verbatim below.

---

# Adversarial cost review — STABLE-5 → batch two

**Headline:** the cost problem is not the gates; it is the orchestration shape. The interactive
all-day session charges quadratic context to what docs/architecture.md §6 already designed as a
state machine. Most of the levers are corollaries of fixing that. One lever (relax
verification) is mistimed and partly misconceived, and the record you handed me proves it.

**Baseline decomposition (9.4M/ticket):** ~3.3M re-read tax; ~6 cursor jobs/ticket (build +
refutes + micro + sweep) plausibly 2.5–4M; batch sweep ~0.5–1M; orchestrator working tokens
(brief authoring, report reading, adjudication in a fat context) ~1.5–2.5M. These splits are
estimates — the per-stage telemetry that would make them facts is *designed*
(`run.tokens_in/out`, `iteration.tokens, cost_usd` in ARCHITECTURE §8) and unbuilt. Build it
in batch two before promising any target.

## 1. Verdicts on the five levers (ranked by impact)

### Lever 1 — Kill the re-reading tax: **ENDORSE, with two amendments**
**Saving:** −2.7–3.0M/ticket (the 3.3M tax, minus ~0.3–0.6M of driver + fresh-context
adjudication calls). Largest single line; also the enabler for half the other levers.
**Risk:** a driver that mechanizes *adjudication* deletes the one seat CURSOR-PLAYBOOK says a
brief cannot delegate. The STABLE-5 record contains a live example: the 1917 refuter's
rest-state finding was **overruled** by judgment against the APG pattern and the ticket's own
prescription. A headless loop that auto-accepts refuter findings would have "fixed" a correct
fix.
**Guardrails:** (a) The driver sequences and executes; judgment happens in **fresh,
short-context Claude calls** fed only the adjudication packet — refutation output +
`git diff --stat` + gate exit codes — which is literally CURSOR-PLAYBOOK §6's protocol,
finally enforced by structure instead of discipline. (b) Stop-the-line (false pass) must be a
hard driver abort, never a logged warning. No standing constraint changes: "Claude
orchestrates, specs, adjudicates" is satisfied by short calls.

### Lever 2 — Discovery as an asset: **ENDORSE** (it is already your design; build it)
**Saving:** −1.5–3M/ticket by batch three, in two places the lever as written only
half-names: (i) orchestrator-side — kills the shallow-discovery fix round (1850's
pass-through stopped one layer short; 1917's ControlButton consumer found only by resolving
the real config); (ii) **cursor-side** — every build job currently re-explores the repo
inside its own context; a dossier in the brief (prop chains, consumer list, harness address,
known quirks like MUI `onClose` forwarding) cuts the job's internal exploration, plausibly
30–50% of build-job tokens. ARCHITECTURE §4 ("fixtures are durable assets") and LEARNING
L0/L1 already specify this; the amendment is sequencing: **L0 + a component-dossier field
ship before batch two starts.**
**Risk:** staleness — sv-mosaic `develop` moves; a dossier claiming "10 consumers" rots. Note
the failure asymmetry is safe: verification is memoryless, so a wrong dossier costs a round,
never a false pass.
**Guardrails:** stamp each dossier with the SHA it was derived at; a one-command freshness
check (`git log <sha>.. -- <componentPath>`) decides trust vs. re-verify. Dossiers feed
authoring only — never the verifier (LEARNING §0). Keep them under the existing
`MAX_PROMPT_BYTES` truncation rule, cut before ticket/assertions.

### Lever 5 — Fewer correction rounds: **ENDORSE, with a survivorship caveat**
**Saving:** −0.8–1.5M/ticket gross, partly double-counted with Lever 2 (shallow discovery is
one of its two causes) and shrunk by Lever 1 (rounds get cheaper, so killing them saves
less). Research-first costs ~0.1–0.3M/ticket itself, and the playbook's own rule says
research needs **two passes, different models** — price that in.
**Risk:** "the two known causes" is survivorship. T1–T5 minted CRLF and shallow-discovery as
rules; T6–T10 will mint new ones — the ladder's own convergence metric is "new lessons
required afterward falls to zero," i.e. it is *expected* to be nonzero for a while. Budget
one novel-cause round per ticket in batch two; book the saving from the curve, not upfront.
**Guardrail:** every correction round gets a cause lane in the scorecard (already §3.7); a
cause seen twice must become a standing brief rule or a lint before the next ticket. That is
the mechanism that turned CRLF from 4 passes into 0.

### Lever 3 — Relax verification: **AMEND — split verdict; the proposal confuses cause and effect**
Three sub-claims, three verdicts:

- **(c) Cheaper mechanical verification: ENDORSE, and go further than Haiku.** Most of the
  sweep's content — re-run suites, compare counts, `git diff --check`, reproduce oracle arms,
  revert-proofs — is command execution against expected values. Script it: exit codes cost
  zero model tokens. The sweep's *purpose* (re-run, don't trust reports) is preserved
  exactly; what gets deleted is a Sonnet re-reading transcripts of things an exit code
  already pins. Haiku takes only residual glue ("does this output match?") with exact
  expected values — open-ended "verify this report" invites Haiku's failure mode, silent
  agreement. Saving ~0.3–0.8M/ticket. Keep a thin Sonnet pass for judgment items only
  (disposition-table completeness, coverage arguments).
- **(a) One refute round for clean classes: AMEND.** Rounds-to-convergence is an *outcome*,
  not a knob: round 2 existed because round 1 found something. Capping rounds means merging
  with known findings unaddressed — that is not a cost saving, it is a policy of shipping
  defects to the two human gates, where a miss costs your 90%. The honest version: **make
  round 1 find less** (levers 2/4/5 kill the CRLF and discovery classes of finding), and
  rounds fall to one *naturally, measurably, per ledger*. Also note a structural fact from
  STABLE-5 the lever ignores: **2 of 5 tickets had no oracle coverage at all** (1912's key
  can't fire on a role-less `<tr>`; 1917 is the no-key seat) — on those, refutation isn't a
  second check, it is the *primary* adversarial check. Any future lightening must key on
  oracle-coverage class: full FAIL→PASS oracle tickets may eventually earn lighter
  refutation; oracle-gap tickets never do until the backlog keys (verifier backlog items 1–2)
  exist. Zero-round refutation for any class would violate the standing "different-family
  refutation before any merge" constraint — flagging per instructions.
- **(b) 1-in-3 spot-check sweeps: REJECT for now.** "Clean track record" does not exist yet
  by the system's own definition: track record = QE-gate ledger rows (NORTH-STAR §2), and the
  denominator is **zero** — the five branches are unreviewed, unpushed, un-QE'd. Relaxing on
  internal green is precisely what the 2/6/4 finding falsifies. The sweep has caught
  verifier-wrongness twice (id-less blindness; the repaired fallback's two false passes); its
  ~0.5–1M/ticket cost insures against a false pass whose price is a full campaign halt plus
  trust damage at the only gate that counts. Expected-value math is not close. Earliest
  defensible revisit: after Gate A *and* first real QE verdicts, per class, under NORTH-STAR
  §7's promotion/demotion rules — which is also the governance the lever as written would
  otherwise need amended (flagged).

**Net lever-3 saving now:** ~0.3–0.8M/ticket (scripting + routing), not the claimed halving.
The halving arrives by batch three only as a *consequence* of build quality rising — which
the ledger will show, or won't.

### Lever 4 — Template the briefs: **ENDORSE — tiny direct saving, mandatory enabler**
**Saving:** direct ~0.1M/ticket (30 briefs × 2.5K is 75K — 0.16% of the batch; the real cost
was authoring them inside a fat context, which Lever 1 kills anyway). The true value: a
headless driver *cannot* write bespoke essays — templates are a precondition for Lever 1 —
and standing rules (CRLF, `git diff --check`, ownership fences, gate lists) stop being
memory-dependent.
**Risk:** the playbook's own measured finding — the brief beats the model tier, and "the
failure mode I am most worried about" is the single highest-leverage line. Full
parameterization genericizes exactly that line.
**Guardrail:** template with two mandatory bespoke fields — failure-mode-I-fear and
what-NOT-to-touch — populated per ticket (from the class skill's `antiPatterns` and the
ledger's anti-exemplars once L1/S0 land). Lint-reject briefs where those fields match
template boilerplate.

## 2. New avenues the levers miss (ranked by expected saving)

1. **Stage-scoped context contracts** (completes Lever 1): define per-role reads — triage
   sees ticket+catalogue; fixer sees brief+spec+failing assertions (ARCHITECTURE §5's
   feedback contract already forbids feeding it more); refuter sees diff+charter;
   adjudicator sees refutation+diff-stat+exit codes; **nobody sees the batch history**. State
   files (scorecard, EVIDENCE.md, checkpoint JSON) become the *only* inter-stage channel.
   This is where the tax stays dead as the batch grows.
2. **Cheap triage/reproducibility gate before the pipeline engages:** classification
   (`wcag classify`, already the current step) plus one baseline run (~10–50K + one oracle
   run) before any discovery or cursor job. BASELINING-fails-open already routes
   non-reproducible tickets to ESCALATED for free. On a realistic backlog with 20–40%
   abstentions (MOS-1908 was one), this saves 1–2M per abstained ticket and protects the
   *average*, which is the number management sees.
3. **Structured outputs over prose reports:** cursor jobs emit typed JSON (gates run + exit
   codes, claims list, could-not-verify list, files touched) plus ≤10 lines of prose;
   refuters emit typed findings (file:line, severity, failing scenario). The "Fixed./Left
   open:" tell becomes a schema field the driver greps. Modest direct saving (~0.2–0.5M/
   ticket of report authoring+reading) but it is what makes driver-mode adjudication
   reliable.
4. **Claude-side model routing:** a routing table exists for cursor (§2) but not for the
   orchestrator's own calls. In driver mode: scripts for sequencing, Haiku for
   parsing/status, Sonnet for sweep judgment, Fable only at the three judgment seats (gap
   adjudication, refuter disagreement, authorization requests). Cheap to adopt; A/B it on the
   ladder — the playbook itself admits its routing is un-A/B'd priors (Ticket 0).
5. **Never pay a model to confirm an exit code:** generalize sweep scripting — every claim is
   either exit-code-backed (recorded in the ledger row; the acceptance harness's
   exit-0-only-on-FAIL→PASS is the exemplar) or model-reviewed, never both by default.
   Re-running stays; re-reading of what re-running proved goes.
6. **Same-component ticket clustering:** ARCHITECTURE §6 already specifies it ("one component
   fix answers N tickets") — shared discovery, shared harness boot, one refute context. **Do
   not use it during the ladder**: the ladder is deliberately sequential (lessons land
   between tickets) and full-coverage-or-abstain is per ticket. Post-graduation, this is a
   30–50% saving on clustered subsets.
7. **Evidence generation from `VerifyResult` JSON:** the QE-language bundle has a fixed
   shape; generate mechanically, model polishes. Small (~0.1M/ticket).
8. **Prompt-cache-aware layout** for whatever interactive surface remains (stable prefix:
   system+playbook+template; append-only turns). Second-order once Lever 1 lands; worth zero
   engineering before it.
9. **Warm worktrees / scoped gate lists** (playbook §5): saves cursor wall-clock dollars, not
   tokens — 7–12 min/job is mostly `pnpm install` and browsers. Real money at 30 jobs/batch.
10. **Per-ticket budget + monotonic-progress enforcement** (ARCHITECTURE §6, `.wcagbot.yml`
    budget): variance control — stops any one ticket from quietly eating 9.4M again. An
    alarm, not a mean-reducer.

## 3. False economies — do NOT cut

1. **Different-family refutation pre-merge** — 5/5 STABLE-5 builds were green-with-defects
   (2/6/4 in the parallel probe). Also a user constraint.
2. **The independent re-run sweep's *re-running*** — it caught the verifier wrong in both
   directions. Cheapen its model layer to scripts; never sample away the re-execution while
   QE rows are zero.
3. **Fail-before/pass-after on the live component, per fix** — this *is* impact criterion
   (b). Never sampled, never jsdom-substituted inside the loop without the oracle's say.
4. **Full-coverage-or-abstain decomposition** on multi-finding tickets — cutting the analysis
   converts honest abstentions into partial fixes that die at the QE gate, spending the 90%.
5. **The bespoke failure-mode line in briefs** — the measured highest-leverage line;
   templating it away re-buys defects downstream where they cost refute rounds or human
   comments.
6. **Frozen predictions, scorecards, ledger rows** — the instrument that makes "it learned" a
   measurement. Near-zero cost anyway.
7. **QE-language evidence quality** — it is what makes the human gates cost 30 seconds;
   degrading it shifts cost onto engineers, which is the one currency the mission exists to
   save.
8. **The adjudication seat on refuter disagreements** — refuters err toward strictness too
   (1917); auto-accept would un-fix correct fixes.
9. **Stop-the-line semantics in any driver** — a headless loop that logs-and-continues past a
   false pass converts the campaign's strongest safety property into a dashboard entry.

## 4. Target sanity check

- **Batch two = 2–3M/ticket: optimistic edge, not the median case.** Arithmetic: 9.4 −
  (2.7–3.0 tax) − (1.0–1.8 rounds/discovery, net of research) − (0.3–0.8 verification
  scripting) − (0.1 briefs) ≈ **3.5–5M**, reaching **2.5–3M only if** dossiers also shrink
  cursor-job internals by the optimistic 30–50%. Call batch two **3–4M expected, 2–3M
  stretch**. Publish it as a measurement target, not a promise — and note "effective tokens"
  needs a definition freeze (cache-normalized or raw) before any before/after claim.
- **Batch three–four = 1–1.5M/ticket: credible only for repeat-class mosaic tickets.** It
  requires near-zero correction rounds, dossier hits, refutes converging in one round
  *naturally*, and scripted sweeps. The ladder's own design fights a flat number: T9–T10 swap
  to apex — new discovery domain, new environment (and ARCHITECTURE's cautionary substrate
  example — image-tag-per-commit pod rollouts — *is* apex; if the profile doesn't nail a
  harness substrate, iteration cost explodes there). Expect **1–1.5M on repeat classes,
  2–4M on novel-class or new-repo tickets**; the window average depends on mix.
- **Realistic floor:** novel-class ticket ≈ **1.5–2.5M** (agent build with verifier-in-loop
  0.5–1M; one refute 0.3–0.5M; scripted verification ~0.1M; driver+adjudication 0.2–0.4M;
  evidence ~0.1M). Exact-class recurrence via the replay tier (LEARNING L2) ≈ **0.1–0.3M** —
  zero model fix calls — but replay-eligible tickets are regressions, structurally rare.
- **What the last token buys:** the adversarial look a different family takes at the diff,
  the oracle's FAIL→PASS run on the live component, the QE-language evidence, the ledger row.
  That is exactly the delta between this system and the manual loop — the manual loop
  produces a fix at near-zero cost; it does not produce *proof*. The floor is the price of
  proof, and it is the one line with no legitimate zero.

## 5. Structural verdict

**Yes — the shape change outweighs every lever, and your own documents already mandate it.**
The all-day interactive session is scaffolding that outlived its purpose: ARCHITECTURE §6
designed the orchestrator as a checkpointed state machine; CURSOR-PLAYBOOK §6 designed
adjudication as "read the refutation and the diff-stat, run the gates yourself";
TICKET-CALIBRATION §7 already lists the **comment + state watcher as a pre-T1 prerequisite**,
because the two-gate contract is decided at an asynchronous QE gate *days* after merge — an
interactive session cannot sit at that gate, so the event-driven watcher is required by the
contract, not by the budget. Headless per-ticket drivers + state files + fresh short-context
judgment calls + the watcher is therefore not a cost proposal; it is the system converging on
its own architecture. Levers 1 and 4 are that migration; lever 2 is its memory; lever 5 is
its learning loop working; and lever 3's honest form — verification cost falling because
defect injection falls, proven per class from QE-gate ledger rows, with automatic demotion —
is the only version this record supports. Sequence: telemetry + L0 ledger + dossiers + driver
skeleton before batch two; verification relaxation decisions no earlier than first QE
verdicts.
