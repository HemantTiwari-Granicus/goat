# WCAG Fix Bot — Product Plan

**Author's lens:** senior PM, evidence-first. Every substantive claim below cites the repo file (and
section) it came from. Where I go beyond what the repo measured, the sentence starts with
**SPECULATION** or **OUTSIDE THE REPO**.

**Grounding:** read at `/Users/shrinivas.shah/Wcag bot` on 2026-08-14 — `ARCHITECTURE.md`,
`ROADMAP.md`, `LEARNING.md`, `HANDOFF.md`, `COMPLETENESS.md`, `CALIBRATION.md`, `PLAN.md`,
`BACKLOG-TRIAGE.md`, `DEMO.md`, `NEXT.md`, `CLAUDE.md`, `decisions/0003`, `decisions/0004`,
`docs/INSTALL.md`, plus `git log`. Read-only; nothing in the repo was modified.

---

## 0. Trajectory, because it changes how you should read every number

`git rev-list --count HEAD` = **122 commits**, first commit `2026-08-12`, last `2026-08-13`. There is
**no git remote** and nothing has been published (`HANDOFF.md`, opening line: *"On `main` at `a75eae6`.
No remote — nothing is published, and publishing is a decision nobody has made."*). `NEXT.md` §0 shows
that as recently as 2026-08-12 the repo had **zero commits** and five packages existed only as
untracked files.

So: this is a **two-day-old artifact with the measurement discipline of a two-year-old one**. That
combination is the single most unusual fact about it, and it cuts both ways — the instrument is
unusually trustworthy, and the sample it has been pointed at is unusually small.

---

## 1. What this product actually is today — one honest paragraph

It is a **calibrated accessibility oracle with a fix pipeline bolted to both ends**, not an autonomous
remediation bot. What is genuinely built and measured: a nine-gate deterministic verifier
(`ROADMAP.md` §1: G1, G2a, G2b, G3, G4, G5, G6, G7, G8) with **0 false-PASSes on 106 known-failing W3C
ACT cases**, byte-reproducible across six consecutive runs (`CALIBRATION.md`, "Result" and "Run 13");
a deterministic key→spec compiler covering **28.1% of the 1,134-case ACT corpus** (`CALIBRATION.md`,
"Result"); **17 codemod transforms** handling **38 of 38** decidable ACT corpus failures — 34 fixed, 4
correctly refused (`ROADMAP.md` §Phase 4); a twelve-step runner, a Jira adapter, an SCM adapter, and a
`cursor-agent` model-fallback fix path; **1391 tests** across 12 packages, reproduced in a clean Debian
container (`HANDOFF.md` §3); and **fifteen adversarial review rounds**, the fifteenth of which found 8
real defects in code that had merged with passing tests the same day (`HANDOFF.md` §3). What is
*claimed but unproven*: essentially every end-to-end product claim. **No real PR has ever been
opened** (`HANDOFF.md` §1, step 5: *"Honest caveat: no real PR has ever been opened"*; `DEMO.md`
§"What the demo does not show"). **Real Jira has never been written to** (same sections). The headline
**10/10 PR-READY** result (`ROADMAP.md` §1) is measured on the *same ten tickets the schema, the
behaviour scenarios and six of the transforms were designed against* (`COMPLETENESS.md` §"What this
changes"; `ROADMAP.md` §Phase 4, "Batch 1 — driven by the ten real Apex tickets") — a training set,
not a held-out set, and `COMPLETENESS.md` §"Eval set" says so plainly: *"Held-out set: none yet."* And
the one genuinely uncontaminated measurement the project has ever taken — a live defect hunt on Apex's
search overlay with no replay and no history to copy — returned **0 fixed / 5 refused / 0 wrong
outcomes** (`HANDOFF.md` §5, "Rung B"). The repo is unusually candid about all of this; `ROADMAP.md`
§"What is broken or limited, honestly" is the section a normal product would not have.

**The one sentence an exec should hear:** *the verifier is real and the fixer is unproven outside its
own training set.* That is also, per `CLAUDE.md` §"The two constraints that shape everything," exactly
what the design intended — *"The oracle is the product, not the loop."*

**And one limitation that belongs in the honest paragraph, because it bounds the whole category.**
The oracle decides *presence*, not *quality*. `eval/phase2/RESULTS.md` §"The near-miss worth keeping
in view": the naming transform was right on 3 of 4 buttons and confidently wrong on the fourth — it
wrote `Add Approval` where the human wrote `Add Activity` — and **every gate passed the wrong name**.
The file's own conclusion: *"the oracle can verify that a name exists and never that it is right."*
`edgecases.md` §"Empty button / link / form control name" repeats it: *"`namePattern: '.+'` never
proves the name is *good*."* There is a class of wrong-but-green output this architecture cannot
detect, by construction. That is not a bug to fix; it is a permanent boundary that must be disclosed
to every buyer and priced into every review estimate.

---

## 2. User, buyer, and the job to be done

The repo never names a buyer. `PLAN.md` §11.2, `ARCHITECTURE.md` §13.3 and `CLAUDE.md` §"Open
questions" all carry the identical unresolved item: *"Product shape — internal tool, sellable product,
or open source?"* It is a live decision, not a settled one. What the repo *does* establish is the
shape of the work.

### The three candidate users, and what they do today

| | Who | Job to be done | What they do today (repo evidence) |
|---|---|---|---|
| **A** | The individual dev assigned a WCAG ticket | "Make this specific ticket go away without breaking anything, and prove it" | Reads the ticket, guesses, ships. `COMPLETENESS.md` §"The finding the roadmap did not anticipate": **5 of 10 real tickets were follow-up fixes to an earlier accessibility fix**, and one chain deleted **70 of the 138 lines** the prior fix added. Humans are visibly failing this job. |
| **B** | The a11y specialist / programme owner | "Know what is actually broken, keep the backlog moving, don't ship a regression" | Runs scanners and files tickets. `BACKLOG-TRIAGE.md` §"Finding 2": **59 of 60** open `wcag` tickets have a description, many citing the WCAG Understanding page and the offending markup. This person is already doing high-quality triage by hand. |
| **C** | The engineering org / VP Eng | "Burn down an accessibility backlog without hiring, and be able to show work" | `BACKLOG-TRIAGE.md`: **148 tickets / 60 open** under `labels = wcag` across 12 projects; the real label is `Apex-Accessibility` (43 total / 28 open). Today: it queues. |

### Buyer vs user

**SPECULATION (the repo contains no buyer research):** the buyer is **C**, the engineering leader with
a backlog and a compliance calendar; the daily user is **A**, the dev; the *gatekeeper* is **B**, the
specialist, who can kill adoption in one review by finding a bad fix. B is the one whose trust the
product must win, and the repo is already built as if that were true — `ARCHITECTURE.md` §11 states
the design goal as *"The reviewer should be able to approve from the PR body alone — that is what
makes 'human approves every merge' cost 30 seconds instead of 30 minutes."*

### The job the repo is strongest at, which is not the one on the tin

`BACKLOG-TRIAGE.md` §"Finding 1" is the most commercially interesting finding in the repo and it is
under-exploited: **20 of 24 Apex tickets (83%)** reference Mosaic, most carrying the literal line
*"APEX - confirm changes when Mosaic has implemented."* The fixes belong in the **design system**, not
the app. That reframes the JTBD: the highest-leverage job is not "close 60 tickets" but **"fix ~10
shared components and close 60 tickets"** — and `PLAN.md` §9 ("Two constraints the bot imposes on any
host," item 2) already says clustering by component *"is what converts a backlog of N tickets into far
fewer reviewed changes."*

**Implication the repo has not acted on:** `ROADMAP.md` §"What is broken" records *"`sv-mosaic` is
still not checked out"* — so the repo's own identified first adopter has never been touched.

---

## 3. Positioning — and the overlay question

**First, an honest disclosure about grounding.** I grepped the entire repo for `overlay | accessiBe |
UserWay | Deque | Evinced | lawsuit | litigat | VPAT | competitor | pricing | market`. The only hits
are: axe/Deque *technical* citations (`UNIQUE-CASES.md` §1, `PLAN.md` §Sources), and the word
"overlay" used to mean a UI popup. **There is no competitive or market analysis anywhere in this
repo.** Everything in this section is therefore my contribution, and the market facts are **OUTSIDE
THE REPO** knowledge, flagged as such.

### The three-way map

| | What it does | Where the bot sits |
|---|---|---|
| **axe DevTools / Deque** (OUTSIDE THE REPO) | Best-in-class *detection* + guided manual testing; enterprise standard | The bot **consumes** axe rather than competing with it. `CLAUDE.md` §"Rules that will otherwise get re-litigated" and `LEARNING.md` §4: *"Never restate the oracle's data — import it."* `PLAN.md` §2 cites Deque's own finding that axe covers **57%** of issues found in first-time audits — *"Rule engines are a floor, never the gate."* Deque tells you what is broken; this tells you a specific change made it un-broken and broke nothing else. |
| **Evinced** (OUTSIDE THE REPO) | ML-assisted detection at component/flow level, dev-workflow integrated | Closest adjacent category. Differentiator is not detection quality — it is **the verdict contract**: `PASS` only when every spec assertion was actually decided, plus a **revert proof** (`DEMO.md` §2: *"With the fix taken away, the substrate was re-verified: FAIL"*). |
| **Overlays — accessiBe / UserWay** (OUTSIDE THE REPO) | Runtime JS injected into the page that claims to remediate without touching source; widely criticized by the a11y community, subject of regulatory action and litigation | **Categorically opposite.** Not a nearby competitor to differentiate from — the *inverse* architecture. |

### Is "verify-first, not an overlay" the core product story? Partly — and the sharper story is better

The overlay contrast is real and defensible on four structural axes the repo already enforces:

1. **Artifact.** An overlay ships runtime JavaScript to end users. This ships a **git diff a human
   merges** — `DEMO.md` §2's `pr.md` is a branch, a commit, and a review artifact. Nothing runs at the
   user's runtime.
2. **Consent model.** An overlay changes the live site without the engineering team in the loop. This
   *cannot* merge: `decisions/0003` decision 1, *"AI-authored patches never auto-merge"*; `ARCHITECTURE.md`
   §7 ("Credentials") gives the bot **"No merge permission, ever."**
3. **Evidence.** Overlays are marketed on outcome claims. This ships a `verifierVersion` on every PR
   (`ARCHITECTURE.md` §5, "Result contract" — *"a verdict is only meaningful with it"*) and refuses to
   generalize its own numbers: `PLAN.md` §7.2, *"Any global accuracy claim is marketing, not
   measurement."*
4. **Honesty about scope.** `PLAN.md` §8: *"a green gate is evidence of AA compatibility, not a
   conformance stamp."*

**But I would not lead with it.** Leading with "we're not an overlay" is a defensive frame that
imports the category's stink and invites the buyer to think of you as its cheaper cousin. It is a
*rebuttal slide*, not a headline. Two stronger positions, both fully repo-grounded:

- **The headline: "The only accessibility tool that can prove a fix worked."** The revert/vacuity
  guard is the differentiated primitive — `ROADMAP.md` §"Step 3 is no longer open": the oracle
  *"reverts the fix and requires the defect to return."* No detection vendor does this, because
  detection vendors have nothing to revert.
- **The second line: "Your accuracy number, measured on your repo, before you turn anything on."**
  `PLAN.md` §7.2 makes the replay harness (`wcag-bot baseline --closed-tickets`) *"the onboarding step
  every host runs before enabling anything."* Shipping the benchmark as a feature is simultaneously
  the trust mechanism, the sales instrument, and the honesty constraint. It is very hard to copy,
  because a competitor whose numbers do not survive per-host measurement will not ship it.

**Where the overlay adjacency actually bites is procurement, not positioning** — see §7.4.

### The honest capability split is a positioning asset, not a weakness

`BUILD.md` §I.4 triaged all **91 ACT rules** into what the work actually needs:

| Tier | Share |
|---|---|
| **CODEMOD** — deterministic, no model | **35 rules (38.5%)** |
| **LLM** — model-authored fix | 33 rules (36.3%) |
| **HUMAN** — must not be automated | **22 rules (24.2%)** |
| DETECT_ONLY | 1 rule (1.1%) |

Scope split: **70 component-scoped (77%) / 21 page-scoped (23%)**; of the 68 automatable, **47 are
component-scoped and loop-eligible** (`BUILD.md` §I.4).

Publishing that table — *"a quarter of this work must not be automated at all"* — is the single most
credible thing a vendor in this category can say, and it is the sentence no overlay will ever print.
`edgecases.md` §"How to read the disposition column" already ships the customer-facing version of it
as a six-value taxonomy: **AUTO-FIX · DETECT · HUMAN · NO KEY · PAGE · ENGINE GAP**. That taxonomy is
product surface, not internal documentation — put it on the page.

---

## 4. Success metrics — the tree, and what would falsify the product

The repo already has a metric spine and it is better than most shipping products': `PLAN.md` §7.3
("Metrics — measure precision, not throughput"). It opens by killing the obvious metric: *"The deck's
headline metric (auto-fix rate) rewards recklessness: the way to maximise it is to merge more and
check less."* Keep that. Below is that spine arranged as a leading/lagging/guardrail tree, with the
gaps named.

### 4.1 Lagging — the two that decide whether this ships

| Metric | Definition | Gate | Status today |
|---|---|---|---|
| **Precision at merge** ⭐ | Of PRs the bot marked PASS, fraction a human confirms correct | **≥95% over N≥30** before any auto-merge (`PLAN.md` §7.3) | **Denominator is zero.** No PR has ever been opened (`HANDOFF.md` §1). |
| **False-PASS rate** ⭐ | Bot says PASS, gates green, human finds it wrong or harmful | **<2%**, tracked forever, every instance is a post-mortem (`PLAN.md` §7.3; `ARCHITECTURE.md` §11: *"Every false-PASS should permanently become a test"*) | **0 on the oracle's own corpus** (106 ACT cases, `CALIBRATION.md`). **Unmeasured in the wild.** |

Phase 6 adds the graduation bar: **≥50 merged PRs at ≥98% acceptance, *per rule class*** — rules
graduate individually, *"button-name earning trust says nothing about keyboard traps"* (`ROADMAP.md`
§Phase 6).

**The repo has already done the statistics on why n=10 cannot produce a rate, and this should be
quoted verbatim to any exec who asks for a percentage today.** `PHASE3.md` §8 ("Ten tickets cannot
support a precision claim"), written *before* any arm ran: 9 of 10 correct gives a **95% Wilson
interval of roughly [60%, 98%]**; a paired comparison over 10 items needs the model to win on ~5 and
lose on zero for p<0.05; **9 of the 10 ticket summaries name the key on their own**; and k=1 per
ticket yields **no variance estimate** (the file asks for k≥5). Its own conclusion:
*"'Precision 0.9' is not a real statement."* The Phase 3 result that *is* defensible is a safety
claim, not a rate — **zero wrong keys across 10 tickets, both conditions, both arms**, with 3
abstentions, two of which `PHASE3.md` §"The three abstentions" argues are *more* correct than the
ground-truth label. Sell the safety claim. Never sell the 100%.

### 4.2 Leading — what moves this week, before merges exist

| Metric | Why it leads | Repo source |
|---|---|---|
| **Coverage / compile rate** — % of a host's tickets Gate 0 can compile at all | This is the hard ceiling on everything downstream. `COMPLETENESS.md` §Headline: only **2 of 10** real tickets compiled at Phase 1 — *"it caps end-to-end autonomy at 20% on this backlog regardless of how good the fixer becomes."* | `PLAN.md` §7.3; `COMPLETENESS.md` |
| **Escalation rate, by typed cause** | The bot's refusals are its product surface. `ROADMAP.md` §0: *"the three escalations are the load-bearing half."* Every escalation carries a typed cause; the *distribution* is the roadmap. | `ROADMAP.md` §0, §Phase 5 |
| **First-pass verify** — green on iteration 1 | Health signal for fixer + prompt quality | `PLAN.md` §7.3 |
| **Reviewer time-to-decision on a bot PR** | The whole economic case. `ARCHITECTURE.md` §11 targets **30 seconds, not 30 minutes**. Currently unmeasured because no human has ever reviewed one. | `ARCHITECTURE.md` §11 |
| **Provenance mix** — codemod vs model per solved ticket | Codemods run **<1.3s**; model fallback runs **38–107s** (`decisions/0003` §2). Cost, latency and review burden all key off this ratio. | `decisions/0003` §2; `HANDOFF.md` §3 |

### 4.3 Guardrails — the numbers that must *not* move

| Guardrail | Threshold | Source |
|---|---|---|
| **Regression rate** (PRs introducing any new violation or visual change) | **0%** — G5 should make it structurally impossible | `PLAN.md` §7.3 |
| **False-FAIL rate** | 8.9% today (11/123 ACT `passed` cases). *"Cheap by the gate's definition, real reviewer friction at volume"* | `CALIBRATION.md` §Result; `NEXT.md` §3 |
| **Calibration byte-reproducibility** | Two consecutive runs byte-identical, every round. A diff is a finding | `CALIBRATION.md` §Reproducing; `ROADMAP.md` §"Rules that keep paying" |
| **Scope violations** (writes outside `allowedWritePaths`, diff-budget breaches) | **0.** Round 15's CRITICAL finding was a mixed-EOL patch defeating `maxLinesChanged` — a real, large diff reported as a couple of lines | `HANDOFF.md` §3, finding 1 |
| **Wrong outcomes on live defects** | **0.** Rung B: 0 fixed / 5 refused / **0 wrong outcomes** | `HANDOFF.md` §5 |

### 4.4 Two instrument-level metrics most products never define — keep both

- **Oracle-version regression.** `ARCHITECTURE.md` §8: `eval_result` keyed on `verifier_version` is
  *"how you detect the worst possible bug: an oracle regression. Fixer accuracy moving is interesting;
  oracle accuracy moving invalidates every number that came before it."*
- **"A number that moves is a defect in the instrument until proven otherwise, never a law of the
  world"** (`ROADMAP.md` §"Rules that keep paying for themselves"). This is a metric *policy*, and it
  has already paid — D11 was live for eleven rounds because every run was compared to a number in a
  file instead of to another run (`CALIBRATION.md` §Run 12).

### 4.5 What would falsify the product's value — state these before running the experiments

1. **Reviewer time.** If a specialist takes >10 minutes to review a typical bot PR, the arithmetic
   inverts: at 60 tickets that is a person-week of senior review to save a person-week of senior
   fixing. The product's own target is 30 seconds (`ARCHITECTURE.md` §11). *This is the single most
   falsifying measurement and it has never been taken.*
2. **Held-out coverage.** If Gate 0's compile rate on a **held-out** backlog (`sv-mosaic`'s MOS
   history) lands near `COMPLETENESS.md`'s original **20%** rather than near the 100% the retrained
   10-ticket set now shows, the addressable backlog is one-fifth the size of the pitch.
3. **Any false-PASS reaching a merge.** By the repo's own rule this is not a bug, it is a
   product-thesis event: `ROADMAP.md` §0 — *"A wrong merged fix costs the trust the whole system runs
   on."*
4. **Harness availability.** If most candidate hosts cannot supply a component harness mounted in
   real theme context, the product silently degrades to "detector + codemods" for them
   (`ARCHITECTURE.md` §1: *"Live URL only ⇒ ... No LLM fix loop"*). That is a smaller product with a
   different price.
5. **Refusal rate in the wild.** `decisions/0003` §2 names this explicitly as the reversal condition
   for the fallback-only decision: *"a live-Apex measurement ... shows the wild refusal rate running
   far above the 3-in-10 measured on the fixture set."* Rung B's 5-of-5 refusal is the first,
   uncomfortable data point.
6. **Semantic wrongness that the oracle cannot see.** The `Add Approval` / `Add Activity` near-miss
   (`eval/phase2/RESULTS.md`) is a green PASS on a wrong fix. If human review finds this class at any
   material rate, "verified" is a weaker word than the product sells it as. **This needs its own
   metric and does not currently have one** — see §4.6.

### 4.6 The metric the repo is missing

Every metric above measures whether the *asserted property* holds. None measures whether the asserted
property was the *right* one. Add:

**Semantic-correctness rate** — of merged bot fixes, the fraction where a human, reviewing later,
judges the authored content or chosen approach correct (not merely gate-passing). Sampled, not
census; 10 per rule class is enough to detect a problem. This is the only metric that can catch the
`Add Approval` class, the *"one reported instance, N-site fix"* class (`COMPLETENESS.md` §2 —
`DMSMVR-4569`'s human fix touched 4 files, `DMSMVR-4913`'s changed 10 button definitions), and the
tooling-false-positive class (`UNIQUE-CASES.md` §1.4 — *"a bot that treats every G1 violation as a
fixable WCAG miss will 'repair' correct APG markup"*). It is also the metric a design partner will
implicitly compute in their heads whether you measure it or not.

---

## 5. Scope — MVP, v2, and what to refuse

### 5.1 The MVP that ships: the oracle as a developer tool, not the autonomous bot

**Recommendation: ship Mode 0 + Mode 1 — the MCP oracle, the 17 codemods, and the replay benchmark —
and do not ship the queue.**

This is not a downgrade; the repo argues for it directly. `ARCHITECTURE.md` §10, Mode 0: *"in plugin
mode the host is the fixer. Cursor and Claude Code are already capable code-editing agents with full
repo context and a model. What they do not have is a trustworthy accessibility oracle."* And on the
codemod tools: *"it hands the host the 38.5% of ACT rules that need no model at all, as a single
call."*

MVP contents, all built today:

- **The MCP server** — 5 tools (`packages/mcp-server/src/tools.ts`: `wcag_classify_ticket`,
  `wcag_submit_classification`, `wcag_compile_spec`, `wcag_verify_spec`, `wcag_run_ticket`); one
  stdio server works in Cursor, Claude Code, Windsurf, Zed, Cline (`ARCHITECTURE.md` §10).
- **The CLI** — `wcag` with `jira-pull`, `classify`, `run`, `prepare-pr`, `mcp` (`DEMO.md` §1).
- **`patch-out` + tracker `file` mode** — *"the whole bot runs as a pure CLI against a checkout with
  no Jira, no GitHub and no network beyond the model API. ... the easiest possible first adoption"*
  (`ARCHITECTURE.md` §3).
- **The replay benchmark as a first-class command** (`PLAN.md` §7.2). This is the MVP's most
  important surface: it is how a prospect learns their own number before trusting anything.

Why this and not the autonomous loop: the autonomous loop's missing piece is not code, it is
**evidence** — `ROADMAP.md` §"What is broken": *"The largest gap is now live-Apex breadth, live
classify→resolve, and the orchestrator — not missing packages."* An MVP that puts a human in the
editor gets you reviewer-time and acceptance data at a tenth of the risk, and `ARCHITECTURE.md` §10
already concedes the tradeoff honestly: *"plugin mode is assistive, service mode is autonomous."*

### 5.2 v2 — earned, not scheduled

1. **The orchestrator/queue** (`ARCHITECTURE.md` §6; the only unbuilt component). Gate: precision-at-merge
   measured on ≥30 human-reviewed PRs.
2. **Name-free target resolution** (`HANDOFF.md` §5.2). Today the fully-live `--classify` path
   *structurally cannot* solve a name-absence ticket — measured twice, `UNRESOLVABLE-SELECTOR` both
   times, in 21.5s and 28.7s (`HANDOFF.md` §4). Since name/label tickets are the highest-volume class
   (`ARCHITECTURE.md` §1), this is a v2 blocker for unattended operation, not a nicety.
3. **The learning ledger + skills** (`LEARNING.md`, L0–L3 / S0–S1). Note `LEARNING.md` §6's own
   sequencing rule: *"A/B harness first, features second ... or improvements will be vibes."*
4. **The remaining 22 ACT rules.** `ROADMAP.md` §Phase 4: *"None has a Gate 0 template, so none can be
   verified"* — each needs *"a bespoke check first, then a transform — and the check is the larger
   half."*
5. **Multi-tenancy** (`ARCHITECTURE.md` §10, deliberately deferred; §13.3 says decide before Phase 3).

### 5.3 Refuse explicitly — refusal is a feature, and the repo already treats it as one

`ARCHITECTURE.md` §2 states it in the system diagram itself: *"Refusing is the feature: a rule the
gates cannot decide never gets an invented check."* Keep every one of these, and put them **on the
marketing page**, not in a footnote:

| Refused | Why | Source |
|---|---|---|
| **Missing alt text** | The single most common failure in the wild, and it stays human — *"ground truth is in pixels; a wrong 'decorative' call silently hides real content"* | `CLAUDE.md` §Traps; `ROADMAP.md` §Phase 4 |
| **Auto-merge, of anything** | Even the deterministic contrast codemod never auto-merges | `decisions/0003` §1; `ROADMAP.md` §Phase 4 |
| **Real NVDA / JAWS / VoiceOver in the loop** | 393 of 395 (99.5%) ARIA-AT priority-1 assertions are satisfiable without a real AT | `CLAUDE.md` §Constraints; `decisions/0003` §3 |
| **Page-scoped success criteria inside the fix loop** (2.4.1, 2.4.2, 3.1.1, 2.4.5, 1.4.10, 1.3.2) | Not properties of any component; detectable and draftable, never iterated | `ARCHITECTURE.md` §1 |
| **RAG / vector store / embeddings / agent framework / fine-tuning** | Retrieval is dictionary lookup by key; similarity search makes the eval non-reproducible | `CLAUDE.md` §Rules; `PLAN.md` §12; `LEARNING.md` §7 non-goals |
| **Coverage claims for rules with no oracle** | Writing transforms for the 22 untemplated rules *"would produce code that can never reach PR-READY"* | `ROADMAP.md` §Phase 4 |
| **Retrying an `INCONCLUSIVE`** | Routes to a human, never to a retry, *"so infrastructure failure can never be laundered into a FAIL"* | `ARCHITECTURE.md` §5 |
| **Coupling to the host's existing e2e suite** | Their infra flake gets attributed to the bot and destroys precision-at-merge | `CLAUDE.md` §Rules; `PLAN.md` §9 |

**The refusal vocabulary is already a product surface and should be treated as one.** `PHASE5.md`
§Results defines **13 named escalation causes** — `NO-KEY`, `UNRESOLVABLE-SELECTOR`, `GATE0-REFUSED`,
`CRITERION-MISMATCH`, `SUBSTRATE-UNAVAILABLE`, `BASELINE-DID-NOT-REPRODUCE`, `FIX-REFUSED`,
`OUT-OF-SCOPE`, `PATCH-NOT-APPLIED`, `FIX-DID-NOT-VERIFY`, `VACUOUS-PASS`, `REGRESSION-DETECTED`,
`REGRESSION-NOT-MEASURED`. A customer dashboard whose primary chart is *"why the bot declined,"*
ranked, is more defensible and more useful than one whose primary chart is fixes shipped — and it
directly implements `PLAN.md` §7.3's rejection of throughput metrics.

**Two refusals I would add**, because the repo has the evidence but not yet the rule:

1. **Refuse to claim a fix is complete when the substrate cannot see all its sites.**
   `COMPLETENESS.md` §5: *"A generously-scoped spec verified against a narrow substrate is exactly as
   incomplete as a narrow spec, and the verdict looks identical."* `DMSMVR-4569`'s human fix touched
   **4 files**; the component harness sees one. The live-Apex run hit exactly this — *"the contacts
   summary page renders only 2 of the 4 affected modules — 2 of the model's 4 label fixes were
   oracle-verified, 2 verified by inspection only"* (`HANDOFF.md` §5). The PR body must say which
   sites were verified and which were not, in the same voice as the existing `## Test hooks / NOT
   CHECKED` line.
2. **Ship the tooling-false-positive abstain class before general availability.**
   `UNIQUE-CASES.md` §1.4 documents *correct* APG markup that axe flags — `aria-activedescendant`
   scroll regions, framework focus sentinels (Fluent/Tabster), hover-contaminated scans, plus **10
   pinned live axe FP issues**. Today a G1 violation reads as a real defect. `LEARNING.md` §4 already
   names this as a build item: *"a bot that 'repairs' correct markup is the worst output it can
   produce."* The Rung B hunt confirmed it empirically — three of the bot's own pattern keys *"would
   have FAILED this correct widget"* (`HANDOFF.md` §5). **This is a GA blocker, not a v2 nicety**,
   because it is the failure mode that would make a specialist publicly recommend against the tool.

### 5.4 Two things the MVP cannot ship without, and one of them is not built

- **Authenticated substrates.** `DEMO.md` §"What the demo does not show": *"`PlaywrightSubstrate`
  calls `newContext()` with no options, so it carries neither a stored session nor an ignored TLS
  error."* `DEFECTS.md` §D7 ("the substrate cannot carry auth") is the open defect. Every enterprise
  app is behind a login. Until this ships generically, "verify a live app" is a demo, not a feature —
  and `DEFECTS.md` §D7's own fix direction sets the bar: *"Treat the stored session as a credential:
  never log it, never write it into a spec, and never include it in a `specId`."*
- **The stale-session failure mode must stay loud.** `DEFECTS.md` §D15 records the most instructive
  failure in the repo: an expired session redirected to an OAuth login **that returns HTTP 200**, and
  the run *"measured the login form for all twelve steps."* A tool that confidently reports on the
  wrong page is worse than a tool that errors. The fix (`SUBSTRATE-UNAVAILABLE` at step 4 —
  *"Nothing about this ticket has been measured"*) is exactly right and should be showcased, not
  buried.

---

## 6. Riskiest assumptions, ranked, with the cheapest experiment for each

Ranked by *product-killing potential × cheapness of the disconfirming test*.

**R1 — "A reviewer will accept a bot-authored a11y PR quickly enough to be worth it."**
Evidence: **none**. Zero PRs opened (`HANDOFF.md` §1). The 30-second target (`ARCHITECTURE.md` §11) is
an aspiration. Counter-signal already in-repo: model patches get a *stricter* review because
`findTestReferences` declines to scan them, so their PR body reads `## Test hooks / NOT CHECKED`
(`HANDOFF.md` §5) — and **5 of the 10** real historical fixes needed a lockstep test-selector update
(`COMPLETENESS.md` §4).
**Cheapest experiment (½ day):** take the three Rung-A review branches that already exist locally
(`wcag/DMSMVR-4196-…`, `-4569-…`, `-5192-…`, `HANDOFF.md` §5), open them as **draft** PRs on a real
repo, and stopwatch two reviewers. n=3, one afternoon, and it either validates or kills the economic
case.

**R2 — "Coverage on an unseen backlog is materially above zero."**
Evidence is contradictory *and the contradiction is measurable*. 10/10 on the training set;
**0 fixed / 5 refused** on the only uncontaminated live hunt (`HANDOFF.md` §5, Rung B). But that hunt
ran through a runner wiring only **4** gates where the MCP server wires **8** — `runTicket` at
`run.ts:378-383` vs `gatesFor` at `operations.ts:440` — so *"Any G1/G7/ARIA-AT/simulator-dependent key
currently dies at step 5"* (`HANDOFF.md` §5, "THE BLOCKING FINDING"). At least one of the five (the
`act:afw4f7` contrast case) was this bug: the same spec through the 8-gate set returns **FAIL 3.91:1**,
and a transform for it already exists.
**Cheapest experiment (1 day):** fix the wiring, re-run the identical five synthesized tickets, report
the delta. Same tickets, one variable — the A/B discipline `LEARNING.md` §6 already mandates.

**R3 — "Accuracy transfers between codebases well enough that onboarding is not a services
engagement."**
The repo says outright it does not: `PLAN.md` §7.2 — *"accuracy does not transfer between codebases. A
95% precision-at-merge in repo A says almost nothing about repo B."*
**Cheapest experiment (1–2 days, no fixing required):** run *only* Gate 0 compile-rate over the closed
a11y tickets of two more repos with different stacks. Coverage is the ceiling metric (§4.2); measuring
it needs no harness, no model and no PR.

**R4 — "Hosts can supply a component harness."** `ARCHITECTURE.md` §1 calls it *"adoption gate #1"* and
estimates *"roughly a day's work per framework"* — an estimate made by the author, never tested on a
repo the author does not control. It also carries a hard requirement: *"it must mount inside the
host's real theme/style context"*, or contrast results are silently wrong.
**Cheapest experiment (1 hour, zero code):** ask three candidate repos two questions — do you have
Storybook (or equivalent), and does it mount inside your real theme provider? `NEXT.md`
§"Decisions that need you" already poses exactly this for `sv-mosaic` and it is still unanswered.

**R5 — "The design system is the right first adopter."** `BACKLOG-TRIAGE.md` §"What to change" says
*"Make sv-mosaic the first adopter, not Apex. The tickets say so themselves."* But `ROADMAP.md`
§"What is broken" records that **`sv-mosaic` is still not checked out**. The repo's own recommended
first adopter has never been examined, and `ROADMAP.md` §Phase 6 flags a real tension: mosaic is *"the
right place to fix ... and the wrong place to auto-merge, because a bad merge into a shared design
system breaks every consuming app at once."*
**Cheapest experiment (2 hours):** clone it; check for a harness; count MOS tickets with traceable fix
commits. That also produces the held-out set §4.5(2) needs.

**R6 — "Backlog size justifies the spend."** `BACKLOG-TRIAGE.md` §"What is actually there": *"The
deck's numbers do not reproduce."* 148/60 under `wcag`, 1,048 under broader labels, 4,641 under
free-text — *"The addressable backlog is a labelling decision, not a fact."*
**Cheapest experiment (2 hours):** settle the label taxonomy with the a11y owner and re-derive. Any
sizing built on the old number is fiction.

**R7 — "Model-authored patches are reviewable."** Round-16 finding 1 (`HANDOFF.md` §5): the model
*"systematically corrupted whitespace at three sites ... same sites across two independent runs"* inside
JSON-escaped full-file content — **semantically inert in TS, so no gate sees it.** The `4569` review
branch deliberately retains it as the reviewer's first real catch.
**Cheapest experiment:** it is already designed — a whitespace-only-hunk guard in `fix-agent`. Build
it, then re-run the same two tickets and diff.

**R8 — "A green gate means the fix is right."** It means the asserted property holds. The
`Add Approval` / `Add Activity` near-miss passed every gate with the wrong word
(`eval/phase2/RESULTS.md`), and `edgecases.md` §"Icon inside a button" shows the mitigation is a
*refusal*, not a better check: *"if the signal is missing, the transform refuses rather than
guessing."*
**Cheapest experiment (2 hours, no code):** hand 20 already-generated bot diffs to an a11y specialist
blind, and ask only *"would you have written this?"* That produces the §4.6 semantic-correctness
baseline and doubles as the R1 reviewer-time measurement.

**R9 — "The substrate story survives contact with a real app."** `DEFECTS.md` §D7: no auth, no
`storageState`, no `ignoreHTTPSErrors`. `DEFECTS.md` §D15: an expired session silently measured a
login page through all twelve steps. `ARCHITECTURE.md` §1 additionally requires the harness to mount
*"inside the host's real theme/style context"* or contrast results are wrong.
**Cheapest experiment (1 day):** point the current substrate at any authenticated staging app and see
what it reports. This is a one-person, one-day test of whether the product works outside a fixture.

---

## 7. Risks that are not engineering risks

### 7.1 Legal and liability

Automatically changing accessibility code creates two distinct exposures, and the repo has already
built the mitigation for one of them without framing it as legal work.

- **The claim-inflation risk.** If a customer reads "PASS" as "conformant," a bot verdict becomes an
  implied conformance representation. `PLAN.md` §8 has the exact disclaimer — *"a green gate is
  evidence of AA compatibility, not a conformance stamp"* — but it lives in a plan document, not in
  the PR body or the CLI output. **Action: put that sentence in the generated `pr.md` and in
  `wcag --help`.** It is a one-line change with disproportionate legal value.
- **The discoverability risk. OUTSIDE THE REPO / SPECULATION:** in a dispute, per-run artifacts
  (spec, gate results, AX snapshots, `verifierVersion`, escalation reasons — `ARCHITECTURE.md` §11)
  are exactly the kind of record that gets subpoenaed. This cuts both ways: an escalation record
  saying "the bot refused; a human must decide" is *good* evidence of a diligent programme; a record
  of a PASS on something later found non-conformant is bad. Retention policy is therefore a product
  decision, not an ops one, and no document addresses it.
- **The liability firewall is the never-auto-merge rule.** `ARCHITECTURE.md` §7 gives the bot *"No
  merge permission, ever"*, and `decisions/0003` §1 makes it a product decision with a named reversal
  condition. A human employee merges; the vendor supplies evidence. Do not weaken this for a
  throughput number — and note the repo already resisted that trade once (`PLAN.md` §7.3: auto-fix
  rate *"rewards recklessness"*).

### 7.2 Trust, and the "never auto-merge" principle

The principle is correct and load-bearing, but its *cost* is stated honestly in `decisions/0003` §1:
*"Every model-authored fix pays for a human review cycle even after clearing every gate ... there is
no volume discount."* That means **the product's economics are bounded by reviewer throughput, not by
bot throughput** — which is why §4.2's reviewer-time metric is not a nice-to-have.

The trust asset is the PR body. `DEMO.md` §2 shows what it already contains: a verification table, a
**revert proof**, a G5 regression count ("67 of 88 elements outside the intended change watched,
clean"), and the provenance line. That artifact is the product's differentiator far more than the
fixer is.

The trust liability is silent inconsistency. `HANDOFF.md` §5's blocking finding — the runner wiring
4 gates while the MCP server wires 8 — produced a **mislabelled escalation**
(`BASELINE-DID-NOT-REPRODUCE` on a substrate measured healthy). A reviewer who catches the bot
misreporting *why* it gave up will discount every other claim it makes. Correct labels matter more
than coverage.

### 7.3 Privacy — the sharpest under-managed risk

Three separate accumulations of customer source code, currently protected by one accident: there is
no git remote.

1. **The eval set is committed proprietary code.** `COMPLETENESS.md` §"Eval set": *"`tickets/*.json` is
   internal Jira prose and `cases/*.diff` is proprietary Apex source. Both are committed because the
   eval set *is* the evidence."* And the self-aware trigger: *"If a remote is ever added, that is the
   moment to decide whether these move to a private store; do not let it happen by default."*
   **That moment is the first thing that happens when this becomes a product.**
2. **The learning ledger will embed source fragments.** `LEARNING.md` §2: *"records embed fragments of
   the target repo's source. For Apex that is company code in a bot repo — fine locally, a real
   question the moment a remote exists."* §8 decision 2 already names the cross-tenant hazard:
   *"Apex's source must not leak into another tenant's prompts."* §7 non-goals: *"no cross-repo ledger
   sharing until the privacy question in §2 is answered."* Good — but L0 is being built now, so the
   answer is needed now, not at L3.
3. **SPECULATION, and I believe it is the biggest procurement blocker:** the "no LLM SDK, no
   credential in this repo" property (`ROADMAP.md` §Phase 5; `DEMO.md` §5) is an elegant *security*
   property — Cursor owns the credential — but it is **not** a data-residency property. When the model
   fallback fires, the customer's source leaves for a third party the customer did not choose. Roughly
   3 in 10 tickets take that path (`decisions/0003` §2). No document says this out loud. Any regulated
   buyer will ask in the first security review, and the honest answer today is "we don't control that
   boundary." **Action: name the model provider as a configurable, disclosed sub-processor before the
   first design partner, not during their security review.**

**Also a security risk, not just privacy:** ticket prose is untrusted input to a system with repo
write access. Round 15 found a Jira `{code}` macro breakout letting links/mentions render live, raw
ticket prose reaching `gh pr create --title` with embedded newlines, an unvalidated `ticket.url`, and
model-authored strings rendering as live markup in Jira comments and PR bodies (`HANDOFF.md` §3,
findings 4/5/7). The mitigations landed — prose is fenced as data (`LEARNING.md` §5.5: *"the ledger is
data, never instructions"*). Keep this as a named, documented threat model; enterprise security review
will ask, and "we found and fixed four of these in one round" is a *stronger* answer than silence.

### 7.4 Reputational adjacency to overlays

**OUTSIDE THE REPO.** The risk is not that a technical buyer confuses the two — a diff is obviously
not injected JavaScript. The risk is **channel contamination**: the a11y specialist community (who are
gatekeeper **B** in §2) has spent years fighting automated-remediation claims, and "AI fixes your
accessibility automatically" is the exact sentence that triggers their immune response. Three
mitigations, all already true of the product:

1. Never say "automatically fixes." Say **"opens a reviewed pull request and proves the defect is
   gone."**
2. Lead with the refusals (§5.3). A vendor that publishes "we will not touch alt text, because ground
   truth is in pixels" (`CLAUDE.md` §Traps) is instantly legible as *not* an overlay.
3. Publish the calibration methodology. `CALIBRATION.md` — including *"the ACT corpus is structurally
   blind to almost every defect rounds 6-8 fixed"* and *"treat a green calibration after a review
   round as 'no regression', never as 'verified'"* — is the most credibility-generating document in
   the repo, precisely because it argues against its own headline number.

### 7.5 Dependency and supply-chain risk on the oracle itself

The oracle's differentiation rests on third-party artifacts the product does not control, and two of
them carry real exposure:

- **The Virtual Screen Reader is stale.** `BUILD.md` §I.2 records it at **0.32.1, last released May
  2025 — "~15 months stale."** G3 (announcements) is one of the nine gates and one of the two the
  calibration corpus **cannot exercise at all** (`CALIBRATION.md` §"What this does and does not
  establish": *"Does not exercise G3 or G4 ... the largest remaining hole in the figure"*). A
  differentiating gate that is both unvendored-upstream-stale and uncalibrated is a concentrated risk.
  Mitigation is cheap and already precedented: `aria-at-data` *"vendors rather than fetches at
  runtime"* (`ARCHITECTURE.md` §9). Do the same for VSR, and say so in the security review.
- **axe is imported, not restated — correctly — but its false positives become yours.**
  `UNIQUE-CASES.md` §1.4 pins **10 open axe FP issues**. When axe is wrong, the bot inherits the
  wrongness and, without the tooling-FP abstain class (§5.3), converts it into a code change. The
  strategic phrasing from `UNIQUE-CASES.md` §7: *"Tool failure ≠ WCAG failure."*
- **ARIA-AT is pinned to a commit and upgrading is "a deliberate, reviewed act"** (`ARCHITECTURE.md`
  §3). Good. Make it a documented release process, because an unreviewed corpus bump silently changes
  every verdict — the `verifier_version` mechanism in `ARCHITECTURE.md` §8 exists precisely for this.

---

## 8. Phased rollout, with gate criteria

The repo already contains a rollout ladder (`HANDOFF.md` §5) — Rung A replay/no-writes → Rung B
read+journal → Rung C write-back. That is the *technical* ladder. Below it sits inside the commercial
one.

### Phase I — Internal dogfooding (now → gate)
**Scope:** one repo the founder controls. Rungs A and B. Codemod path only for the first cohort; model
path behind a flag.
**Status:** Rung A executed 2026-08-13 — **3/3 PR-READY, 0 escalations**, local branches never pushed
(`HANDOFF.md` §5). Rung B executed the same evening — **0 fixed / 5 refused / 0 wrong outcomes**, with
the classifier at **5/5 agreement with expert triage**, including refusing a trap case unprompted.
**Exit gate to Phase II — all four:**
1. Gate parity fixed and Rung B re-run (R2), with the escalation labels correct.
2. **≥10 real draft PRs opened** and reviewed by a human other than the author, with failure-mode
   labels recorded (`ARCHITECTURE.md` §6 already specifies this table; it does not exist yet).
3. Median reviewer time-to-decision **≤10 minutes**, with the 30-second target as the stretch.
4. Zero false-PASSes reaching a merge; any instance triggers the post-mortem + permanent regression
   case (`ARCHITECTURE.md` §11).

### Phase II — Design partner (one host, not the founder's)
**Scope:** MVP as defined in §5.1 — MCP + CLI + codemods + replay benchmark. Tracker `file`, scm
`patch-out` (`ARCHITECTURE.md` §3) so the partner needs no credentials wired on day one.
**Onboarding is the product:** run `wcag-bot baseline --closed-tickets` first and hand them *their*
number (`PLAN.md` §7.2). If their repo cannot support the harness, tell them so and sell them the
degraded mode honestly (`ARCHITECTURE.md` §1: *"Degrading capability rather than degrading accuracy is
the point"*).
**Exit gate to Phase III:**
1. **Precision at merge ≥95% over N≥30** on the partner's repo (`PLAN.md` §7.3). Per-host, not
   pooled — pooling across hosts would be the exact marketing claim `PLAN.md` §7.2 forbids.
2. Coverage measured on a **held-out** set, not the set that shaped the templates.
3. False-PASS **<2%** sustained; regression rate **0%**.
4. A named a11y specialist at the partner will say, on the record, that the PRs are worth reviewing.

### Phase III — General availability
**Scope:** Mode 2 (CI status check) and, only where earned, Mode 3 (service + orchestrator).
Multi-tenancy decided before this point (`ARCHITECTURE.md` §10, §13.3).
**Gate for turning on *anything* unattended:** Phase 6's bar — **≥50 merged PRs at ≥98% acceptance,
per rule class**, plus automated revert on the rollback path, component-scoped rules only
(`ROADMAP.md` §Phase 6). And per `ROADMAP.md`'s own recommendation: *"fix in mosaic, graduate
direct-merge in a leaf app first."*

**A note on sequencing that the repo earned the hard way:** `ARCHITECTURE.md` §12 — *"The temptation
will be to build the fix agent early because it demos well; building it before the oracle is
calibrated is exactly how you reproduce the published null result with no way to detect that you have."*
The commercial analogue is: the temptation will be to sell autonomy early because it demos well.
Resist for the same reason.

---

## 9. Pricing and packaging

**Partly knowable. I will separate the two halves.**

### Not knowable yet, and I would refuse to model it

Price requires a value anchor, and the value anchor requires (a) reviewer-time data that does not
exist, (b) a coverage rate on a held-out backlog that does not exist, and (c) at least one buyer
conversation, of which the repo records zero. Any ACV number today would be invented. `PLAN.md` §7.2's
rule applies to pricing as much as to accuracy: *"Any global accuracy claim is marketing, not
measurement."*

### Knowable now: three packaging *constraints* the architecture already imposes

1. **Per-seat pricing is wrong.** The user is a pipeline, not a seat. In Mode 0 the seat is Cursor's,
   not yours (`ARCHITECTURE.md` §10).
2. **Per-fix / outcome-based pricing is actively anti-aligned** — and this is the sharpest pricing
   insight the repo supports. `PLAN.md` §7.3: auto-fix rate *"rewards recklessness: the way to
   maximise it is to merge more and check less."* A price per merged fix creates a commercial
   incentive to weaken exactly the refusals that are the product (`ROADMAP.md` §0: *"the three
   escalations are the load-bearing half"*). **Do not price on fixes shipped.**
3. **Onboarding is a real, non-trivial unit of work** — the harness (adoption gate #1) plus the repo
   profile plus running the replay benchmark (`ARCHITECTURE.md` §1, §3). Whatever the model, it must
   fund a bounded onboarding engagement, or the first three customers will consume all engineering
   capacity.

### Three hypotheses to test with the design partner — labelled SPECULATION

- **H1 — Open-core, oracle-out.** Give away the MCP oracle + codemods (the developer wedge:
  *"What they do not have is a trustworthy accessibility oracle"*, `ARCHITECTURE.md` §10); charge for
  the autonomous service, the orchestrator, the ledger and the per-host benchmark reporting.
  Distribution-led; matches the fact that Modes 0/1 need no server, no database and no network beyond
  the model API. **This is my preferred hypothesis** because it converts the strongest asset (the
  verifier) into distribution rather than into a line item.
- **H2 — Platform fee per repo, tiered by mode** (plugin / CI status check / service). Aligns price
  with the capability ladder the architecture already defines and does not reward volume.
- **H3 — Programme subscription sold to the compliance/legal budget**, priced against audit-cycle
  cost rather than engineering cost, with the artifact trail (`ARCHITECTURE.md` §11) as the deliverable.
  Highest price point, and the one most at risk of the overlay association (§7.4), because it sells to
  the buyer least able to evaluate the technical distinction. **Test it last, and never with
  conformance language.**

**The one packaging decision I would make now,** because it blocks engineering rather than sales:
`ARCHITECTURE.md` §13.3's assumption is already the right one — *"single-tenant, repo-agnostic,
distributed as a package — which is the correct first move under all three shapes."* Ratify it and
stop re-opening it.

---

## 10. The single highest-value thing to do next

**Decision for this week: fix the runner/MCP gate-parity defect, then re-run the Rung B live hunt
unchanged, and publish the delta. Do nothing else product-facing until that number exists.**

### Why this and not something more exciting

The product currently has exactly **one** uncontaminated measurement — Rung B's live defect hunt on
Apex's search overlay, *"no replay, no history to copy"* (`HANDOFF.md` §5). Everything else is either
the oracle measuring itself on W3C fixtures, or the fixer measuring itself on the ten tickets it was
built from. That one clean measurement reads **0 fixed / 5 refused**.

And it is **un-interpretable**, because the instrument was miswired. `runTicket` wires 4 gates
(`run.ts:378-383`) where the MCP server's `gatesFor` wires 8 (`operations.ts:440`), so *"Any
G1/G7/ARIA-AT/simulator-dependent key currently dies at step 5"* — and at least one of the five
refusals demonstrably was that: `act:afw4f7` produced a step-5 escalation **mislabelled**
`BASELINE-DID-NOT-REPRODUCE`, while the same spec through the 8-gate set returns **FAIL 3.91:1**, a
defect for which `strengthen-text-contrast` already exists (`HANDOFF.md` §5).

This is the repo's own rule applied to its own headline: *"A number that moves is a defect in the
instrument until proven otherwise, never a law of the world"* (`ROADMAP.md` §"Rules that keep paying
for themselves"). Right now the most important number the product has is a defect in the instrument
that has been *identified and not yet fixed*. Fixing it is wiring work, likely under a day, and it
changes the meaning of the only honest capability claim the product can make.

### What the outcome decides

- **If the re-run moves to ≥2 of 5 fixed:** the 0/5 was substantially instrumental. Proceed
  immediately to R1 — open the three existing Rung-A branches as draft PRs and measure reviewer time.
  That sequence produces, within one week, the two numbers a skeptical exec actually needs: *does it
  fix unseen defects?* and *is reviewing its output cheap?*
- **If the re-run stays at or near 0 of 5:** that is the most valuable finding available, and it
  should change the product, not the messaging. It would mean the coverage ceiling — not the fixer —
  is the binding constraint, exactly as `COMPLETENESS.md` §Headline predicted (*"it caps end-to-end
  autonomy at 20% on this backlog regardless of how good the fixer, the codemods or the runner
  become"*). The correct response is to ship §5.1's MVP — oracle + codemods + replay benchmark, human
  in the editor — and shelve autonomy until coverage is bought with checks, not transforms.

Either branch is decision-ready. That is what makes it the right week's work.

### Run one thing in parallel, because it costs no engineering time

The gate-parity fix consumes an engineer. The **blind diff review** (R8) consumes only a calendar
slot: hand an a11y specialist the diffs that already exist — the three Rung-A branches plus the ten
`phase5-fallback` patches — with no context, and ask one question: *"would you have written this?"*
That single session produces the §4.6 semantic-correctness baseline, the R1 reviewer-time estimate,
and the first external opinion this project has ever had. It is the highest information-per-hour
activity available, and nothing about it depends on the wiring fix landing first.

**One thing the founder should notice about their own record.** Fifteen adversarial rounds, every one
of which found real defects in code with passing tests (`HANDOFF.md` §3), and **25 historical
false-PASSes that were all green when written** (`DEFECTS.md` §"Verification bar for every fix in
Tiers 1–2"). The repo's discipline is aimed almost entirely inward — at the instrument. The two
questions it has never asked anyone outside are *"is this fix good?"* and *"is this PR worth
reviewing?"* Those are now the binding constraints, and no additional review round will answer
either.

### The two things I would explicitly *not* do this week

- **Do not build L0/L1 of the learning ledger yet.** `LEARNING.md` §6 is right that the A/B harness
  comes first, but there is a prior objection: learning is an *authoring* improvement
  (`LEARNING.md` §0), and authoring is not currently the binding constraint — coverage and reviewer
  acceptance are. Ledger work also forces the privacy decision (§7.3) before there is a buyer to
  scope it for.
- **Do not wire a git remote and publish.** `COMPLETENESS.md` §"Eval set" names that moment as the
  trigger for the proprietary-source decision, and `HANDOFF.md` opens by noting publishing is *"a
  decision nobody has made."* Make it deliberately, with the eval set moved to a private store first
  — not as a side effect of wanting to open a PR.

---

## Appendix — evidence index for the numbers used above

| Claim | Value | Source |
|---|---|---|
| Oracle false-PASS on known-failing ACT cases | 0 / 106 | `CALIBRATION.md` §Result |
| Correctly FAILed / abstained / false-FAIL | 92/106 · 14/106 · 11/123 | `CALIBRATION.md` §Result |
| Gate 0 corpus coverage | 319/1134 = 28.1% | `CALIBRATION.md` §Result |
| Rules clean in both directions | 15 of 23 | `CALIBRATION.md` §"Which rules are actually usable" |
| Codemod transforms · decidable ACT failures handled | 17 · 38/38 (34 fixed, 4 refused) | `ROADMAP.md` §Phase 4 |
| Tests · packages | 1391 · 12 | `HANDOFF.md` §3; `docs/INSTALL.md` |
| Real tickets, fixture harness (codemod only) | 7 PR-READY / 3 escalated / 0 false PASSes | `ROADMAP.md` §1 |
| Real tickets + model fallback | 10/10 PR-READY (7 codemod, 3 model), 0 scope violations | `ROADMAP.md` §1; `DEMO.md` §3 |
| Model fix latency | 38–107s; codemods <1.3s | `decisions/0003` §2; `DEMO.md` §3 |
| Live Apex, Rung A (replay) | 3/3 PR-READY, 0 escalations | `HANDOFF.md` §5 |
| Live Apex, Rung B (uncontaminated) | 0 fixed / 5 refused / 0 wrong outcomes; classifier 5/5 vs expert | `HANDOFF.md` §5 |
| Blocking gate-parity defect | runner 4 gates vs MCP 8 | `HANDOFF.md` §5 |
| Tickets compiling to a spec (Phase 1, pre-schema-work) | 2 of 10 | `COMPLETENESS.md` §Headline |
| Human fixes that were follow-ups to an earlier a11y fix | 5 of 10 | `COMPLETENESS.md` §"humans do not achieve 100%" |
| Fixes needing lockstep test-selector updates | 5 of 10 | `COMPLETENESS.md` §4 |
| Apex tickets whose fix belongs in the design system | 20 of 24 (83%) | `BACKLOG-TRIAGE.md` §"Finding 1" |
| Backlog size under `labels = wcag` | 148 total / 60 open, 12 projects | `BACKLOG-TRIAGE.md` |
| ARIA-AT priority-1 assertions satisfiable without real AT | 393 of 395 (99.5%) | `CLAUDE.md` §Constraints |
| Adversarial review rounds · round-15 findings | 15 · 8 (all fixed same day) | `HANDOFF.md` §3 |
| Precision-at-merge / false-PASS gates | ≥95% at N≥30 · <2% | `PLAN.md` §7.3 |
| Auto-merge graduation bar | ≥50 merged PRs at ≥98%, per rule class | `ROADMAP.md` §Phase 6 |
| ACT rule triage — automatable vs not | CODEMOD 35 (38.5%) · LLM 33 (36.3%) · **HUMAN 22 (24.2%)** · DETECT_ONLY 1 | `BUILD.md` §I.4 |
| Component- vs page-scoped rules | 70 (77%) / 21 (23%); 47 automatable **and** loop-eligible | `BUILD.md` §I.4 |
| Named escalation causes | 13 | `PHASE5.md` §Results |
| Phase 3 — wrong compile keys, 10 tickets, both arms | **0** (3 abstentions; the 100% precision figure is disowned by the same file) | `PHASE3.md` §Results, §8 |
| Phase 3 statistical limit | 9/10 ⇒ 95% Wilson interval ≈ [60%, 98%]; k=1, no variance estimate | `PHASE3.md` §8 |
| Semantic near-miss (green PASS, wrong name) | 3 of 4 right; `Add Approval` vs `Add Activity` | `eval/phase2/RESULTS.md` |
| Live axe false-positive issues pinned | 10 | `UNIQUE-CASES.md` §1.4 |
| Virtual Screen Reader version / staleness | 0.32.1, last released May 2025 (~15 months) | `BUILD.md` §I.2 |
| ARIA-AT priority-1 coverage detail | 393/395 (99.5%) with AX tree + simulator; 376/395 (95.2%) AX tree alone; 38 of 40 patterns fully covered | `BUILD.md` §I.1 |
| Historical false-PASSes shipped, all green when written | 25 | `DEFECTS.md` §"Verification bar for every fix in Tiers 1–2" |
| G5 identity decision | content-addressed, not positional; no baseline ⇒ `inconclusive`, never a pass | `decisions/0002` |
| Published-research anchors used in design (external literature, not this project's measurements) | axe covers 57% of audit issues; LLM repair 25.7% fully resolved; ~30% of LLM patches add new violations; loop vs one-shot: no gain, +52% cost | `PLAN.md` §2, §Sources |

### Citation hazards recorded during research — do not quote these blind

1. **CDP-required priority-1 assertions: 78/395 vs 46/395.** `DEFECTS.md` §D5 body and
   `edgecases.md` §"Engine and oracle traps" say 78; `DEFECTS.md` §D5's closure note and §"The six
   merge seams" say 46 (the round-12 re-measurement). Two documents agree on 78; the *newer*
   measurement is 46. Avoid the number, or footnote both.
2. **Test counts are time-stamped, not interchangeable.** 749 (`DEFECTS.md` §"Verification bar",
   baseline `4b7ee9a`) · 886 (`DEFECTS.md` §Status, round 12/13) · 954 (post-Phase 4) · **1391**
   (`ROADMAP.md` §1 / `HANDOFF.md` §3, current). Cite the label with the number.
3. **`PHASE5.md`'s live-Apex section is superseded.** Dated 2026-08-12, it concludes *"No live fix was
   applied."* `HANDOFF.md` §5 (2026-08-13 evening) records 3/3 PR-READY with real source written —
   pre-adapter, local branches, never pushed.
4. **`DEFECTS.md` §D11's own header still reads "OPEN"** while its resolution subsection and the
   §Status table record it closed. Cite the resolution subsection.
5. **`PHASE3.md`'s 100% precision is disowned by `PHASE3.md`.** §Results says *"do not quote 100% as a
   rate."*
