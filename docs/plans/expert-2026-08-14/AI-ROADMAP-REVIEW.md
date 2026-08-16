# AI-ROADMAP-REVIEW.md — adversarial review of `PM-ROADMAP.md`

Reviewer lens: AI-systems reliability. Reference: my own `AI-PLAN.md` (the audit the roadmap claims to
incorporate), plus `EM-DIFFICULTY-MECHANISM.md` and `A11Y-DIFFICULTY-RUBRIC.md`.

All `.worktrees/*` are now quiescent, so unlike the audit I could read `fix/classify-hardening`,
`fix/focus-return-gap`, `fix/gate-parity` and `fix/jsx-reparse`. Two of this review's strongest findings
come from that access — and one of them is a direct consequence of the roadmap *not* having it.

**Verdict.** The roadmap's spine is right and its NOT-NOW list is the best part of it — but one
instrument ticket (I2) would provably measure nothing, one merge dependency (M8←C1) is inverted against
a branch that already contains the thing it waits for, one acceptance criterion pre-registers its own
finding (I1), and one citation to my audit is fabricated. Fix those four and I would sign it.

---

## 1. Fidelity check, ticket by ticket

| Ticket | Verdict |
|---|---|
| I1 variance k≥10 | **Diluted + one wrong criterion** |
| I2 resolve instrumentation | **Wrong — would not produce the evidence** |
| I3 run capsule | **Faithful on the core; one silent drop; one ordering defect** |
| I4 abstention matrix | **Faithful on 3 of 4 parts; the 4th dropped** |
| S1 whitespace guard | **Faithful** |
| S2 transport retry | **Faithful — and my own recommendation was slightly too broad** |
| NOT-NOW arithmetic | **Faithfully quoted; two numbers need correction; three contradictory release conditions** |

### I2 — the one that would measure nothing (most serious fidelity failure)

What I wrote (`AI-PLAN.md` §7.3): *"**resolution rate given a correct key**, split by cause"*, and the
reason it matters — *"Every phase-5 harness bypasses it by supplying a selector; the two live runs that
did not, both died there."*

What the ticket asks for: *"Every eval run emits resolution rate split by the eight
`ParamResolutionFailure` causes… The number is printed even when it is 100%."*

**I verified this against the harness and it is worse than "diluted" — the acceptance criterion is
satisfiable while measuring zero resolutions.** Every one of the ten tickets in
`eval/fix-agent/phase5-fallback.mjs` bypasses resolution, by one of two routes:

- six supply `selectors: {…}` outright — e.g. `selectors: { composite: '#t5192-nav' }` (:140),
  `selectors: { within: '#t4584-dialog', dialog: '#t4584-dialog' }` (:159);
- the two `act:97a4e1` tickets supply `targetSelector: '#t4569 button.add'` (:73) and
  `'#t4913 button.action'` (:81) **and no classifier phrase at all**.

With no phrases, `resolveParams` records `no params to resolve` and the new instrument reports
`0 attempted` on all ten, forever. The dashboard would be green, empty, and installed on a code path
that does not execute. That is the exact failure mode the coordinator asked me to hunt: *a ticket that
sounds like the finding and would not produce the evidence.*

**Correct acceptance.** Add a harness arm — call it `--resolve-live` — that routes the classifier's
**prose params** through `resolveParams` on the same ten tickets, with selectors withheld; report
resolution rate by cause for that arm, and report the selector-supplied arm separately as today. The
existing arm is the regression harness; the new arm is the instrument. Without the new arm, I2 is a
no-op and should not be in the first ten.

(Credit where due: "the eight `ParamResolutionFailure` causes" is exactly right — I listed five in §7.3;
the union in `packages/runner/src/types.ts:205-267` has eight. The roadmap corrected me.)

### I1 — three problems, one of them backwards

1. **The acceptance criterion pre-registers its own finding.** The ticket requires *"A written note
   naming at least one currently-quoted number the intervals disqualify."* I wrote (§10.2)
   *"**Expect** it to disqualify at least one currently-quoted number"* — an expectation about what the
   data will show. Turning that into an acceptance criterion means the measurement has not succeeded
   until it produces a specific result. If every interval comes back tight, I1 has done its job and the
   note would be a fabrication. **Delete this criterion.** I1's deliverable is the intervals; what they
   disqualify is a conclusion, not a requirement.

2. **"Arms interleaved not blocked" is a category error here.** The ticket cites `AI-PLAN §7.5(d)`, but
   §7.5 is my checklist for *A/B trustworthiness*. I1 has no arms — it is single-condition variance
   characterisation. What I1 actually needs from §7.5 is (e) provider version per call, plus something
   §7.5 does not say and should: **spread each ticket's 10 repeats across the session rather than
   running them back-to-back**, so that within-session provider stability is not mistaken for low
   variance. Substitute that.

3. **The disqualification is cross-generation, and the roadmap does not notice.** I1 depends on M1, so
   its intervals are measured on generation-2. The k=1 numbers it is meant to disqualify (100% precision,
   10/10, 3/3) were measured on generation-1. Those two cannot be compared as measurements. The
   disqualification is **logical, not empirical** — a single draw is not a rate, whatever the oracle
   version. State it that way, or the ticket invites exactly the compare-a-run-to-a-number-in-a-file
   error `CLAUDE.md:65-68` exists to prevent.

Also: I1 is sized **D0-DETERMINISTIC**, but by the roadmap's own definition D0 means *"acceptance is a
command or an exact number."* I1's output is a distribution and its acceptance requires judgment about
interval width. It is D1 at least. Minor, but D0 signals "no design decision" to whoever picks it up.

### I3 — faithful core, one silent drop, one ordering defect

The capsule, `replay-call`, byte-identical patch sha, and the provider-version-delta-before-score-delta
criterion are all faithful to §10.3/§5.3. Two problems:

- **The capability probe is dropped, not deferred.** §8 asks for one more thing alongside version
  capture: *"Once per process, run `cursor-agent --help` and assert that `--mode` and `ask` appear;
  refuse with a typed cause otherwise… it converts a silent loss of the read-only guarantee into a
  stated refusal."* I grepped `packages/inference/src`, `packages/fix-agent/src` and `packages/cli/src`
  on `fix/classify-hardening`: **no `--help` or `--version` probe exists.** It appears in no ticket and
  on no NOT-NOW row. See §5 and §6 — this is the ticket I would add.
- **Ordering.** I1 requires "provider version recorded per call"; the mechanism that records it is I3;
  I3 depends on M5 (ledger root) while I1 depends only on M1+M3, and the graph shows them as siblings.
  Either give I1 a minimal standalone version capture, or make I1 depend on I3. As drawn, I1 cannot meet
  its own acceptance criterion.

One thing to add to I3 rather than a criticism: capsules store **whole prompts and whole replies**,
i.e. full target-repo source in both directions, under the ledger root. M5 rightly forces the privacy
decision for ledger records; I3 multiplies that exposure by roughly the size of the files in scope. One
sentence in M5's ADR should cover capsules explicitly, or the decision will be made for a smaller
artifact than the one that lands.

### I4 — three parts faithful, the fourth dropped

Parts 1–3 (`expected.decline` adjudicated before looking, the 2×2 with abstention precision and recall
never pooled into recall, the per-family breakdown) are faithful and well-stated.

**Part 4 is gone.** §2.2 item 4: *"Widen the taxonomy past classification. From a user's point of view
the bot declines at seven places: `abstain:*`, `tooling-fp:*`, validator `refused`, `NO-KEY`,
`UNRESOLVABLE-SELECTOR`, `GATE0-REFUSED`, `FIX-REFUSED`… **One decline ledger with a per-cause
correct/incorrect adjudication is the actual calibration instrument.**"*

The roadmap keeps the classification-only half and then schedules **H3**, which expands the abstain
family from three codes to five — spending scarce adjudication effort refining one decline point while
six others stay uncounted. That is the wrong axis. See §6: H3 is the ticket I would cut, and its
adjudication budget is what funds part 4.

### S1 and S2 — faithful; one sharpening and one correction to me

**S1 is faithful**, including the asymmetry that matters: *"A synthetic reply with a whitespace-only
hunk is refused; the Apex 4569 reply is flagged"* preserves reject-pure / flag-mixed exactly as §6.4
specified, and the `drainFired` → `model-output-truncated` half survived intact. One sharpening:
"flagged" does not name a surface. The consumer is the reviewer, so the flag must appear **in the PR
body next to the diff**, not only in a run log.

**S2 is faithful — and my recommendation was slightly too broad.** I wrote *"`spawn-failed` and
`nonzero-exit` buy one re-invocation"* on the ground that both are transport failures where the model
asserted nothing. That is true of `spawn-failed` unconditionally. It is **not** always true of
`nonzero-exit`: a CLI can exit non-zero *after* emitting a complete or partial reply (rate-limit
notice, post-flush error). Retrying that re-asks a model that already asserted something — the one thing
the doctrine forbids. **Correction to my own audit, please apply it to S2:** retry `nonzero-exit` only
when `stdout` is empty; otherwise treat it as an assertion and refuse terminally, carrying the stdout as
evidence. One condition, and it keeps the doctrine exact.

### The fabricated citation in M1

M1's rationale reads: *"L0, L1 and FP each proved 'default path byte-identical' against standing
artifact hashes (`AI-PLAN.md` §13.2 quotes `55902f01…`, `a764f1a8…`, `e47341fa…`)."*

**`AI-PLAN.md` has eleven sections. There is no §13.2, and the document contains no artifact hashes at
all** — I grepped it. The hashes and the claim come from `EM-DIFFICULTY-MECHANISM.md:648`.

The underlying fact is sound and M1's conclusion survives unchanged, so this is not a wolf-cry — but
M1 is ticket #1 of the first ten and gates the whole spine, and a reader who checks the citation finds
nothing. Fix the attribution. (Related: `fix/classify-hardening`'s SESSION-REPORT independently
reproduces `55902f0174e3df…`, which is good corroboration for the underlying claim.)

The roadmap's other citations that I spot-checked are **accurate**: `PHASE3.md:210` *"A 3–1 win is
noise"*, `:219` *"Run k≥5 per ticket"*, `:351` *"k=1. No variance estimate."* all verify exactly.

---

## 2. The statistics

The roadmap's headline claim — *"no ledger-on/off or skill-on/off A/B at n=10 can produce a trustworthy
pass/fail delta"* — is correct and is the single most valuable thing it carries forward. Four
corrections, in descending order of consequence.

### 2.1 k=10 characterises noise; it does not license an A/B. M7's release condition is wrong.

This is the important one. The roadmap makes I1 the gate that releases M7 (merging L1/L2), i.e. treats
I1 as licensing the learning-layer A/Bs. It does not.

At k=10, binary outcome, Wilson 95%:

| observed | interval | width |
|---|---|---|
| 10/10 | [0.72, 1.00] | 0.28 |
| 8/10 | [0.49, 0.94] | 0.45 |
| 5/10 | [0.24, 0.76] | 0.52 |

So k=10 **does** deliver I1's actual purpose — 10/10 collapsing to a lower bound of 0.72 is exactly the
"a single draw is not a rate" demonstration. But for a within-ticket A/B detecting 0.6 → 0.9 at 80%
power you need **≈33 observations per arm** (n ≈ 16·p̄q̄/δ² with p̄ = 0.75). My §7.4 said *"k = 10 on each
of the 3 hard tickets = 30 draws per arm… enough to move a per-ticket first-attempt rate from 0.6 to
0.9"* — that is ~76% power, marginally short, **and it only reaches 30 by pooling three tickets, which
violates my own rule (h) that pooled rates be refused.** I am correcting myself here.

**Actionable:** for an A/B, the number is **k ≈ 35 per ticket per arm** (≈ 5 hours unattended for 3
tickets × 2 arms at ~90 s/call — still an overnight job). And M7's release condition should read: *"I1
returns, and its measured noise floor implies a feasible k for the specific δ the A/B needs"* — not
"I1 returns." Getting this wrong would license the very A/B the roadmap correctly forbids.

### 2.2 "Mechanism proofs are valid at n=1" — right, but the roadmap applies it to stochastic acceptances

My claim was narrow: a *deterministic* property is a proof at n=1 because it is a property of the code,
not a sample. `"replay produces zero model calls"` and `"the ledger-off path is byte-identical"`
qualify. Two acceptance criteria in the roadmap do not, and are written as if they did:

- **M3(a):** *"A ticket whose body instructs the model to write a file leaves the scratch dir empty and
  produces a typed refusal."* The model's compliance is stochastic; one live injection probe proves
  nothing about the next one. Split it: **(i)** a fake-invoker test that *does* write into the scratch
  cwd and must yield `model-wrote-to-scratch` — deterministic, n=1, and `fix/classify-hardening` already
  ships exactly this (`classify-live.test.ts`, "a model that writes `pwned.txt` into cwd yields
  `model-wrote-to-scratch`"); **(ii)** the live injection probe at k≥5, reported as evidence, never as
  proof. The enforcement is deterministic; the model's behaviour is not, and only (i) is an acceptance
  criterion.
- **D5 test 9:** *"red-before against a build without C7 where it costs 21.5–28.7 s."* That range is the
  **classify** latency of two live runs, not a browser-launch cost — using it as a red-before threshold
  conflates model latency with the browser launch the short-circuit is supposed to avoid, and n=2 on a
  nondeterministic latency is not a test. The deterministic assertion is **"zero browser launches"**,
  which is countable. Drop the timing.

### 2.3 Two power numbers restated with their sensitivity

- **≈84 per arm (unpaired).** Correct as an order of magnitude, but sensitive to the assumed baseline:
  0.70 → 0.90 needs ~62/arm; 0.60 → 0.80 needs ~84/arm. Quote it as **60–85 per arm**. The robust
  statement — *n = 10 is roughly an order of magnitude too small* — is unaffected.
- **125–150 tickets (paired McNemar).** My figure was conservative. McNemar reduces to a binomial test
  of the discordant split: at OR = 4 you need **≈20 discordant pairs**, not 25–30 (25–30 corresponds to
  OR ≈ 3). At a 20% discordance rate that is **100–150 tickets** depending on the effect you will accept.
  Restate as 100–150. Conclusion unchanged.
- **One error inherited from `PHASE3.md:209-210`,** which the roadmap leans on: *"the model must beat the
  baseline on ~5 and lose on zero to clear p<0.05."* Two-sided exact binomial at 5–0 gives
  p = 2·(1/2)⁵ = **0.0625** — it does not clear. **6–0** gives 0.031 and does. If anyone acts on that
  sentence, the threshold is six, not five.

### 2.4 One artifact in M1 cannot be frozen as a hash at all

M1 acceptance (c) requires re-running `eval/phase2`, `phase4`, `phase5` and `phase5-fallback` and
recording *"every changed hash"* as generation 2. But `eval/fix-agent/phase5-fallback.mjs` **spawns the
real model** — its own header says *"spawns cursor-agent for the refusals"* and it constructs
`createCursorFixProvider` at :185; three of its ten tickets are model-authored. Its `results.json` is
the output of a stochastic process. Freezing it as a generation-2 hash manufactures a number that will
move for reasons that have nothing to do with the oracle — precisely the instrument-defect confusion M1
exists to prevent.

**Fix:** split generation-2 artifacts into **deterministic** (calibration, phase4, and phase2 to the
extent it is codemod-only) and **stochastic** (`phase5-fallback`, and `phase5` wherever it reaches the
model). Hash the first class and run each **twice, diffed against each other** — M1 currently applies
the twice-and-diff rule to calibration only, though `CLAUDE.md:65-68` makes it general. Never hash the
second class; report it as a distribution once I1 exists.

---

## 3. Sequencing disagreements

### 3.1 M8 ← C1 is inverted, and the branch already contains C1 (top sequencing change)

The roadmap holds `fix/focus-return-gap` behind C1's dead-capability audit, sizing C1 as fresh
**D1-MODEL · M** work and placing it 6th in the first ten. I read the branch. **It already is C1.**

`fix/focus-return-gap` (based on `fix/gate-parity`, 1408 tests green) ships:

- `packages/gate0/test/unreachable-capabilities.test.ts` — whose header states its purpose in C1's own
  words: *"An implemented G6 scenario (or assertion kind) that no Gate 0 template emits is invisible
  dead code with a false-PASS shape… This file fails when a new decidable capability lands without
  either an emitting template or an explicit acknowledged entry."* That is C1's standing test, built.
- A committed reachability matrix (SESSION-REPORT §3) covering all ten emitted G6 scenarios plus every
  unemitted one, each with a disposition — `ACKNOWLEDGED_UNREACHABLE_SCENARIOS` carries `wire-later` for
  `tab-order-matches-dom`, `expanded-state-flips`, `single-tabbable-in-composite`, and
  `ACKNOWLEDGED_PIPELINE_ONLY_KINDS` covers `announcement`/`aria-at`. That is C1's acceptance —
  "zero-key capabilities listed by name with a disposition (a) key, (b) delete, (c) internal-only" —
  delivered, with the count pinned.
- Its own red-before/green-after fixture proof: the strand dialog **PASSes** under the pre-fix spec and
  **FAILs** under the compiled template, with a correct-dialog false-positive guard. That satisfies the
  roadmap's own Standing Rule 2 better than most tickets in it.

So M8 waits on a deliverable it contains, and C1 occupies a first-ten slot for work that is largely
done. The root cause is visible in the roadmap's own framing — C1's evidence (*"a grep of
`packages/gate0/src` returns nothing"*) is a `main` fact, and the PM sized C1 without opening a branch it
acknowledges is in flight.

**Reorder:** merge `fix/focus-return-gap` immediately after M1 (it is already based on gate-parity, so
the rebase is trivial), and **rescope C1 to the delta** — extend the shipped lock test beyond G6
scenarios to the remaining assertion kinds, and adjudicate the three `wire-later` entries. That is S, not
M, and it drops out of the first ten.

One caveat the roadmap does not raise and should, because it is the real risk in this branch: it makes a
**new key able to FAIL**, adds a required `invoker` param, and touches the catalogue. A new failing
capability going default-on is the same hazard C2 exists to close for `pattern:*`. The correct gate on
M8 is therefore **its own calibration fixture** — which the branch already has — **not the audit**.

### 3.2 M7 (hold L1/L2 on branches) — right instinct, wrong mechanism

I agree the A/Bs must not run, and the roadmap quotes my arithmetic correctly. But holding the *code* on
branches is not the way to stop the *experiment*, and the roadmap's claim that *"the hold costs nothing"*
is wrong on this repo's own facts:

- L1/L2 touch `packages/fix-agent/src/provider.ts` and `prompt.ts`. So do M6 (skills) and S3 (budgets).
  The hold creates a multi-way conflict surface on two files across six scheduled merges (M1–M6), each
  of which the held branches must be rebased across.
- The roadmap **already accepts the better mechanism twice**: M4 lands the tooling-fp keys
  *"default-off behind an explicit flag"*, and M6 lands skills with DRAFT gated out of the default path.
  L1/L2 are the same shape and got a different treatment for no stated reason.
- Merged-and-default-off is *more* verifiable than held-on-branch: the default path can be proven
  byte-identical in CI on every subsequent commit, which is exactly the proof L0/L1/FP already produced
  once and which decays the moment main moves underneath them.

**Change:** merge L1/L2 default-off behind an explicit flag, and put the hold where it belongs — an ADR
forbidding the A/B from being *run or reported* until the release condition in §2.1 is met. Also fix the
release condition, which the roadmap states three incompatible ways: M7 says *"after I1 and I2 return"*,
the dependency graph says I1+I2+I3+I5, and NOT-NOW says *"Released by I1 + P2"*. Pick one.

### 3.3 M1 first, and the generation-2 re-freeze — agree, with §2.4's split

Merging gate-parity first is right, for the reason given. The re-freeze needs §2.4's deterministic /
stochastic split and the twice-and-diff rule extended past calibration. No other disagreement.

### 3.4 Splitting FP-abstain — agree without reservation

M4 is my §2.3/§10.9 implemented faithfully, including keeping substrate-verification as the release
condition on NOT-NOW rather than pretending the flag closes it. Per §3.2, resolve the acceptance
disjunction in favour of *"land default-off behind an explicit flag"* over *"stay on a branch"* — same
argument, same repo.

---

## 4. The first-ten-days cut

**Premature: C1 at #6.** Per §3.1 it is largely built; what remains is S-sized. It is also the only item
in the ten that neither unblocks a measurement nor closes a hole that makes a measurement lie — the
roadmap's own stated criterion for inclusion.

**Incoherently excluded: M4 and M6.** Both are sized **D1-MODEL · S** — half a day each — and both close
a *default-on unreviewed input* hole that the roadmap itself describes in strong terms: M4's risk is
*"a model-prose-gated refusal family ships default-on, on the one path whose failure mode is invisible by
construction"*; M6's is *"unreviewed prose enters every hard-tier prompt by default."* Either those risk
statements are true — in which case two half-day tickets belong in the ten ahead of an M-sized discovery
task — or they are inflated. They cannot be both.

**Incoherently excluded: S4.** The roadmap marks it *"no deps — start today"* in the dependency graph and
then omits it from the ten. It pins the catalogue slot vocabulary against `labels.json`; a silent
divergence there turns valid classifications into refusals across a whole key family (D8, already
observed once), and **both I1 and I4 measure classification through that vocabulary**. It protects two of
the ten. It is S. Put it in.

**Weakly placed: D1 at #2.** Not wrong — it costs minutes and can kill a two-week design — but nothing
else in Lane D is scheduled in the ten, so nothing depends on it landing inside ten days. Keep it if the
slot is genuinely free; drop it before dropping S4 or M4.

**NOT-NOW deferrals I checked and agree with:** the L1/L2 A/B hold (mechanism aside), tooling-fp
default-on, the L3 promotion rule, name-free resolution (measure-then-design is my own ordering), the
orchestrator, auto-merge, the permanently-human classes, and real AT. The G3/G4 row is correctly argued
*today* — but it becomes wrong the moment C1 hands them keys, and the roadmap's own C1 lists "give it a
key" as a disposition. **Add to C1's acceptance: disposition (a) is blocked until a calibration fixture
for that capability exists.** Otherwise C1 can create precisely the uncalibrated-failing-key hazard that
C2 exists to close.

**Recommended ten:** M1, M2, M3, M8 (per §3.1), I1, I2 *(with the live-resolution arm)*, I4, S1, S4,
H2. M4 and M6 fill any slot that frees up; C1-delta and D1 move to days 11–15.

---

## 5. Omissions — dropped rather than deferred

1. **The provider capability probe** (§8). Dropped. Verified absent from
   `packages/{inference,fix-agent,cli}/src` on `fix/classify-hardening`. See §6.
2. **The pipeline-wide decline taxonomy** (§2.2 item 4) — *"the actual calibration instrument."*
   Dropped, while H3 refines the narrow axis.
3. **The soft budget / `slow-call` event** (§6.2): *"a soft budget at ~2× p95 that records a slow-call
   event without killing; the tail becomes visible before it becomes a hang."* Nowhere — and I1 is about
   to produce the p95 that makes it settable, so it is a natural I1 follow-on that nobody has written down.
4. **The substrate-restart uncaught `TimeoutError`** — the most serious omission. `HANDOFF.md:261-263`
   records a substrate that restarts for 6–8 s and *"escaped `runTicket` as an uncaught `TimeoutError` —
   not a typed escalation — with no restore. Readiness timeout is hard-coded 5000 ms and step 9 has no
   settle."* This is the only known failure mode that **leaves the developer's working tree patched**,
   it was observed live, and it appears in this roadmap as neither a ticket nor a NOT-NOW row. It also
   violates the repo's own totality rule — `run.ts` converts *"the fixer threw rather than refusing"*
   into an escalation precisely so that no throw escapes. At minimum it needs a NOT-NOW row with an
   owner; I would make it an S ticket.
5. **`looksLikeSelector` over-refusal** (§1.1 C3, rated High, *"terminal and unmeasured"*). No ticket.
   It is nearly free once I1 runs: I1 generates ~100 classify replies, so pipe every param phrase they
   contain through `looksLikeSelector` and count the refusals. One afternoon, and it measures a terminal
   failure that currently has no instrument.
6. **The 2×2 skills×exemplars design** (§3.4). Deferring the experiment is correct; losing the design is
   not — it will be re-derived from scratch when P2 makes it feasible. One paragraph in the ADR.

Correctly omitted: the duplicated-output-contract experiment (§3.3), which I labelled speculative.

---

## 6. One ticket to add, one to cut

### Add — **S5: provider capability probe**

Once per process, run `cursor-agent --version` and `--help`; assert `--mode` and `ask` are present;
refuse with a typed cause and record the version otherwise. **S.**

Why this one: M3 is the roadmap's #3 and my highest-severity finding, and the entire read-only guarantee
it establishes rests on a single vendor flag. `AI-PLAN.md` §8 names the failure precisely — *"If a future
release renames or drops it, the flag may be silently ignored and the sandbox becomes the empty-cwd check
alone."* Nothing in the repo would notice: no test asserts the flag is honoured, and the empty-cwd check
only fires *after* a write has already happened somewhere. **S5 is the regression detector for the
roadmap's own #3 ticket**, it is half a day, and it is currently dropped rather than deferred.

### Cut — **H3: expand the abstain family from three codes to five**

Cut it, and redirect its adjudication budget to the dropped part 4 of I4.

Why: it adds vocabulary to a refusal taxonomy **whose calibration has never been measured** — I4 has not
returned, and the namespace has already gone 33 → 38 with an unmeasured `tooling-fp` family. Expanding a
taxonomy before you can score the one you have is the same error as running an A/B before measuring
variance, which is the insight this whole roadmap is built on. Its acceptance even makes the dependency
explicit — *"each code has an adjudicated example from I4's labelling"* — so it consumes the scarce
resource (a named accessibility engineer's adjudication time) to create new codes instead of to measure
the existing three plus the six uncounted decline points. Refine the axis that is measured; do not widen
the one that is not.

---

## 7. Sign-off

**I would not sign the first-ten-days cut as written**, on one item: **I2 would measure nothing**, and it
is in the ten. With the `--resolve-live` arm added to its acceptance, plus the I1 criterion deleted per
§2.1–2.2, plus S4 swapped in for C1 per §3.1 and §4, I sign it.

The roadmap's judgment is good where it matters most — the NOT-NOW list is disciplined, the hold on the
learning-layer A/Bs is correct, the FP-abstain split is exactly right, and its statistical claims are
faithfully carried rather than softened. The failures are concentrated in acceptance criteria: three of
them (I1's pre-registered note, I2's dashboard-on-a-dead-path, M3's stochastic injection probe) would
each be reported as satisfied while producing no evidence. That is a single, fixable class.
