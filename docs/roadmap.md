# Roadmap — the one live queue

**This is the only "what's next" document in the repo.** If you find another, it is history and
says so at its top. Rewritten 2026-08-15 by merging the four queues that had accumulated
(`roadmap.md`, `roadmap-next.md`, `next.md`, `next-session.md`); the originals are in
`docs/history/` with their dates.

**The test every item here has to pass** ([north-star.md](./north-star.md)): *does it automate a
stage of the loop, or strengthen the verifier/ledger? Anything else is drift.* The operational
plan is the ten-ticket ladder in [ticket-calibration.md](./ticket-calibration.md).

**The headline that still has not changed: the bot has fixed zero real open tickets.** Five
sv-mosaic fixes were built and verified in the STABLE-5 run, but they are unreviewed, unpushed
and un-QE'd, so the ledger denominator is zero. Every sequencing decision below is provisional
until there is one.

---

## Now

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
| **B11** — build CI | A real want, but infrastructure for a product with a zero denominator — and `workers: 1, headless: false` means the AT lane cannot use it anyway |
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

- **No git remote.** The entire project exists on one disk plus `~/wcag-bot-backups/*.bundle`.
  Creating one publishes the repo, so it needs Shri's call.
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
