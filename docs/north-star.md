# docs/north-star.md — the mission contract

**Current campaign amendment — Shri, 2026-09-10:** the new
[Codex ticket calibration campaign](./plans/2026-09-10-codex-ticket-calibration.md) uses Codex CLI
for actual ticket execution. Astra plans; capability-routed Sol/Terra/Luna agents implement and
review, with different-model reviews labelled `intra-family`. These explicit user instructions
supersede the older engine and builder assignments in §§5 and 9 for this campaign. Real
VoiceOver calibration is deferred until Shri has the required permission; this changes the
available evidence, not the meaning of a reader PASS or QE acceptance. The mission, fail-closed
verification, local publication boundary, and QE ground-truth requirements remain in force.

**Calibrated 2026-08-15 in a two-round Q&A with Shri**, prompted by his own concern that the
project had drifted. This document is the contract. When any plan, doc, eval, or roadmap item
conflicts with it, the conflict is the finding — judge every workstream by one test: **does it
automate a stage of the loop below, or strengthen the verifier/ledger? Anything else is drift.**

---

## 1. The mission

Engineers spend their time on accessibility tickets instead of product tickets. The bot takes
that work: it pulls accessibility tickets from Jira, fixes them in whichever repo owns the
defect, verifies the fix the way QE would, and opens a PR carrying the evidence. Management's
goal is **automation of both halves — solving AND verification**: keyboard, functionality,
VoiceOver, ARIA — everything that comes under an accessibility fix.

**Screen-reader automation goal — Shri, 2026-09-10:** eliminate the need for routine manual
screen-reader verification of supported browser interactions. Understand and reconstruct how
**NVDA, JAWS, and Safari/VoiceOver** navigate browser content and produce speech, using NVDA's
source, locally available JAWS artifacts, WebKit and macOS accessibility resources, and controlled
reader observations. Model navigation commands, modes, prior state, events, speech order,
suppression and timing as well as vocabulary. The end goal includes retiring routine manual QE
reader checks for qualified scenarios, not only removing manual work inside the bot's fix loop.

Qualification is per **scenario × reader × browser × version × configuration**, with independent
held-out good/broken controls, measured false passes, false failures, abstentions and coverage.
Automated real-reader replay provides calibration and drift detection; unsupported or uncalibrated
combinations remain explicit unknowns. Source reconstruction is a prediction until independently
validated. This goal extends the autonomy ladder in §7; it does not declare today's model equivalent
to a reader. The [implementation and evidence record](./research/2026-09-10-reader-behavior.md)
connects this goal to the existing M2/M3 reliability work.

**The origin fact that sets the architecture:** the only version of this project that has fixed
real tickets QE accepted is Shri's *manual* loop — paste the Jira description, prompt an AI,
iterate a couple of times, verify with Playwright Chromium + guidepup. Meanwhile generation 3
built 1,518 tests of template machinery and shipped zero real fixes. **The working system is the
spec. The bot is that loop, automated end to end.**

## 2. The reliability contract

> Of the fixes the bot **submits**, more than **90% pass QE verification on the first try.**

- **Abstention is allowed and honest.** A ticket the bot can't confidently fix routes to
  engineers, with the reason stated. Abstentions are not failures; wrong fixes are.
- **QE is the ground truth.** Not the oracle, not the gates, not any internal number.
- **A miss costs a comment, never an engineer's fix.** When review or QE comments request
  changes, the bot itself ingests them, re-enters its fix loop, re-verifies fully, updates the
  PR, and replies. Rework rounds are ledger facts; **first-pass means zero of them.**
- **Merged is not done; QE-passed is done.** After the PR is accepted, the ticket goes to
  testing and QE's verdict lands as Jira ticket comments. A QE fail flips the ticket into its
  rework state — and the bot picks it up again unprompted, reworking via a follow-up PR until
  QE passes it or the cycle cap escalates to a human. The 90% is decided at this gate.
- **The ledger defines the number.** Every queued ticket becomes a row: attempted or abstained
  (with cause), PR, engineer verdict, QE first-pass verdict. The 90% is computed from rows,
  and the management report is generated from the ledger, nothing else.
- **The verifier's own accuracy is measured separately** — its agreement with QE verdicts.
  First calibration set: the historical tickets Shri fixed with AI that QE accepted. They are
  labeled ground truth and already exist.
- **The ledger must prove what management buys:** counted tickets closed by the bot, and
  **engineer-hours returned** = bot-closed tickets × the historical median engineer cycle
  time on accessibility tickets (mined once from Jira). The loop is shown to management
  live — after the ladder graduates, not before.

## 3. The pipeline

| # | Stage | What it does |
|---|-------|--------------|
| 1 | **Intake** | A human tags tickets (label/filter, e.g. `wcag-bot`); the bot polls that queue via the Jira API (jira.granicus.com) and pulls the full ticket. Replaces the manual paste. |
| 2 | **Triage** | Actionable or not; which WCAG criterion. Early abstentions are explained on the ticket. |
| 3 | **Locate** | Ticket → owning repo/component/page, via the project profile (§6). |
| 4 | **Fix** | **Agent-first** (§5): an LLM agent edits code with the verifier in its inner loop until green — or gives up honestly. Catalogue templates survive only as a fast path when one matches. |
| 5 | **Verify** | The product (§4). Fail-before/pass-after on the live rendered target, always. |
| 6 | **Evidence + PR** | PR written in QE's language: steps, expected vs. actual announcements, before/after verdicts. Never bot-internal identifiers. |
| 7 | **Human gates + rework loop** | For now: engineer reviews the PR **and** QE verifies with tools + VoiceOver. Their comments are not a dead end: the bot watches the PR and the ticket **through QE testing** — engineer comments pre-merge, QE's Jira verdict and rework-state transitions post-merge (a merged-then-failed ticket comes back as a follow-up PR). It re-enters stage 4 on every rework request, re-verifies, pushes, and replies — humans decide, the bot does the labor of its own corrections. Merged is not done; QE-passed is done. Gates relax per ticket-class on ledger evidence only (§7). |
| 8 | **Ledger + learning** | Outcome **and every review comment** recorded; authoring learns from both — comments are the richest calibration signal the loop produces. Verification never does (§4). |

## 4. The verifier is the product

Four planes, which are literally Shri's list:

- **ARIA** → rule checks (axe/ACT) on the rendered page.
- **Keyboard** → driven interaction: tab order, focus visibility, activation, escape.
- **Screen reader** → accessibility tree + Virtual Screen Reader + ARIA-AT priority-1 announcement
  assertions + a **source-derived verbalization model** (`@wcag-bot/at-vocab`, added 2026-08-16):
  NVDA, JAWS **and VoiceOver** rules read out of their shipped source, string tables and resource
  bundles, which render the tree the gates already read into a predicted utterance. It runs no AT
  and never will. It may annotate, abstain, or fail; it has no return shape that can produce a PASS.
- **Functionality** → the target repo's own tests still pass; the component still behaves.

Per-fix verification stays virtual — that is what makes the loop fast. Fidelity is **measured,
not assumed**: an offline harness replays fix samples under real VoiceOver (guidepup) and
back-tests the verifier against QE-decided tickets, automating exactly what Shri did by hand.

**The VoiceOver goal includes QE's routine manual work.** Nobody should need to hand-drive
VoiceOver for each qualified fix, inside or outside the bot's loop. Today QE still verifies with
VoiceOver and supplies independent ground truth (§2). We retire a manual check only after its
specific scenario/profile has earned that promotion through §7, independently measured reader
agreement and automated real-reader replay. An internal green result alone is not qualification.
Exploratory usability work and unsupported scenarios remain distinct from repeatable checks the
bot has demonstrated it can perform.

**What modelling VoiceOver actually bought — and it was not more confidence.** The first version of
the model covered NVDA and JAWS only, and it was wrong in a way that would have shipped: those two
agree word-for-word on `check box`, `edit`, `graphic` and `not checked`, so all four looked like
safe cross-reader assertions. VoiceOver says `checkbox`, `text field`, `image` and `unchecked`.
Assertions authored from the two Windows readers would have failed **on the reader that decides the
QE verdict**, and the failures would have read as page defects. Adding the third reader *shrank* the
set of phrases the verifier is allowed to assert. That is the correct direction, and it is the
argument for the model: it makes the disagreement visible before a PR does.

Two limits stay explicit. VoiceOver's *words* are extracted from shipped resources; its assembly
behavior is not yet calibrated, so projections remain unordered. AppleScript can expose speech,
but qualification needs controlled command/state traces and complete capture, not one sampled
phrase. NVDA and JAWS vocabulary citations now have mechanical rechecks; browser-bridge gaps and
uncalibrated behavior remain unknown. Narrow source-backed failure evidence does not grant a
reader PASS. The [2026-09-10 record](./research/2026-09-10-reader-behavior.md) distinguishes source,
resource and recorded evidence and notes the installed macOS/model-version mismatch.

Two invariants, both load-bearing:

- **Verification never learns; only authoring learns** (docs/learning.md §0). A verifier that
  adapted to experience would grade its own recall.
- **A false pass is a stop-the-line incident.** If the verifier said pass and a human found the
  defect alive, the campaign halts until root cause is known. The 90% rests on this.

## 5. The fixer: agent-first, verifier-gated

The fixer is an LLM agent that mirrors the manual loop: read the ticket, edit the code, run the
verifier, read the failures, iterate — then submit or abstain. Deterministic
templates/codemods are a **fast path, not the roadmap**: a matching catalogue key may take the
first attempt, and a template refusal routes the ticket to the agent instead of ending it. The
IR "vocabulary gap" (2 of 10 real tickets compile) dissolves under this rule rather than
needing a schema program: the agent does not require the ticket to compile.

The reliability guarantee lives in the verifier and the gates, never in trusting the fixer.

**One engine for the whole window** — so the learning curve measures learning, not engine
variance. **For batch two that engine is headless Claude, `claude -p`**
([ADR 0006](./decisions/0006-batch-two-engine.md), Shri's directive, re-confirmed 2026-08-22): it is
the only seat that reports a dollar (`total_cost_usd` over `modelUsage`) and the only one with a
per-call budget stop, and the whole window exists to publish a per-ticket dollar. `cursor-agent`
stays hardened and stays the engine for this repo's **own** build lane, and the provider seam stays
pluggable. It is not a claim that Claude fixes tickets better — no head-to-head has ever been run.

**Cursor is suspended and every lane runs on headless Claude**
([ADR 0006](./decisions/0006-batch-two-engine.md), Shri, 2026-08-22): solving a ticket, building
this repo's own machinery, and refuting it. Cursor returns only when per-ticket spend is
*guaranteed* under $5, which today's cap cannot give — it is a stop, not a bound.
**What that costs:** cursor was the only non-Claude path, so **cross-family refutation is
unavailable for the duration.** Refutation continues on a *different Claude model*, fresh
packet-only context, and **every verdict is labelled `intra-family`** because a same-family refuter
shares some of the builder's blind spots. That is a weaker bar than the one that found real defects
in six of six green-gated branches, and it is written down rather than smoothed over.

**Scope staging:** code-only semantics — ARIA wiring, focus management, keyboard handlers,
names from existing text — are in scope now. The judgment-heavy classes are **all in the
mission but unlock after graduation**, each through its own short supervised mini-ladder, in
checkability order: contrast/color values → meaning-bearing copy (alt text, labels) →
structural rewrites. Until then, triage abstains on them *with analysis*.

## 6. Any project, any problem

**The bot solves accessibility problems in any project.** Apex is a first-class target; mosaic
is not the mission — it is the first stop only because the push-capable clone gives us access.

Enforcement, not aspiration: **no pipeline stage may hardcode project knowledge.** Everything
project-specific — how to install and run it, where the UI under test lives (storybook story,
dev-server route), how to run its tests — lives in a per-project **profile**, and onboarding a
project means writing a profile, nothing more. Apex is profile #2, and running the same binary
against it with only a profile swap is the generality proof. The framework parsers
(.tsx/.vue/.svelte/.scss/.css/.html) already position the core for this.

**Done at the library.** A component-library ticket closes when the library merge passes QE
against storybook; products adopt on their normal upgrade cadence, and product-repo tickets
are their own tickets fixed in their own repos. The bot does not open version-bump PRs in
consuming repos — revisit only if QE practice turns out to test component tickets inside
products.

## 7. The autonomy ladder

- **Stage 0 (now):** engineer review + QE verification on every PR.
- **Stage 1:** a ticket-class with sustained ≥90% first-pass in the ledger gets a lightened
  engineer gate for that class.
- **Stage 2:** QE samples instead of testing every PR in the class, once verifier-agreement is
  measured and high.
- **Stage 3 — target:** routine manual reader checks are retired for qualified scenario/profile
  combinations. Automated reader replay, held-out controls and version-drift checks maintain the
  evidence; novel interactions, uncovered configurations and disagreements abstain or escalate.
  Promotion requires a frozen, reviewed calibration protocol with explicit coverage and error
  bounds; the ticket first-pass target alone does not establish reader equivalence.
- **Demotion is automatic:** one false pass demotes the class to stage 0.

Promotion is always per class, always from ledger rows — never from a feeling of maturity. The
end state, per management, is the fully automatic agent; every rung is bought with evidence.

## 8. Demotions and non-goals

- **The ACT fixture corpus is an instrument-regression suite** for the rules plane
  (docs/calibration.md). Its numbers are never again cited as the safety number — they exclude the
  patterns real tickets need and prove nothing about the mission.
- **Every eval enters through the real seam** a ticket enters through. An eval that bypasses it
  measures a pipeline that doesn't exist.
- **The bot never invents work.** It is strictly ticket-driven: the labeled queue is the
  boundary. Scanning products and filing its own tickets is a possible post-graduation phase —
  a roadmap idea, not the mission.
- **No capability claim without a ticket citation.** "The bot can fix X" is only sayable with a
  ledger row where it fixed X. Calibration is by ticket-solving, not assumption — the
  operational plan for this is **docs/ticket-calibration.md**.

## 9. Governance

Unchanged and standing: every code change is cursor-built, gate-verified, and adversarially
refuted by a different model family before merge (green gates alone are not a merge bar);
Claude orchestrates, specs, and adjudicates; nothing is pushed and no PR is opened without
Shri's authorization.

Operationally: the ladder runs on Shri's machine; the production home is a VM once the loop
runs unattended (the guidepup calibration harness stays on macOS regardless). PRs and Jira
comments run under Shri's account with per-action authorization for now; a `wcag-bot` service
account (GitHub + Jira) is the production identity — an org request Shri starts in parallel,
never a blocker.
