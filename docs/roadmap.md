# Roadmap — to an autonomous bot that solves a ticket completely

**Rewritten 2026-08-13**, after Phases 3–5 shipped, fifteen adversarial rounds, D1–D15 and D9's
residual, and the merge to `main`. Updated the same day: the jira/scm adapters and the model fallback
fix path landed, closing steps 1, 3 and 5 of the goal — see [decisions/0003](./decisions/0003-fix-path-and-at-decisions.md)
and [decisions/0004](./decisions/0004-platform-support.md) for the product and platform calls that
gated them. The 2026-08-12 version described Phase 3 as "NEXT" and carried pre-Phase-3 numbers
throughout; every figure below was re-measured rather than carried forward.

`docs/next.md` is superseded. [docs/history/handoffs/2026-08-13-handoff.md](./history/handoffs/2026-08-13-handoff.md) is the short entry point; this file is the long view.

---

## START HERE — first session in a new chat

**Read [CLAUDE.md](../CLAUDE.md) fully first.** Every line was paid for by a measured defect. Then
[docs/defects.md](./defects.md) (the full D1–D15 record with evidence), [docs/calibration.md](./calibration.md)
(runs 12 and 13 matter most), [docs/plans/phase3.md](./plans/phase3.md), [docs/plans/phase5.md](./plans/phase5.md), [docs/demo.md](./demo.md).

```bash
pnpm install && pnpm build && pnpm test          # 1536 tests across 12 packages
node eval/phase2/run.mjs                         # 7 SOLVED / 2 REFUSED / 1 FIX-REFUSED
node eval/phase5/run.mjs                         # 7 PR-READY / 3 escalated / 0 false PASSes
node eval/fix-agent/phase5-fallback.mjs          # 10/10 PR-READY (7 codemod, 3 model); 0 false PASSes
node eval/phase4/verify-transforms.mjs           # 38/38 decidable ACT failures; non-zero exit on regression
cd packages/a11y-verify && node scripts/calibrate-full.mjs   # 0/106 false-PASS, 92/106 correctly FAILed
#   Run it TWICE and diff the two reports. Two consecutive runs byte-identical (~11s/run here).
#   Comparing one run against a number in a file is what hid D11 for eleven rounds.
```

**On `main` as of 2026-08-13** (`a75eae6`). No remote exists; nothing is published. `eval/phase5/results.json`
and `derived/calibration-full.json` are reproducible (verified byte-identical across two consecutive runs
each), so commit them and treat any diff as a finding. See HANDOFF's housekeeping note — the cause three
documents once gave for an earlier churn was wrong, and `specId` was never part of it. Round 15's eight
findings are found-and-fixed and merged, same day — not pending, as an earlier draft of this page had it.

---

## The goal, and where each step of it stands

The product this is meant to be, stated as the five steps it has to perform:

| | Step | State |
|---|---|---|
| 1 | **A WCAG ticket enters the sprint and triggers the bot** | ✅ **BUILT** — `packages/jira-adapter`: HTTP + file/fixture transports, `pullActionable` trigger contract, `reportOutcome` refusal write-back, `wcag jira-pull` |
| 2 | **AI analyses the ticket** | ✅ **BUILT** — host model classifies, answer validated |
| 3 | **AI fixes the issue** | ✅ **BUILT** — `packages/fix-agent`: `cursor-agent` fallback behind step 7; **fallback-only** ([decision 2](./decisions/0003-fix-path-and-at-decisions.md)); patch-as-data; `provenance` `'codemod:*' \| 'model:*'`; spawn `--trust --mode ask` from an empty scratch cwd |
| 4 | **Verify with Playwright / Guidepup and whatever else is possible** | ✅ **BUILT** — 9 gates, exceeds the brief |
| 5 | **Raise a PR** | ✅ **BUILT** — `packages/scm-adapter`: `preparePullRequest` + `createFixBranch` (via `checkScope`); local artifact default; `publishDraft` opt-in; always draft, never merge; `wcag prepare-pr` |

**Five of five product steps built on the measured path.** What remains is the orchestrator/queue
(still not built), live-Apex adapter validation at breadth, name-free target resolution (§Phase 5
below), docs/learning.md (plan only), and Phase 6 (direct merge — unchanged, still gated on merged-PR
evidence nobody has yet). Everything below elaborates the table; read it first, because earlier
versions of this document described the middle of the pipeline as though it were the whole product.

### Step 3 is no longer open — the three decisions are recorded

The fix path was closed to the model on measured evidence: on `DMSMVR-5192` a generated-shaped fix
that *added* a keyboard handler beside an existing one left focus escaping exactly as before **while
reporting success**. That is the failure mode of an authored patch — plausible, well-formed,
silently ineffective — and at the time there was nothing that could catch it.

**That argument was weaker by the time step 3 was built, and the record shows it stayed correct
anyway.** The oracle reproduces the defect in a real browser, re-checks after the fix, *reverts the
fix and requires the defect to return*, diffs the rest of the page for collateral damage, and has 0
false-PASSes across 106 known-failing W3C cases. **None of that machinery cares who wrote the
patch** — measured on `eval/fix-agent/phase5-fallback.mjs`: **10/10 PR-READY** (7 codemod, 3
model-authored: DMSMVR-5192, 5071, 4584), **0 false PASSes**, **0 scope violations**.

**Built shape (pipeline unchanged):** at step 7, on a **typed codemod refusal**, hand the ticket plus
the collected evidence to headless Cursor, take its patch, and run it through steps 8–12 exactly as a
codemod's patch is run. Second fix *provider* behind the same gate, not a new pipeline.

**The three product decisions, recorded** — full reasoning and reversal conditions in
[decisions/0003](./decisions/0003-fix-path-and-at-decisions.md):

1. AI-authored patches **never auto-merge** — always a human PR; the publish path is always
   `--draft`.
2. Model authoring is **fallback-only** — codemod primary, model on typed refusal, not the default.
3. Guidepup / real NVDA / VoiceOver stays **out**; the simulator + CDP stay. docs/learning.md §4's manual
   Safari+VoiceOver review protocol is the new evidence channel that could reopen this one.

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

## 1. Where this stands (measured 2026-08-13, on `main` at `a75eae6`)

| | |
|---|---|
| Oracle false-PASS | **0 of 106** known-failing ACT cases; two consecutive calibration runs byte-identical (~11s/run here); correctly FAILed **92/106** |
| Gates built | **G1, G2a, G2b, G3, G4, G5, G6, G7, G8** — all of them |
| Tests | **1536** green across **12** packages (aria-at-data 17 · assertion-spec 29 · gate0 82 · inference 126 · a11y-verify 401 · mcp-server 64 · runner 107 · jira-adapter 159 · codemod 253 · cli 27 · scm-adapter 145 · fix-agent 126) — the 1391 figure was last reproduced in a clean Debian arm64 Linux container; this count has not been re-run there |
| Real tickets, fixture harness | **7 PR-READY / 3 escalated / 0 false PASSes** (`eval/phase5`) |
| Real tickets + model fallback | **10/10 PR-READY** (`eval/fix-agent/phase5-fallback.mjs`): 7 codemod, 3 model-authored; 0 false PASSes; 0 scope violations; model latencies 38–107s across runs |
| Real ticket, **live Apex** | DMSMVR-4196 → **PR-READY**, three runs across two sessions (pre-adapter; live re-validation of the new adapters is NEXT) |
| ACT corpus, Phase 4 transforms | **38 of 38** decidable failures handled — 34 fixed, 4 correctly refused; `results.json` reproducible |
| Gate 0 | 23 `act:` + 7 `pattern:` templates; 28.1% of the ACT corpus |
| Inference | 34-key namespace incl. 3 `abstain:` keys. **No LLM SDK, no credential** — host-as-classifier |
| Adapters | **jira-adapter · scm-adapter · fix-agent** — all built and merged |
| Adversarial rounds | **15**; D1–D15 plus D9's residual, all closed, plus round 15's 8 findings, found-and-fixed same day. [docs/defects.md](./defects.md) / HANDOFF §3 |
| Not built | orchestrator/queue · name-free target resolution · docs/learning.md (plan only) · 22 rules with no oracle · Phase 6 direct merge |
| Platform | macOS + Linux native (Linux proven in a Debian arm64 container); Windows via WSL2; native Windows = MCP-in-Cursor best-effort ([decisions/0004](./decisions/0004-platform-support.md), [docs/INSTALL.md](./INSTALL.md)) |

**The oracle, the compiler, the classifier, the fixer (codemod + model fallback), the runner, and both
end adapters are built.** What is missing is reach (22 rules), autonomy of the queue, breadth of
live-Apex proof, name-free resolution, and Phase 6.

---

## Phases 0–2 — DONE

- **Phase 0** — repo committed, 33 unscoreable cases recovered, `verify()` validates its spec.
- **Phase 0c** — calibration passes and has stayed passing. [docs/calibration.md](./calibration.md).
- **Phase 1** — the completeness instrument. Measured that **only 2 of 10 real tickets compiled to a spec
  at all**, which redefined Phase 2. [docs/completeness.md](./completeness.md).
- **Phase 2** — closed the vocabulary gap (5 new behaviour scenarios, `mustExist`, G8), built a
  deterministic fixer, and ran the 10 tickets end to end. [eval/phase2/RESULTS.md](../eval/phase2/RESULTS.md).

---

## Phase 3 — ticket prose → rule id + selector · **BUILT**

`packages/inference`. A 34-key namespace, 3 of them explicit `abstain:` keys, validated against a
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

## Phase 5 — steps 1, 3 and 5 of the goal · **BUILT**

`runTicket` is PHASE5 §0's twelve steps as **ordinary control flow** — no agent framework, no
retry-until-success. Every step that cannot proceed returns a typed escalation carrying its evidence.
The write boundary (`checkScope`) runs at step 8, before anything touches disk. `packages/mcp-server`
and `packages/cli` are the shipping form: 5 MCP tools, and `wcag` on the command line (including `wcag
jira-pull` and `wcag prepare-pr`).

**What shipped for the three goal steps:**

| Goal step | Package | Contract (short) |
|---|---|---|
| 1 Jira trigger | `packages/jira-adapter` | `pullActionable`; HTTP + file/fixture transports; `reportOutcome` refusal write-back (transition + rendered comment) |
| 3 AI fix | `packages/fix-agent` | `cursor-agent` secondary behind step 7; **fallback-only**; patch-as-data; `provenance`; spawn `--trust --mode ask` from empty scratch cwd |
| 5 Raise a PR | `packages/scm-adapter` | `preparePullRequest` + `createFixBranch` (files through `checkScope`); local PR artifact default; `publishDraft` only with explicit flag; **always draft, never merge** |

Both ends of the loop now exist, so the goal/today gap collapses to what's still unproven, not what's
unbuilt:

```
GOAL:  Jira ticket ──▶ AI analyses ──▶ AI fixes ──▶ verify ──▶ PR
TODAY: jira-pull   ──▶ AI analyses ──▶ codemod|model ──▶ verify ──▶ prepare-pr (local artifact; draft publish opt-in)
```

`eval/phase5/run.mjs`: **7 PR-READY / 3 escalated / 0 false PASSes** (codemod path). `eval/fix-agent/phase5-fallback.mjs`:
**10/10 PR-READY** (7 codemod, 3 model-authored), **0 false PASSes**, **0 scope violations**, re-verified
live post-integration. See [decisions/0003](./decisions/0003-fix-path-and-at-decisions.md) for the three
product decisions that gated step 3, and HANDOFF §4 for the one live-path limitation the section below
covers in more depth.

Design notes that still stand:

- **Trigger:** prefer a dedicated status (or bot-owned assignee), not ordinary `In Progress` — collisions
  with humans. Adapter default construction uses label + status; recommended JQL shape is in
  `packages/jira-adapter/README.md`.
- **Refusals must transition the ticket back with a comment.** `reportOutcome` is that path. Decline rate
  on the eval set was 3 of 10 before the model fallback; with fallback, the fixture set reaches 10/10
  PR-READY — the wild rate is still unmeasured, which is exactly what HANDOFF §5's rollout ladder exists
  to get.
- **`checkScope()` already enforces the write boundary.** SCM adapter routes its file list through it; do
  not reimplement.
- **A live single-instance substrate needs `deps.revertPatch`** (D9). Unchanged.
- **AI-authored patches never auto-merge.** SCM publish path has no merge command; `--draft` is
  unconditional when publishing.

**Round 15 (the whole session diff):** 8 execution-reproduced findings — mixed-EOL `maxLinesChanged`
undercount; Cursor spawn settling on `'close'` not `'exit'`; `createFixBranch` stranding on commit
failure; Jira `{code}` breakout; raw newlines in `gh pr create --title` / unvalidated `ticket.url`;
scratch-cwd delete crash; live markup in Jira/PR bodies; demo README machine-specific `specId`. **All
eight fixed and merged, same day** — full list in HANDOFF §3.

**Exit (unchanged intent):** N tickets end-to-end with no human intervention, PR acceptance rate measured
per rule class — now blocked on live-Apex adapter validation *at breadth* and Phase 6 evidence, not on
missing packages.

### The headless-Cursor route, checked against the code

Driving Cursor headlessly is what makes steps 1–5 run unattended, and it needed no new architecture —
`inference` was built host-as-classifier precisely so the model could be swapped. It also **keeps the
"no LLM SDK, no credential in this repo" property**, because Cursor owns the credential.

What exists: `wcag classify --live` invokes the host model in-process through the same
`createCursorInvoker` the fix path uses (read-only, timeout, scratch cwd), validates with the
real retry budget, `wcag run` executes the twelve steps (the fixer module may be
`@wcag-bot/fix-agent`'s fallback loadable), and the MCP server speaks stdio. `wcag prompt` /
`wcag classify --answer` remain for interactive or pre-produced answers.

```bash
wcag classify --live --ticket-key <id> --ticket ./ticket.txt \
  && wcag run --input ./run-input.json --fixer <module>
```

`classify --live` reuses the fix path's `createCursorInvoker`: `--mode ask` (read-only),
timeout with process-group SIGTERM→SIGKILL, and an empty scratch cwd (never the bot
checkout). Ticket prose is fenced as data. Do **not** pipe ticket text through bare
`cursor-agent -p` — that path has write and shell tools and inherits the caller's cwd.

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

**Measured this same day, and it is a real limit rather than a bug: the fully-live `--classify` path
cannot reach PR-READY on a ticket whose entire defect is a missing accessible name.** Run twice
(`eval/demo/full-loop.mjs --classify`, DMSMVR-4569): the live model names its target the only way it
can — a role plus a name-bearing phrase — and `packages/runner/src/resolve.ts` resolves that phrase to a
selector by role + accessible-name substring match, deliberately (a resolution that changes between runs
cannot be evidence, per the module's own doc comment). Every candidate has accessible name `""`, so the
match structurally fails: `UNRESOLVABLE-SELECTOR`, both runs, regardless of phrasing. The eval harnesses
and the demo's default `--key` path all reach PR-READY on the same ticket because they supply an explicit
selector instead of routing a live phrase through resolution. **Name-free target resolution — a path that
doesn't depend on the model producing the string the ticket says is missing — is a designed next-work
item**, not a defect in the resolver; full root-cause writeup in HANDOFF §4.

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

- **The largest gap is now live-Apex breadth, live classify→resolve, and the orchestrator — not missing
  packages.** All five product steps are built; `jira-adapter`, `scm-adapter`, and `fix-agent` all landed
  2026-08-13. DMSMVR-4196 reached PR-READY against the running app three times across two sessions
  *before* the adapters existed, with the fix written into real React source, the defect reproduced after
  the fix was physically taken off disk, and G5 clean over 727 elements — but the new adapters themselves
  have only run against fixtures and a container checkout, never against a live ticket surface. HANDOFF
  §5's rollout ladder (replay → journal → write-back) is how that gets measured without risking a real
  ticket's state on the first try.
- **The fully-live `--classify` path cannot reach PR-READY on a name-absence ticket.** Measured twice
  this session: `UNRESOLVABLE-SELECTOR`, both times, for a structural reason — `resolve.ts` matches a
  target by accessible name, and the ticket's whole defect is that the name is missing. Full mechanism in
  Phase 5 above and HANDOFF §4. Name-free resolution is next-work (HANDOFF §5.2), not a defect in the
  resolver.
- **The orchestrator/queue is still not built.** Every run today is invoked by hand or by a script
  (`eval/demo/full-loop.mjs`, the eval harnesses) — nothing dequeues a backlog unattended yet.
- **One ticket is not a rate.** The live-Apex result above is an existence proof on one ticket and one
  rule class. Nine of the ten still run against reproduced markup.
- **Keyboard verification is Chromium-only.** Measured: Firefox cannot tab past an iframe from the parent
  document, and WebKit will not Tab to a button at all unless macOS Full Keyboard Access is on. G2b is
  Chromium-only too, because CDP is. Both abstain with an accurate reason rather than a wrong one.
- **The ACT corpus cannot see most of what review found.** Of 1,134 fixtures, **zero** have custom
  elements, slots, RTL, CSS transitions, `outline-offset`, a native `<dialog>`, a modern colour syntax, or
  an accessible name needing YAML quoting. **Calibration and adversarial review measure disjoint things**;
  a green calibration after a review round means "no regression", never "verified".
- **Calibration cannot see G4** — `calibrate-full.mjs` never instantiates it. Green calibration after a
  G4 change means "not measured".
- **Assume a sixteenth review round finds more.** Fifteen rounds, every one found real defects in code
  with passing tests — round 15 found 8, in code that had merged with passing tests the same day.
- **`sv-mosaic` is still not checked out**, so there is no held-out set for a per-ticket completeness rate.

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
                    decidable rule covered                    runner + steps 1/3/5 BUILT
                                                              jira-adapter      BUILT
                                                              fix-agent         BUILT (fallback-only)
                                                              scm-adapter       BUILT (draft-only publish)
                                                              round-15 merges   DONE, same day
                                                              live-Apex proof   NEXT
                                                              docs/learning.md       PLAN ONLY
                                                              orchestrator      NOT BUILT
```

Phase 4 is no longer on the critical path: every rule the oracle can decide has a transform, and the
remaining 22 are blocked on **checks**, not on fixes. Phase 5's product steps are built; what is left
before Phase 6 is live evidence at breadth (not just the one pre-adapter DMSMVR-4196 result), the
queue, and the recorded never-auto-merge bar for AI-authored patches already holding
([decisions/0003](./decisions/0003-fix-path-and-at-decisions.md)).
