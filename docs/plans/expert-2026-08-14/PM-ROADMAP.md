# WCAG Fix Bot — Ticket Roadmap

> **History (marked 2026-08-16).** This is the 2026-08-14 expert roadmap, kept as analysis. The single
> live queue is [docs/roadmap.md](../../roadmap.md); where the two disagree, that one governs. Parts of
> this document were executed (I1 landed; D1 falsified `EM-DIFFICULTY-MECHANISM.md`) — see
> [README.md](./README.md) here for per-document verification status.

Companion to `PM-PLAN.md` (product context, not repeated here). Built on:
- `AI-PLAN.md` — AI-systems reliability audit of the model layer.
- `EM-DIFFICULTY-MECHANISM.md` — the difficulty/risk estimator design spec.
- `A11Y-DIFFICULTY-RUBRIC.md` — the domain difficulty rubric and the decidability gap Δ.

Ground truth: `main` @ `b1c6f0c`; eight branches green-but-unmerged; `fix/classify-hardening` and
`fix/focus-return-gap` in flight. No remote. Read-only research; `.worktrees/classify-hardening` was
not entered.

---

## 0. The one-sentence spine

**Re-baseline the oracle, then build the instruments that can price capability, then buy capability —
in that order, because every instrument this project owns is currently measuring an oracle that is
about to change and a model that has never been resampled.**

---

## 1. Sizing convention — how these tickets are sized

Two axes per ticket, plus Δ where capability is touched.

**Difficulty**, using `EM-DIFFICULTY-MECHANISM.md` §2's levels transposed to engineering work. The
defining question transposes exactly: *what evidence settles that this is done?*

| Level | For a work item | Note |
|---|---|---|
| **D0-DETERMINISTIC** | Acceptance is a command or an exact number. No design decision, no judgment. | The EM spec's own D0/D1 boundary is *"a definition, not a forecast"* (§13.1) — same here. |
| **D1-MODEL** | Design required, but a wrong answer **fails a test**. | EM §2: *"a wrong patch fails a gate."* |
| **D2-HARD** | Existing logic must be **repaired**, not extended. | The rubric's `+R` modifier and its Law 2: *"Absence is additive; wrongness is not."* |
| **D3-HUMAN** | The answer rests on ground truth this repo does not hold. A named human must adjudicate. | EM §2: *"the oracle is not a brake here."* |
| **UNDECIDABLE** | Cannot be started until a capability or measurement exists. Carries a **blocker**. | Not "hard" — unrunnable. EM §2.1. |
| **UNKNOWN** | Sized only after a cheaper ticket returns a number. | A data-collection state, not an estimate. |

**Effort band:** `S` ≤ 0.5 day · `M` 0.5–2 days · `L` 3–5 days · `XL` > 1 week.

**Δ (decidability gap)** — `A11Y-DIFFICULTY-RUBRIC.md` §A2: the distance between the evidence class the
oracle reaches and the evidence class the criterion requires. Quoted on any ticket that changes what the
bot can decide, because *"Δ predicts wrongness where A1 predicts effort"* — and *"every green-but-wrong
outcome in the repo's history was Δ>0 routed as Δ=0."*

Two experts converged here independently: the rubric's Δ>0 and the EM spec's `UNDECIDABLE` are the same
diagnosis — required evidence exceeds available evidence — reached from domain and mechanism sides
respectively. **Where a ticket touches capability, size it by Δ, not by effort.**

---

## 2. Lane 0 — Merge sequencing for the eight existing branches

This is the first section because it gates every measurement below. The governing fact:
**`fix/gate-parity` changes the oracle** (gate composition becomes an oracle property; `VERIFIER_VERSION`
is now derived). By `ARCHITECTURE.md` §8's own rule — *"`eval_result` keyed on `verifier_version` is how
you detect the worst possible bug: an oracle regression"* — every artifact hash measured before it is
incomparable after it.

Meanwhile L0, L1 and FP each proved "default path byte-identical" against standing artifact hashes
(`AI-PLAN.md` §13.2 quotes `55902f01…`, `a764f1a8…`, `e47341fa…`). **Those proofs are denominated in the
old oracle.** Merge any of them first and you cannot tell which merge moved a number — the exact
failure `CALIBRATION.md` §Run 12 spent eleven rounds recovering from.

### M1 — Merge `fix/gate-parity` alone, then re-freeze every standing artifact as generation 2
**Why now.** It is the only branch that changes the oracle. `EM-DIFFICULTY-MECHANISM.md` §11.6 depends
on it (*"a gate-set identity … expose a named, versioned set with per-gate `appliesTo` kinds"*), and the
mislabelled `BASELINE-DID-NOT-REPRODUCE` it replaces is what made the Rung-B result uninterpretable
(`HANDOFF.md` §5).
**Acceptance.** (a) `fix/gate-parity` is the only thing merged in the commit range. (b) `calibrate-full.mjs`
run **twice**, reports byte-identical, false-PASS still `0/106`. (c) `eval/phase2`, `phase4`, `phase5`,
`phase5-fallback` re-run; every changed hash recorded in a `GENERATIONS.md` entry naming
`VERIFIER_VERSION` before and after and the reason. (d) A test asserts that with a gate set lacking G1,
exactly **13** `engineRule`-derived keys flip to `UNDECIDABLE/no-gate-for-kind`, and leave when G1
returns (EM §15 test 4 — *"the test that would have caught round 16"*).
**Size.** D0-DETERMINISTIC · M.
**Depends on.** Nothing.
**Risk if skipped.** Every downstream number is denominated in an oracle nobody is running.

### M2 — Merge `fix/jsx-reparse` second; re-run phase 4 and phase 5 only
**Why now.** It changes `buildPatch`, so it can change transform *output*. The rubric records the exact
defect class it closes: a tag scanner truncating at the `>` inside `onClick={() => go()}` turned
attribute insertion into a syntax error in every `.tsx` file, and the docstring's safety argument *"is
true of removals only"* (`A11Y-DIFFICULTY-RUBRIC.md` §D0). Sequencing it second isolates any artifact
move to transform output rather than to the oracle.
**Acceptance.** `eval/phase4/verify-transforms.mjs` still 38/38; `phase5-fallback` still 10/10;
calibration unchanged from M1's generation-2 hash; the post-transform re-parse guard is red on the
pre-fix build.
**Size.** D0-DETERMINISTIC · S.
**Depends on.** M1.
**Risk if skipped.** A parser defect that silently corrupts real React source stays live.

### M3 — Merge `fix/classify-hardening` third, and delete the shell pipeline from every doc
**Why now.** `AI-PLAN.md` §1.1 C1 rates this **Critical**: `eval/demo/full-loop.mjs:338` spawns
`cursor-agent -p` with no `--trust`, no `--mode ask`, **no `cwd`** (inherits the bot repo), and
`cursor.ts:86-87`'s own doc comment records that `-p` without `--mode ask` *"has access to all tools,
including write and shell."* Untrusted ticket prose is in that prompt. `ROADMAP.md:303-304` and
`HANDOFF.md:53` document this shell pipeline as **the unattended path**.
**Acceptance.** (a) A ticket whose body instructs the model to write a file leaves the scratch dir empty
and produces a typed refusal (AI-PLAN §10.1's own measure). (b) A stalled classify is killed at 60 s with
a typed cause. (c) `rg 'cursor-agent -p'` over `*.md` and `eval/` returns only the hardened invocation.
(d) `MAX_ATTEMPTS` is real headless: a second refused answer for the same ticket key is rejected without
re-asking (closes C4's fresh-store-per-process bypass).
**Size.** D1-MODEL · M.
**Depends on.** M1 (rebase only).
**Risk if skipped.** The documented unattended path is a remote-code-execution surface driven by ticket text.

### M4 — Split `learn/FP-abstain` into an oracle half and an authoring half; merge only the oracle half
**Why now.** The branch bundles two different kinds of change. The `page.mouse.move(0, 0)` pointer reset
in `scanWithAxe` is an **oracle fix** (and `AI-PLAN.md` §10.9 notes it *"largely retires
`hover-contaminated-scan` already"*). The five `tooling-fp:*` keys are an **authoring** change whose
evidence gate *"checks the model's own prose, not the page"* (§2.3) — and this is the one refusal family
that *"invites a triager to **close** rather than fix"*, where *"a real defect dismissed as scanner noise
produces no artefact anyone re-examines."*
**Acceptance.** Pointer reset lands with calibration byte-identical (already demonstrated on the branch,
re-proved against generation 2). The five keys stay on a branch, or land **default-off behind an explicit
flag** with `wcag keys` reporting the namespace as 33 by default.
**Size.** D1-MODEL · S.
**Depends on.** M1.
**Risk if skipped.** A model-prose-gated refusal family ships default-on, on the one path whose failure
mode is invisible by construction.

### M5 — Merge `learn/L0-ledger` (writer only, off by default) and answer the privacy question in the same PR
**Why now.** L0 changes nothing when off, which is the correct posture, and the ledger is a prerequisite
for EM §6's C11/C12 and for AI-PLAN §10.3's run capsule. But `LEARNING.md` §2 states plainly that records
*"embed fragments of the target repo's source. For Apex that is company code in a bot repo — fine
locally, a real question the moment a remote exists"*, and §8 decision 1 is still open.
**Acceptance.** Default path byte-identical against generation 2; run output says `ledger: off` when
absent; **and** `LEARNING.md` §8 decision 1 is written down as decided (git-tracked vs local state dir),
with `.gitignore` matching the decision.
**Size.** D0-DETERMINISTIC · S (the code) + D3-HUMAN · S (the decision).
**Depends on.** M1.
**Risk if skipped.** The privacy decision gets made by default at the moment someone adds a remote —
which `COMPLETENESS.md` §"Eval set" names as the exact thing not to let happen.

### M6 — Merge `learn/S0-skills` + `learn/S1-skills` with DRAFT gated out of the default path
**Why now.** All four skills are `reviewStatus: DRAFT` and the product default is on (`AI-PLAN.md`
§10.8). `LEARNING.md` §8 decision 4 sets the bar itself — *"a skill is trusted prose entering every
hard-tier prompt — review it like code, not like docs"* — and default-on DRAFT inverts it. S1 also has an
open `pattern:composite-arrow-*` ownership question that would put **11,611 bytes of guidance against a
5,163-byte base** on ticket 5192.
**Acceptance.** With no `REVIEWED` skill present, prompts are byte-identical to the skills-off path
(AI-PLAN §10.8's measure). DRAFT injection requires an explicit flag and is named in the run output. The
composite-arrow ownership conflict is resolved in the merge, not deferred.
**Size.** D1-MODEL · S.
**Depends on.** M1, M3.
**Risk if skipped.** Unreviewed prose enters every hard-tier prompt by default, and the one class where
the model is already load-bearing gets its prompt doubled by an unowned skill.

### M7 — Hold `learn/L1-recall` and `learn/L2-replay`; merge only after I1 and I2 return numbers
**Why now.** This is the hard call and it should be made explicitly. Both are green. Both add
nondeterministic inputs. `AI-PLAN.md` §0: *"Adding it now is adding four new nondeterministic inputs to a
system whose existing nondeterministic input has never been resampled"*, and §7.4 gives the arithmetic —
an unpaired binary A/B at p≈0.7, δ=20pp needs **≈84 per arm**; paired McNemar needs **125–150 tickets**.
*"No ledger-on/off or skill-on/off A/B at n=10 can produce a trustworthy pass/fail delta. Do not run one
and report it as evidence."* Every one of the four learning worktrees lists its live delta as **pending**.
**Acceptance.** A written decision record (an ADR, in the repo's `decisions/` idiom) stating the hold, the
two numbers that release it (I1's variance intervals and I2's resolve-rate baseline), and the reversal
condition. Branches rebased onto generation 2 and kept green in CI-equivalent form so the hold costs
nothing.
**Size.** D3-HUMAN · S.
**Depends on.** M1.
**Risk if skipped.** The learning layer merges, four new sources of variance pool with one unmeasured
source, and no later A/B can separate them. This is irreversible in practice — you cannot un-pool it
without re-running everything.

### M8 — Land `fix/focus-return-gap` behind the audit, not ahead of it
**Why now.** The fix closes one instance. `A11Y-DIFFICULTY-RUBRIC.md` §5.3 gives the general shape:
`focus-returns-to-invoker` is implemented at `behavior.ts:276` and **no gate0 template emits it**, so the
capability is unreachable; combined with a vacuity guard that only ever visits the dialog's *open* state,
*"a modal fix whose close path strands focus … passes every gate green."* That is the project's founding
defect class. Merging the instance fix without C1's audit fixes the one case someone happened to notice.
**Acceptance.** The branch merges **with** C1's audit output attached, so the reviewer sees whether the
class has other members.
**Size.** D1-MODEL · S (sequencing only).
**Depends on.** M1, C1.
**Risk if skipped.** The class stays open and the next member is found the same way — by accident.

### Merge order, stated once
```
M1 gate-parity ──▶ M2 jsx-reparse ──▶ M3 classify-hardening
        │                                      │
        ├──▶ M4 FP-abstain (oracle half only)   │
        ├──▶ M5 L0-ledger (off) + privacy ADR   │
        │                                      ▼
        │                          M6 S0+S1 (DRAFT gated off)
        │
        ├──▶ M7 HOLD L1-recall, L2-replay  (released by I1 + I2)
        └──▶ M8 focus-return-gap  (released by C1)
```

---

## 3. Lane I — Instruments (must precede capability work)

### I1 — Measure model variance: k ≥ 10 repeats, everything else fixed
**Why now.** `AI-PLAN.md` §10.2, rated *highest information*: **every model number in the repo is a
single draw** — 100% classification precision, 10/10 PR-READY, 3/3 live Apex. `PHASE3.md:210` already
says *"a 3–1 win is noise"*, §219 prescribes k≥5, and line 351 admits *"k=1. No variance estimate."* Two
live runs of one ticket already produced different param phrasings (`DEMO.md:125-134`).
**Acceptance.** 10 classify tickets ×10 and 3 model-fix tickets ×10, provider version recorded per call,
**arms interleaved not blocked** (AI-PLAN §7.5(d)). Deliverable is per-ticket outcome distributions with
Wilson intervals; **the width of the intervals is the deliverable**. A written note naming at least one
currently-quoted number the intervals disqualify.
**Size.** D0-DETERMINISTIC · M (mostly unattended wall-clock).
**Depends on.** M1, M3 (so the hardened classify path is what gets sampled).
**Risk if skipped.** Every A/B in `LEARNING.md` §6, S0, S1, L1 and L2 is unreadable, and the roadmap
buys learning features it cannot price.

### I2 — Instrument the resolve stage: resolution rate given a correct key, split by cause
**Why now.** `AI-PLAN.md` §7.3 marks this the **highest-value addition** and states the gap: resolve is
*"measured nowhere — and this is where the live path dies."* Every phase-5 harness bypasses it by
supplying a selector; the two live runs that did not, both died there (`HANDOFF.md` §4).
**Acceptance.** Every eval run emits resolution rate split by the eight `ParamResolutionFailure` causes
(`no-match` / `ambiguous` / `no-role-in-phrase` / `unstable-selector` / `empty-count` / …). The number is
printed even when it is 100%.
**Size.** D0-DETERMINISTIC · M.
**Depends on.** M1.
**Risk if skipped.** The stage that kills the live composition remains the only stage with no metric.

### I3 — Run capsule for every model call + provider version capture + `wcag replay-call`
**Why now.** `AI-PLAN.md` §10.3: successful runs discard the reply (`provider.ts:369` keeps only its
length), so *"a defect found in review is unreproducible, and a silent provider-side model swap is
indistinguishable from a regression here"* — against a codebase whose first rule is that a moved number is
an instrument defect.
**Acceptance.** Replaying a stored capsule reproduces the patch sha byte-for-byte. Every ledger record
names a provider version. A deliberately downgraded binary shows as a version delta **before** a score delta.
**Size.** D1-MODEL · M.
**Depends on.** M5 (ledger root to write under).
**Risk if skipped.** Provider drift is permanently confounded with code regression — and §5.2 shows the
system currently cannot detect the former at all.

### I4 — Abstention ground truth and a decline confusion matrix
**Why now.** `AI-PLAN.md` §10.4 / §2.1: the abstention **rate** is measured; abstention **calibration**
is not. `PHASE3.md:344-345` — *"Two of the three abstentions are arguably more correct than the ground
truth"* — means the current metric is measuring label quality. And `abstain:*` and `tooling-fp:*` both set
`abstained: true`, so the new family's calibration is **invisible in the only scorer**.
**Acceptance.** `expected.decline` + code per ticket in the frozen `labels.json`, adjudicated **before**
looking at any arm's output; 4584 and 4913 re-adjudicated; a 2×2 in `score.mjs` reporting **abstention
precision and abstention recall separately, never pooled into recall**; the decline column broken down by
family.
**Size.** D3-HUMAN · M (adjudication) + D0-DETERMINISTIC · S (~50 lines).
**Depends on.** None. Runs in parallel with everything.
**Risk if skipped.** "Refusal is the product" rests on 3 data points, 2 of them contested — and the
newest refusal family cannot be seen at all.

### I5 — Relabel the existing eval sets as regression baselines, in the repo's own words
**Why now.** `AI-PLAN.md` §7.1 lists four stacked contamination classes: the schema was derived from the
10 tickets it is scored on; the transforms are **named after** the tickets; 9 of 10 tickets name the key
in their own text; there is no held-out set. Its recommendation: *"Stop quoting '100% precision' and
'10/10 PR-READY' as capability claims; quote them as regression baselines."*
**Acceptance.** `ROADMAP.md` §1, `HANDOFF.md` §3 and `DEMO.md` §3 each carry the relabelling sentence
inline next to the number. `PHASE3.md`'s already-disowned 100% is removed from every other file that
still quotes it as a rate.
**Size.** D0-DETERMINISTIC · S.
**Depends on.** M1 (numbers change).
**Risk if skipped.** The founder pitches a training-set number as a capability number to the first
design partner, and loses the credibility the calibration discipline earned.

### I6 — Publish the difficulty/rubric disagreement table (EM M4)
**Why now.** `EM-DIFFICULTY-MECHANISM.md` §13.3 M4 calls this *"the first genuinely informative
measurement"*: score the same ~15 tickets under the mechanism and under the domain rubric and publish the
**disagreement cells, not an agreement rate** — *"at n=15 a percentage is meaningless, while a table of
specific divergences is a real finding"*, and because each level comes from exactly one named rule, every
divergence localises to a rule id.
**Acceptance.** A table with one row per divergence, naming the rule id and the rubric axis. Explicitly
flags the two predicted shapes: rubric-hard/probe-fixes-in-1s, and rubric-easy/`UNDECIDABLE`.
**Size.** D3-HUMAN · M.
**Depends on.** D3, D4 (a cascade to disagree with).
**Risk if skipped.** Two expert models of difficulty exist and never meet, so neither gets corrected.

---

## 4. Lane C — Coverage and dead-capability audits (the false-PASS class)

This lane exists because of one generalisation the coordinator drew and the rubric supports:
**a gate capability that no template reaches is invisible dead code with a false-PASS shape.** Δ is the
sizing concept throughout — each ticket here shrinks Δ or makes Δ>0 visible.

### C1 — Audit every gate capability with no compile key; publish the reachability matrix
**Why now.** The verified instance: `behavior.ts:276` implements `focus-returns-to-invoker` and a grep of
`packages/gate0/src` returns nothing. `A11Y-DIFFICULTY-RUBRIC.md` §5.3 shows the consequence — a dialog
spec never visits the post-close state, so *"inert-before-restore makes `.focus()` a silent no-op"* and the
fix passes green. The generalisation is the repo's own §5.10 law one level up: *"never assert that a check
exists; assert that it fires on a known-bad input."*
**Acceptance.** A committed matrix of every gate scenario/assertion capability × the compile keys that
emit it. Zero-key capabilities are listed by name with a disposition: (a) give it a key, (b) delete it, or
(c) declare it internal-only with a reason. A standing test fails if a new capability lands with no key
and no declaration. Pin the count of zero-key capabilities as an exact number.
**Size.** D1-MODEL · M. **Δ:** makes Δ>0 visible for a whole class rather than one member.
**Depends on.** M1.
**Risk if skipped.** The founding-defect class stays open and its next member is found by accident, in a
customer's repo.

### C2 — Run calibration over the `pattern:*` half of the namespace
**Why now.** The coordinator's own ground truth: **calibration never exercises the `pattern:*` keys**, so
`0/106 false-PASS` covers ACT-derived templates only — and the `pattern:*` half carries **8 of the 10**
real tickets. `CALIBRATION.md` §"What this does and does not establish" already concedes the sibling
hole for G3/G4 (*"the headline number covers neither gate"*). This is the same defect on the half that
matters commercially.
**Acceptance.** A calibration path that instantiates `pattern:*` templates against labelled fixtures,
run twice, byte-identical, with a false-PASS number of its own. The headline in `ROADMAP.md` §1 is split
into two numbers with their denominators named.
**Size.** D2-HARD · L — fixtures must be built, and the rubric's §5.11 warning applies (*"every pattern
should be proven to reject at least one string in a fixture"*). **Δ:** unknown until measured; this
ticket's output is the Δ estimate for the pattern family.
**Depends on.** M1, C4.
**Risk if skipped.** The safety number the product is sold on does not cover the keys that do the work.

### C3 — Audit for assertions that cannot fail
**Why now.** `A11Y-DIFFICULTY-RUBRIC.md` §5.11 catalogues the measured instances: `namePattern: '.*'`
matches the empty string; `attributePresent: {}` asserts nothing; `expect: { checked: true }` — a
plausible misspelling of `state: { checked: true }` — *"passed against an unchecked element"*; and
`parseSpec` rejects both **but `verify()` never calls it**, so every hand-built spec skipped validation.
The closing rule is a design law, not a patch: *"guards belong in the gate, not in a validator that is not
on the path."*
**Acceptance.** Every template's expectation is proven, in a fixture, to reject at least one string.
`verify()` validates the spec it was handed (or a test proves the guard is on the path). An unrecognised
`expect` key is a FAIL, never a PASS. Red-before demonstrated on the pre-fix build.
**Size.** D2-HARD · M. **Δ:** closes the Δ=∞ case — an assertion that reaches no evidence at all.
**Depends on.** M1.
**Risk if skipped.** The oracle's PASS is not always a claim about anything.

### C4 — Split `namePattern: '.+'` into its three real dispositions
**Why now.** `A11Y-DIFFICULTY-RUBRIC.md` §7.2: one key collapses three different dispositions. §D1 gives
the structural router already implemented in `wire-existing-label.ts` — *"roughly half of unnamed fields
have label text sitting right there in the DOM, merely wired up wrong; the other half have no label text
anywhere, and naming those means writing the label. This transform does the first and refuses the second
… Nothing is ever invented."* The half with a source is **D1**; the half without is **D6**. They arrive
as the same ticket.
**Acceptance.** Three keys (or one key with a declared, structurally-decided disposition) covering:
name-can-be-wired-from-existing-text, name-must-be-authored (routes D3-HUMAN, no model), and
name-is-present-but-may-be-wrong (routes to propose, never auto-fix). The router is **purely structural**
— *"does a text-bearing candidate exist?"* — never a judgment about whether nearby text reads like a label.
**Size.** D2-HARD · L. **Δ:** this is the highest-Δ ticket in the roadmap. Today SC 4.1.2's
`namePattern:'.+'` runs at Δ=0 while the user's need is Δ=3, which is exactly how *"Add Approval"* shipped
green.
**Depends on.** M1, H1.
**Risk if skipped.** The archetypally-easy class keeps its D0 costume, and the measured wrong-and-green
failure has no structural barrier.

### C5 — Model the substrate as part of the specification
**Why now.** `A11Y-DIFFICULTY-RUBRIC.md` §5.4 and `COMPLETENESS.md` §5: a spec scoped over every button
catches all four sites on a full page and **exactly one** on a component harness — *"a generously-scoped
spec verified against a narrow substrate is exactly as incomplete as a narrow spec, and the verdict looks
identical."* Measured live: *"the contacts summary page renders only 2 of the 4 affected modules"*
(`HANDOFF.md` §5).
**Acceptance.** `VerifyResult` and the PR body distinguish a PASS on a component harness from a PASS on a
full page. Node-count assertions become the default for every multi-site class (the `count` param on
`pattern:generic-wrapper-has-no-aria-label` is the existing right idea). A PR reports "verified N of M
known sites" or refuses to claim completeness.
**Size.** D2-HARD · L. **Δ:** shrinks Δ for the whole multi-site naming family, whose arity is the widest
in the measured set (4 and 10 sites for tickets that named one).
**Depends on.** M1, C1.
**Risk if skipped.** The product's completeness claim is substrate-dependent and silently overstated.

### C6 — Treat non-a11y consumers as part of the blast radius
**Why now.** `A11Y-DIFFICULTY-RUBRIC.md` §5.8 and `COMPLETENESS.md` §4: **5 of 10** real fixes needed a
lockstep Playwright-selector update, and *"the PR is rejected on a red build regardless of the oracle's
verdict."* `DMSMVR-4209` removed an `aria-label="record-title"` that was simultaneously a test hook and a
real defect. Model patches are declined by the scanner entirely and report `NOT CHECKED` (`AI-PLAN.md`
§1.2 F2).
**Acceptance.** Before any patch that changes or removes an attribute value, grep the target repo for
that value; include the co-change or refuse with the references listed. `EM-DIFFICULTY-MECHANISM.md` §3
requires the corollary: **unscanned is R2, never R0.**
**Size.** D1-MODEL · M.
**Depends on.** M1.
**Risk if skipped.** Half of all real fixes ship a red build, which no oracle verdict can rescue.

---

## 5. Lane S — Cheap, closed-form safety fixes

### S1 — Whitespace-hunk guard + truncation-aware refusal cause
**Why now.** `AI-PLAN.md` §10.5 / §1.2 F1: reproducible corruption — same 3 sites across 2 independent
live runs — `\n` for `\t` inside JSON-escaped whole-file content, **semantically inert in TS so no gate can
see it**, and `diffLines` splits on `/\r?\n/` so `linesChanged` cannot count it. Same blindness that let
round 15's mixed-EOL patch defeat `maxLinesChanged`.
**Acceptance.** A synthetic reply with a whitespace-only hunk is refused; the Apex 4569 reply is flagged;
`drainFired` is recorded and a reply cut by the drain returns `model-output-truncated`, not
`model-output-unparseable`; `eval/phase4` and `phase5` hashes unchanged from generation 2.
**Size.** D0-DETERMINISTIC · M.
**Depends on.** M1, M2.
**Risk if skipped.** Gate-invisible corruption is already sitting in a review branch; at volume it
becomes the reviewer's reason to stop trusting diffs.

### S2 — One retry for transport failures only
**Why now.** `AI-PLAN.md` §10.6 / §1.2 F4: `provider.ts:149` ends a ticket on the first `spawn-failed`,
while the repo's own doctrine (`validate.ts:26-30`) is *"nothing was asserted yet, so there is no answer
to talk the model out of."* A spawn failure asserted nothing. *"This is an inconsistency, not a design."*
**Acceptance.** `spawn-failed` and `nonzero-exit` buy exactly one re-invocation with the identical
prompt; `timeout` does not; assertion failures stay terminal. `model-unavailable` falls toward zero on a
flaky host with no change to `patch-*` causes.
**Size.** D0-DETERMINISTIC · S.
**Depends on.** M3.
**Risk if skipped.** Tickets the model was never actually asked are counted as tickets the model failed.

### S3 — Move `maxPromptBytes` behind the invoker; unify the three budgets
**Why now.** `AI-PLAN.md` §10.7 / §8: `MAX_PROMPT_BYTES = 120_000` exists **only** because the prompt is
passed as one argv element (Linux `MAX_ARG_STRLEN`), yet the cap leaks above the `ModelInvoker` seam, the
binding budget lives in the MCP server, and `wrapFixerWithL2Recall` hardcodes a disagreeing `20_000`.
**Acceptance.** `ModelInvoker` declares `limits`; `provider.ts` reads them; a stdin-based fake invoker
with a 1 MB limit produces a >120 KB prompt without a refusal; existing prompt-byte tests still pin
byte-identity.
**Size.** D1-MODEL · M.
**Depends on.** M6.
**Risk if skipped.** A provider swap silently changes refusal behaviour, and the exemplar/skill budgets
compete without an owner.

### S4 — Pin the catalogue param-slot vocabulary against `labels.json`
**Why now.** `AI-PLAN.md` §1.1 C6 (D8, `DEFECTS.md:235-251`): the catalogue said `element`, ground truth
said `target`, and `validate.ts` **refuses** an undeclared slot — *"a live incompatibility, not just a
scoring artefact."* The class is open; nothing pins them beyond one test.
**Acceptance.** A test enumerates every catalogue slot name and every `labels.json` slot name and fails on
any divergence, naming both sides.
**Size.** D0-DETERMINISTIC · S.
**Depends on.** None.
**Risk if skipped.** A silent rename turns valid classifications into refusals across a whole key family.

---

## 6. Lane D — The difficulty mechanism

Sequenced per `EM-DIFFICULTY-MECHANISM.md` §16, which is already a good implementation order. The
tickets below are that order made independently completable.

### D1 — M1 falsifier: replay the three known refusals and record the emitted `RefusalKind`
**Why now.** `EM-DIFFICULTY-MECHANISM.md` §13.3 M1, verbatim: *"Run it before writing code; it costs
minutes. … If the kinds do not carry the discrimination, the spine of this design is wrong and everything
downstream is wasted. Cheapest test that can kill the design."* 5192's text matches `existing-behaviour`;
5071's and 4584's do not obviously — 4584's *"a browser-supplied confirm() is not an element in the page"*
sounds like `target-not-found`, which the cascade routes to `UNKNOWN` even though the model solved it.
**Acceptance.** Three recorded `RefusalKind` values, committed. A one-paragraph verdict: cascade C13–C19
confirmed, or corrected with the specific rows that change. **No mechanism code is written before this.**
**Size.** D0-DETERMINISTIC · S (minutes to hours).
**Depends on.** M1, M2.
**Risk if skipped.** Up to two weeks of mechanism work built on a spine that may not discriminate.

### D2 — Export `transformsForKey(key)` + declared params + a pure `probe()` from `packages/codemod`
**Why now.** `EM-DIFFICULTY-MECHANISM.md` §11.1 and §6.2: **there is no key→transform mapping in any
shipped package**; `TRANSFORMS` is keyed by transform *name*, dispatch is a caller-supplied string
threaded through `fixHint`, *"which the runner explicitly never reads"*, and the only key→coverage tables
live in eval harnesses. The spec elevates this: *"the missing key→transform→params mapping … is the same
gap that stands between today's 'the caller names the codemod' and an unattended orchestrator, which is
the one component `ROADMAP.md` still lists as not built. **Building it pays twice.**"*
**Acceptance.** `transformsForKey` exists and is many-to-many (`act:97a4e1` → two naming transforms;
`set-html-lang` → two keys). A pure `probe()` runs with the filesystem unchanged afterwards (EM §15 test
11). The typed `refusalKind` is plumbed through the runner seam as a field — **the `[kind]` prefix is no
longer re-parsed anywhere** (`runner-adapter.ts:117-123`).
**Size.** D1-MODEL · L.
**Depends on.** D1.
**Risk if skipped.** Both the difficulty mechanism and the orchestrator stay blocked on the same missing
seam.

### D3 — Land the four declarations the cascade reads
**Why now.** `EM-DIFFICULTY-MECHANISM.md` §11.2–11.5, all currently prose-only:
`humanGroundTruth: true` on `act:23a2a8` and any template with no specific target (C10 has **no data
source today**); `visibleDesignChange: true` on `strengthen-text-contrast` (*"this also makes an existing
never-auto-merge rule enforceable rather than remembered"*); caveats on the three remaining
cannot-confirm rules (`80af7b` 2/6, `bc659a` 1/3, `afw4f7` 1/9 — only `cae760` has one); and typed
refusals for `strengthen-text-contrast`'s gradient/alpha/opacity skips, *"or exclude it from D0."*
**Acceptance.** Four declarations land as template properties with tests. A never-auto-merge rule that
lived only in `ROADMAP.md` prose is now enforced in code.
**Size.** D1-MODEL · M. Includes **D3-HUMAN** input from H1 for the `humanGroundTruth` list.
**Depends on.** H1.
**Risk if skipped.** The cascade's judgment rules have no data and silently never fire — the same
"silent delegation" shape as `duplicate-id`.

### D4 — Build `packages/difficulty`: types, cascade, derived `scorerVersion`
**Why now.** EM §16 step 2. The cascade is a total ordered function; exactly one rule fires; its id is in
the output.
**Acceptance.** EM §15 tests 1, 2, 3, 8, 10 green. Test 2 specifically: adding an 11th `RefusalKind` in
`packages/codemod` **fails to compile** here. Test 10: stage `ticket-only` never emits D0 and never
exceeds `low` confidence.
**Size.** D1-MODEL · L.
**Depends on.** D1, D2, D3.
**Risk if skipped.** —

### D5 — Wire the decidability block (C0–C10) advisory at stage `spec-compiled`
**Why now.** EM §10.2(1): today an undecidable key *"opens a browser, runs a baseline, and escalates at
step 5 with a cause that blames the ticket."* Short-circuiting *"produces the right cause and routes to
the right owner — bot maintainers, not the ticket's assignee."*
**Acceptance.** EM tests 4, 6, 9, 12 green; test 7 (default path byte-identical) holds. Test 9 is the
headline: DMSMVR-4569 with a name-phrase param and no caller selector reaches
`UNDECIDABLE/target-unresolvable` with **zero browser launches**, red-before against a build without C7
where it costs 21.5–28.7 s.
**Size.** D1-MODEL · M.
**Depends on.** D4, M1.
**Risk if skipped.** Capability gaps keep being filed as ticket defects — the exact failure that made
Rung B uninterpretable.

### D6 — Add the `ORACLE-CANNOT-DECIDE` escalation kind and the `## Expected effort` PR section
**Why now.** EM §12.2–12.3. Two wording constraints are correctness-critical, not style: the heading is
**`## Expected effort`, not "Difficulty"**, because *"a `## Difficulty: trivial` badge is read as a claim
about this patch, and it makes a reviewer skim"*; and the escalation action must say *"This is a
capability gap in the bot, not a defect in the ticket — do NOT re-file it as unreproducible."*
**Acceptance.** EM test 5 (`{scored:false}` never coerces to a level) and test 14 (render determinism)
green. The three comments still saying "thirteen" escalation variants are corrected to the real count.
**Size.** D0-DETERMINISTIC · M.
**Depends on.** D4, D5.
**Risk if skipped.** The mechanism's own failure mode — a level that lowers the review bar — ships.

### D7 — `--difficulty-policy advisory|route`, advisory as the only default
**Why now.** EM §13.2: *"Advisory-first is the experimental design, not caution. In advisory mode the
assessment cannot have influenced the outcome it will be scored against… Ship in `route` mode first and
every later measurement is confounded by the mechanism's own effect."*
**Acceptance.** `route` is behind an explicit flag; short-circuits gated on `confidence: 'high'` only;
M3 (the Rung-B back-test) published — expect all five in `UNDECIDABLE` or `D3-HUMAN`, **none in D2**.
**Size.** D1-MODEL · M.
**Depends on.** D5, D6.
**Risk if skipped.** The mechanism confounds the only labelled set it could ever be validated against.

---

## 7. Lane H — Human and domain adjudication

These need a named accessibility engineer. They are **D3-HUMAN** by definition: the answer rests on
ground truth the repo does not hold.

### H1 — Declare the three never-alone classes, in code
**Why now.** `A11Y-DIFFICULTY-RUBRIC.md` names three classes as most dangerous for a bot, each with a
measured instance:
1. **Authoring an accessible name with no on-page source** — the "Add Approval" case, right 3 of 4, *"every
   gate passed the wrong name."* Δ=3 running as Δ=0.
2. **Any name removal or decorative call** — silently wrong and self-concealing; `DMSMVR-4209`'s removed
   attribute was simultaneously a test hook (§4.10, §5.8).
3. **Repairing existing interactive logic** — additive edits report success while focus still escapes;
   3 of 3 such tickets refused (`decisions/0003` §2).
**Acceptance.** Each class is a declared template/key property (feeding D3's `humanGroundTruth`), with the
measured citation in the code comment. A test asserts the model provider is **not** invoked for any of the
three (EM §10.2(2): suppress the model, keep the codemod, escalate with evidence).
**Size.** D3-HUMAN · M.
**Depends on.** None. **Start immediately.**
**Risk if skipped.** The one class where *"the oracle is not a brake"* keeps getting model attempts, and
each one converts bot time into reviewer risk.

### H2 — Blind diff review: 20 existing bot diffs, one question
**Why now.** Carried from `PM-PLAN.md` §10 and unchanged by the new evidence. The diffs already exist —
three Rung-A branches plus ten `phase5-fallback` patches. Ask only *"would you have written this?"*
This produces the semantic-correctness baseline (`PM-PLAN.md` §4.6) that no gate can produce, and it
costs **zero engineering time**.
**Acceptance.** 20 diffs scored accept/reject with a failure-mode label each. A count of the
`Add Approval` class — green but not what a specialist would have written.
**Size.** D3-HUMAN · S (one session).
**Depends on.** None. **Runs in parallel with all of Lane 0.**
**Risk if skipped.** The product's central unmeasured quantity stays unmeasured for the cheapest thing
on this list.

### H3 — Expand the abstain family from three codes to five
**Why now.** `A11Y-DIFFICULTY-RUBRIC.md` §7.3. Three codes conflate distinct refusals, and the
distinction is what makes an escalation actionable to the human who receives it.
**Acceptance.** The expanded family is declared, each code has an adjudicated example from I4's
labelling, and the decline confusion matrix reports per-code.
**Size.** D3-HUMAN · M.
**Depends on.** I4.
**Risk if skipped.** Escalations arrive with a cause too coarse to act on, and the board rots — the exact
outcome `ROADMAP.md`'s own rule warns about.

### H4 — Adjudicate the Rung-B negatives as the `tooling-fp` family's eval set
**Why now.** `AI-PLAN.md` §2.3: `HANDOFF.md:291-296` already records three of the bot's own `pattern:*`
keys that *"would have FAILED a correct widget"*, plus one genuine axe FP. *"Those are real, adjudicated
tooling-FP cases collected from a live surface — the only uncontaminated labelled data in the repo for
this family. They should be the family's eval set, not a caveat string."*
**Acceptance.** The four cases are committed as labelled fixtures. Each `tooling-fp:*` key carries an
"oracle fix exists" note and an expiry condition (the pointer reset already largely retires
`hover-contaminated-scan`).
**Size.** D3-HUMAN · M.
**Depends on.** M4.
**Risk if skipped.** A refusal family whose failure mode is a *closed ticket* has no eval set.

---

## 8. Lane P — Product evidence (the zero denominators)

### P1 — Open the first real draft PRs and stopwatch two reviewers
**Why now.** `PM-PLAN.md` §4.1: **precision at merge has a denominator of zero.** The economic case rests
on `ARCHITECTURE.md` §11's *"30 seconds instead of 30 minutes"*, which is an aspiration nobody has tested.
The branches already exist.
**Acceptance.** ≥3 draft PRs opened on a real repo; median time-to-decision recorded; every rejection
carries a failure-mode label (`ARCHITECTURE.md` §6 specifies this table and nothing has built it).
**Size.** D3-HUMAN · S. **Blocked only on the remote decision, which is M5's sibling.**
**Depends on.** M1, M2 (so the diffs are current), and a deliberate decision about the remote.
**Risk if skipped.** The single most falsifying measurement in the product stays untaken.

### P2 — Scale the Rung-B generator toward a 40–60 ticket held-out set
**Why now.** `AI-PLAN.md` §10.12 / §7.2: *"The blocker was assumed to be `sv-mosaic`; **it is not** — the
generator already ran once, in one evening, and produced the only uncontaminated data in the repo."*
Rules that make it real: ≥3 surfaces including one non-Apex app; **ticket text written by someone who has
not seen the intended key**; two-person adjudication before any arm runs; per-ticket `keyInText` metadata;
freeze discipline.
**Acceptance.** First tranche of 15 tickets meeting all five rules. Headline reported **on the
`keyInText: false` subset** — *"expect both to be lower than the current headlines. That is the point."*
**Size.** D3-HUMAN · XL (2–4 weeks to completion; the first tranche is L).
**Depends on.** I4 (adjudication protocol), H1.
**Risk if skipped.** No rate this system reports is ever real, and no A/B in the learning layer can ever
reach significance.

### P3 — Write the per-host replay benchmark as a shipping command
**Why now.** `PM-PLAN.md` §5.1 and `PLAN.md` §7.2 make this the onboarding step *"every host runs before
enabling anything"* and the answer to *"accuracy does not transfer between codebases."* It is also the
cheapest possible design-partner artifact.
**Acceptance.** `wcag baseline --closed-tickets <query>` runs against a checkout and emits that host's
coverage and precision. Coverage is reported even when the fix loop cannot run (the URL-only degraded mode).
**Size.** D1-MODEL · L.
**Depends on.** I2, D5.
**Risk if skipped.** Every accuracy claim to a prospect is a claim about someone else's repo.

---

## 9. Dependency graph and parallel lanes

```
SERIAL SPINE (nothing below starts until M1 lands)
  M1 gate-parity ──▶ M2 jsx-reparse ──▶ M3 classify-hardening
                                              │
LANE A — instruments (start the moment M3 lands)
  I1 variance k≥10  ─────────────────────────┐
  I2 resolve instrumentation ────────────────┤
  I3 run capsule ◀── M5 ledger               ├──▶ releases M7 (L1/L2 merge)
  I5 relabel evals ◀── M1                    ┘

LANE B — safety (parallel, no cross-deps)
  S1 whitespace guard ◀── M2
  S2 transport retry  ◀── M3
  S3 prompt budgets   ◀── M6
  S4 slot vocabulary  (no deps — start today)

LANE C — coverage audits (parallel after M1)
  C1 dead-capability audit ──▶ M8 focus-return-gap
  C3 assertions-that-cannot-fail
  C4 namePattern split ◀── H1 ──▶ C2 pattern:* calibration
  C5 substrate-in-spec ◀── C1
  C6 non-a11y consumers

LANE D — difficulty (strictly serial internally)
  D1 falsifier ──▶ D2 transformsForKey ──▶ D4 cascade ──▶ D5 decidability ──▶ D6 surfaces ──▶ D7 route
                   D3 declarations ◀── H1 ──────────────┘
                                                         └──▶ I6 disagreement table

LANE H — human (parallel, zero engineering time, START NOW)
  H1 never-alone classes ──▶ D3, C4
  H2 blind diff review    (independent)
  I4 abstention adjudication ──▶ H3, P2
  H4 Rung-B negatives ◀── M4

LANE P — product evidence
  P1 draft PRs + stopwatch ◀── M1, M2
  P2 held-out set ◀── I4, H1
  P3 replay benchmark ◀── I2, D5
```

**What genuinely parallelises:** Lanes B, C, H and P have no cross-dependencies once M1–M3 land. Lane H
costs no engineering time at all and should start today, in parallel with the merges.

**What must be serial:** the merge spine (M1→M2→M3), because each changes what the next is measured
against; and Lane D internally, because D1 can invalidate D2–D7 in an afternoon.

---

## 10. The first ten days

If only ten tickets get done, these ten — chosen because each either unblocks a measurement or closes a
hole that makes a measurement lie.

| # | Ticket | Why it is in the ten |
|---|---|---|
| 1 | **M1** gate-parity merge + generation-2 re-freeze | Everything else is denominated in it. |
| 2 | **D1** refusal-kind falsifier | Minutes, and it can kill a two-week design before it starts (EM §13.3: *"cheapest test that can kill the design"*). |
| 3 | **M3** classify-hardening merge | A tools-enabled model call in the bot's own checkout, driven by untrusted ticket prose, on the documented unattended path. Highest severity in `AI-PLAN.md`. |
| 4 | **M2** jsx-reparse merge | A parser defect that corrupts real `.tsx` source; isolating it after M1 keeps attribution clean. |
| 5 | **I1** variance k≥10 | Mostly unattended wall-clock. Every A/B on the roadmap is unreadable until this returns. Start it early and let it run. |
| 6 | **C1** dead-capability audit | The false-PASS class the founding defect lives in. One member is already confirmed; the audit says whether there are more. |
| 7 | **H2** blind diff review | Zero engineering time. Produces the semantic-correctness baseline no gate can produce. |
| 8 | **S1** whitespace-hunk guard | Gate-invisible corruption is already in a review branch. One day. |
| 9 | **I2** resolve instrumentation | The stage that kills the live composition is the only stage with no metric. |
| 10 | **I4** abstention adjudication | "Refusal is the product" currently rests on 3 points, 2 contested — and the newest refusal family is invisible to the scorer. |

**Running alongside, at no engineering cost:** H1 (declare the never-alone classes) and P1 (open draft
PRs and stopwatch reviewers). Both are calendar time, not engineering time, and both retire risks nothing
in the ten can touch.

**Deliberately not in the ten:** C2 (`pattern:*` calibration) — it is the most important coverage ticket
in the roadmap, but it needs C4's disposition split to know what the fixtures should assert, and building
fixtures against the wrong dispositions wastes the work. It is ticket 11.

---

## 11. NOT NOW — and why each waits

| Item | Why it waits |
|---|---|
| **Merging `learn/L1-recall` and `learn/L2-replay`** | Their central measurements are pending, and `AI-PLAN.md` §7.4 gives the arithmetic that says they cannot be completed at this n: **≈84 per arm unpaired, 125–150 paired**. Merging adds nondeterminism to a system whose one nondeterministic input has never been resampled. Released by I1 + P2. |
| **Any ledger-on/off or skill-on/off A/B** | Same arithmetic. *"Do not run one and report it as evidence."* What n=10 **can** support: mechanism checks (*"replay produces zero model calls"* is a proof at n=1), large continuous effects (a 100 s → 40 s move; not 100 s → 85 s), and within-ticket k=10 resampling. Run those instead. |
| **`tooling-fp:*` default-on** | The evidence gate *"checks the model's own prose, not the page"*, and this is the one refusal family that invites a triager to close rather than fix. Released by AI-PLAN §10.9 (substrate-verified claims) + H4. |
| **The promotion rule (L3)** | `AI-PLAN.md` §10.10: with exemplar injection, *"three repetitions of a shown shape is not three confirmations"* — and promotion writes a permanent codemod, *"the one place drift becomes irreversible."* Needs the ≥3-distinct-components and recall-off bounds first, plus a ledger with n≥30. |
| **Building name-free target resolution** | `AI-PLAN.md` §10.11: measure first (I2), design second. And the line being protected is explicit — *"Two matches is not a ranking problem: naming one of them would be a guess."* The audit's own trade: **keep ambiguity an escalation even at the cost of coverage.** |
| **The orchestrator / queue** | Its missing seam is D2 (`transformsForKey`), which *"pays twice."* Build the seam; the queue is a smaller problem afterwards. |
| **Auto-merge / Phase 6** | `ROADMAP.md` §Phase 6's bar is ≥50 merged PRs at ≥98% per rule class. P1 will make the denominator 3. |
| **Alt-text authoring, decorative calls, name removal, repairing interactive logic** | **Permanently human**, per H1. Not a scheduling decision — the rubric's §4 judgment boundary and the measured "Add Approval" case. These belong on the marketing page as refusals, not on the roadmap as work. |
| **Real NVDA / JAWS / VoiceOver in the loop** | `decisions/0003` §3 stands. The reversal channel (LEARNING §4's manual VO protocol) is an evidence stream, not a build item. |
| **Multi-tenancy, publishing, a git remote** | `PM-PLAN.md` §7.3: the remote is the moment the proprietary-source decision gets made. M5 forces it deliberately; nothing else should force it by accident. |
| **G3 / G4 calibration** | Real, but currently costless: `EM-DIFFICULTY-MECHANISM.md` §4.1 verifies that **no compile key emits `announcement` or `aria-at`**, so G3 and G4 are unreachable from the entire namespace. *"Say this precisely rather than over-claiming"* — the live exposure is G1 (13 keys) and G7 (1 key). Revisit when C1's audit gives them keys. |

---

## 12. Two standing rules for whoever runs this roadmap

1. **Size capability tickets by Δ, not by effort.** The rubric and the EM spec converged on this
   independently: the dangerous case is when required evidence exceeds available evidence, and *"every
   green-but-wrong outcome in the repo's history was Δ>0 routed as Δ=0."* A ticket that makes something
   faster is not the same kind of ticket as one that makes something decidable.
2. **Never assert that a check exists; assert that it fires on a known-bad input.**
   (`A11Y-DIFFICULTY-RUBRIC.md` §5.10, generalising the `duplicate-id` finding.) Applied to this roadmap
   itself: every acceptance criterion above that says "a test exists" should be read as "a test is red on
   the pre-fix build, demonstrated by executing both" — the repo's own standing bar.
