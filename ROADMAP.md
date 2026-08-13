# Roadmap — to an autonomous bot that solves a ticket completely

**Rewritten 2026-08-13**, after Phases 3–5 shipped, thirteen adversarial rounds, D1–D15 and D9's
residual, and the merge to `main`. The 2026-08-12 version described Phase 3 as "NEXT" and carried
pre-Phase-3 numbers throughout; every figure below was re-measured for this rewrite rather than carried.

`NEXT.md` is superseded. [HANDOFF.md](./HANDOFF.md) is the short entry point; this file is the long view.

---

## START HERE — first session in a new chat

**Read [CLAUDE.md](./CLAUDE.md) fully first.** Every line was paid for by a measured defect. Then
[DEFECTS.md](./DEFECTS.md) (the full D1–D15 record with evidence), [CALIBRATION.md](./CALIBRATION.md)
(runs 12 and 13 matter most), [PHASE3.md](./PHASE3.md), [PHASE5.md](./PHASE5.md), [DEMO.md](./DEMO.md).

```bash
pnpm install && pnpm build && pnpm test          # 954 tests, ~3 min
node eval/phase2/run.mjs                         # 7 SOLVED / 2 REFUSED / 1 FIX-REFUSED
node eval/phase5/run.mjs                         # 7 PR-READY / 3 escalated / 0 false PASSes
node eval/phase4/verify-transforms.mjs           # 38/38 decidable ACT failures; non-zero exit on regression
cd packages/a11y-verify && node scripts/calibrate-full.mjs   # ~4 min
#   Run it TWICE and diff the two reports. They are byte-identical, so any move is a finding.
#   Comparing one run against a number in a file is what hid D11 for eleven rounds.
```

**On `main` as of 2026-08-13** (`c783659`, a `--no-ff` merge of 38 commits). No remote exists; nothing is
published. `eval/phase5/results.json` and `derived/calibration-full.json` **used to** churn on every run;
both are now reproducible (verified byte-identical across two consecutive runs each), so commit them and
treat any diff as a finding. See HANDOFF's housekeeping note — the cause three documents gave for the
churn was wrong, and `specId` was never part of it.

---

## The goal, and where each step of it stands

The product this is meant to be, stated as the five steps it has to perform:

| | Step | State |
|---|---|---|
| 1 | **A WCAG ticket enters the sprint and triggers the bot** | ⬜ **NOT BUILT** — no Jira adapter |
| 2 | **AI analyses the ticket** | ✅ **BUILT** — host model classifies, answer validated |
| 3 | **AI fixes the issue** | ⚠️ **DIVERGED** — 17 deterministic codemods, no model in the fix path |
| 4 | **Verify with Playwright / Guidepup and whatever else is possible** | ✅ **BUILT** — 9 gates, exceeds the brief |
| 5 | **Raise a PR** | ⬜ **NOT BUILT** — `PR-READY` is a rendered string |

**Two of five built, one deliberately changed, two never started.** Everything below elaborates
those rows; read this table first, because the rest of this document used to describe the middle of
the pipeline as though it were the whole product.

### Step 3 is the divergence, and it deserves re-deciding rather than defending

The fix path was closed to the model on measured evidence: on `DMSMVR-5192` a generated-shaped fix
that *added* a keyboard handler beside an existing one left focus escaping exactly as before **while
reporting success**. That is the failure mode of an authored patch — plausible, well-formed,
silently ineffective — and at the time there was nothing that could catch it.

**That argument is weaker now than when it was made.** The oracle since built reproduces the defect
in a real browser, re-checks after the fix, *reverts the fix and requires the defect to return*,
diffs the rest of the page for collateral damage, and has 0 false-PASSes across 106 known-failing
W3C cases. **None of that machinery cares who wrote the patch.** The expensive half of "let AI fix
it safely" is already built and measured.

So the honest statement of the gap is not "AI cannot be trusted to fix" but: *nothing yet routes a
ticket to a model for authoring, and nothing feeds its patch back into steps 8–12.* The deterministic
codemods are best understood as **the subset of fixes that need no model at all** — the safe floor,
not the ceiling.

**The shape that gets to the stated goal**, with the pipeline unchanged: at step 7, when no codemod
fits, hand the ticket plus the collected evidence to headless Cursor, take its patch, and run it
through steps 8–12 exactly as a codemod's patch is run. Fail any proof, escalate as today. It is a
second fix *provider* behind the same gate, not a new pipeline.

Three decisions are needed before that is built, and they are product decisions rather than
technical ones:

- may an AI-authored patch ever auto-merge, or does it always go to a human PR?
- is it the fallback for the 3-in-10 the codemods refuse, or the default path?
- should Guidepup drive **real** NVDA/VoiceOver? `PLAN.md` descoped the Dual-AT gate in favour of
  the Virtual Screen Reader simulator plus CDP's native tree. That was a cost decision, and it is
  reversible.

### Step 4 is the part that is ahead of the brief

"Verify with Playwright, Guidepup, whatever is possible" was the requirement, and what exists is
nine gates: axe rules, ARIA snapshot, CDP accessibility tree, contrast, behaviour/keyboard,
regression, DOM, ARIA-AT assertions, and the Guidepup Virtual Screen Reader simulator
(`a11y-verify/src/gates/simulator.ts`). Plus the vacuity guard, which is the one nobody asks for and
the one that catches a fix that "passes" for the wrong reason.

---

## 0. What "100%" can and cannot mean

Two different numbers get called accuracy, and conflating them produces an unreachable target.

**Per ticket, 100% is the only acceptable bar, and the system enforces it.** WCAG conformance is
conjunctive — labelling 9 of 10 buttons leaves the tenth user just as blocked. `collapse.ts` fails an
assertion if any matching node fails, so a 90%-complete fix returns FAIL. No partial credit, deliberately.

**Across tickets, 100% is not achievable and is not the target.** Some tickets are irreducibly judgment —
*is this alt text meaningful*. The bot must refuse those.

So: **100% correctness on every ticket the bot accepts, with a deliberately conservative acceptance
filter.** A refusal costs an escalation. A wrong merged fix costs the trust the whole system runs on.

> **The bot produces a patch only on PASS + vacuity-guarded + G5-clean.** Every other path returns a
> typed escalation carrying the evidence it collected. Seven of ten real tickets reach PR-READY and
> three escalate, and **the three escalations are the load-bearing half.**

**One correction from Phase 1, measured:** humans do not hit 100% per ticket either — 5 of 10 real tickets
were follow-up fixes to an earlier accessibility fix. Keep the bar, but state it as *stricter than human*,
not parity.

---

## 1. Where this stands (measured 2026-08-13, on `main`)

| | |
|---|---|
| Oracle false-PASS | **0 of 106** known-failing ACT cases, every run since run 13 |
| Calibration reproducibility | **byte-identical reports across six consecutive runs**; `correctly FAILed` 92/106 |
| Gates built | **G1, G2a, G2b, G3, G4, G5, G6, G7, G8** — all of them |
| Tests | **954** green (17 `aria-at-data` · 29 `assertion-spec` · 71 `gate0` · 118 `inference` · 378 `a11y-verify` · 57 `mcp-server` · 88 `runner` · 179 `codemod` · 17 `cli`) |
| Real tickets, fixture harness | **7 PR-READY / 3 escalated / 0 false PASSes** |
| Real ticket, **live Apex** | DMSMVR-4196 → **PR-READY**, three runs across two sessions |
| ACT corpus, Phase 4 transforms | **38 of 38** decidable failures handled — 34 fixed, 4 correctly refused |
| Gate 0 | 23 `act:` + 7 `pattern:` templates; 28.1% of the ACT corpus |
| Inference | 33-key namespace incl. 3 `abstain:` keys. **No LLM SDK, no credential** — host-as-classifier |
| Adversarial rounds | **13**; D1–D15 plus D9's residual, all closed. [DEFECTS.md](./DEFECTS.md) |
| Not built | **Jira adapter · PR/SCM adapter** · 22 rules with no oracle to verify them · direct merge |

**The oracle, the compiler, the classifier, the fixer and the runner are all built.** What is missing is
reach (transforms) and the two ends of the loop (adapters).

---

## Phases 0–2 — DONE

- **Phase 0** — repo committed, 33 unscoreable cases recovered, `verify()` validates its spec.
- **Phase 0c** — calibration passes and has stayed passing. [CALIBRATION.md](./CALIBRATION.md).
- **Phase 1** — the completeness instrument. Measured that **only 2 of 10 real tickets compiled to a spec
  at all**, which redefined Phase 2. [COMPLETENESS.md](./COMPLETENESS.md).
- **Phase 2** — closed the vocabulary gap (5 new behaviour scenarios, `mustExist`, G8), built a
  deterministic fixer, and ran the 10 tickets end to end. [eval/phase2/RESULTS.md](./eval/phase2/RESULTS.md).

---

## Phase 3 — ticket prose → rule id + selector · **BUILT**

`packages/inference`. A 33-key namespace, 3 of them explicit `abstain:` keys, validated against a
catalogue. **The model-shaped step belongs to the host** (PHASE3 §6): the editor's model answers,
`inference` validates, and the runner takes a validated answer or escalates `NO-KEY`. There is no LLM
SDK in this repo and no credential — that is a design decision, not an omission.

**The remaining gap is statistical, not functional.** Phase 3 is **k=1 with no variance estimate**, and
PHASE3 §8 already argues that 10 tickets cannot support a precision *rate* regardless of how it is
computed. Either widen the ticket set or restate the claim as what it is: an existence proof over ten
cases, not a rate.

**Abstention is preferred to a guess**, and this is enforced rather than encouraged: a misidentified rule
produces a confident fix to the wrong problem, the worst output the system can produce.

---

## Phase 4 — codemods over the clean slice · **17 transforms · EVERY DECIDABLE RULE COVERED**

`packages/act-corpus/data/derived/codemod-backlog.json` ranks 35 rules by frequency × ease. Thirteen
of them now have a transform, and — the number that actually matters — **no remaining backlog rule
has a Gate 0 template.** Coverage here is bounded by the oracle, not by transform-writing effort.

**Batch 1** — driven by the ten real Apex tickets: `insert-skip-link`, `apply-roving-tabindex`,
`focus-region-on-open`, `name-card-icon-buttons`, `name-toolbar-actions`, `strip-generic-aria-label`.

**Batches 2 and 3, added 2026-08-13** — selected on one criterion: Gate 0 already had a template, so
the shipped oracle can decide the rule and the W3C ACT corpus supplies labelled fixtures. Every one
is verified against markup the ACT maintainers themselves marked `failed`, never against a fixture
written by whoever wrote the transform.

| transform | ACT rule | SC | corpus cases |
|---|---|---|---|
| `allow-viewport-zoom` | `b4f0c3` | 1.4.4 | 4 fixed |
| `set-html-lang` | `b5c3f8` + `bf051a` | 3.1.1 | 8 fixed |
| `hide-focusable-from-aria-hidden` | `6cfa84` | 4.1.2 | 5 fixed |
| `strip-invalid-role` | `674b10` | 1.3.1 | 2 fixed |
| `strip-undefined-aria-attrs` | `5f99a7` | 4.1.2 | 2 fixed |
| `remove-meta-refresh` | `bc659a` | 2.2.1 | 4 fixed |
| `drop-broken-headers-attr` | `a25f45` | 1.3.1 | 4 fixed |
| `strip-aria-not-permitted` | `5c01ea` | 4.1.2 | 2 fixed |
| `restore-focus-indicator` | `oj04fd` | 2.4.7 | 1 fixed |
| `wire-existing-label` | `e086e5` | 4.1.2 | 4 correctly refused |
| `strengthen-text-contrast` | `afw4f7` | 1.4.3 | 2 fixed |

**38 of 38 decidable corpus failures handled correctly** — 34 fixed and oracle-confirmed, 4 correctly
refused. Ten further cases are declared pre-existing oracle abstentions and counted neither way.
`node eval/phase4/verify-transforms.mjs` runs it and exits non-zero on any regression.

Three properties of that harness are worth keeping:

- **A refusal only counts as correct when it was declared in advance** (`mustRefuse`). Accepting any
  refusal as "working as intended" would make the harness unable to fail. An *unexpected* fix on a
  declared-refusal case fails the run too — that is the direction that catches a transform inventing
  content.
- **Abstentions are declared, with the measured reason.** All ten were already INCONCLUSIVE before
  this work. A NEW abstention still fails the run rather than being absorbed as noise.
- **A removal fix can make the rule inapplicable** — delete the only element carrying a bad `role`
  and axe has nothing left to evaluate, so the verdict is INCONCLUSIVE rather than PASS. The oracle
  is right, so those are confirmed by a second G8 `dom` assertion built from the transform's own
  `attributeChanges`, where absence is a FAIL and never an abstention.

**Two findings the corpus produced that a self-authored fixture would have hidden:**
`maximum-scale=yes` is a real failure (an unparseable scale is not "no limit"), and a CSS comment
sharing a declaration segment made `restore-focus-indicator` refuse a case the oracle had just
reproduced.

### Why the remaining 22 are not simply more of the same

**None has a Gate 0 template, so none can be verified.** Five are in `KNOWN_ENGINE_GAPS` — templates
that were *removed* after calibration measured them producing false-PASSes (`6a7281`) or never firing
at all (`e6952f`, `3ea0c8` delegate to axe's `duplicate-id`, which axe ships **disabled**; `307n5z`
and `d0f69e` report every credited case inapplicable or incomplete). Writing transforms for those
would produce code that can never reach PR-READY: the runner cannot reproduce a baseline the oracle
will not decide, so every run escalates at step 5.

The other 17 never had templates. Each needs **a bespoke check first, then a transform** — and the
check is the larger half. Building the transform first would be claiming coverage the system does not
have, which `templates.ts` records as the actual defect the last round corrected.

Two carve-outs stand: `strengthen-text-contrast` always changes a visible brand colour, so its diff
goes to a PR with design sign-off and never auto-merges; `23a2a8` (missing alt text) stays human,
because ground truth is in pixels.

## Phase 5 — steps 1, 3 and 5 of the goal · **THE MIDDLE IS BUILT; BOTH ENDS AND THE AI FIX PATH ARE NOT**

`runTicket` is PHASE5 §0's twelve steps as **ordinary control flow** — no agent framework, no
retry-until-success. Every step that cannot proceed returns a typed escalation carrying its evidence.
The write boundary (`checkScope`) runs at step 8, before anything touches disk. `packages/mcp-server`
and `packages/cli` are the shipping form: 5 MCP tools, and `wcag` on the command line.

**What is genuinely missing is both ends of the loop, and this is now the largest gap in the project.**
Verified against the source: there is no Jira adapter and no PR/SCM adapter anywhere in `packages/*/src`.
A `PR-READY` outcome today is *rendered* and nothing more — a string in the MCP tool output, exit code 0
from the CLI. So the loop in practice is:

```
GOAL:  Jira ticket ──▶ AI analyses ──▶ AI fixes ──▶ verify ──▶ PR
TODAY: human pastes ──▶ AI analyses ──▶ codemod fixes ──▶ verify ──▶ human opens PR
                ▲                            ▲                            ▲
          no adapter                  no model in the             no adapter
                                        fix path
```

Three gaps, and the middle one is a decision rather than a missing capability — see
[The goal, and where each step of it stands](#the-goal-and-where-each-step-of-it-stands).

Neither adapter is large next to the oracle work already done, and until they exist the phrase
"autonomous bot that solves a ticket completely" describes the middle of the pipeline only.

Design notes that still stand, from the original plan:

- **Trigger:** status → In Progress on a labelled ticket. In Progress usually signals *a human* started
  work — assign to a bot user or add a dedicated status, or you get collisions.
- **Refusals must transition the ticket back with a comment.** Otherwise everything the bot declines sits
  silently in In Progress and the board rots. The decline rate is **3 of 10 on the eval set and unmeasured
  in the wild** — and the wild number is the one that matters here, since Gate 0 covers 28.1% of the ACT
  corpus. Design the refusal path for "most tickets", not for three.
- **`checkScope()` already enforces the write boundary.** Wire the adapter's diff through it; do not
  reimplement.
- **A live single-instance substrate needs `deps.revertPatch`** (D9). Apex's source is hostPath-mounted
  and hot-reloads, so writing the patch destroys the baseline the vacuity guard re-reads. Without a
  reverter the run refuses rather than shipping — correct, but it means such an app can never produce a
  PR. With one, step 10 measures instead of guessing.

**Exit:** N tickets end-to-end with no human intervention, PR acceptance rate measured per rule class.

### The headless-Cursor route, checked against the code

Driving Cursor headlessly is what makes steps 1–5 run unattended, and it needs no new architecture —
`inference` was built host-as-classifier precisely so the model could be swapped. It also **keeps the
"no LLM SDK, no credential in this repo" property**, because Cursor owns the credential.

What exists already: `wcag prompt` renders the classifier prompt and catalogue, `wcag classify`
validates a returned key with a retry budget, `wcag run` executes the twelve steps, and the MCP server
speaks stdio.

```bash
wcag prompt --ticket ./ticket.json | cursor-agent -p --output-format text | wcag classify --ticket-key <id> --answer - \
  && wcag run --input ./run-input.json --fixer <module>
```

**One architectural constraint, measured rather than assumed.** There are two ways to attach a model
and only one works unattended:

- **MCP** (`wcag mcp`) — Cursor calls the bot. This is the interactive path and it works today. It
  cannot be driven headlessly from this side: PHASE3 §6 records that MCP *sampling*, the mechanism
  that would let the server ask the host's model a question, is **not implemented in either host and
  deprecated in the current spec revision**.
- **CLI** — the bot's driver calls Cursor. Inverting control this way is what a cron or webhook
  trigger needs.

So the headless pipeline uses the CLI path and the interactive demo uses MCP. That is a real fork to
choose deliberately, not to discover during integration.

---

## Phase 6 — direct merge

All remaining gates are empirical:

- **≥50 merged PRs at ≥98% acceptance, per rule class.** Rules graduate individually — button-name
  earning trust says nothing about keyboard traps
- automated revert on the rollback path
- component-scoped rules only; page-scoped never auto-merge

**One tension to decide deliberately.** `sv-mosaic` is the right place to *fix* — one component closes N
app tickets — and the wrong place to *auto-merge*, because a bad merge into a shared design system breaks
every consuming app at once. Recommendation: **fix in mosaic, graduate direct-merge in a leaf app first.**

---

## What is broken or limited, honestly

Read this before trusting any number above.

- **~~The 7/10 runs against reproduced markup, not a live Apex.~~ CLOSED.** This was recorded as *"the
  single largest gap between the demo and the product"*. DMSMVR-4196 now reaches PR-READY against the
  running app three times across two sessions, with the fix written into real React source, the defect
  reproduced after the fix was physically taken off disk, and G5 clean over 727 elements. **The largest
  gap is now the two adapters** (Phase 5).
- **One ticket is not a rate.** The live result is an existence proof on one ticket and one rule class.
  Nine of the ten still run against reproduced markup.
- **Keyboard verification is Chromium-only.** Measured: Firefox cannot tab past an iframe from the parent
  document, and WebKit will not Tab to a button at all unless macOS Full Keyboard Access is on. G2b is
  Chromium-only too, because CDP is. Both abstain with an accurate reason rather than a wrong one.
- **The ACT corpus cannot see most of what review found.** Of 1,134 fixtures, **zero** have custom
  elements, slots, RTL, CSS transitions, `outline-offset`, a native `<dialog>`, a modern colour syntax, or
  an accessible name needing YAML quoting. **Calibration and adversarial review measure disjoint things**;
  a green calibration after a review round means "no regression", never "verified".
- **Calibration cannot see G4** — `calibrate-full.mjs` never instantiates it. Green calibration after a
  G4 change means "not measured".
- **Assume a fourteenth review round finds more.** Thirteen rounds, every one found real defects in code
  with passing tests. D9's residual was found *while verifying D9's own fix*, and the half that mattered —
  the fail-open one — was named in none of the three documents that discussed the race.
- **`sv-mosaic` is still not checked out**, so there is no held-out set for a per-ticket completeness rate.
- ~~**7 stale git worktrees**, and `.claude/` is not gitignored~~ **CLOSED 2026-08-13.** Six worktrees,
  all verified clean and fully merged before removal; 708 MB and the duplicate grep hits are gone, and
  `.claude/` is gitignored.

---

## Rules that keep paying for themselves

- **Re-run calibration after every review round** — twice, and diff the two runs. Never against a number
  in a file: that is what hid D11 for eleven rounds.
- **Fix a class, not an instance.** Shadow-root blindness was fixed gate-by-gate across three rounds
  because nobody swept. When a defect is found in one gate, check every gate.
- **Treat "optional with a safe-looking default" as a defect smell.** Six fields have now defaulted to the
  wrong side: `expectedAssertionIds: []`, `EMPTY_REGRESSION`, `.catch(() => -1)`, `mutatesPage?`,
  `applyPatch?`, `ApplyOutcome.written?`.
- **A number that moves is a defect in the instrument until proven otherwise, never a law of the world.**
  Both halves of D11 were first written down as unfixable properties of the fixtures. Both were ordinary
  discarded observations.
- **Markup declares; only the browser acts.** For anything timing-shaped, observe it before writing down a
  cause. Three rounds in a row failed this on one fixture class.
- **A race has two sides, and the one that gets written down is the one that fails safely.** Step 10's
  revert-side race was named as an open hardening in three documents because it produces a loud
  `VACUOUS-PASS`. The identical race on the re-apply side failed *open* and appeared in none of them.
- **A write landing is not the app serving it.** Poll the substrate until it agrees rather than reading it
  once — each attempt is a real verification, so it is free when the app was ready.
- **`pnpm build && pnpm test`**, and if a change seems not to take, delete `dist` — tsc's incremental
  build has silently served stale output more than once.
- **Never `git stash`** — worktrees share one stack and three parallel agents collided on it. For
  before/after use `git checkout <base-sha> -- <path>` then `git checkout HEAD -- <path>`, and **commit
  before the red-before demo**.

---

## Critical path

```
Phases 0-2 ─┬─▶ Phase 3 (ticket→rule)         BUILT ──┐
            └─▶ Phase 4 (codemods)  17, every ─────────┴─▶ Phase 5 ──▶ Phase 6 (direct merge)
                    decidable rule covered                    runner BUILT
                                                              step 1 (Jira)     NOT BUILT ◀─┐
                                                              step 3 (AI fix)   NOT BUILT ◀─┤ the gap
                                                              step 5 (PR)       NOT BUILT ◀─┘
```

Phase 4 is no longer on the critical path: every rule the oracle can decide has a transform, and the
remaining 22 are blocked on **checks**, not on fixes. What is left is the three unbuilt steps of the
goal, and they are independent of each other. Phase 6 needs all of them plus merged-PR evidence
nobody has yet.
