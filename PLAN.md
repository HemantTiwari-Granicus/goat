# WCAG Fix Bot — Plan for High-Accuracy Remediation Without Screen Readers

**Status:** draft for review · supersedes the "Agents that fix WCAG tickets" deck
**Constraint from the deck that changes:** the Dual-AT Gate (NVDA + VoiceOver via Guidepup) is removed.
**Constraint that does not change:** humans approve every merge — at least until the numbers earn otherwise.

---

## 1. Thesis

The deck has one load-bearing part: the verifier. Fix Agent → Verify Agent → loop ×3 only works if the
verdict at the end of each iteration is trustworthy and *actionable*. In the deck, that trust comes from
two real screen readers. Remove them and, as drafted, nothing is left but axe.

That specific configuration — LLM patch, axe re-scan, iterate — has been measured, and it does not work:

> Iterative refinement increased cost 52% with **zero** improvement in outcomes
> (fully-fixed 25.7% zero-shot vs 23.7% agent-based).
> — *LLM Based Web Accessibility Repair*, 662-page corpus, axe-core oracle

The loop is not the product. **The oracle is the product.** A loop wrapped around a weak oracle burns money
to move sideways. So the plan inverts the deck's effort allocation: nearly all engineering goes into the
verifier, and the fix agent is deliberately kept small and constrained.

Two claims carry the plan:

1. **You do not need a screen reader to check your own code.** "Will a screen reader user succeed here?"
   decomposes into three independent questions, and only the third one needs an AT — and that third one
   isn't about your code, and its answers are already published.
2. **Accuracy is cheaper to buy by constraining generation than by strengthening verification.** You never
   have to test whether NVDA handles your ARIA if you only ever emit ARIA that has already been proven,
   publicly, to work in NVDA.

---

## 2. What the evidence actually says

Numbers worth designing around, not just quoting:

| Finding | Number | Design consequence |
|---|---|---|
| axe-core coverage of issues found in first-time audits | **57%** | Rule engines are a floor, never the gate. |
| LLM repair — syntactically valid output | 99.7–100% | Syntax is a solved problem; stop testing for it. |
| LLM repair — **fully** resolved | **25.7%** | "Improved" is a vanity metric. Gate on *fully fixed*. |
| LLM repair — **patches that introduce NEW violations** | **~30%** | The non-regression gate is the single highest-ROI gate. |
| LLM repair — structure preserved | 68–69% | Must gate on DOM/visual regression, not just a11y delta. |
| LLM detection F1 by class | semantic .83 / syntactic .62 / **layout .48** | Never let the LLM be the detector for layout or contrast. |
| Iterative agent loop vs one-shot | **no gain, +52% cost** | A loop with a non-actionable oracle is waste. |
| Pages using ARIA vs not (WebAIM Million 2026) | **59.1 vs 42.0** errors avg | More ARIA correlates with more breakage. Constrain it. |
| ARIA attribute growth YoY | +27%, now 133.6/page | The failure mode is over-ARIA-ing. LLMs do this by default. |

The 30% new-violation rate and the 68% structure-preservation rate are the two that should scare us. An
agent that "improves accessibility" while breaking one layout per three PRs is worse than no agent, because
it burns the reviewer trust the whole programme depends on.

Also note the corpus those numbers come from was **static HTML, single model, no component reuse**. Apex is
React. That cuts both ways: component-level fixes give far better leverage per patch (one fix, N instances),
but the blast radius of a bad patch is also N instances. Non-regression matters more here, not less.

---

## 3. The decomposition — why the screen readers can go

"Will a screen reader user get this right?" is three questions, not one:

| | Question | Answered by | Real AT needed? |
|---|---|---|---|
| **Q1** | Does the DOM+CSS produce the correct **accessibility tree** — name, role, value, state, relations? | Browser AX tree (CDP `Accessibility.getFullAXTree`, Playwright ARIA snapshot) | **No.** Deterministic. |
| **Q2** | Does the **interaction** behave — focus order, focus return, Escape, roving tabindex, live region fires? | Playwright driving keys + AX-tree deltas | **No.** Deterministic. |
| **Q3** | Does the AT **render a correct tree correctly**? | ARIA-AT published results, a11ysupport.io | **No — consume as data.** |

Q1 and Q2 are our code. Q3 is *not our code* — it is a screen-reader implementation question, it is the same
answer for every ticket we will ever file, and W3C already runs that test suite against JAWS, NVDA and
VoiceOver and publishes the results.

The deck spends its entire verification budget re-measuring Q3, per ticket, on the one axis we neither
control nor need to re-measure. Removing it is not a compromise — it is removing a redundant, slow,
platform-bound, flaky measurement of a constant.

**What we lose is named honestly in §8.** It is not zero, but it is small, and it is not per-ticket.

---

## 4. The verification stack (replaces the Dual-AT Gate)

Eight gates. Gate 0 and the fix agent are the only parts that use an LLM — **everything else is deterministic
and effectively free**, which is why this comes out both more accurate *and* cheaper than the deck's design.

### Gate 0 — Ticket → failing assertion (the gate everyone skips)

Before any code is written, the ticket is compiled into a **machine-checkable assertion that currently fails.**
Red test first.

```
DMSMVR-4200 "Ribbon buttons have no labels"
  ↓ compile
target:    RibbonButton (component), instances at <selectors>
criterion: WCAG 2.2 §4.1.2 Name, Role, Value  (ACT rule 97a4e1 — button has accessible name)
assert:    AX node role=button ⇒ name != "" for every instance
status:    FAILING (7 nodes)   ← required to proceed
```

**If we cannot produce a failing assertion, we do not attempt the ticket.** It routes to a human immediately.

This is the fix for the "iteration adds nothing" result. Their loop's feedback was *"still N violations"* —
true but not actionable. Ours is *"node #3 role=button still has name='' after your patch"*. The loop only
earns its cost when the oracle tells the fixer **what specifically is still wrong, where**.

It is also our refusal mechanism. A bot that can decline is a bot whose PASS means something.

### Gate 1 — Rule engines, unioned

axe-core **+** IBM Equal Access. Union raises recall; where they disagree, route to triage rather than
guessing. Cheap, fast, and a known 57% floor — never treated as sufficient.

### Gate 2 — Accessibility-tree assertion *(the screen-reader substitute)*

The AX tree is precisely what a screen reader consumes. Assert on it directly:

- Playwright `expect(locator).toMatchAriaSnapshot()` — YAML of role/name/state, partial-match capable,
  diffable, reviewable in a PR.
- CDP `Accessibility.getFullAXTree` where we need computed properties the snapshot elides.

This is the deck's "spoken-phrase snapshot" with the speech synthesizer removed. The information content is
the same; the flakiness, the Windows VM and the 40× runtime are not.

### Gate 3 — Virtual Screen Reader

`@guidepup/virtual-screen-reader` — a screen-reader **simulator** from the same project the deck already
builds on. Constructs an AX tree per ACCNAME 1.2 / WAI-ARIA 1.2, adopts the browser's computed names and
roles where available, and exposes `spokenPhraseLog()` / `lastSpokenPhrase()`.

This gives us an **ordered announcement log** — the actual artifact the deck wanted from NVDA — running
in-process, deterministically, on Linux CI, in Jest/Vitest/Playwright. Because it's the same API family the
deck assumed, this is a swap and not a rewrite.

Its own docs say it augments rather than replaces real screen readers. Accepted, and that is exactly what
§8 is for.

### Gate 4 — ARIA-AT assertion conformance *(the rigour that replaces the AT lanes)*

This is the piece that makes SR-free verification defensible rather than merely convenient.

W3C's ARIA-AT ships **40 APG patterns**, each with machine-readable data:
`tests/apg/<pattern>/data/{assertions,tests,nvda-commands,jaws-commands,voiceover_macos-commands}.csv`.

The decisive property: **the assertions are AT-agnostic by construction.**

```csv
assertionId,priority,assertionStatement,...
roleCheckbox,1,Role 'checkbox' is conveyed,...
nameLettuce,1,"Name of the checkbox, 'Lettuce', is conveyed",...
stateChangeToChecked,1,"Change in state, to 'checked', is conveyed",...
```

Nothing there says *"NVDA utters the string X."* It says the role, name and state change must be **conveyed**.
Which screen reader, in which mode, with which keystroke, lives in the separate per-AT command files — that
is the Q3 layer we're deliberately dropping.

So: for any ticket touching one of the 40 patterns, load its `assertions.csv`, require every **priority-1
(MUST)** assertion to be satisfied against the AX tree (Gate 2) and the VSR announcement log (Gate 3), and
run the state transitions from `tests.csv`. Priority-2 assertions are warnings; priority-3 informational.

We inherit W3C's expert-authored definition of correctness for every pattern we ship, without running a
single AT.

### Gate 5 — Non-regression delta *(highest ROI in the stack)*

Because ~30% of LLM patches introduce new violations, and ~31% mangle structure:

- **a11y delta:** full-page axe/Equal-Access scan, before vs after. **Zero** new violations anywhere.
- **AX-tree delta:** full-page tree diff must be **empty outside the intended target subtree**. This is what
  catches the paper's exact failure list — duplicate IDs, `aria-hidden` over focusable content, invalid
  nesting, unsupported ARIA attributes — because every one of them perturbs the tree somewhere the ticket
  never mentioned.
- **Visual delta:** screenshot diff on affected stories/routes. DOM similarity ≥0.85 provably still permits
  visual regressions, so DOM diffing alone is not enough.
- **Unit/type/lint:** must be green on the touched packages.

Note Gate 5 is a *superset* check and is scope-independent — it is what makes a narrow fix safe to auto-merge.

### Gate 6 — Behavioural / keyboard conformance

Where SR users actually get stuck and where axe is blind:

- tab order matches DOM/visual order; no positive `tabindex`
- focus is visible at every stop (computed-style assertion, not eyeballing)
- dialogs: focus moves in, is trapped, `Escape` closes, focus **returns to the invoker**
- disclosure/menu/tabs: `aria-expanded` / `aria-selected` actually flips in the AX tree on activation
- roving tabindex: exactly one tabbable node in the composite widget at all times
- no keyboard trap anywhere in the affected subtree

### Gate 7 — Contrast and visual criteria

Deterministic from computed styles for the common case; render-and-sample for gradients, images and
overlapping stacking contexts. Explicitly **never** delegated to the LLM — measured layout F1 is 0.48, i.e.
near coin-flip. Contrast tickets are token/theme changes and should mostly be codemods (§5).

### Gate 8 — Independent adversarial review

Only now does a second model look at it. The reviewer sees **the diff, the ticket, and the gate output only —
never the fixer's reasoning**, to avoid inheriting its rationalisations. Its job is to refute: "does this patch
achieve the criterion for the right reason, or did it satisfy the assertion by coincidence?" Cheap insurance
against gaming (e.g. an `aria-label` that silences a rule while lying to the user).

---

## 5. Constrained generation — the accuracy multiplier

Verification catches bad patches. Constraint prevents them, which is strictly cheaper.

1. **Pattern allowlist.** The fixer may only emit from a curated library of the ~40 ARIA-AT-validated APG
   patterns. The patterns themselves are framework-agnostic; each host stack supplies *recipes* that express
   them in its own idiom (React+MUI, Vue, plain HTML, …) — see ARCHITECTURE §3. Novel ARIA composition is
   never in the action space. If a ticket needs a pattern outside the library, that's Tier B and a human
   extends the library once — after which every future ticket using it is Tier A forever, for every host.
2. **Native-HTML-first, enforced.** Prefer semantic HTML; ARIA only where no native equivalent exists.
   Enforced as a lint rule that **fails the patch**, not as prompt advice. This is a direct response to the
   59.1-vs-42 WebAIM figure and to LLMs' strong prior toward decorating everything with ARIA.
3. **Component-level, never instance-level.** "Ribbon buttons have no labels" is *one* component fix. Fixing
   at the design-system layer means one reviewed change closes N instances and prevents the N+1th. The
   orchestrator should actively cluster tickets by component and fix the cluster. (On hosts with no component
   model — static HTML, templates — this degrades to instance-level fixes via codemod, which is why those
   hosts sit at capability Tier 3.)
4. **Codemods before LLMs.** A real fraction of Tier A should not touch a model at all:
   `<html lang>`, duplicate IDs, `tabindex="0"` on non-interactive elements, redundant/invalid ARIA,
   decorative-image `alt=""`, `aria-hidden` on focusables, contrast-token swaps, button-vs-div.
   jscodeshift/ts-morph. 100% accurate, $0, instantly reviewable, no flake. **Do these first** — they are
   likely a meaningful slice of the 63 open tickets and they buy credibility before any AI risk is taken.
5. **Diff budget.** Hard cap on patch size and file count per ticket. Anything larger is by definition not a
   mechanical fix and must escalate.

---

## 6. Re-tiering — by oracle strength, not by difficulty

The deck tiers by how hard a ticket looks. The better axis is **whether a deterministic oracle exists**,
because that is what actually predicts whether the loop can succeed unattended.

| Tier | Definition | Path |
|---|---|---|
| **A — auto-eligible** | Deterministic oracle exists **and** fix is component-local | Full loop; human approves PR (auto-merge only after §7 thresholds hold) |
| **B — assisted** | Oracle is partial: custom widget semantics, live regions, complex focus management, tables/grids | Agent drafts + all gates run; human reviews substantively, never rubber-stamps |
| **C — analysis only** | **No oracle** — requires meaning or judgment: is alt text *correct*, is heading order *logical*, is the error message *helpful*, captions, IA, reading order | Agent posts analysis + optional draft; **human owns the fix** |

Tier C is unchanged from the deck and correct there. The change is that Tier A membership is now *derived*
from "can Gate 0 emit a failing assertion?" rather than assigned by a triage model's opinion.

**Escalation is a success mode.** The orchestrator must be able to say "I don't know" and hand back. A bot
that never escalates is a bot whose PASS carries no information.

---

## 7. The accuracy programme

This is where the "high accuracy" requirement is actually met. It is a measurement discipline, not a prompt.

### 7.1 Build the oracle before the fixer

**Phase 0 ships no fix agent at all.** An unmeasured verifier makes every downstream number meaningless —
if the oracle's precision is unknown, "94% of fixes passed" is unknown too. So we calibrate the verifier
first, against ground truth we did not author:

- **ACT Rules corpus — 1,134 test cases across 91 rules**, each labelled `passed` / `failed` / `inapplicable`
  (`https://act-rules.github.io/testcases.json`, ~1MB, already validated as fetchable). Run the whole gate
  stack over it. Any case we mislabel is a case we will mislabel in a PR.
  **Exit criterion: verifier false-PASS rate < 1% on ACT `failed` cases.** False-PASS is the only error class
  that reaches production; false-FAIL only costs an escalation.
- **ARIA-AT patterns.** Verify Gates 3+4 reproduce the priority-1 assertion outcomes on the APG reference
  implementations — these are known-good, so every MUST assertion should pass. Any that don't are bugs in
  *our* harness, found before they can corrupt a verdict.

### 7.2 Accuracy is per-host — ship the benchmark as a feature

The single most important consequence of this being a standalone bot: **accuracy does not transfer between
codebases.** A 95% precision-at-merge in repo A says almost nothing about repo B, whose component library,
conventions, ticket prose and substrate quality are all different. Any global accuracy claim is marketing,
not measurement.

So the replay harness is not an internal phase — it is **the onboarding step every host runs before enabling
anything**, and it ships as a first-class command:

```
wcag-bot baseline --closed-tickets <query>

  for each closed accessibility ticket with a traceable fix commit:
      checkout parent-of-fix-commit
      run the bot
      score: gates green? · semantically equivalent to the human fix? · any regression the human avoided?
  → this host's precision, coverage and full-resolution baseline
```

Any repo with a history of closed accessibility tickets has a free, labelled, in-domain, SWE-bench-style
benchmark sitting in git. Harvesting it is mechanical, and the numbers it produces are the only ones that
should ever gate auto-merge for that host.

**Prerequisite, and it is not guaranteed:** tickets must be traceable to commits (key in commit message,
branch name, or linked PR), fixes must be reasonably discrete, and base commits must still build. Where that
link is weak, the host falls back to the universal corpora below plus a hand-labelled starter set — with
correspondingly lower confidence and a longer human-approval period.

Freeze whatever set is harvested; never prompt-tune against a held-out slice of it.

**Universal baseline (host-independent).** ACT Rules and ARIA-AT are plain-HTML W3C artefacts, so they
calibrate the *oracle* identically everywhere and travel with the bot. They are necessary but not
sufficient: they prove the verifier is sound; they say nothing about whether a fix suits a given repo's
idiom. Public LLM-repair benchmarks measure static HTML corpora, which most real hosts are not.

### 7.3 Metrics — measure precision, not throughput

The deck's headline metric (auto-fix rate) rewards recklessness: the way to maximise it is to merge more
and check less. Replace it.

| Metric | Definition | Gate |
|---|---|---|
| **Precision at merge** ⭐ | Of PRs the bot marked PASS, fraction a human confirms correct | **≥95% over N≥30 before any auto-merge is enabled** |
| **False-PASS rate** ⭐ | Bot says PASS, gates green, human finds it wrong/harmful | **<2%**, tracked forever, any instance is a post-mortem |
| Regression rate | PRs introducing any new violation or visual change | **0%** — Gate 5 should make this structurally impossible |
| Full-resolution rate | Ticket fully closed, not "improved" | ≥60% of Tier A (paper's static-HTML baseline: 25.7%) |
| First-pass verify | Green on iteration 1 | Health signal for the fixer + prompt quality |
| Escalation rate | Hit iteration/budget cap | <25% (deck's target — keep it) |
| Coverage | Tickets Gate 0 can compile at all | Determines the real size of the addressable backlog |

⭐ = the two that decide whether this programme ships.

Track precision-at-merge from day one even while every PR is human-approved — that's how you earn the right
to auto-merge later, with evidence.

### 7.4 Guard the loop against itself

- **Iteration cap 3** (keep from deck), **and** require *monotonic assertion progress*: if iteration N+1 does
  not reduce the failing-assertion set, abort rather than spend iteration 3. This is the direct fix for the
  "+52% cost, no gain" result.
- **Per-ticket hard budget**, enforced by the orchestrator, not the model.
- **No self-grading.** The fixer must never emit the verdict. Gates are external processes.
- **Assertions are immutable during the loop.** The agent may not edit the test that defines its own success.
  Enforce mechanically: assertion files are outside the writable workspace.

---

## 8. What we genuinely give up (state this openly)

Dropping real screen readers is right for the per-ticket loop. It is not free. The honest list:

| Lost coverage | Real risk | Mitigation |
|---|---|---|
| SR-specific quirks: NVDA browse/focus mode switching, JAWS virtual cursor, VO rotor | Medium | Pattern allowlist (§5.1) — every shipped pattern is one ARIA-AT has already exercised against all three |
| Live-region announcement timing / politeness in practice | Medium | VSR simulates; real behaviour varies. **Keep live-region tickets in Tier B** |
| Table & grid navigation semantics | Medium | Tier B |
| AT version drift changing behaviour | Low | Not per-ticket; consume ARIA-AT results when they update |
| Verbosity-setting-dependent output | Low | ARIA-AT assertions are verbosity-agnostic by design |

**Recommendation (optional, and not required for the loop to work):** run one manual or Assistiv-Labs pass
per quarter over the *component library only* — ~40 patterns, not 63 tickets, not per-PR. That is a bounded,
schedulable, few-hours task that retires most of the residual risk above without putting a screen reader
anywhere near the critical path or the merge gate. If you'd rather have zero AT dependency at all, the
pattern allowlist is still the primary control and the plan stands; this just makes the residual smaller.

Also worth saying plainly: **a green gate is evidence of AA compatibility, not a conformance stamp.** The
deck already says this on the Dual-AT slide and it remains true here.

---

## 9. Architecture

```
Jira webhook (label: wcag)
        │
        ▼
┌──────────────────────────────────────────────────────────┐
│ ORCHESTRATOR   queue · budget cap · iteration cap ·       │
│                ticket clustering by component             │
└──────────────────────────────────────────────────────────┘
        │  git worktree per ticket (isolated)
        ▼
┌─────────────┐   compile    ┌──────────────────────────┐
│  GATE 0     │─────────────▶│ failing assertion set    │  ← immutable during loop
│  (LLM)      │              │ + WCAG SC + ACT rule id  │
└─────────────┘              └──────────────────────────┘
        │ no assertion? ──▶ escalate to human
        ▼
┌─────────────┐   patch      ┌──────────────────────────┐
│  FIX        │─────────────▶│   a11y-verify  (CLI)     │
│  codemod    │              │   G1 rule engines        │
│  or LLM     │◀─────────────│   G2 AX-tree assertion   │
│  (Sonnet)   │  failing     │   G3 virtual SR          │
└─────────────┘  assertions  │   G4 ARIA-AT priority-1  │
        ▲        + locations │   G5 non-regression Δ    │
        │                    │   G6 keyboard/behaviour  │
        └── ≤3, must shrink  │   G7 contrast            │
            the failing set  └──────────────────────────┘
                                      │ all green
                                      ▼
                             ┌──────────────────┐
                             │ G8 adversarial   │  (Opus, diff-only)
                             │    review        │
                             └──────────────────┘
                                      │
                                      ▼
                               PR → human approve → merge
                                      │
                              post-merge scan → close ticket
```

**`a11y-verify` is a standalone CLI with three call sites: the loop, CI on every PR, and the eval harness.**
One oracle, three consumers. If the loop's oracle and CI's oracle can drift apart you get green-in-loop /
red-in-CI, and reviewer trust dies within a week.

### Two constraints the bot imposes on any host

1. **Never couple this gate to the host's existing end-to-end suite.** Those suites routinely carry
   infrastructure flake — truncating `--max-failures`, port-forward drops, shared-environment contention.
   Gating a11y merges on one attributes that flake to the bot and destroys the precision numbers §7.3
   depends on. **The a11y gate gets its own fast, isolated lane** and reports its own status check. This
   belongs in the adoption checklist, not in a host-specific workaround.
2. **Cluster by component before scheduling.** Where the host has a component model, the number of distinct
   fixes is materially smaller than the number of tickets — name/role/label work concentrates in shared
   components. Clustering is what converts a backlog of N tickets into far fewer reviewed changes.

---

## 10. Phasing

| Phase | Duration | Ships | Exit criterion |
|---|---|---|---|
| **0. Oracle** | 2 wks | `a11y-verify` CLI (G1–G7). **No fix agent.** | <1% false-PASS on 1,134 ACT cases; all ARIA-AT priority-1 assertions reproduce on APG reference implementations |
| **1. Benchmark** | 1 wk | Replay harness over the 27 closed tickets | Baseline numbers exist and are frozen |
| **2. Codemods** | 1–2 wks | Deterministic fixers, no LLM | First PRs merged, zero regressions, reviewer trust established |
| **3. Tier A loop** | 2–3 wks | Gate 0 + fix agent + G8, human approves every PR | Precision at merge ≥95% over N≥30 |
| **4. Scale / Tier B** | ongoing | Auto-merge for the narrowest Tier A classes only; Tier B drafting | False-PASS <2% sustained |

The ordering is the point. Every instinct will say to build the fix agent first because it demos well.
Building it before the oracle is exactly how you end up with the paper's result — a loop that costs 52% more
and fixes nothing extra, with no way to tell.

### Cost

Better than the deck's $2–5/ticket, because Gates 1–7 are deterministic and carry no token cost. LLM spend
is confined to Gate 0 (small), the fixer (bounded by diff budget and 3 iterations), and Gate 8 (diff-only).
Codemod-handled tickets cost ~$0. Budget the deck's figure as a ceiling and expect to come in under it;
the hard per-ticket cap stays, enforced by the orchestrator.

---

## 11. Decisions needed before Phase 0

1. **First adopter** — which single codebase proves the bot? One host, one stack, all the way to
   precision-at-merge, before a second adapter set is written. Breadth before the first host reaches 95% is
   how a standalone tool ends up mediocre everywhere.
2. **Product shape** — internal tool, sellable product, or open source? Doesn't block Phases 0–2; decides
   multi-tenancy and packaging before Phase 3 (ARCHITECTURE §13.3).
3. **Pattern library ownership** — who reviews additions to the allowlisted pattern library? That review is
   the real quality bar for everything downstream, and on a standalone bot it is a *shared* asset across
   every host, so the bar has to be higher than any one team's.
4. **The optional quarterly AT pass (§8)** — in or out? Materially changes the residual-risk story, changes
   nothing about the loop.
5. **Auto-merge appetite** — is auto-merge actually wanted, or is "agent opens a correct PR a human approves
   in 30 seconds" already the win? (The second is most of the value at a fraction of the risk, and it is
   what "independent of QA" really requires.)

---

## 12. Stack decisions: no RAG, no vector DB, no fine-tuning

**Decision: none of the usual AI-app scaffolding is needed. Retrieval is deterministic lookup by key.**

### Why there is no retrieval problem

Gate 0's entire purpose is to convert a vague ticket into an **ID** — an ACT rule id, a WCAG SC, an APG
pattern name, a component name. Once a key exists, similarity search is strictly worse than a lookup, and
adds a failure mode to a solved problem. The full corpus of "what does the rule require" is bounded and
small: 91 ACT rules, ~87 WCAG 2.2 criteria, 40 APG patterns — a few hundred KB of JSON/CSV. Inject the exact
text for the bound criterion.

Spec knowledge is also among the best-represented material in model training data. RAG over WCAG/ARIA adds
noise, not signal.

### Why RAG would actively damage this programme

§7 depends on replaying a frozen benchmark, changing one thing, and reading the delta. **Similarity-based
context assembly makes that non-reproducible** — same ticket, different retrieved chunks, different result,
and no way to attribute the change. Deterministic context is a precondition for the benchmark being
meaningful.

### Code retrieval: use the compiler

"Find every instance of `RibbonButton`" is a TypeScript AST / LSP references query with a 100%-precision
answer. Embedded code chunks return plausible hits at far lower precision, carry no call graph, and go stale
every commit. `ts-morph` + LSP + grep beat vector search here, and the AST is required for the codemods
(§5.4) regardless.

### The one genuine case — and why to still skip it

After ~30 merged PRs, "how *we* fix icon-button labels in Apex" is in-domain knowledge held by neither the
model nor the spec. Key it `(rule_id, component) → prior accepted patch`; still a lookup, not a vector store.

More importantly: **every case where retrieving a past fix would help is a case where codifying it would help
more.** A recurring fix belongs in the pattern library or a codemod, after which it never needs a model
again. Wanting to retrieve past fixes is a signal that codification was skipped.

### Skip list

Multi-agent frameworks (LangGraph / CrewAI / AutoGen) — the pipeline is 8 fixed gates and a bounded loop,
i.e. a queue and ordinary control flow. Also skip: vector DB, embeddings infrastructure, DSPy-style prompt
optimisation (no baseline to optimise against until Phase 1), semantic caching, knowledge graph of the
codebase (the AST *is* the graph), and fine-tuning — 63 tickets is two orders of magnitude short, it would
optimise the fixer rather than the oracle, and it freezes out model upgrades. Revisit fine-tuning past ~500
merged fixes, and expect the pattern library to still be the better investment.

### What is actually needed

A **context pack** — deterministic assembly, every field fetched by exact key:

```
ticket text
+ bound ACT rule + WCAG SC text          (by rule id)
+ failing assertions with node locations (from Gate 0)
+ tests/apg/<pattern>/data/assertions.csv (by pattern name)
+ component source + all usages           (LSP / ts-morph)
+ allowlisted pattern for this fix class  (by class)
+ prior accepted patch                    (by (rule_id, component), if any)
```

Plus the unglamorous infrastructure: job queue, git worktree isolation, full prompt/response trace logging
(required for false-PASS post-mortems), gate-artifact storage so AX snapshots and screenshots land in the PR
for review, and budget accounting.

---

## Sources

- [LLM Based Web Accessibility Repair: An Empirical Study of Detection, Remediation, and Cost](https://arxiv.org/html/2605.27716v1)
- [AccessGuru: Leveraging LLMs to Detect and Correct Web Accessibility Violations in HTML Code](https://arxiv.org/pdf/2507.19549)
- [Deque — Automated Testing Identifies 57% of Digital Accessibility Issues](https://www.deque.com/blog/automated-testing-study-identifies-57-percent-of-digital-accessibility-issues/)
- [WebAIM Million — 2026 report](https://webaim.org/projects/million/)
- [W3C ARIA-AT](https://github.com/w3c/aria-at) · [project site](https://w3c.github.io/aria-at/) · [aria-at-app](https://github.com/w3c/aria-at-app)
- [ACT Rules (test cases JSON)](https://github.com/act-rules/act-rules.github.io) · [ACT Rules Format 1.1](https://www.w3.org/TR/act-rules-format/)
- [Playwright — ARIA snapshot testing](https://playwright.dev/docs/aria-snapshots)
- [Guidepup Virtual Screen Reader](https://github.com/guidepup/virtual-screen-reader) · [npm](https://www.npmjs.com/package/@guidepup/virtual-screen-reader)
- [Chrome DevTools Protocol — Accessibility domain](https://chromedevtools.github.io/devtools-protocol/tot/Accessibility/)
- [a11ysupport.io](https://github.com/accessibilitysupported/a11ysupport.io)
