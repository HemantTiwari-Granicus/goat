# Phase 3 — ticket prose → compile key + params

**Started 2026-08-12.** This file is the working contract for the phase. It is written before the code so
three tracks can proceed against a fixed interface; the measured results are appended at the end.

---

## 0. What the roadmap said, and the correction

> ROADMAP §Phase 3: *"deriving the ACT rule id and target selector from ticket prose."*

**That covers 2 of the 10 eval tickets.** Measured against `eval/phase2/run.mjs`, only DMSMVR-4569 and
-4913 route to an ACT rule with a Gate 0 template (`97a4e1`). The other eight route to behaviour scenarios
(`arrow-keys-traverse-composite`, `focus-moves-into-region-on-open`, …), a `dom` assertion, or a
`mustExist` ax-node — **shapes no Gate 0 template emits.** Phase 2 added them to the IR and to G6/G8 and
then hand-wrote the specs in the harness. The compiler was never extended.

So a perfect classifier today produces a key that compiles to nothing for 8 of 10 tickets, and the phase
cannot reach its own exit criterion ("measured precision and recall on those 10").

**Phase 3 is therefore two halves:**

- **3a — extend Gate 0's key space** so every shape the 10 tickets need has a deterministic template.
  No model. This is the blocking half.
- **3b — the inference layer**: prose → key + params, abstain-first. The only place a model belongs.
- **3c — the measurement**, with a contamination control (§2).

---

## 1. The key space

A **key** is what inference emits and what Gate 0 compiles. Two families, one namespace:

| Family | Source of truth | Count today |
|---|---|---|
| `act:<ruleId>` | the 23 templates in `packages/gate0/src/templates.ts` | 23 |
| `pattern:<name>` | behaviour/DOM patterns — **to be built in 3a** | 0 → 7 |

The seven `pattern:` keys the eval set requires, with the hand-written spec in `run.mjs` as the
specification of each:

| Key | Ticket(s) | Assertion shape | Params |
|---|---|---|---|
| `pattern:composite-arrow-traversal` | 5055, 5110 | `behavior arrow-keys-traverse-composite` | `composite` |
| `pattern:composite-arrow-boundary` | 5192 | `behavior arrow-key-stays-within-composite` | `composite` |
| `pattern:focus-moves-into-region-on-open` | 4195 | `behavior focus-moves-into-region-on-open` | `trigger`, `region` |
| `pattern:bypass-block-skip-link` | 4196 | `ax-node mustExist` + `behavior activation-moves-focus-to-target` | `link`, `bypasses` |
| `pattern:generic-wrapper-has-no-aria-label` | 4209 | `dom attributeAbsent` + `count` | `selector`, `count` |
| `pattern:pointer-activation-reaches-target` | 5071 | `behavior pointer-activation-reaches-target` | `item` |
| `pattern:dialog-focus-management` | 4584 | `behavior focus-trapped-in-dialog` + `escape-closes` | `within`, `dialog` |

**A key is not a fix.** 5192, 5071 and 4584 compile and are then refused by the *fixer* — that split is
already measured (RESULTS.md) and must not move. Compiling a key for a ticket the fixer will refuse is
correct: it produces a reproduced baseline and an evidenced escalation instead of a shrug.

---

## 2. Contamination — the thing that would make the number a lie

**5 of the 11 ticket JSONs carry a `h2. Technical Requirements` block** (4195, 4196, 4209, 4569, 4584)
that names the WCAG criterion, the owning repo, the affected files and sometimes the code change. That
block *is* the answer the classifier is being asked to produce.

**Provenance is unrecoverable, and that is now verified rather than assumed.** The eval set landed in one
commit (`6b07bff`), and the Jira JSON was pruned on capture to five fields — `summary`, `description`,
`labels`, `status`, `issuetype`. No `created`, no `updated`, no `changelog`, despite the `expand` string
claiming changelog was requested. There is no local evidence that can date a description.

**But provenance turns out not to be the load-bearing question.** DMSMVR-4569's description contains a
table of the four affected file paths and their four correct labels — including `"Add Activity"` for the
*Approval Activities* card. That is precisely the counterintuitive answer `eval/phase2/RESULTS.md` records
as the near-miss: the transform's first version singularised the card heading, produced `"Add Approval"`,
and **every gate passed the wrong name.** The fix was to derive the noun from what the button creates.

So on the `full` condition that ticket does not test inference at all — the answer is in the input,
whoever put it there. Control for the block regardless of where it came from.

**Every Phase 3 number is reported twice:**

| Condition | Description text |
|---|---|
| `full` | the description verbatim, Technical Requirements block included |
| `prose` | the block stripped, deterministically, by the documented rule in `eval/phase3/strip.mjs` |

`prose` is the headline number. `full` is the optimistic bound. A large gap between them is itself the
finding — it says the system works on triaged tickets and not on raw ones, which changes who has to be in
the loop.

---

## 3. What "selector" can and cannot mean here

Ground-truth selectors in `run.mjs` (`#t4569 button.add`, `#t5110-nav`) are **inventions of the fixture**
`eval/phase2/fixtures/tickets.html`. No real ticket contains them. Scoring a classifier's recall against
them measures its ability to guess a fixture id, which is not a property anyone wants.

Three levels, scored separately, and never summed:

1. **Key** — exact match against ground truth. The load-bearing number.
2. **Param slots** — did it fill the slots the key requires, and did it name the right *thing* in prose
   terms ("the main navigation", "the search results list")? Scored by string-level agreement with a
   ground-truth phrase, adjudicated once and frozen.
3. **Fixture selector** — reported as an explicitly-labelled upper bound only, because the fixture ids are
   guessable from the ticket key (`#t5110-nav` ← DMSMVR-5110). **This number is not evidence.**

Resolving a prose phrase to a live selector needs a running substrate and belongs to Phase 5.

---

## 4. Abstention is the primary metric, not an error class

ROADMAP §Phase 3: *"Abstention must be preferred to a guess — a misidentified rule produces a confident
fix to the wrong problem, the worst output the system can produce."*

So the reported metrics are:

- **precision** = correct keys / keys emitted. **The gate.** A wrong key is the phase's fatal output.
- **recall** = correct keys / tickets. Coverage. A low recall costs escalations, which is the safe cost.
- **abstention rate** = abstained / tickets, with the reason for each.

A run with 4 correct keys and 6 abstentions beats one with 7 correct and 3 wrong. Any tuning that trades
precision for recall is a regression regardless of what the F-score does.

---

## 5. The control

**A deterministic keyword classifier is built first and reported alongside the model.** Without it there is
no way to tell whether the model contributes anything over matching "arrow key" → composite traversal. If
the model does not beat the baseline on precision, the model does not belong on the path — which would be
the cheapest possible finding.

---

## 6. How the model is invoked — **no API key, ever**

**Decided 2026-08-12 by the product owner: the bot runs inside Claude Code and Cursor, and must not
require credentials of its own.** So the one model-shaped step is performed by the *host's* model — the
agent already in the editor — and the server never holds a key. There is no "call the API" implementation
behind the interface; that path is not deferred, it is out of scope.

What that buys, beyond not managing secrets: the model is already in the user's loop and already paid for,
and the classification lands where a human can see and correct it before anything compiles.

What it costs, and this is the part to design against:

- **A host-driven answer is not reproducible, so it cannot be a repo test.** The deterministic baseline
  (§5) is therefore the only arm pinnable in CI, and its role changes from "control" to "control *and*
  the regression guard".
- **The server must not trust what comes back.** The host model returns a key; the server validates it
  against the catalogue and refuses anything outside the namespace, any missing required param, and any
  malformed response — the same `CompileRefusal` discipline Gate 0 already applies. That validator is
  deterministic code the repo owns, and it is what keeps a hallucinated key off the path.
- **The wiring is host-as-classifier** — established, not assumed. One tool returns the catalogue and the
  prompt, the host model answers, a second tool accepts the key and compiles. MCP *sampling* is out: not
  implemented in either host, and deprecated in the current spec revision. MCP *elicitation* is out for a
  more basic reason — it requests input from the **human**, not from the model, so it does not address
  this step at all, and Cursor does not support it regardless. Host-as-classifier needs nothing beyond
  ordinary tool calls and behaves the same in both hosts.
- **MCP tool input schemas are descriptive, not prescriptive.** The host does not validate the model's
  tool call against the schema before it reaches the server. A JSON-Schema `enum` of the valid keys biases
  the model and guarantees nothing, so the server-side validator is not defence in depth — it is the only
  enforcement that exists.

### The enum trap

The natural pattern — declare `enum: [all keys]`, reject anything outside it, let the model re-read the
error and retry — **converts abstention into eventual compliance.** A model told "invalid key, choose from
this list" keeps guessing until it lands inside the list. An enum of valid keys **cannot express "none of
these apply"**, so a ticket the system genuinely has no key for receives a confident, in-catalogue, wrong
answer: §4's worst output, manufactured by the schema meant to prevent it.

Three requirements follow, and they are why the catalogue is not simply "the 30 templates":

1. **Abstentions are first-class members of the key namespace**, not an error path — separately for "a real
   defect with no key" and "too vague to key", because those escalate to different people. Returning one
   must be a *correct* answer, not a failed attempt.
2. **The retry budget is small, bounded, and exhausting it escalates.** A key that took three rejections to
   arrive at is compliance, not evidence.
3. **The baseline shares the same namespace**, or the two arms are not comparable.

For the held-out measurement, the model arm is driven by **isolated subagents**, one per ticket, each given
only the classifier prompt, the catalogue, and that ticket's text — no access to `run.mjs`, `RESULTS.md`,
`labels.json` or this file. That stands in for the host model faithfully enough to measure the prompt, and
it is labelled as a measurement, not as the shipped path.

---

## 7. Exit criteria

1. `node eval/phase2/run.mjs` reports **7 solved / 3 refused / 0 false PASSes** with every spec **compiled
   from a key**, not hand-written. Same numbers, different provenance. Any movement is a finding.
2. Precision, recall and abstention measured on all 10, in both `full` and `prose` conditions, for both
   the deterministic baseline and the model arm — **reported with intervals and with the baseline
   alongside, and acknowledged as underpowered.** Not as a threshold anyone passes. See §8.
3. `pnpm build && pnpm test` green, with exact-number tests for the new templates.
4. An adversarial review round over 3a and 3b — the repo's standing rule, and every previous round found
   false-PASSes in code with passing tests.

---

## 8. Ten tickets cannot support a precision claim — measured, before any arm ran

Established while building the scorer, and it is the most consequential thing this phase has found so far.
It is recorded here rather than in the results because it constrains what the results are allowed to say.

- **The interval swamps the effect.** 9 of 10 correct gives a 95% Wilson interval of roughly [60%, 98%] —
  the gap between "ships" and "escalates half the backlog".
- **The arms cannot be separated.** Paired over 10 items, the model must beat the baseline on ~5 and lose
  on **zero** to clear p<0.05. A 3–1 win is noise, and reporting it as a result would be the
  "number that moves is a finding" rule applied backwards.
- **The task is close to saturated before the model arrives.** Reading all ten summaries: **9 of 10 name
  the key on their own.** *"No Skip to Main Content link"* **is** `pattern:bypass-block-skip-link`;
  *"Arrow Down on last main nav item moves focus to Home page main content"* **is** the boundary key. Only
  4584 withholds the property. And the summary is unstrippable — it is the first thing any reporter types.
- **The contamination contrast rests on ~5 tickets**, not 10: only 6 descriptions differ between
  conditions, and 4913's names its own fix inside the sentence that states the defect, so no line-level
  rule separates them. A `full`→`prose` gap over 5 items is a direction, not a number.
- **One subagent per ticket yields no variance estimate.** Run k≥5 per ticket — the model's run-to-run
  variance will very likely exceed the between-arm gap, and *that* is measurable without more tickets.

**What 10 tickets can honestly support: a floor on abstention discipline, and a catalogue of failure
modes.** "Zero wrong keys across 10, in both conditions, in both arms" is a real safety statement, because
§4 makes a wrong key the fatal output. "Precision 0.9" is not a real statement.

The unblocker is the held-out set docs/completeness.md already flags as missing — `sv-mosaic`'s `MOS-nnnn`
history, not cloned on this machine.

---

## 9. Round 9 — a false-PASS found while integrating 3a

Not a Phase 3 defect, but found by Phase 3 and fixed inside it. Recorded because ROADMAP predicted it:
*"Assume a ninth review round finds more."*

The behaviour gate builds every scenario's selector as `need('x') ?? scope`, where `scope` falls back to
`spec.target.selector`. **A param name a scenario does not read is silently ignored and the assertion
silently retargets to the spec's target.** `escape-closes` reads `target`; `run.mjs` and Gate 0's new
`pattern:dialog-focus-management` both pass `dialog`.

This is CLAUDE.md's recorded `matchExpectation` defect — *"an `expect` with no recognised key asserted
nothing and returned PASS"* — reopened for `params`, having been fixed for `expect` keys and never swept
into `params`.

### The first proof-of-concept was invalid, and the correction is the reusable part

The probe nested `#dlg` inside a `#outer` section and hid `#outer` on Escape. It reported PASS — but
**`display:none` on an ancestor removes the whole subtree from rendering, so the dialog genuinely was
dismissed and no user was trapped.** `getComputedStyle('#dlg').display === 'block'` is not evidence of
visibility; `display` does not cascade. Measured: on that fixture the *correct* param name returns `pass`
too. Both readings agree, so the retarget is invisible there rather than harmful.

**The shape that makes the two readings diverge is the ordinary one — a dialog portalled to `body`, as
MUI does.** Escape closes the drawer; the dialog stays on screen with focus inside it. Pre-fix `pass`,
correct param `fail`. Fixture at `packages/a11y-verify/test/fixtures/round9.html`.

Generalise it: **a containment fixture must not nest the thing under test inside the thing being hidden**,
or the ancestor's disappearance masks the defect. This is the same family as the round-6 finding that
comparing screenshots as PNG *bytes* does not work — the instrument looked sound and measured nothing.

### The exposure was all 13 scenarios, not the 9 with a `?? scope` fallback

The three without a fallback — `tab-order-matches-dom`, `focus-visible-at-every-stop`, `no-keyboard-trap`
— still silently accepted and ignored an unknown param, and all three returned **`pass`** with
`params: { nonesuch: … }`. Only `focus-moves-into-region-on-open` was genuinely safe, and it is the one
scenario that correctly declares no `within`. **Counting the fallback was the wrong diagnostic**; the
defect was accepting an unrecognised name at all.

### The fix

The param contract lives in one shared table, `BEHAVIOR_SCENARIO_PARAMS` in `assertion-spec` — `gate0`
emits the names and `a11y-verify` reads them, and neither may import the other. Enforcement is **in the
gate**: `runScenario` abstains before touching the page, naming both the unread param and the ones the
scenario does read. `parseSpec` deliberately does *not* reject — that would throw, and a caller error must
abstain, not crash. `need()` now throws if the switch reads a key the table does not declare, so drift
fails loudly in both directions. Gate 0 additionally refuses to compile a template emitting a param no
scenario reads.

Regression suite: `test/adversarial-round9.test.ts`, 27 tests, written against the pre-fix API so it can
run against the old build. Stashing only the fix files and rebuilding: **21 of 27 fail, nine of them
`expected 'pass' to be 'inconclusive'` — nine executed false-PASSes.** Restored: 27/27.

**One false-FAIL fixed alongside:** the reverse-arrow walk was `key === 'ArrowDown' ? 'ArrowUp' :
'ArrowDown'`, so a horizontal toolbar was walked back along the vertical axis — correct markup reported
broken.

**DMSMVR-4584's baseline was worse than near-vacuous.** With the dialog actually opened in
`substrate.setup`, both assertions fail for the right reasons. Without it they abstain — meaning the old
FAIL existed *only* because of the retarget. No assertion was weakened to get there.

---

## Results — measured 2026-08-12

Reproduce: `node eval/phase3/emit-conditions.mjs`, then `wcag-infer classify` for the baseline and
`wcag-infer ingest` for the model arm, then `node eval/phase3/score.mjs <arm>:<condition>=<file> …`.

| Arm | Condition | Emitted | Correct | **Wrong** | Abstained | Precision | Recall |
|---|---|---|---|---|---|---|---|
| baseline | `full` | 4 | 2 | **2** | 6 | 50.0% | 20.0% |
| baseline | `prose` | 6 | 4 | **2** | 4 | 66.7% | 40.0% |
| **model** | **`prose`** | **7** | **7** | **0** | **3** | **100.0%** | **70.0%** |

**Zero wrong keys on the raw condition.** That is the claim §8 says these ten tickets can actually
support, and it is the one §4 gates autonomy on. The precision *number* remains underpowered — do not
quote 100% as a rate.

**The model wins precisely where the baseline is dangerous.** The baseline's two wrong keys are DMSMVR-5055
(*"arrow keys don't work in global search"*) → `pattern:dialog-focus-management`, and DMSMVR-5192 →
`focus-moves-into-region-on-open`. The model got both right, including 5192 — the boundary-versus-traversal
distinction docs/completeness.md flags as the one where the plausible answer *passes on the reported bug*. So
the model is not merely better on average; it is better on the discriminations that carry the risk.

**§5's cheapest-possible-finding did not fire.** The deterministic control does not match the model on
precision, so the model earns its place on the path.

### The contamination result came out backwards

3b's prediction, recorded in `baseline.ts` before scoring: *"the failure I'd bet on: `full` scoring far
above `prose`."* The baseline scored **worse** on `full` — precision 50% vs 66.7%, recall 20% vs 40%.

The Technical Requirements block adds *competing* rule vocabulary, so a keyword matcher ties and abstains
more (60% vs 40%). DMSMVR-4569 abstained on `full` as *"ambiguous: the text supports both `act:97a4e1` and
`act:ffd0e9`"* because the block discusses card headings. **Triage prose helps a model and actively
confuses a keyword matcher.** Worth knowing before anyone assumes enrichment is free.

### The three abstentions, and why two of them dispute the label

- **DMSMVR-4209** — abstained because `count` is required and the prose does not state it. **Both arms
  abstained for the same reason, and they are right.** This is a key-space defect, not a classifier
  failure: `count` is a property of the *page*, not of the ticket, and no reporter writes "there are
  exactly two wrapper divs". A required param that prose structurally cannot supply makes the key
  uncompilable by construction. **`count` must come from the substrate at Phase 5**, or the slot must
  become optional with the assertion abstaining when it is absent.
- **DMSMVR-4584** — abstained `no-key`, arguing that a browser-supplied `confirm()` alert *is not an
  element in the page's DOM or accessibility tree*, so no key can attach an assertion to it. That is
  correct, and it is the same reason RESULTS.md refuses the ticket at the fixer stage. The frozen label
  says `pattern:dialog-focus-management`; `labels.json` already flagged 4584 as "the label most likely
  wrong".
- **DMSMVR-4913** — abstained `no-key`, arguing the property is a *visible* text label consistent with
  peer controls, and that `act:97a4e1` "could pass on the reported bug, since an icon-only button with a
  tooltip already satisfies it." `labels.json` independently flagged 4913 as ambiguous.

**Two of the three abstentions are arguably more correct than the ground truth.** Recall of 70% is
therefore a floor. The labels need adjudication — but adjudicating them *after* seeing the model's answers
is exactly how a held-out set stops being held out, so the change must be argued from the ticket text and
the human diff, never from the fact that an arm disagreed.

### What this run does NOT establish

- **k=1. No variance estimate.** §8 asks for k≥5; run-to-run variance is the one statistically valid thing
  10 tickets can measure, and it is not measured here.
- **No model arm on `full`**, so the contamination gap is measured for the baseline only.
- ~~Params are scored but the slot vocabulary is not yet pinned — the model returned `element` for
  DMSMVR-4569 where the catalogue declares `target`, and it was not refused.~~

  **That sentence was backwards, and the error is instructive.** The **catalogue** declared `element`;
  **`labels.json`** declares `target`. Both arms answered `element` only because the prompt is rendered
  from the catalogue. Writing it the other way round means I assumed the shipped vocabulary matched the
  frozen ground truth without checking — which is exactly the drift the mismatch consisted of.

  Fixed as **D8**, and it was three times larger than this bullet: the single `act:` slot was spelled
  **three ways** — `element` ×16, `region` ×2, absent ×5 — so which spelling a correct answer required
  depended on which ACT rule the ticket happened to be about. Only `97a4e1` was ever measured, which is
  why only one spelling surfaced. **It was also a live incompatibility, not merely a scoring artifact:**
  `validate.ts` refuses any slot the catalogue does not declare, so the shipped server would have refused
  an answer spelled the way the ground truth demands. The catalogue moved to `target`, which is the name
  already load-bearing in `AssertionSpec.target.selector`, `CompileKeyOptions.targetSelector`,
  `PatternTemplate.targetParam` and the MCP tool — while `element` is a **stopword** in the runner's own
  resolver. `labels.json` was not touched, because rewriting held-out ground truth to match the answer of
  the thing being measured is the forbidden move.

  **The param numbers here understate both arms by one slot.** Renaming only the slot key in the archived
  answers — a labelled counterfactual, not a re-measurement — the model arm's params go from 8 of 9 agreed
  (meanF1 0.820) to **9 of 9** (0.901), and the baseline from 3 to 4 agreed. Every key number is unmoved.
