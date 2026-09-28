# Roadmap — the one live queue

**This is the only "what's next" document in the repo.** If you find another, it is history and
says so at its top. Rewritten 2026-08-15 by merging the four queues that had accumulated
(`roadmap.md`, `roadmap-next.md`, `next.md`, `next-session.md`); the originals are in
`docs/history/` with their dates.

**The test every item here has to pass** ([north-star.md](./north-star.md)): *does it automate a
stage of the loop, or strengthen the verifier/ledger? Anything else is drift.* The operational
plan is the ten-ticket ladder in [ticket-calibration.md](./ticket-calibration.md).

**The QE denominator remains zero.** Local bot-authored fixes and source/browser review are
recorded in the dated sessions, including MOS-1910 below. They do not establish a human QE
acceptance rate. Every sequencing decision below remains provisional until that evidence exists.

---

## Now

**Native screen-reader verification — TODO, retained 2026-09-28:** capture and
qualify actual VoiceOver/NVDA/JAWS speech and cursor behavior for supported
ticket scenarios under M2/M3. This remains deferred per Shri's instruction;
merging independently verified GOAT fixes does not complete this item or
turn DOM/AX evidence into native-reader acceptance.

**Mosaic To Do campaign — 2026-09-28:** live board intake identified story-pointed
Ready tickets MOS-1906, MOS-1910, MOS-1907, and MOS-1909. Reviewed draft PRs
are open for MOS-1909 [#1016](https://github.com/simpleviewinc/sv-mosaic/pull/1016),
MOS-1910 [#1017](https://github.com/simpleviewinc/sv-mosaic/pull/1017), and
MOS-1907 [#1018](https://github.com/simpleviewinc/sv-mosaic/pull/1018), and
MOS-1906 [#1019](https://github.com/simpleviewinc/sv-mosaic/pull/1019). The dated
[campaign record](./history/evidence/2026-09-28-mosaic-todo/RESULT.md) links
ticket evidence and the bounded Goat repairs found while executing them.
MOS-1909's separate public scope check now records baseline FAIL → candidate
PASS, with native speech and full acceptance still unobserved. MOS-1910's
current-base first-invalid-field focus check also records FAIL → PASS, while
contrast and native speech remain unresolved. MOS-1907's candidate passes
narrow cell/header and host checks; its same-engine axe `region` findings lost
node identity after removal of redundant `aria-label`. Goat now carries that
as explicit blocking uncertainty rather than a new regression or a clean PASS.
MOS-1906's final shared Checkbox candidate passes the narrow name/text oracle,
description-anchor control and visible-label click; native browse-mode speech
and external consumer uptake remain unobserved. Four bounded Goat repairs
from this campaign remain local, linked from the dated record.
No draft is merged and no Jira workflow state has changed.

**Firefox resumption — 2026-09-25:** the
[execution plan](./plans/2026-09-25-firefox-resumption.md) completed. The
[dated result](./history/evidence/2026-09-25-firefox-resumption/RESULT.md)
records the reviewed pinned Firefox 153.0 launch repair for macOS 27: the
substrate gives each managed Firefox private app-data directories. The exact
engine test and 57-case Chromium/Firefox/WebKit Tab-delivery matrix passed.
The fresh full local release passed all 19 lanes with `ok:true` and
`releaseScope:"full"`, including workspace tests, five contained instruments,
and historical Mosaic host/browser replay with zero false passes. The
September 22 partial result remains the blocked baseline. MOS-1940's separate
acceptance and contrast-identity limits, native VoiceOver evidence, and QE
denominator remain unchanged.

**Reliability implementation status — 2026-09-22:** the first three priorities
from the 2026-09-21 assessment are implemented and reviewed: the release
wrapper enforces fresh machine-checked contract lanes; historical
production-caller regressions are permanent replay cases; and trusted
acceptance context is carried across the public paths. The final composed run
at `.release/final-20260922-20260922-141214` passed fresh build, source/test
typechecks, provider/docs/boundary controls, five contained instruments, and
historical host/browser replay. It remains `ok:false` and
`releaseScope:"partial"`: the only failure was the Firefox exact-engine
workspace test, which timed out and held its package task until the wrapper's
20-minute deadline. The hardened wrapper captured and cleaned only its five
descendant process groups. This is implementation/review complete but release
qualification blocked, not a green release claim. The QE denominator remains
zero, native reader evidence remains outside this claim, and configured CI has
not been run remotely. The earlier baseline and pre-fix attempts are retained
as history in `docs/history/evidence/2026-09-22-release-tooling/`.

**Reliability reassessment — 2026-09-21:** the [codebase assessment](./plans/2026-09-21-reliability-path.md)
records fresh build/typecheck success, a CLI catalogue-count test failure, and a profile-identity
interoperability gap between drive evidence and MCP adjudication. It recommends first restoring
an enforced green baseline, promoting historical production-caller failures into release checks,
and unifying trusted acceptance context. The subsequent requirement/caller and evidence-resume
work extends M1. These are proposed next changes, not completed repairs; the assessment also
recommends revisiting the older B11 decision to defer build CI.

**Draft PR review follow-up — Shri, 2026-09-17:** the
[GOAT repair plan](./plans/2026-09-17-draft-pr-accessibility-review.md) turns the supplied review
of Mosaic #1000–#1002 into acceptance cases for M1: complete section-navigation behavior,
production dialog caller coverage and safe cancellation, with separate DOM/AX/VoiceOver
evidence. The [implementation record](./history/evidence/2026-09-17-draft-pr-review/RESULT.md)
now records frozen coverage contracts, shared readiness, caller scenario execution, stronger
section/cancellation checks, and preserved #1000 controls. Four calibration instruments have
unchanged outcomes. Live Mosaic/VoiceOver qualification and automatic caller discovery remain
unperformed; the supplied reader results were not rerun and the Mosaic PRs were not changed.

**Grokbot local verification plan — Shri, 2026-09-16:** the
[handoff plan](./plans/2026-09-16-grokbot-local-verification.md) describes how grokbot can perform
remaining checks on the local computer and return evidence to GOAT. Start with a local browser
and VoiceOver capability demonstration, then compose with M1 requirement coverage and shared
acceptance, add durable waiting/resume and CLI submission, and qualify supported methods before
automatic readiness. This is a planning addition; native-reader setup has not been performed
and the existing permission deferral remains recorded. M1 and M2/M3 remain its dependencies.

**Screen-reader goal amendment — Shri, 2026-09-10:** explicitly target eliminating routine
manual screen-reader verification, including QE checks for qualified scenarios, through
source/artifact reconstruction plus independent automated reader calibration. This extends
[North Star §§1, 4, 7](./north-star.md); today's vocabulary predictions do not acquire PASS
authority. The [behavior work record](./research/2026-09-10-reader-behavior.md) records the first
implementation: an offline, version- and command-scoped comparison of captured NVDA/JAWS/VoiceOver
output, fresh JAWS payload extraction, and NVDA/WebKit/macOS resource inspection. Continue this
within **M2/M3**, alongside M1's acceptance contract: command/state-aware scenarios → automated
reader workers → held-out qualification → retire routine manual checks per supported profile.
The existing native VoiceOver permission deferral remains in effect; source analysis and public
recordings can proceed now.

**Resumed resolution — Shri, 2026-09-10:** the
[contrast resolution work](./history/sessions/2026-09-10-contrast-resolution.md) repaired
implicit axe engine selection, missing engine bytes in verifier identity, and lost operational
scan-error diagnostics. Independently reviewed source passed 72 uncached tasks and 3,317 tests
across 171 files; all four instrument outcomes are preserved. A fresh host replay of the existing
Mosaic fix proved baseline focus FAIL → candidate PASS, with no measured regression, under
exact engine/source/spec identity. Aggregate readiness remains INCONCLUSIVE: one required
Email contrast uncertainty and two anonymous contrast findings remain blocking. Fresh isolated
project suites passed 725 baseline / 729 candidate tests; two earlier reused-worktree type-test
timeouts remain recorded with unproven cause. No screenshot or target-specific exception was added.
Native AT setup and publication remain deferred.

**Initial calibration outcome — Shri, 2026-09-10, overnight:** the
[Codex calibration campaign](./plans/2026-09-10-codex-ticket-calibration.md) produced local
MOS-1910 commit `e10c23e4` through the actual bot. The focus assertion changes FAIL → PASS;
host tests and independent interaction review pass. Required-scope axe contrast uncertainty
persists identically on baseline and candidate, so overall readiness remains INCONCLUSIVE.
The final combined validation passed 72 uncached tasks and 3,295 tests after the baseline test
was made explicitly offline (DR-010). All four instrument results preserve the prior M0 outcome;
the [session report](./history/sessions/2026-09-10-codex-calibration.md) retains failed runs,
unknown test-triggered Cursor usage and final evidence. Local branches are preserved for
review; no PR is authorized. Next measurement work is to resolve that baseline
contrast limitation with independently calibrated evidence; it must not become a target
exemption. Native VoiceOver capture remains deferred by the user. Versioned NVDA/JAWS source
inspection is advisory and cannot replace actual speech evidence. M1–M5 below remains the
broader reliability plan.

**Current reliability work, 2026-09-10:** Shri requested a codebase review, stronger accessibility
and screen reader gates, and capability-based model routing. Execute the
[accessibility reliability plan](./plans/2026-09-09-accessibility-reliability-review.md) in this order:

1. **M0, first repair batch locally validated:** regression accounting, simulator traversal,
   adaptive contrast, and disclosure state/visibility corrections passed different-model review
   and 72 fresh combined tasks. The [session record](./history/sessions/2026-09-10-capability-routed-m0.md)
   retains the failed attempts and final evidence. Phase5 readiness moved from 7/10 to 6/10 because
   one fixture lacks sufficient identity evidence; calibration false failures improved from 11/123
   to 9/123, with false passes still 0/106. This is not completion of the entire reliability plan.
2. **M1, next:** strengthen regression identity evidence, require complete ticket coverage, and
   establish one acceptance service before expanding what the bot can declare verified.
3. **M2–M5, planned:** structured screen reader scenarios, offline calibration, bounded issue
   discovery, and operational completion, with the dependencies and completion conditions in the plan.

Shri's question about removing a human from the loop is addressed in the plan's
[unattended-operation clarification](./plans/2026-09-09-accessibility-reliability-review.md#unattended-operation--planning-clarification-2026-09-10).
Implement M1's complete requirement contracts and shared acceptance entry point first, then
bring queue/recovery work forward. Supported tickets may complete automatically; unresolved
evidence must produce a durable parked outcome. Native-reader claims require actual worker
observations. This planning direction does not change the current local-branch-only instruction
or authorize removal of QE/publication policy.

Astra plans and coordinates. Sol handles the verifier contract and escalated semantic work;
Terra handles browser/state implementation; Luna handles bounded changes and routine checks.
Use a different model for review and record the result as `intra-family`. This routing supersedes
the older builder assignments below for this reliability campaign. Current work is local; the
existing QE and publication gates still apply. Older dated queue statements below have not been
revalidated by this review.

**Rewritten 2026-08-16.** This queue is now the build list of
[plans/2026-08-15-batch-two-headless.md](./plans/2026-08-15-batch-two-headless.md) §4 — the live plan
for the ten fresh mosaic tickets — carried over with its own B-numbers so the two documents cannot
drift apart. It replaces a queue that listed neither B1, B3 nor B4, one of which the plan itself calls
its critical path. Measured the same day: **none of the eight build items exists.**

**The MOS-1850 gap fixes landed 2026-08-25.** Ten of the eleven items in
[plans/2026-08-25-mos-1850-gap-fixes.md](./plans/2026-08-25-mos-1850-gap-fixes.md) are built; the
eleventh (G1's *unbounded* inner loop) is bounded rather than open. That file is a fix list and is
now closed — this queue stays the only queue. What it adds to **B3** is named in its own row below:
the write-enabled seat now has a prompt builder, a bounded oracle it can run itself, and a project
profile, so B3-minimal wires existing pieces rather than inventing them.

**The first human review of a bot PR landed 2026-09-07, and it requested changes.**
sv-mosaic#998 (MOS-1914, from `wcag drive`'s first live run) drew three findings from a Mosaic
maintainer, all real, over a green oracle and a green hygiene gate — full record in
[traps.md](./traps.md#the-first-human-review-of-a-bot-pull-request--2026-09-07). The headline is
that **the oracle checks one instance and nothing in the loop asks about the class**: the fix wired
one of twenty-one field types and passed. Authoring now asks (`siblings:` in the REPORT block, an
absent answer filed as an admitted gap). **The ledger denominator is still zero** — this reviewer
sits upstream of QE, so it is not a QE verdict and must not be counted as one.

**Launch order for executing this queue (added 2026-08-22):**
[plans/2026-08-22-batch-two-launch.md](./plans/2026-08-22-batch-two-launch.md) binds B3–B8, the
B4/B5 refutation verdicts and the ticket window to the measured state, and carries Shri's open
decision list. It is a runbook, not a second queue.

| # | Item | Owner | Why it is first |
|---|---|---|---|
| 1 | ~~**B1 — the `claude-code` provider**~~ **Done 2026-08-21** — built 08-20, committed 08-21 (`2604998`) with the shared spawn seam | — | Batch two's engine does not exist. `PROVIDERS` at `packages/fix-agent/src/provider-select.ts:96` holds `cursor-agent` (built) plus `bedrock` and `anthropic-api` (both `planned`); there is no `claude-code` entry. B3's `FixerPort` needs it, and B2 and B8 are blocked behind it |
| 2 | ~~**B2 — re-measure [ADR 0005](./decisions/0005-effective-tokens.md) on the Claude envelope**~~ **Done 2026-08-21** — eleven runs; disjointness reproduces, `modelUsage` named the dollar authority, two prices corrected, and a live defect found ([ADR 0005 App. A](./decisions/0005-effective-tokens.md), [session](./history/sessions/2026-08-21-b2-dollar-authority.md)) | — | Three runs, same prompt, checking `input` and `cacheRead` are disjoint for Claude as they measured for cursor. Gates *any* before/after cost claim, so it lands before the batch, not after. **The measurement is complete; the code change it implies — `readTokens` reading `modelUsage`, so a capped abort stops recording zero spend — rides B3** |
| 3 | **B3 — wire the driver** — **built 2026-09-01, refuted `intra-family` and merged 2026-09-02. NOT run live** ([plan](./plans/2026-09-01-b3-wire-the-driver.md), [session](./history/sessions/2026-09-01-b3-wire-the-driver.md)) | Claude Code | All five phases landed on `work/B3-wire-the-driver`: the write seat has a required `--permission-mode` and a test asserting a file's bytes changed on disk; `drive.ts` consumes `renderFixBrief`, `parseReport` and `loadProfile()` instead of rebuilding them; the `FIXING ⇄ VERIFYING` edge runs a bounded round loop whose round-1 gate verdicts appear verbatim in round 2's prompt; `readTokens` reads `modelUsage` and `aggregateMetrics` keys on status rather than on a counter; and an AST call-graph guard asserts no path from `run()` reaches `PublicationPort`. **The finding that cost the most:** the diff-hygiene gate diffs `base...HEAD` while the fix brief tells the seat not to commit, so it could not fail — the loop now commits each round before gating it. **The refutation found two more real defects, both fixed:** `RoundLog` lived in memory only, so a restart began at round 1, erased the round history and overwrote round 1's transcripts — silently, and it switched off the one thing phase 3 delivers; and `git add -A` swept pre-existing dirty files into the round commit, so an honest abstention could throw a contract violation or a stray path could validate a change the seat never made. Builder `claude-opus-5`, refuter `claude-sonnet-5` — **`intra-family`**, a weaker bar than the cross-family one that found defects in six of six green-gated branches. **Still open on this row:** zero model spend has gone through `wcag drive`, so the cost numbers it exists to produce do not exist; and `RefuterPort`, `GateRunner` and `JudgmentCaller` stay typed refusals under the cursor suspension |
| 4 | **B4 — `ClassifierResult` accounting field** | cursor | Classify's model spend drops at the seam, so any run including classify reports INCOMPLETE **by design**. Batch two cannot produce a citable cost number until this closes |
| 5 | **B5 — campaign scaffolding** — `campaign/` scorecard with the §3.2 prediction block, ledger-ON wiring, tier/selection script | cursor | Small, and parallel to B3. The prediction block has to be frozen *before* T6 intake or the first scorecard grades nothing |
| 6 | **B6 — the comment + state watcher, Phase-A form** | cursor | Required by the two-gate contract itself: no interactive session can sit at a QE gate that fires days after merge. The Phase-B form (GitHub PR + Jira workflow-state polling) must exist before the first real PR opens, not before T6 |
| 7 | **B7 — ADR 0006 (the batch-two engine is `claude-code`) + the engine lines in north-star §5 and ticket-calibration §2** | cursor | The engine swap is an amendment to two standing docs, never a quiet change. `docs/decisions/` currently stops at 0005 |
| 8 | **Phase-A QE session convention agreed** | **Shri** | Human-only. "First-pass" has to mean the same thing every time or the 90% is unmeasurable. **Deferred 2026-08-22 by Shri** ([launch plan §3.4](./plans/2026-08-22-batch-two-launch.md)): fix branches stay local and he reviews manually this window; the convention waits for the next PR window |
| 9 | ~~**Review the five STABLE-5 branches**~~ **Done 2026-08-21** — 5/5 approved, zero false passes, rework drill run on MOS-1850 ([verdicts](./history/sessions/2026-08-21-stable5-review-verdicts.md), [rework](./history/sessions/2026-08-21-move-1-close-the-circuit.md)) | ~~**Shri**~~ | Human-only (Safari + VoiceOver). Until these are reviewed the ledger denominator stays zero and *everything* below is sequenced against nothing. Grades batch one, and carries the GATE A rework-loop drill |

B8 (recalibrating `DEFAULT_CALL_ESTIMATES` from measured telemetry) runs *during* the batch, off the
first two tickets, then freezes for the window — a cap that moves mid-window is a finding.

**Dropped 2026-08-16: the `wcag classify` dry-run of the "7-candidate slate."** The slate was never
written down — the phrase appears in this file and in `ticket-calibration.md` §7 and no list of seven
tickets exists anywhere in the repo. Batch two §2 replaces it with a fresh read-only intake pull of
open unblocked `MOS-*` tickets, tiered, then classified through the real seam at its own §5 triage
gate. A prerequisite nobody can execute is not a prerequisite.

## Next

**Safety work — these are live defects, not capability.**

| Item | Evidence |
|---|---|
| **`VERIFIER_VERSION` covers composition, not behaviour** (was C3a) | `packages/a11y-verify/src/standard-gates.ts:53,72` — the comment says only a change to the map or the id list must move it. Extending a gate *in place* therefore changes what the oracle decides without moving the version. That is a hole in the repo's central determinism claim, and it is independent of any criterion work |
| **`learn/FP-abstain`** — pull it out of the learning freeze and treat it as safety | 3 of the 7 `pattern:` keys would have FAILED a correct widget, plus one genuine axe false positive observed. A bot that "repairs" correct markup is the worst output it can produce. **Measured 2026-08-16: needs a rebuild, not a rebase** — its history contains all of blocked `learn/L1-recall`, its catalogue commits conflict with the merged tooltip key in five `inference` files, and its coalesce commit edits L1-only files. The L1-independent piece (the G1 pointer reset) was extracted to `main` 2026-08-16 and verified number-neutral run-vs-run on all four instruments. What remains is the five-key `tooling-fp:` family re-derived on the 34-key namespace, FN guards included — a cursor brief, per [branch-triage.md](./branch-triage.md) |
| **Turbo cache scope hole on cross-package guard tests** (found 2026-08-16) | `fix-agent`'s eval-skills-pin guard greps `eval/**`, which is outside its turbo `test` inputs — across the I1 merge it replayed a stale green while the working tree was genuinely red, and only an unrelated `a11y-verify` rebuild forced the real run that caught it. A guard that can replay stale green is a check that cannot fail, on exactly the class it defends. Structural fix: declare `eval/**` (and `probe/**`) in the guard package's turbo test inputs |
| **The degenerate node fingerprint** | Every real run collides onto one constant string, so three of the four components [learning.md](./learning.md) §1 specifies are dead. Fixing it means adding `tag` to the oracle's `summarise()`, which changes AX snapshot output — so it needs its own ticket with its own number-neutrality proof. **Blocks `learn/L1-recall` entirely** |
| **`aggregateMetrics` keys on a counter, not on `status`** (found by the B4 refutation, 2026-08-21) | `packages/runner/src/telemetry.ts` — an `unavailable` telemetry value that arrives carrying `unmeasuredSegments: 0` from an untyped boundary is read as **measured zero**, because the aggregate asks the counter rather than the `status` field the union already carries. Pre-existing; B4 deliberately did not smuggle the fix into a one-line ordering branch, and the classifier path now exposes it to a second caller. Not reproduced end to end — the refuter found it by reading, and it needs a reproduction before a fix. Same family as every other "the default is the reassuring answer" defect |
| **Class coverage is asked for, never checked** (found by the sv-mosaic#998 review, 2026-09-07) | The seat is now told to name the other implementations of the contract it changed, and an unanswered `siblings:` routes the pair to a human. **That is prompt text and an admitted gap — no gate decides it.** A gate would have to enumerate the implementations of an arbitrary contract in an arbitrary repo, which the verifier cannot decide, so this stays authoring per north-star rule 3. What could be built instead is *narrower and decidable*: for a fix that adds an attribute to a component, list the sibling files under the same directory that render a comparable control and lack it. Worth a spike only once a second ticket shows the same shape — one occurrence is not a pattern |
| **Stale `56 of 395`** (was A9) | Still live at `packages/a11y-verify/src/gates/cdp-ax-tree.ts:39` and `substrate/playwright.ts:11`; the number is 78. A wrong number in an abstention message a triager reads |
| **A7 — an ADR for what "Safari" means** | Playwright WebKit or real Safari sizes all of workstream A and half of B. One hour to decide, expensive to discover mid-build |

**Then batch two itself** — **T6 onward**, ten fresh mosaic tickets per
[plans/2026-08-15-batch-two-headless.md](./plans/2026-08-15-batch-two-headless.md), governed by
[ticket-calibration.md](./ticket-calibration.md) §§1, 3–6, 8–9. Corrected 2026-08-16: this line
used to read "T1 onward", but T1–T5 is batch one — MOS-1850, MOS-1912, MOS-1913, MOS-1917 and
MOS-1929 built, MOS-1908 abstained. All ten of batch two stay on mosaic and the apex profile-swap
pair moves to T11–T12. Runs headless on the driver **once B1–B3 wire it**, at the §9 cost target of
3–4M tokens/ticket expected, 2–3M stretch.

## Later — and only on evidence

- **B1 (VoiceOver falsifier)** — re-scope before running. Its stated N of 10 is really **7**:
  "accepted" was read as "the gates reached PR-READY", and `eval/phase5` is 7/3/0. A falsifier
  whose denominator is wrong cannot close a workstream. Keep the ≥2 known-bad controls.
- **C1 + C2 (geometry)** — the only coverage work with corpus grading, and it closes two live
  traps (`off6ek` would ship 4 false-PASSes; `78fd32` fails open in proportion to severity).
  **But its 9/9 and 8/8 figures are predictions, not measurements** — computed by running axe
  directly, not by compiling a Gate 0 spec.
- **A1–A6, A8** — real and well-specified, answering a question nothing has asked. The measured
  CDP gap is 46 of 296 assertions losing their *confirm* direction off Chromium — but Gate 0
  emits `aria-at` **zero** times, so on the product path that 46 is currently 0.
- **B3–B6, B8, B9** — the entire real-AT-only surface is 17 of 539 assertions, all one mode
  switch. The honest value is confidence, not coverage, and confidence is not the binding
  constraint.
- **C3b, C4, C5** — C3b adds 0 corpus cases, so calibration would hold at 0 false-PASS *without
  having tested it*; examine adopter markup for the two named false-FAIL risks first.
- **L1–L3, S1** — the learning stack stays frozen. Every learning claim must be a measured delta
  against a ledger-off baseline, and the count of oracle-verified outcomes on *open* tickets is
  zero. L1 additionally blocked by the fingerprint above. L0 and S0 landed 2026-08-15.
- **Clustering same-component tickets** — post-graduation only; the ladder is deliberately
  sequential so lessons land between tickets.

## Killed / declined — with the reason, so they are not re-proposed

| Item | Why |
|---|---|
| **A10** — in-page AX recomputation | Structurally the `ARIA_ROLES` defect: a second source of truth that disagreed with axe on 46 roles, every disagreement in the deleting direction. Declare it undecidable once, up front; skip the L-sized measurement |
| **B7** — JAWS licence | $1,003/yr plus an undocumented vendor API that can vanish in a point release, to strengthen an evidence channel with **zero** recorded observations, for a product with zero merged fixes |
| **B10** | Explicitly declined by [ADR 0004](./decisions/0004-platform-support.md); needs an amendment plus a Windows box no session has booted |
| **B11** — build CI | **Superseded in the current scope, 2026-09-22:** the repository now has a pinned CI/release wrapper for offline build, typecheck, tests, contract guards, contained browser checks, and retained historical replay artifacts. Native reader qualification still needs a controlled runner, and this does not change the QE denominator |
| **1.4.10 reflow** | "The gate is most confident exactly when it is most wrong." Nothing has changed |
| **Spot-check sweeps (1-in-3)** | Rejected until QE ledger rows exist; "clean track record" has a denominator of zero |

---

## Done — 2026-08-16

The branch-verification pass over the six idle branches ([branch-triage.md](./branch-triage.md), updated
in place; session report
[2026-08-16-branch-verification.md](./history/sessions/2026-08-16-branch-verification.md)):
`work/I1-variance` merged — `eval/variance` graduated with a `skills: 'off'` pin the S0 guard caught ·
`docs/expert-plans` folded into `docs/plans/expert-2026-08-14/` with history/FALSIFIED banners · the G1
pointer reset extracted from `learn/FP-abstain` and verified number-neutral (calibration byte-identical,
phase2/phase4 byte-identical, phase5 verdict-identical, all run-vs-run on one tree) · L1/L2/S1 confirmed
frozen, with the L2-contains-L1 stacking measured and recorded.

**P0 of the screen-reader plan** ([plan](./plans/2026-08-16-screen-reader-verification.md); session
report [2026-08-16-at-vocab.md](./history/sessions/2026-08-16-at-vocab.md)): `@wcag-bot/at-vocab`
ships — **NVDA, JAWS and VoiceOver** role, state, suppression and verbosity vocabulary with the
utterance projector and the C1-safe consumer API. Consumed by nothing, per the plan's own exit
condition. Verified number-neutral on all four instruments run-vs-run, twice: phase2 and phase4
diffed byte-identical, phase5 7 PR-READY / 3 escalated / 0 false PASS, calibration 0/106 false-PASS,
`pnpm test` 43/43 with both doc gates green.

**The measured finding:** adding VoiceOver **shrank** the cross-reader safe-assertion set. NVDA and
JAWS agree word-for-word on `check box`, `edit`, `graphic` and `not checked`; VoiceOver says
`checkbox`, `text field`, `image`, `unchecked`. Assertions authored from the two Windows readers
would have failed on the reader that decides the QE verdict and looked like page defects. A third
confidence axis was also forced into the model: VoiceOver's words are extracted, its *assembly
order* is inside a compiled binary, so projections are complete and unordered simultaneously.

**Blocked, cheapest first.** The VoiceOver order calibration is ~1 hr on this Mac (AppleScript
`content of last phrase`) and needs a human to enable AppleScript control in VoiceOver Utility — a
system accessibility setting. Every citation is still `recheck: pending`, so the package describes
and abstains but cannot report a defect; lifting that needs the NVDA checkout and the JAWS installer
from the external research workspace. P1 (authoring/evidence consumers) and P2 (Gate 0 emission, the
only verdict-affecting phase) are unstarted by design — P2 is sequenced behind the Next safety items
unless Shri calls it forward.

## Done — 2026-08-15

The cost ladder's entire "sequencing before batch two" list, plus the repo reorganization.

**Cost ([ticket-calibration.md](./ticket-calibration.md) §9):** per-stage telemetry · the L0
experience ledger · component dossiers · the headless per-ticket driver with budget cap and
rework caps (lever 1, ~35% of spend) · the brief template and its grounding lint · structured
JSON job/refute reports · the scripted verification sweep.

**Reorg ([plans/2026-08-15-repo-reorg.md](./plans/2026-08-15-repo-reorg.md)):** charter tracked
and tagged · 57 root markdown files swept into `docs/` with shape and link gates · workspace
manifest cleaned · Turborepo (`test` now depends on `build`, which structurally kills the
stale-`dist` trap) · branch GC with a verdict per unmerged branch
([branch-triage.md](./branch-triage.md)) · the checkout renamed to `goat`.

**Earlier:** Phases 0–5 built; A0 (a live wrong verdict, and the obvious fix would have been
wrong); B2 (the dead AT lane pinned at 0/0); the framework parsers; the portability audit.

## What is broken or limited, honestly

Read this before trusting any number above. Carried forward from the 2026-08-13 roadmap, with
each item re-checked on 2026-08-15 — the ones that had become false were dropped.

- **Assume the next review round finds more.** Fifteen adversarial rounds, every one finding real
  defects in code with passing tests. 2026-08-15 made it sixteen: **six of six** branches put
  under refutation came back with real defects, every one having reported green gates. Two of them
  had blockers that mutation testing had already "passed".
- **One ticket is not a rate.** STABLE-5 produced five sv-mosaic fixes. They are reviewed as of
  2026-08-21 and still unpushed and un-QE'd, so the ledger denominator is zero. Measured the same
  day by re-running every acceptance invocation: **three carry an oracle FAIL→PASS (MOS-1850,
  MOS-1913, MOS-1929) and two do not** — MOS-1912 returns `BASELINE-VACUOUS-PASS` because a checked
  row is unreachable through story args, and MOS-1917 returns `INCONCLUSIVE` because axe does not
  resolve `aria-describedby` ID references under `aria-valid-attr-value`. Both rest on component
  tests instead. Every bundle said so individually on 2026-08-15; nobody had added them up.
- **The orchestrator still does not dequeue anything unattended.** The driver skeleton landed
  2026-08-15 with real semantics, but it is ports and fakes — nothing is wired to the runner or
  CLI, and it spawns no process and calls no model by design.
- **Calibration cannot see G4** — `calibrate-full.mjs` never instantiates it (verified: zero
  matches). A green calibration after a G4 change means "not measured", not "safe".
- **The ACT corpus cannot see most of what review finds.** Of 1,134 fixtures, zero have custom
  elements, slots, RTL, CSS transitions, `outline-offset`, a native `<dialog>`, a modern colour
  syntax, or an accessible name needing YAML quoting. Calibration and adversarial review measure
  disjoint things; green calibration after a review round means "no regression", never "verified".
- **Keyboard verification is Chromium-only.** Firefox cannot tab past an iframe from the parent
  document; WebKit will not Tab to a button unless macOS Full Keyboard Access is on. G2b is
  Chromium-only because CDP is. Both abstain with an accurate reason rather than a wrong one.
- **The fully-live `--classify` path cannot reach PR-READY on a name-absence ticket** —
  `UNRESOLVABLE-SELECTOR`, measured twice, for a structural reason: `resolve.ts` matches a target
  by accessible name, and the ticket's whole defect is that the name is missing.

## Still open, stated plainly

- **Git remote now configured** at `origin` (https://github.com/shrishah05/goat.git). The project is also backed up at `~/wcag-bot-backups/*.bundle`.
- **CLAUDE.md has not been slimmed.** Its traps ledger (~80% of 570 lines) still belongs in a
  `docs/traps.md`. Judgment work, deliberately left for review.
- **`packages/dossier` and `packages/driver` are unwired** — delivered as ports and fakes, not
  integrated into the runner or CLI. That integration is a deliberate follow-up ticket.
- **`ClassifierResult` has no accounting field**, so classify's model call is measured at the
  seam and dropped; runs report INCOMPLETE rather than zero. Closing it needs a contract change.
  **In flight 2026-08-21 as B4** on `work/B4-classifier-accounting`; unreviewed, unmerged.
- **cursor-agent reports no cost field**, so §9's ladder is denominated in tokens; a dollar
  figure is not derivable from anything the bot can observe today. The *Claude* seat does report
  one — and as of 2026-08-21 it is understood: a list-price equivalent computed over `modelUsage`,
  not an invoice ([ADR 0005 §A.4](./decisions/0005-effective-tokens.md)).
- **The Claude seat's recorded token counts are 17%–76% low**, because `readTokens` reads `usage`
  while cost comes from `total_cost_usd`. Measured 2026-08-21. Every telemetry row therefore pairs
  a complete cost with an incomplete token count, and a capped abort records its real spend as
  `unavailable`. The fix rides B3.
