# A11Y-DIFFICULTY-RUBRIC.md

**A domain-truth rubric for WCAG ticket difficulty.**
Written from the accessibility domain's point of view — WCAG 2.1/2.2, the ARIA Authoring Practices Guide,
AccName 1.2, HTML-AAM, ARIA-AT — and grounded, claim by claim, in the measured record of the fix bot at
`/Users/shrinivas.shah/Wcag bot`.

Author's stance: staff-level remediation engineer. Independent of the engineering-manager track building a
mechanical estimator. Where a claim is speculation I label it **[SPEC]**.

---

## 0. The thesis, in one paragraph

Accessibility lore ranks difficulty by *how much code you have to write*. This repo's measured record shows
that ranking is wrong. The right question is not "how long does the fix take?" but **"how far apart are
the thing you can check and the thing the user needs?"** I call that distance the **decidability gap (Δ)**.
Δ = 0 means the evidence that settles "is it fixed?" is the same evidence that settles "does the success
criterion hold?". Δ > 0 means every PASS is a claim about a *proxy*. Every wrong-but-green outcome in the
record — the shipped skip-link (`DMSMVR-4196`), the wrong button name ("Add Approval"), the axe-clean
keyboard regression (`5110`→`5192`) — is a Δ > 0 defect that was routed as if Δ = 0.

**Authoring cost and correctness risk are orthogonal**, and the repo's own gradient proves it. The
expensive tier is real: focus trap, popup teardown, dialog focus management needed a model at 73–107 s
where every label/lang/attribute ticket was deterministic at ~1 s (`LEARNING.md:141-147`). But the *danger*
ran the other way. The cheapest tier produced the one fix that was **wrong and passed every gate**
(`name-card-icon-buttons.ts:1-25`; `CLAUDE.md:512-516`), and the archetypally-easy naming class carries the
widest blast radius in the measured set — 4 and 10 sites for tickets that named one
(`COMPLETENESS.md:72-80`). A rubric that predicts effort is not a rubric that predicts harm, and only the
second one should be allowed to route a bot.

---

## 1. The difficulty axes

Ten axes, and they are not equal. **A2 is the answer to "what predicts difficulty"; A1 is the ruler A2 is
measured with.** A3–A10 move a ticket up a level, or move it sideways into "risk" (§6). Each is stated as
a domain claim, then evidenced against normative sources and against this repo's measured record.

Three of them (A4 polarity, A8 instrument-suspect, A10 self-referential absence) I have not seen named in
any published accessibility difficulty framework, and all three are load-bearing here.

### A1 — Decidability substrate (the spine)

*What class of evidence would settle that the fix worked?* Ordered by strictly increasing inaccessibility
to a machine:

`source tokens` → `computed AX tree` → `painted pixels` → `driven behaviour` → `driven behaviour with an
ordering constraint` → `AT-product / engine behaviour` → `human meaning`.

**Domain grounding.** The break between the first two rungs is normative and is the one authors get wrong
most often: markup does not determine the accessibility tree. AccName 1.2 makes `opacity: 0` text
*contribute* to a name while `display: none` text does not, and makes `aria-labelledby` targets contribute
even when `display: none`, `hidden`, or `aria-hidden="true"`; CSS `::before`/`::after` content joins the
name with no separator (`UNIQUE-CASES.md:70-100`, citing AccName 1.2 and Igalia's Chromium AccName
write-up). Shadow roots and slot-assigned nodes are inside the AccName walk, not an optional enhancement
(`UNIQUE-CASES.md:102-110`). So a fix reasoned from "is this text visible?" is wrong about half the time,
and a `textContent` reader disagrees with real AT.

**Repo grounding.** This axis *is* the repo's measured gradient. `LEARNING.md:141-147`:

> The three tickets the codemods refuse are **all** interaction-shaped: `5192` (focus trap), `5071` (popup
> teardown timing), `4584` (dialog focus management). Every label/lang/attribute-class ticket is
> deterministic at ~1 s; these three needed the model at 73–107 s each. […] "**Markup declares; only the
> browser acts**" — the declarative tier is decidable by inspection, the interactive tier only by
> execution. The felt difficulty gradient *is* the measured one.

**But note what that sentence measures: wall-clock to author.** It does not measure probability of being
wrong. Held separately, below.

### A2 — Decidability gap Δ (the sharpest predictor)

*Distance between the evidence class the available oracle reaches and the evidence class the success
criterion actually requires.*

This is A1 applied twice — once to the check, once to the criterion — and subtracted. It is the axis that
predicts **wrongness**, where A1 predicts **effort**.

- SC 4.1.2 "Name, Role, Value" requires a name. `namePattern: '.+'` decides exactly that. Δ = 0.
- The *user's* need — "the + button should say what it adds" — is SC 2.4.6 territory, decided only by
  meaning. Δ = 3 rungs. The ticket was keyed to 4.1.2, so the loop ran at Δ = 0 while the truth was Δ = 3.
  Result: `CLAUDE.md:512-516` —

  > **A transform must refuse rather than name plausibly.** 4569's first version singularised the card
  > heading — right 3 times of 4, and "Add Approval" where the human wrote "Add Activity" (that card's "+"
  > adds an Activity). **Every gate passed it.** `namePattern: '.+'` verifies a name exists, never that it
  > describes the control.

- SC 2.4.1 "Bypass Blocks" requires that a repeated block *is bypassed*. A structural assertion ("a link
  exists targeting an element with `role=main`") reaches only the proxy. Δ = 1, and it shipped:
  `COMPLETENESS.md:142-143` — "`4196` is a **shipped false-PASS in the wild** […] the wrapper div had both.
  Structural assertions cannot decide this; only *effect* can." The repo closed it by adding a `bypasses`
  param — i.e., by shrinking Δ, not by improving the fixer (`packages/inference/src/catalogue.ts:1122-1126`).

**Placement rule: a ticket's difficulty is the level of its Δ, not the level of its A1.** A D0-cheap fix
with Δ = 3 is a D6 ticket wearing a D0 costume, and that costume is what makes it dangerous.

### A3 — Locality and arity (single-node vs cross-node vs cross-file)

*How many nodes, files, and non-a11y consumers must move together for the fix to be correct?*

**Domain grounding.** WCAG conformance is conjunctive at the page level: a partial fix does not partially
conform. Naming three of four sibling controls leaves the page failing 4.1.2.

**Repo grounding** — and this is where lore is measurably wrong. `COMPLETENESS.md:72-80`:

> `DMSMVR-4569` names the Notes "+" button. The human changed **4 files** […] `DMSMVR-4913` names Restore.
> The human changed **10 button definitions**. Both name tickets in the set exhibit it. **The ticket text
> systematically understates the fix.**

And `COMPLETENESS.md:110-120`: `maxFilesChanged: 5` "is below what 4 of 10 real fixes needed (9, 12, 13,
14 files)", and `allowedWritePaths: ['src/**']` "forbids 16 of 16 files the humans touched." Also
`COMPLETENESS.md:91-98`: 5 of 10 tickets had to rewrite Playwright selectors in lockstep, because
`DMSMVR-4209` removed an `aria-label="record-title"` that was simultaneously a test hook and a real defect.

**The naming class — the archetype of "easy" — has the widest arity in the measured set.**

### A4 — Polarity risk (does a neighbouring defect require the *opposite* edit?)

*Can the same ticket sentence describe two defects whose correct fixes are contradictory?*

This axis is, in my judgment, the most under-named in the industry and the one the repo's own catalogue
shouts about hardest. It matters because polarity failures are the only class where a wrong classification
is **anti-correlated** with truth: every other wrong key yields an inapplicable spec that fails safe, but a
polarity error yields a *verified* fix to the mirror-image defect.

Four measured polarity pairs, verbatim from `packages/inference/src/catalogue.ts`:

| Pair | The trap |
|---|---|
| `act:80af7b` ↔ `pattern:dialog-focus-management` | "**THE MOST DANGEROUS PAIR IN THIS CATALOGUE.** The two return OPPOSITE verdicts on a correct APG modal: 80af7b asserts focus CAN leave, the pattern asserts focus is CONTAINED. A modal is supposed to cycle." (:806-813, restated :1226-1232) |
| `act:97a4e1` ↔ `pattern:generic-wrapper-has-no-aria-label` | "Both tickets say 'aria-label' and they want opposite changes." (:261-266, :1143-1149) |
| `act:5c01ea` ↔ `act:4e8ab6` | "OPPOSITE directions. […] Emitting one for the other produces a fix that removes what should be added." (:576-582) |
| `pattern:composite-arrow-traversal` ↔ `pattern:composite-arrow-boundary` | "ABSENCE versus OVER-REACH […] for the boundary defect, 'every *does the arrow move focus* assertion passes on the broken version'." (:956-963) |

Add a fifth the catalogue splits three ways but does not name as a polarity family: the **three focus
directions on a dialog** — into (`focus-moves-into-region-on-open`), contained
(`dialog-focus-management`), returned (`focus-returns-to-invoker`, which G6 implements and no key
compiles). All three share every cue word, which is why `pattern:dialog-focus-management` needs 18 veto
strings to avoid swallowing the other two (:1258-1278).

### A5 — Temporal / lifecycle dependence

*Does the correct answer depend on **when** you look, and is the correct fix a **sequence** rather than a
state?*

**Domain grounding.** Several criteria have no stable state to assert. SC 4.1.3 Status Messages: the live
region must exist in the DOM *before* the message is injected — ARIA22's procedure step 1 checks the
container pre-exists, and same-tick create-and-fill announces nothing in many AT/browser pairs
(`.worktrees/S1-skills/skills/live-regions-announcements.json`, `antiPatterns[same-tick-create-and-fill]`).
The modal close path is normatively ordered: lift `inert` → restore focus synchronously → then hide the
overlay; restoring focus into a still-inert ancestor is a silent no-op and focus lands on `<body>`
(`UNIQUE-CASES.md:166-174`). Virtualized lists must update `aria-posinset`/`aria-setsize` synchronously
*before* the recycled cell's text swaps; `useEffect`/rAF lets AT read stale indices
(`UNIQUE-CASES.md:260-268`).

**Repo grounding — the transform layer learned this the hard way twice.**
`packages/codemod/src/transforms/recipes.ts:73-89`:

> Wait for the app's own handler to REVEAL the region, not merely for the next task. `setTimeout(0)` fired
> before an async reveal, and focusing inside a `display:none` container is a silent no-op — the transform
> reported success and changed nothing.

And `recipes.ts:1-15`: a parse-time binding "bound nothing at all when the composite is rendered later —
which is every React app, i.e. the actual target. It would have silently no-opped in Apex while passing
against a static fixture: a transform that appears to work and does nothing is worse than one that
refuses."

The pointer class is the pure form: `DMSMVR-5071`, where a `mousedown`/`focusout` handler tears the target
down before `mouseup`, so the click never lands. `event-timing-teardown.json` records the sharp corollary:
"Synthetic `locator.click()` in tests is not evidence the page is fixed: it dispatches to the element
regardless of teardown."

### A6 — AT-product and engine divergence

*Does the correct answer differ across NVDA / JAWS / VoiceOver, or across Blink / Gecko / WebKit?*

**Domain grounding.** The normative reading of a native modal `<dialog>` differs from the APG custom-dialog
convention: for `showModal()`, Tab **may** leave into browser chrome, and must only be prevented from
reaching *author* content behind (`UNIQUE-CASES.md:176-184`). `display: contents` on a focusable control
removes its box and, cross-engine, kills the Tab stop and the focus ring (`UNIQUE-CASES.md:114-122`).
`content-visibility` AX exposure diverges between WebKit, Gecko and Chromium (`UNIQUE-CASES.md:144-152`).
The Popover API adds *guardrails* — `aria-expanded` on `popovertarget`, Tab-order splice, Esc dismiss —
but assigns **no** `dialog`/`menu`/`tooltip` role, does **not** trap focus, and does **not** inert the
background; Safari may omit some guards (`UNIQUE-CASES.md:156-164`).

**Repo grounding.** `ROADMAP.md:370` — "**Keyboard verification is Chromium-only.** Measured: Firefox
cannot tab past an iframe from the parent". `edgecases.md:274` — "Firefox traps Tab in iframes; WebKit
often cannot Tab to buttons." And every skill pack's `atNotes` closes with a variant of "No live
NVDA/JAWS/VO re-check in this draft (UNIQUE-CASES §10)" — the reason the packs split `testableClaims` from
`lore` at all.

**A6 does not increase authoring cost.** Sometimes the fix is one attribute. It increases the cost of
*knowing you are right*, which is the whole point of this rubric.

### A7 — Normative exception density

*How many normative carve-outs must be evaluated before the defect is even a defect?*

An axis the industry routinely omits, and one this repo's research explicitly promotes to a rule:
"**Exceptions are normative.** 2.5.7 Essential, 2.5.8 Inline/Essential, 3.3.8 Mechanism/Object
recognition, 2.4.11 author-vs-UA: automation that ignores exceptions is hostile" (`UNIQUE-CASES.md:297`).

Concretely: SC 2.5.8 Target Size has **five** exceptions (inline-in-sentence, user-agent unmodified,
essential, identical-function-available-larger, spacing) (`UNIQUE-CASES.md:210-216`). SC 2.5.7 excepts
Essential (freehand drawing, signatures) and unmodified UA controls; a custom JS slider loses the UA
exception (`UNIQUE-CASES.md:218-226`). SC 2.4.11 explicitly scopes obscuring to **author** content —
obscuring by browser chrome is out of scope (`UNIQUE-CASES.md:198-206`). SC 3.3.8 is satisfied by password
managers / paste, so "password field" is not itself a failure (`UNIQUE-CASES.md:228-236`).

Exception density matters because **the exception is nearly always a judgment about purpose**, which drags
a geometrically-decidable criterion up to the meaning tier for its *applicability* decision, even while its
*measurement* stays mechanical.

### A8 — Tooling-truth divergence (is the baseline itself trustworthy?)

*Does this class have documented false positives on correct markup — from the scanner **or from the
behaviour checker**?*

This axis exists because a fix bot's first premise — "a defect was found" — is sometimes false, and a bot
that "repairs" correct code is the worst output it can produce. `UNIQUE-CASES.md:68`:

> a bot that treats every G1 violation as a fixable WCAG miss will "repair" correct APG markup and
> framework internals. Catalogue keys need a *tooling FP* abstain class, not only `abstain:no-key`.

Documented axe shapes: the official W3C APG `menu-button-actions-active-descendant` example fails
`scrollable-region-focusable` (axe-core#4914) — and the naive fix, making every option a Tab stop,
**breaks the pattern**; Fluent/Tabster focus-sentinel nodes flood `aria-hidden-focus`; a Playwright
journey click leaves `:hover` applied so axe grades a transient pseudo-class for `link-in-text-block`;
`p-as-heading` fires on explicit `role="heading"` (axe-core#5283); `color-contrast` fires on empty inputs
and on decorative text (#4260, #4755). Skeleton loaders and pre-hydration markup score as serious contrast
failures (`UNIQUE-CASES.md:280-288`).

**And the sharpest evidence is not about axe at all — it is about the repo's own behaviour keys.** From
the live defect hunt on the Apex global-search overlay (`HANDOFF.md:290-296`):

> Three of our own pattern keys (`focus-moves-into-region-on-open`, `dialog-focus-management`,
> `composite-arrow-boundary`) would have **FAILED this correct widget** — direct input for the planned
> tooling-FP abstain class.

That is the strongest single statement of this axis anywhere in the record: **the behavioural tier, which
exists because scanners are blind, has its own false-positive surface on correct APG implementations.**
Escalating "the arrow boundary is broken" on a widget whose boundary holds sends a human to break it.

### A9 — Ticket-text underdetermination

*Is the report specific enough to key at all — and does it state the true extent?*

The repo already models the first half with three first-class abstention keys
(`packages/inference/src/catalogue.ts:1296-1374`): `no-key` (real defect, no key states it), `too-vague`
(no defect identified at all), `ambiguous` (candidates exist; the text does not choose). The design note at
:12-23 is exactly right and worth preserving as domain doctrine:

> an enum of valid keys structurally cannot express "none of these apply", so a model told "invalid key,
> choose from the list" keeps guessing until it lands inside the list. That converts abstention into
> eventual compliance.

The second half — *extent* underdetermination — is unmodelled, and A3 shows it is the norm rather than the
exception.

### A10 — Self-referential absence — **[my addition; the repo measured it and did not name it]**

*Is the property that would identify the target the same property that is missing?*

A class of accessibility defect is defined by an **absence**, and the standard way to locate an element —
by role and accessible name — depends on the very thing that is absent. That is not a tooling wrinkle; it
is a structural property of the defect class, and it makes "easy" tickets unaddressable.

Measured, twice, in `HANDOFF.md:168-187` / `ROADMAP.md:320-330`:

> the ticket's own defect is that a set of buttons have **no accessible name**. […] `resolve.ts` resolves
> a classifier's phrase to a selector by **role + accessible-name substring match only** […] Every
> button-role candidate on the fixture has accessible name `""`, so the match structurally fails:
> `UNRESOLVABLE-SELECTOR` at the resolve step, every time, regardless of phrasing. […] **there is no
> live-model phrasing of this ticket that resolves.**

The same shape appears at the *oracle* layer and needed its own escape hatch: "every gate calls a missing
element `inapplicable`, so 'there is no skip link' escalated forever. `mustExist` is the opt-in"
(`CLAUDE.md:517-519`). And again at the AX layer: "a nameless roleless element is not a node in the tree",
so "this wrapper must have no accessible name" is unstatable as an AX assertion — which is why G8 exists
(`packages/a11y-verify/src/gates/dom.ts:5-22`).

**The general law: absence-defined defects require a locator language and an assertion language that can
quantify over what is *not* there.** Presence-based addressing fails on exactly the highest-volume classes
— missing name, missing alt, missing skip link, missing landmark, missing label. This axis is invisible in
every published a11y difficulty framework I know of, and it is why "add an aria-label" is harder to
*automate* than it is to *do*.

---

## 2. The ordinal scale

Seven levels. The level is set by **Δ (A2)**, using **A1** as the ruler. Modifiers from A3–A10 apply after.

### The placement procedure (usable without me)

1. **Name the evidence that would settle "the criterion now holds."** Not "the check is green" — the
   criterion. That evidence class sets the level.
2. **Name the evidence the available oracle actually reaches.** If it is a lower rung, the ticket sits at
   the *criterion's* level, not the oracle's. (This step is the whole rubric.)
3. **Ask whether a neighbouring defect requires the opposite edit** (A4). If yes: `+P` — never auto-fix
   without the discriminating observation in evidence.
4. **Ask whether the answer depends on *when* you look or *which* AT/engine** (A5/A6). If yes: floor at
   **D4** / **D5** respectively.
5. **Ask whether any part of the answer is words a human must own, or an intent claim** (A7 exceptions,
   judgment). If yes: that part is **D6**, and the ticket must be *split*, not averaged.
6. **Ask whether the defect is an absence whose identifier is the missing thing** (A10). If yes, the
   ticket needs an explicit target and an existence assertion; it cannot be addressed by name-based
   addressing at all.
7. **Count the sites, files and non-a11y consumers** (A3). This sets **risk**, not level — see §6.

---

### D0 — Token-decidable

**Definition.** Both the defect and its repair are fully determined by the source token stream, against a
*closed, normative* value space. No rendering, no execution, no meaning. A correct fix is a table lookup.

**Criteria and shapes.** Missing/invalid `html[lang]` (3.1.1); empty `<title>` (2.4.2); `<meta
http-equiv="refresh">` with a 1–20 h delay (2.2.1); `user-scalable=no` / `maximum-scale<2` (1.4.4);
`aria-*` attributes WAI-ARIA does not define (4.1.2, ACT 5f99a7); `role` tokens that are not roles (1.3.1,
674b10); ARIA states not permitted on the element's role (4.1.2, 5c01ea); `headers=` referencing cells
outside the table (1.3.1, a25f45).

**Repo:** transforms `set-html-lang`, `remove-meta-refresh`, `allow-viewport-zoom`,
`strip-undefined-aria-attrs`, `strip-invalid-role`, `strip-aria-not-permitted`, `drop-broken-headers-attr`.
Measured deterministic at ~1 s, no model (`LEARNING.md:141-143`).

**The D0 precondition, and how it fails.** D0 requires the normative table to be closed *and the engine to
implement it*. Where it isn't, a D0-shaped defect is not D0. `packages/gate0/src/templates.ts:79-131`
records six such: axe's `aria-valid-attr-value` accepts `aria-errormessage="a b"` where the attribute takes
one ID reference (ACT 6a7281 — a measured false-PASS); `duplicate-id` "axe ships DISABLED", so ACT e6952f
and 3ea0c8 never fire; `th-has-data-cells` "only ever returns `incomplete`, and incomplete is an
abstention, not a detection."

**Also binding: the role→attribute table must be imported, never restated** — and the repo measured the
cost of getting this wrong. `CLAUDE.md:178-183`:

> `ARIA_ROLES` and the role→attribute table were hand-written and disagreed with axe on **46 roles, every
> disagreement in the deleting direction** — `aria-expanded` was omitted from 43 roles axe allows it on,
> so an ordinary disclosure `<li>` had its state stripped and the deletion reported as a fix.

That is D0's characteristic failure: the level is only as closed as the table, and a *second* copy of the
table is not a second opinion — it is a slow-motion regression generator. Note the direction, too: the
drift was uniformly toward deletion, so the "safe, mechanical" tier was silently removing live semantics
from working widgets.

**And D0's other hazard is the parser, not the rule.** The repo's transforms operate on real source, and
the ACT corpus is plain HTML: "no JSX, no nested tables, no `>` inside an attribute value" (`CLAUDE.md:161-166`).
A tag scanner that truncated at the `>` inside `onClick={() => go()}` turned attribute *insertion* into a
syntax error — `<button onClick={() = tabindex="-1"> go()}>` — in every `.tsx` file. The docstring had
argued the truncation was safe "because a truncated tag fails the attribute lookup rather than matching
the wrong element", which is true of **removals only**. *A safety argument that holds in one direction is
not a safety argument.*

---

### D1 — Computed-tree decidable

**Definition.** The defect is a property of the **computed accessibility tree**, which the markup does not
determine. You must let a browser run AccName / HTML-AAM to know the answer. The repair is still mechanical
**iff** the material to repair with already exists on the page.

**Criteria and shapes.** Empty accessible name on a button/link/field where a label exists but is miswired
(4.1.2); `aria-hidden="true"` over focusable content (4.1.2, ACT 6cfa84); a name that is only the
browser-supplied default (`input[type=image]` → "Submit Query", ACT 59796f); missing required states for a
declared role (4.1.2, 4e8ab6); a `role="list"` owning the wrong children (1.3.1, bc4a75); `aria-label` on a
non-interactive wrapper that shadows its own content (1.3.1).

**Why this is a distinct level, and not "D0 with extra steps."** The four AccName traps
(`UNIQUE-CASES.md:70-110`) mean a source-only reader is systematically wrong: pixel-invisible ≠
AccName-hidden; explicit `aria-labelledby`/`aria-describedby` pierce every hide *by design*; pseudo-element
content joins the name; shadow/slot content is inside the walk. The repo hit all four —
`edgecases.md:269` records that Playwright's aria snapshot is not a full AX tree ("No description, range,
posinset, aria-required/current/invalid — **78/395 P1 assertions need CDP (G2b)**"), and `CLAUDE.md:292-294`
records a shadow-piercing defect where "G2b resolved 1 of 2 nodes."

**The split inside D1 — and it is the single most useful boundary in the whole naming class.** From
`packages/codemod/src/transforms/wire-existing-label.ts:1-45`:

> Roughly half of unnamed fields have label text sitting right there in the DOM, merely wired up wrong; the
> other half have no label text anywhere, and naming those means *writing* the label. This transform does
> the first and refuses the second, and the routing test between them is purely structural — *does a
> text-bearing candidate exist?* — never a judgment about whether some nearby text reads like a label.
> **Nothing is ever invented.**

The half with a source is **D1**. The half without is **D6**. They arrive as the same ticket
("this field has no label"), and the *only* honest router between them is structural.

The sharpest refusal in that file is worth quoting because it is the case every naive labeler gets wrong:

> `<div role="textbox">first name</div>` — for a textbox, content is the VALUE, not a label — reusing it
> would announce the field's contents as its name. […] That last one is the sharpest. It looks exactly like
> a fixable case and is not.

---

### D2 — Pixel-decidable

**Definition.** The answer is in what gets painted. Mechanically decidable, but the measurement has a
**domain of validity** and must abstain outside it. Distinct from D1 because the AX tree can be perfect
while the pixels fail, and vice versa.

**Criteria and shapes.** Text contrast (1.4.3); focus visibility as a perceptible paint change (2.4.7);
Focus Appearance geometry — changed area ≥ 2 CSS px perimeter, contrasting **3:1 against its own unfocused
colour**, not against the page (2.4.13 AAA, `UNIQUE-CASES.md:188-196`); target size geometry (2.5.8);
focus rect ∩ author sticky layers (2.4.11); non-text contrast (1.4.11).

**Repo.** G7's abstention list is the model of doing this correctly —
`packages/inference/src/catalogue.ts:758-762`:

> G7 ABSTAINS on any paint mechanism it cannot model — gradients, background images, opacity, filter,
> mix-blend-mode, pseudo-element backgrounds, descendant text colour. Each of those previously reported
> 21.00:1 on text whose true ratio was ~1:1.

And G6's focus check decides by pixels for a measured reason: `edgecases.md:117` — "`:focus-within {
transform }` painted nothing and still passed byte-diff noise."

**The D2 caveat that matters most.** *Measuring* the ratio is D2. *Choosing the replacement colour* is a
design decision with brand authority attached. The repo already knows: `strengthen-text-contrast` is
annotated "the one transform whose output must never auto-merge, because it always changes a visible brand
colour" (`packages/codemod/src/transforms/index.ts:51-52`). This is the cleanest example in the repo of
difficulty and risk coming apart — see §6.

---

### D3 — Behaviour-decidable (single actor, one sequence)

**Definition.** Only execution decides. One actor, one input sequence, a deterministic end state you can
assert. This is where "markup declares; only the browser acts" starts to bind.

**Criteria and shapes.** Tab can leave a region (2.1.2); arrows traverse a composite (2.1.1 + APG); arrows
hold at the boundary (2.4.3); Escape dismisses (APG dialog); focus moves into a region on open (2.4.3);
activating a skip link lands focus past the bypassed block (2.4.1); `aria-expanded` flips with the
disclosure; exactly one tab stop in a composite (roving tabindex).

**Repo.** The 13 `BehaviorScenario`s in `packages/assertion-spec/src/schema.ts:75-106` are precisely this
tier. Five of them were added in Phase 2 *because* `COMPLETENESS.md:54-70` measured that 7 of 13 properties
real fixes established could not be stated at all — "Phase 2 therefore starts as a schema change, not a
template-writing exercise."

**D3 is where every polarity pair lives** (A4). It is also where the repo's measured 73–107 s model tickets
sit — but note *why* they needed a model: not because the assertion was hard to state, but because the fix
was a **repair of existing logic**, which no additive codemod can do (below).

---

### D4 — Lifecycle-decidable (ordering *is* the defect)

**Definition.** Execution is necessary but not sufficient: the correct fix is a **sequence**, and there is
no stable state that distinguishes fixed from broken. Any check that samples a single moment can be green
while the defect is intact.

**Criteria and shapes.** Pointer teardown between `mousedown` and `mouseup` (2.1.1 for pointer users);
close-path `inert`-then-restore-focus ordering (2.4.3 / 2.1.2); live-region create-empty-then-fill (4.1.3);
virtualized `aria-posinset`/`aria-setsize` synchronous update before the text swap (1.3.1 / 4.1.2);
hydration and skeleton-loader timing (tooling / 1.4.3); "settled UI" as the precondition for any scan at
all.

**Repo.** `DMSMVR-5071` is the canonical instance, and it is the one COMPLETENESS singles out as invisible
to the keyboard tier: "**Pointer activation does not destroy the focus target** — A mouse bug *caused by*
focus handling. No keyboard assertion sees it" (`COMPLETENESS.md:64`). The `focus-region-on-open` recipe's
rAF-to-a-deadline poll and the roving recipe's `MutationObserver` re-seed
(`packages/codemod/src/transforms/recipes.ts:25-89`) are both scar tissue from this tier.

**Why D4 is a distinct level and not "D3, harder."** In D3 you can assert an end state. In D4 the end state
is identical in both worlds — the difference is *when things happened*. That is a categorical change in
what an oracle must be, not a quantitative one.

---

### D5 — AT-product / engine-divergent

**Definition.** The correct answer differs by assistive-technology product or by browser engine, and no
single-engine, no-AT oracle can settle it. Authoring may be trivial; *knowing you are right* is not
available.

**Criteria and shapes.** Native `<dialog showModal()>` Tab reaching browser chrome — PASS — versus reaching
author content — FAIL (2.1.2 interpretation); `display: contents` on interactive/table/list/heading
elements (4.1.2 / 2.1.1 / 1.3.1); tables rewritten with `display: flex|grid|block` losing AT table
navigation while axe stays green (1.3.1); `content-visibility` AX exposure; forced-colors mode (~4 % of
Windows users; buttons and `box-shadow` focus rings vanish); Popover API guard coverage in Safari; live
region announcement reliability; NVDA browse-vs-focus mode and JAWS forms mode transitions; VoiceOver's
`aria-modal` handling.

**Repo.** `edgecases.md:274`, `ROADMAP.md:370`, and the whole `testableClaims`-vs-`lore` split in the S1
skill packs. Measured cross-engine: "Firefox cannot tab past an iframe from the parent document, and
WebKit will not Tab to a button at all unless macOS Full Keyboard Access is on" — on three plain buttons,
"Chromium walks all three, WebKit yields `iframe → BODY → iframe → BODY`" (`CLAUDE.md:453-463`). The gate's
handling is exactly right: it proves the buttons are *programmatically* focusable and reports that the
engine's tab order excludes them, rather than claiming "no focusable elements", which "would send a fixer
to add tabindex that is not missing."

`LEARNING.md:168-175` states the design consequence correctly: real-AT knowledge enters **authoring** via
`atNotes` at zero runtime cost, and never enters **verification**. That is the right call, and it is also
an admission that D5 is unverifiable in this architecture.

**The one number that looks like it refutes this tier, and why it does not.** G4 records that "393 of 395
priority-1 assertions (99.5%) are satisfiable without a real AT" — the two exceptions being
`combobox-select-only`'s `textFocusedOptionPopup` and `menubar-editor`'s `changeModeFromReading`, which
"assert an assistive technology's own internal navigation-mode state, which is not a property of the page"
(`packages/a11y-verify/src/gates/aria-at.ts:15-28`). Read naively, that says AT divergence is 0.5 % of the
problem. It does not, and the repo says why one paragraph later: **priority 1 was curated by W3C to be
AT-agnostic** — "W3C were already filtering AT-specific assertions out of priority 1", and priority 2's
unsatisfiable rate is 12.5 %, twenty-five times higher (`aria-at.ts:95-105`). The 99.5 % is a property of
a set selected for the property being measured. D5 is the region *outside* the ARIA-AT P1 corpus, which is
precisely why no number in the repo bounds it.

**A hard normative note the industry gets wrong:** `UNIQUE-CASES.md:176-184` — "modals must trap focus
forever" is an APG *custom-dialog* convention, and applying it to a native modal produces worse UX. The
repo's own trap logic inverted on exactly this distinction, and the fix inverted it back the other way:
D11(c) records that a later change had to be checked against "the failure mode run 8's native-`<dialog>`
fix caused", i.e. the two correctly-PASSing `80af7b` cases flipping. **A single engine-behaviour judgment
call moved verdicts in both directions on this class.**

---

### D6 — Meaning-dependent

**Definition.** The correct answer is not a fact about the page. It is a fact about what the page is *for*,
what the image *shows*, what the link *goes to*, or what the author *intended*. No amount of execution
decides it, and no amount of context window converts it into a decidable question — because the ground
truth is not in the artifact.

**Criteria and shapes.** Alt text content (1.1.1); decorative-vs-informative (1.1.1); link purpose wording
(2.4.4); descriptive headings and labels (2.4.6); heading *hierarchy* semantics (1.3.1); error
identification, phrasing, and suggestion (3.3.1 / 3.3.3); captions, transcripts, audio description (1.2.x);
every "Essential" exception claim (2.5.7, 2.5.8, 1.4.10 data tables, 1.4.3 logotypes); **which APG pattern a
widget actually is** (see §4.8); the correct replacement value for a brand colour token.

**Repo.** `NO_KEY_DEFECTS` names these as deliberate, not accidental, omissions
(`packages/inference/src/catalogue.ts:1459-1464`): `sc-2.4.6-descriptive-headings-labels` — "A judgment
about meaning; deliberately never templated"; `sc-1.1.1-decorative-judgment` — "Ground truth is in pixels,
so this project keeps it with a human." `edgecases.md:34` states the danger precisely: "A wrong decorative
call silently hides real content."

**And the founding lesson of the whole rubric: the "Add Approval" defect was a D6 property wearing a D1
ticket.** The repo's own resolution is the correct general rule
(`packages/codemod/src/transforms/name-card-icon-buttons.ts:19-24`):

> It was fixed by removing the guess, not by improving it. […] **where that signal is absent the whole
> ticket is escalated** rather than naming three of four. WCAG is conjunctive, so a partial fix FAILs
> anyway, and an escalation costs less than a plausible lie.

---

### Modifiers

| Modifier | Trigger | Effect |
|---|---|---|
| **+P** polarity | A neighbouring key states the opposite requirement using the same vocabulary (A4) | Never auto-fix without the discriminating observation captured as evidence; otherwise `abstain:ambiguous` |
| **+N** multi-site | The ticket names one instance and the class has N sites (A3) | Does not raise the level; raises **risk** and mandates a node-count assertion + a whole-page substrate |
| **+X** exception-dense | ≥ 2 normative exceptions gate applicability (A7) | The *applicability* decision is floored at **D6** even when the measurement is D2 |
| **+FP** tooling-suspect | The class has documented FPs on correct markup — from the scanner *or* from the behaviour gates (A8) | The baseline must be independently confirmed before any fix; else refuse |
| **+R** repair-not-insert | The defect is *wrong existing logic*, not absent logic | Floors at **D4** and forbids additive edits — the founding defect |
| **+A** self-referential absence | The identifying property is the missing one (A10) | Requires an explicit target and an existence assertion; name-based addressing cannot reach it |

**+R deserves its own emphasis, because the repo's entire refusal vocabulary is organised around it.**
`CLAUDE.md:508-511`:

> **An additive codemod cannot repair wrong logic.** The APG roving-tabindex recipe fixes 5055 and 5110
> outright, but on 5192 the defect *is* an existing handler: injecting a second listener left focus
> escaping exactly as before while the transform **reported success**. […] Of the ten, three were repairs
> of existing logic and all three refused.

The transform layer's `RefusalKind` union (`packages/codemod/src/types.ts:29-75`) is the taxonomy of
"silent success" this produced, and every member is traceable to one observed incident:
`existing-behaviour` (5192, the second handler), `signal-missing` (4569, the plausible wrong name),
`attribute-conflict` (4196 — "appending `tabindex`/`role` to an element that already has one emits a
duplicate attribute, which the parser silently discards — a change reported but not made"),
`ambiguous-target` ("two candidates is an escalation, never a ranking problem"), and `no-change` ("a
transform that claims edits but produces no diff never gets to call itself a patch"). The file's own
summary is the law: *"Codemods handle missing behaviour well and wrong behaviour not at all."*

**This is a general domain law, not a repo quirk: absence is additive; wrongness is not.** "Add the missing
thing" is a safe class at every level of A1. "The thing that is there is wrong" requires reading and
re-deriving the original author's intent, which is authoring, not applying.

---

## 3. Worked placements

Level = base level + modifiers. "Why hard" names the specific mechanism, not a vibe.

| # | Defect | Level | Why it sits there — the specific mechanism |
|---|---|---|---|
| 1 | **Missing `alt` on a content image** (1.1.1) | **D6 +A** (detection D1) | Presence of *a* name is D1; the correct name is not in the artifact. `edgecases.md:34-37`: fix is HUMAN; wrong-alt is ACT `qt1vmo`, "pure judgment over pixels." A bot that emits alt text produces the most unreviewable diff in accessibility — it always looks plausible. |
| 2 | **Decorative vs informative** (1.1.1) | **D6** | Not a harder version of #1 — the *opposite* answer. `alt=""` hides content permanently and silently. The SO scrape records the industry anti-pattern verbatim: "aria-hidden=true on all images to skip alt" (`edgecases.md:316`). Never a codemod default. |
| 3 | **Empty button/link name, label exists in DOM** (4.1.2) | **D1 +N +A** | Mechanical *if and only if* a text-bearing candidate exists (`wire-existing-label`). +N because both measured name tickets were 4- and 10-site fixes and understated by the ticket text (`COMPLETENESS.md:72-80`). +A because the target cannot be located by name — measured `UNRESOLVABLE-SELECTOR`, twice, with no phrasing that resolves. |
| 4 | **Empty icon-button name, no label anywhere** (4.1.2) | **D6 +A** | Naming means authoring. The measured failure: "Add Approval" vs "Add Activity", *every gate green*. Safe only when an explicit machine-readable declaration of the control's effect exists (`data-adds`, a `common.navigate` drawer type) — i.e. when the meaning has already been written down by a human. |
| 5 | **Viewport blocks zoom** (`user-scalable=no`, 1.4.4) | **D0** | Closed normative value space; one meta tag; `allow-viewport-zoom`. The cleanest true-D0 in the set. Note it is *necessary but not sufficient* for 1.4.10 Reflow, which is a different, unsolved ticket (`edgecases.md:154`). |
| 6 | **Missing/invalid `html[lang]`** (3.1.1) | **D0** | Lookup against a language-tag registry. Exiled from this bot's fix loop only for architectural reasons (page scope) — see §7.5. |
| 7 | **Text contrast too low** (1.4.3) | **D2 +FP**, token choice **D6** | Arithmetic is exact; the *measurement* abstains on gradients, blend modes, opacity, pseudo backgrounds (each previously reported 21:1 on ~1:1 text). +FP: axe fires on empty inputs and decorative text (#4260, #4755), and on pre-hydration skeletons. The replacement colour is a brand decision — never auto-merge. |
| 8 | **Skip link missing or broken** (2.4.1) | **D3 +A**, low risk | Only *activation* decides: the shipped false-PASS put `id="main-content"` on a wrapper that still contained the nav (`COMPLETENESS.md:142-143`). +A: "every gate calls a missing element `inapplicable`, so 'there is no skip link' escalated forever" until `mustExist` was added. Also a rare case where absence makes the *fix* safe — you add a node that did not exist and change no existing behaviour. |
| 9 | **Unwanted keyboard trap** (2.1.2) | **D3 +P +R** | +P: shares every cue word with "the modal must trap focus", and the two assert opposite things. +R when the trap is produced by existing handler logic. `edgecases.md:83`: FAIL only on a *demonstrated cycle*; budget exhaustion is not a trap; truncated walks must be INCONCLUSIVE. |
| 10 | **Modal focus management** (APG dialog / 2.4.3, 2.1.2) | **D3 → D4 +P +R** | D3 for entry/containment/Escape; **D4 for the close path**, where `inert`-before-restore-focus strands focus on `<body>` and an open-state-only check cannot see it (`UNIQUE-CASES.md:166-174`). +P across three focus directions. Not one ticket — four assertions, of which the repo compiles two. |
| 11 | **Live regions / toasts / status messages** (4.1.3) | **D4 → D5** | D4: the region must pre-exist empty; same-tick create-and-fill announces nothing (ARIA22 step 1). D5: announcement reliability is AT-product-specific and unverifiable without real AT. No Gate 0 template exists, correctly (`NO_KEY_DEFECTS: sc-4.1.3-status-messages`). The +D5 half is why "add `aria-live`" is not a fix. |
| 12 | **Roving tabindex / arrow keys in composites** (2.1.1 + APG) | **D3 +P +R** | Two opposite defects (dead arrows vs escaping arrows) with one vocabulary. `single-tabbable-in-composite` is *not* a substitute: "a composite with one tab stop and completely dead arrow keys satisfies it" (`schema.ts:89-91`). Orientation matters — do not wire ArrowDown/Up on a toolbar APG wires to ArrowLeft/Right. |
| 13 | **Dragging without a non-drag alternative** (2.5.7) | **D3 +X**, applicability **D6** | Detecting drag listeners is D3; deciding whether a *single-pointer* alternative exists requires knowing what counts as equivalent function. Passing 2.1.1 with arrow keys does **not** pass 2.5.7 — a widely-held error. Essential (freehand/signature) and unmodified-UA exceptions are judgment. No key today. |
| 14 | **Target size** (2.5.8) | **D2 +X +FP**, applicability **D6** | Geometry is D2, but requires **hit-testing against obscurers**, not `getBoundingClientRect` — axe #5223 misses a fully obscured input, #4350 false-positives in fake stacking contexts. Five normative exceptions gate applicability, and "essential" (map pins, dense viz) is a purpose claim. |
| 15 | **Focus not obscured** (2.4.11) | **D2 +X** | Rect ∩ `position: fixed\|sticky` **author** layers. The exception is the whole difficulty: obscuring by user-agent chrome is explicitly out of scope, so a naive "is the focused element visible?" check false-fails on viewport clipping. |
| 16 | **Nested interactive controls** (4.1.2, `nested-interactive`) | **D1 detect, D6 fix** | Detection is a tree property. The *fix* is structural — siblings plus stretched-link CSS — and changes the card's navigation model. `UNIQUE-CASES.md:257`: "Codemods that unwrap wrongly can destroy navigation." Deciding which of the two controls is primary is a design intent question. |
| 17 | **Virtualized list `aria-posinset`/`setsize`** (1.3.1, 4.1.2) | **D4** | The values are trivially computable; the **ordering** is the defect. `useLayoutEffect`, not `useEffect`; sync before the textContent swap. Absent from every ACT fixture, so no corpus can calibrate it (`UNIQUE-CASES.md:260-268`). |
| 18 | **Redundant Entry / autocomplete** (3.3.7, 1.3.5) | **D0 for `autocomplete` tokens; D5+D6 for 3.3.7** | `autocomplete="family-name"` is a closed token list — genuinely D0. But 3.3.7 requires observing a *multi-step flow* across pages and deciding whether re-entry is essential or security-required. A component harness structurally cannot see it (`UNIQUE-CASES.md:238-246`). Two different tickets that arrive with one label. |
| 19 | **Accessible Authentication / split OTP** (3.3.8) | **D4 +X** | Needs interaction probes: paste into the field, observe autofill, detect per-digit inputs (F109). Cannot be confirmed from the AX tree alone. Password + paste allowed *is* conforming — so the naive "password field" flag is wrong. |
| 20 | **`aria-hidden` over focusable content** (4.1.2, 6cfa84) | **D1 +FP** | One of the safest auto-fix classes and one of the most repeated scanner findings. +FP because framework focus sentinels (Tabster dummies) produce hundreds of intentional hits; stripping their `tabindex` breaks focus restoration (`UNIQUE-CASES.md:41-49`). |
| 21 | **Removing an `aria-label` from a generic wrapper** (1.3.1) | **D1 +P, high risk** | Polarity twin of #3/#4. Also the measured coupling case: `DMSMVR-4209` removed `aria-label="record-title"` which was simultaneously a real defect *and* a Playwright hook, forcing a test-file co-change (`COMPLETENESS.md:91-96`). Easy edit, wide blast radius. |
| 22 | **Heading hierarchy / "no h1" / levels skip** (1.3.1, 2.4.10) | **D6** | The catalogue is right to veto this off `act:ffd0e9` (:526-534). Level is a claim about document structure and authorial outline. Mechanically "fixing" `h4`→`h2` can be correct or can destroy a legitimately nested outline; only reading the content decides. |
| 23 | **Pointer activation eaten by teardown** (2.1.1, `DMSMVR-5071`) | **D4 +R** | The archetype of D4. Keyboard assertions cannot see it. Synthetic `click()` cannot see it. The fix is gesture-aware dismiss suppression, and the wrong fix ("keyboard works, ship it") leaves the measured defect. |
| 24 | **Native `<dialog showModal()>` "trap"** (2.1.2 interpretation) | **D5** | Tab into browser chrome is conformant; Tab into author content behind is not. A whole-page `body` focus walk inverted this in the repo once. There is no single-engine test that settles the general case. |
| 25 | **Error identification & suggestion** (3.3.1 / 3.3.3) | **D6** (delivery mechanism D4) | Two separable halves: *that* the error is programmatically associated and announced is D4 (live region + `aria-describedby` timing); *what it says* is content authorship. Split the ticket; never let the D4 half license writing the D6 half. |
| 26 | **`display: contents` on an interactive control** | **D5** | Cross-engine: no engine gives a boxless focusable a reliable focus ring; Firefox skips it on Tab. AX tree may still show a button while the behaviour gate cannot focus it → INCONCLUSIVE, which is the honest answer. Refuse rather than paper over with ARIA. |

---

## 4. The judgment boundary

**The single rule.** A machine may **detect** anywhere, may **propose** where it can cite provenance, and
must **never decide** where the ground truth is not in the artifact. The failure mode to design against is
not "the bot is wrong" — it is "**the bot is wrong, plausible, and verified**", which destroys the review
that would have caught it. `CLAUDE.md:514-516`: "A wrong name is worse than a missing one: unreviewable at
a glance, and it silences the reviewer's own suspicion."

For each class below: **CAN** (safe machine actions) / **MUST NOT** (the prohibited action) / **the specific
harm**.

### 4.1 Alt text content (1.1.1)
- **CAN:** detect the absence; report the image's `src`, dimensions, surrounding text, link target and
  computed role; propose *candidate* alt drawn **verbatim from an existing on-page string** (a caption, a
  `figcaption`, a product title) with the source cited in the diff; refuse when no such string exists.
- **MUST NOT:** author descriptive prose from the pixels and mark the ticket verified. Vision models make
  this *feel* solvable; the ground truth is the author's communicative intent, not the image's contents.
- **Harm:** an image whose alt says "a person at a laptop" when the page needed "Dr. Chen, cardiology" —
  green oracle, useless to the user, and now nobody will look again.

### 4.2 Decorative vs informative (1.1.1)
- **CAN:** detect that a decision is *required*; surface the evidence a human needs (is it inside a link?
  does it duplicate adjacent text? is it a 1×1 tracker? does it have a `figcaption`?); refuse.
- **MUST NOT:** default to `alt=""`, and *especially* not to `aria-hidden="true"` on images in bulk.
- **Harm:** `alt=""` is a permanent, silent content deletion for AT users, invisible in every automated
  scan thereafter — the fix *and* its detection are both destroyed in one edit. Note the asymmetry: a
  wrong non-empty alt is at least visible in the AX tree; a wrong `alt=""` is not.

### 4.3 Link purpose wording (2.4.4 / 2.4.9)
- **CAN:** detect duplicate link names with different `href`s (a strong, mechanical signal); detect
  "click here"/"read more" against a lexicon; propose the *existing* heading or list-item text as an
  `aria-label` **only** where the DOM already associates them; refuse otherwise.
- **MUST NOT:** synthesise a destination description from the URL slug or the target page's title. The
  criterion is "in context", and "context" is a human reading of the surrounding content.
- **Harm:** twelve links that now all say something confidently different and equally wrong, with the
  original "Read more" — the honest signal that a human was needed — deleted.

### 4.4 Heading semantics: text and level (1.3.1 / 2.4.6)
- **CAN:** detect empty headings (`act:ffd0e9` — genuinely D1); detect level skips and missing `h1` and
  *report the outline*; detect `role="heading"` without `aria-level`.
- **MUST NOT:** renumber levels to make the outline "valid". A skip from `h1` to `h4` may be a defect or
  may be a legitimately deep section whose intermediate headings are visually presented differently.
- **Harm:** a renumbered outline is a *changed document structure*, which changes screen-reader navigation
  for every user, and it is invisible in a visual diff. The catalogue's veto list on `ffd0e9`
  (`heading level`, `skips from`, `hierarchy`, `out of order`) is correct and should be treated as
  doctrine, not as a temporary gap.

### 4.5 Error message phrasing and suggestion (3.3.1 / 3.3.3)
- **CAN:** detect that an error is not programmatically associated (`aria-describedby`, `aria-invalid`);
  detect that it is not announced; wire an **existing** message node to its control; propose the live
  region *mechanism*.
- **MUST NOT:** write the message text, and must not write the *suggestion* (3.3.3) — "did you mean…?"
  encodes domain rules about valid input that live in the application, not the markup.
- **Harm:** an error string that is legally or clinically wrong, shipped inside an "accessibility fix" PR
  that nobody read for content.

### 4.6 "Essential" and other normative exception claims (2.5.7, 2.5.8, 1.4.10, 1.4.3)
- **CAN:** detect that an exception *might* apply and name which one; present the geometry/measurement plus
  the exception text.
- **MUST NOT:** assert the exception. "This map is essential", "this data table cannot reflow", "this is a
  logotype" are claims about purpose.
- **Harm:** a bot that claims exceptions becomes a machine for manufacturing conformance. This is the one
  place where an automated fixer can do *reputational* rather than merely technical damage.

### 4.7 Captions, transcripts, audio description (1.2.x)
- **CAN:** detect absence of `<track>`; detect that a video has no transcript link.
- **MUST NOT:** generate captions and mark the criterion met. ASR output is not a caption track:
  speaker identification, non-speech audio, and accuracy floors are all part of the criterion.
- **Harm:** auto-captions are the single most common way an organisation believes it is compliant while
  serving unusable content.

### 4.8 Which APG pattern a widget *is* — **[my addition; not in the repo's list]**
- **CAN:** report the roles present, the keyboard handlers bound, and the ARIA-AT patterns whose P1
  assertions the widget currently satisfies (the corpus is already vendored:
  `packages/aria-at-data` exposes `getRequiredAssertions(pattern)` over 40 APG patterns).
- **MUST NOT:** *choose* the pattern. Whether a thing is a `menu`, a `listbox`, a `toolbar` or "just some
  buttons" determines every keyboard requirement downstream — and the APG is explicit that `menu` is for
  application-like command menus, not for site navigation. Getting this wrong makes a *correct* widget fail
  and produces a "fix" that installs the wrong keyboard model.
- **Harm:** the highest-leverage silent error available. Every subsequent assertion is then internally
  consistent and externally wrong. `UNIQUE-CASES.md:156-164` shows the live version of this: applying
  dialog recipes to a Popover API surface, which the platform deliberately did not make a dialog.

### 4.9 Brand/design token values (1.4.3, 1.4.11, 2.4.13)
- **CAN:** compute the exact deficiency, enumerate conforming candidates from the existing palette, and
  show the pixel diff.
- **MUST NOT:** pick and merge. The repo already encodes this (`index.ts:51-52`, never auto-merge).
- **Harm:** low — but it is the class most likely to get a bot's PRs *ignored*, which is a systemic harm.

### 4.10 Removing an existing accessible name — **[my addition]**
- **CAN:** detect a machine-string name shadowing content (`aria-label="record-title"`); propose removal
  with the resulting computed name shown before/after.
- **MUST NOT:** remove without checking non-a11y consumers. Measured: `DMSMVR-4209`'s `aria-label` was also
  a Playwright selector, and 5 of 10 tickets required test-file co-changes (`COMPLETENESS.md:91-98`).
- **Harm:** a green oracle and a red build — "the PR is rejected on a red build regardless of the oracle's
  verdict."

**The meta-rule for all ten:** where the bot must not decide, it must still be *maximally useful* — the
escalation should carry the failing selector, the computed name, the applicable normative text, and the
distilled guidance. `LEARNING.md:149-155` designs exactly this (skills loaded into escalation comments).
A refusal that costs the human nothing extra is a good outcome; a refusal that dumps the problem back
unchanged is a bad one.

---

## 5. Where a passing check and a served user diverge

Seventeen divergence classes. For each: the mechanism, the repo's evidence, and **what evidence would
close it** — stated as a concrete, buildable assertion wherever possible.

They fall into three families, and the third is the one nobody plans for:
**(i) the assertion is weaker than the criterion** (5.1, 5.2, 5.3, 5.6, 5.9, 5.11, 5.12, 5.17);
**(ii) the instrument did not decide what it claimed** (5.4, 5.5, 5.10, 5.16);
**(iii) the oracle was looking at the wrong thing, or at the right thing at the wrong moment**
(5.7, 5.8, 5.13, 5.14, 5.15) — the verification harness inherits every hazard class it was built to
detect.

### 5.1 The name exists and is wrong
- **Mechanism.** `namePattern: '.+'` is a non-emptiness predicate. SC 4.1.2 asks for a name; the user needs
  the *right* name; no assertion in the IR can express the difference.
- **Evidence.** `name-card-icon-buttons.ts:14-17`; `CLAUDE.md:512-516`. Four cards, three right, one wrong,
  all gates green.
- **What closes it.** Not a better generator — a **provenance assertion**. Record in the spec *where the
  emitted string came from* and require it to be a verbatim quotation of an explicit, machine-readable
  declaration of the control's effect (the repo's `data-adds` / `common.navigate` drawer type) or of an
  existing on-page string (the `wire-existing-label` rule). Then assert `nameEquals(sourceString)` rather
  than `namePattern: '.+'`. Where no source exists, the correct output is escalation, not generation.

### 5.2 A structural proxy is satisfied and the effect is not
- **Mechanism.** Asserting the *shape* of a conforming implementation instead of the *outcome* the
  criterion names.
- **Evidence.** `DMSMVR-4196`: "A spec asserting 'a skip link exists and targets an element with
  `role=main`' passes the flawed first version — the wrapper div had both. Structural assertions cannot
  decide this; only *effect* can" (`COMPLETENESS.md:141-143`).
- **What closes it.** Effect assertions with a **negative half**: not only "focus moved", but "the next tab
  stop is past the block being bypassed". The `bypasses` param is exactly this, and generalises: every
  behaviour scenario should name what must *no longer* be reachable, not only what must be reachable.

### 5.3 The open state is asserted; the close path strands focus
- **Mechanism.** The vacuity guard re-runs the same spec against the untouched substrate
  (`packages/runner/src/run.ts:807-815`). That proves the spec **discriminates**; it says nothing about
  states the spec never visits. A dialog spec that asserts entry + containment + Escape never visits the
  post-close state.
- **Evidence.** `UNIQUE-CASES.md:166-174`: inert-before-restore makes `.focus()` a silent no-op; "Vacuity
  checks that only compare open-state AX miss close-path stranding." And `focus-returns-to-invoker` is
  implemented in G6 but has **no compile key** (`NO_KEY_DEFECTS`, `gateExists: true`).
- **The portal variant, measured.** Even the *close* assertion that exists can watch the wrong thing. From
  `packages/a11y-verify/src/gates/behavior.ts:13-39`, on "the ordinary MUI shape — a drawer as the target,
  its confirm dialog portalled to `body`":

  > Escape closes the drawer and leaves the dialog up: `escape-closes` was handed `params.dialog`, read
  > `params.target`, watched the DRAWER vanish, and returned PASS.

  Portalled dialogs are the normal React idiom, so "which element did the assertion actually observe?" is
  a first-class question for this entire class, not a corner case.
- **What closes it.** (a) Make `focus-returns-to-invoker` a **mandatory conjunct** of every dialog-class
  spec rather than an optional scenario with no key — the gate already exists; only the key space is
  missing, and this is the cheapest high-value closure available in the repo today. (b) The rule the
  portal case forced, which generalises: *a param name a scenario does not read is a refusal, not a shrug.*

### 5.4 One node is checked and N are broken
- **Mechanism.** Two independent versions. (a) Gate-level: `ROADMAP.md:376` — "**G4 evaluates 1 of N**
  (`.first()`, no `collapseNodes`, while printing `matched N element(s)`)". (b) Substrate-level:
  `COMPLETENESS.md:100-108` — a spec scoped over *every* button catches all four sites on a full-page
  substrate and exactly one on a component harness. "A generously-scoped spec verified against a narrow
  substrate is exactly as incomplete as a narrow spec, and the verdict looks identical."
- **What closes it.** Node-count assertions on every multi-site class (the `count` param on
  `pattern:generic-wrapper-has-no-aria-label` is the right idea and should be the family default), plus
  **modelling the substrate as part of the specification** — a PASS on a component harness must be reported
  as a different claim from a PASS on a full page.

### 5.5 The baseline was a scanner false positive
- **Mechanism.** The premise "a violation exists" is unverified. A fix then "repairs" correct code.
- **Evidence.** `UNIQUE-CASES.md:31-49, 51-68`: the official W3C APG activedescendant example fails
  `scrollable-region-focusable`, and the naive remediation *breaks the pattern*; framework focus sentinels
  flood `aria-hidden-focus`; hover contamination grades a transient pseudo-class.
- **What closes it.** (a) The `abstain:tooling-fp` key family that `LEARNING.md:222-228` specifies and
  nobody has built. (b) A **two-source rule**: a G1 (axe) violation alone is a *candidate*; a defect
  requires independent confirmation from the AX tree or from behaviour. (c) The cheap hardening already
  identified — reset pointer position before scanning, gate on settled UI.

### 5.6 The live region exists and announces nothing
- **Mechanism.** Presence is a DOM property; announcement is a timing property. `G8 attributePresent` on a
  `role="status"` container passes on the same-tick create-and-fill implementation that is silent in real
  AT.
- **Evidence.** `live-regions-announcements.json`, `antiPatterns[same-tick-create-and-fill]`, citing
  ARIA22 step 1; `edgecases.md:223` — "Live region must exist *before* content is injected."
- **What closes it.** A two-phase temporal assertion: the region is present and empty at T₀; the message
  text arrives at T₁ > T₀ with the container identity unchanged. That is buildable and would move 4.1.3
  from D5-unverifiable to D4-verifiable **for the mechanism** — announcement *reliability* stays lore.

### 5.7 The fix passes in one engine and fails in another
- **Mechanism.** Keyboard verification is Chromium-only; two of three engines cannot support the walk.
- **Evidence.** `ROADMAP.md:370`; `edgecases.md:274`.
- **What closes it.** Nothing available cheaply — and this is worth stating plainly rather than
  engineering around. The honest closure is (a) label every keyboard verdict with the engine that produced
  it, in the PR body, so the claim is not overstated; and (b) the reviewer's periodic real-AT pass feeding
  dated `atNotes` observations, which `LEARNING.md:168-175` already designs. **[SPEC]** If those
  observations accumulate misses, that is the measured case for reopening the simulator decision — the repo
  says so itself.

### 5.8 Green oracle, red build
- **Mechanism.** Accessibility attributes double as test selectors, analytics hooks and CSS targets.
- **Evidence.** 5 of 10 tickets touched test selectors; `COMPLETENESS.md:96-98` — "the PR is rejected on a
  red build regardless of the oracle's verdict."
- **What closes it.** Treat non-a11y consumers as part of the fix's blast radius: grep the target repo for
  the attribute value being changed or removed, and include the co-change or refuse.

### 5.9 Vacuity proves discrimination, not completeness
- **Mechanism.** The guard answers "does this spec distinguish broken from fixed?" It cannot answer "does
  this spec state everything the criterion requires?" A *complete fix of an incomplete specification* is
  the residual failure mode.
- **Evidence.** `COMPLETENESS.md:20-31`: of 13 properties real fixes established, **6 were statable and 7
  were not statable at all** — "a schema gap, not a template gap." The roadmap's original framing named
  this risk; the measurement showed it was real but secondary to coverage.
- **What closes it.** Per-key **measured completeness** against human diffs, as `eval/phase1/measure.mjs`
  already does, promoted into a gating property: a key whose specs historically state < X% of what real
  fixes establish should route to propose, never auto-fix.

### 5.10 Silent delegation — a check that never fires
- **Mechanism.** A rule delegated to an engine rule that is disabled, or that only ever returns
  `incomplete`, produces universal abstention. Safe at the verdict, **false as a claim of coverage**.
- **Evidence.** `packages/gate0/src/templates.ts:79-131`: `duplicate-id` "axe ships DISABLED";
  `th-has-data-cells` "only ever returns `incomplete`, and incomplete is an abstention, not a detection";
  `presentation-role-conflict` "reports every ACT `failed` case inapplicable". "An existence check would
  have passed this — enablement is the property that matters."
- **What closes it.** Already closed here by `test/engine-rules.test.ts`. Worth naming as a general law:
  **never assert that a check exists; assert that it fires on a known-bad input.**

### 5.11 Assertions that cannot fail
- **Mechanism.** An expectation that is vacuously true. `namePattern: '.*'` matches the empty string;
  `attributePresent: {}` asserts nothing; an `expect` key the gate does not recognise asserts nothing and
  returns PASS.
- **Evidence.** `CLAUDE.md:249-256` — `expect: { checked: true }`, a plausible misspelling of
  `state: { checked: true }`, "passed against an *unchecked* element", and `state: {}` did the same with a
  recognised key. `parseSpec` rejects both, "**but `verify()` never calls it** — only Gate 0 does, so every
  hand-built spec skipped validation entirely." `templates.ts:47-48` — "`.+` and not `.*`: a pattern
  matching the empty string asserts nothing."
- **What closes it.** Schema-level non-emptiness, plus the rule the miss produced: **guards belong in the
  gate, not in a validator that is not on the path.** And every pattern should be proven to reject at
  least one string in a fixture. This is 5.10 applied to assertions rather than to engines.

### 5.12 The verdict is right and the announcement is the opposite
- **Mechanism.** Substring matching over a screen-reader announcement.
- **Evidence.** `CLAUDE.md:239-240`: "`\"checked\"` matched `\"…, not checked\"`, so the gate for verifying
  what a screen reader says passed the exact opposite of the truth."
- **What closes it.** Match whole comma-delimited announcement segments, never substrings. Generalises to
  any natural-language assertion in an a11y oracle: **negation is a prefix, and substring containment is
  blind to it.**

### 5.13 The fix is verified and the *damage* is outside what was verified
- **Mechanism.** The oracle inspects only the subtree the assertions name. Anything the patch does
  elsewhere is invisible to every gate.
- **Evidence.** `CLAUDE.md:222-227`: "a transform stripped an `aria-label` from a section its ticket never
  mentioned and **every gate stayed green**, because the oracle only inspects the subtree the assertions
  name." `checkScope()` was "declared in every spec since the beginning and read by nothing."
- **What closes it.** A write boundary enforced *on the fixer's path*, deny-beats-allow, with paths
  normalised before matching. Note the second-order failure: round 15 found "a mixed-EOL model patch
  defeated `maxLinesChanged`'s scope ceiling — a real, large diff reported as a couple of lines changed"
  (`HANDOFF.md:143-144`). **A blast-radius control that mis-measures the blast radius is worse than none**,
  because it licenses the merge.

### 5.14 The oracle read the disk and the app was serving something else
- **Mechanism.** The verification harness has the same D4 lifecycle hazard as the defects it verifies. A
  write lands on disk; the served app rebuilds on its own schedule.
- **Evidence — and this is the canonical false-green in the record.** `DEFECTS.md:343-383`: step 10
  reverts and re-applies, and read the substrate once, immediately, after each. The revert side fails
  *closed*; the re-apply side failed **open**:

  > Step 11 navigates to the patched URL and diffs against the step-6 before-scan; an app that has not
  > rebuilt gets compared with a scan of *the same unpatched page*, so nothing is new, G5 reports clean,
  > and the run ships. Every fix verdict on that PR is honestly earned […] and the **regression** verdict
  > measured a page the patch was never in. That is *"nobody looked"* wearing *"nothing broke"*.

  Demonstrated, not deduced — the new test returns `PR-READY` on the pre-fix build.
- **What closes it.** Poll until the substrate agrees, bounded and *reported* (`deps.substrateSettleMs`,
  default 10 s), so the escalation says "re-run N times over X ms" rather than "the spec asserts nothing."
  The domain lesson is stated in the repo's own rules and is the sharpest sentence in it: **"A race has two
  sides; the one written down is the one that fails safely. […] Harden the quiet half first."**

### 5.15 The substrate was never the page under test
- **Mechanism.** An expired session redirects every navigation to an OAuth login page **that returns HTTP
  200**, so a `response.ok()` check passes and all twelve pipeline steps run against the login form.
- **Evidence.** `DEFECTS.md:420-451` — "**this is the most dangerous shape in the project.** Every step
  reported success and the trace is indistinguishable from a real run": baseline "FAIL reproduced —
  `exists:fail \"no element matched\"`" (a login form has no skip link), then `FIX-DID-NOT-VERIFY` against
  a transform that was never given a chance. It cannot produce a false PR-READY, but "confidently wrong
  about which code is broken" sends a triager to debug working code.
- **What closes it.** Compare the landed origin against the requested one and refuse
  (`SUBSTRATE-UNAVAILABLE` — "Nothing about this ticket has been measured"). Generalises: **an oracle must
  assert what it is looking at, not only what it saw.** Left open in the repo: any caller supplying its own
  `openSession` can reintroduce it.

### 5.16 The rule detects the defect and can never confirm the fix
- **Mechanism.** A check with a false-FAIL rate on *correct* markup can never reach PASS, so the loop
  re-fixes working code until the budget runs out. A false-PASS audit never asks this question.
- **Evidence.** `CLAUDE.md:202-205`: "**15 of 23 rules are clean in BOTH directions**" — so eight are not.
  `act:cae760` "flags 4 of 4 broken iframes and then false-FAILs all 3 correct ones. Correct key, unusable
  loop." Aggregate false-FAIL is 11/123 = 8.9 % (`CALIBRATION.md`).
- **What closes it.** Measure and publish the *confirm* direction per rule, and mark rules that fail it as
  DETECT-only in the namespace itself rather than in a caveat string (§7.6).

### 5.17 The spec's author quietly relaxed the criterion
- **Mechanism.** A spec parameter that can loosen a normative floor.
- **Evidence.** `packages/a11y-verify/src/gates/contrast.ts:96-100`: "The spec's minRatio may only TIGHTEN
  the WCAG floor, never relax it. Taking it as authoritative let a spec set `minRatio 3` on 12 px text and
  collect a PASS that 1.4.3 fails — the gate has the font metrics in hand and would have been overruled by
  its own author."
- **What closes it.** Every normative threshold is a floor the gate owns; spec params may only constrain
  further. Applies beyond contrast: target size, timing limits, text-spacing multipliers.

---

## 6. Difficulty and risk are different axes

**Difficulty** = how hard it is to *know* the fix is correct (§2, Δ).
**Risk** = how much damage a wrong fix does, weighted by how likely it is to be caught.

They are not correlated, and the repo's measured record is a proof: the *lowest*-difficulty tier
(naming, ~1 s, deterministic) produced the *highest*-risk output (a wrong, plausible, verified name), while
one of the *highest*-difficulty tickets (inserting a skip link where none exists, D3) is nearly risk-free
because it adds a node and changes no existing behaviour.

### The risk axes

| | Axis | Question |
|---|---|---|
| **R1** | Visible-surface change | Does a sighted user see a difference? (contrast tokens, focus rings, inserted links) |
| **R2** | Fan-out | How many rendered instances and call sites does one edit reach? |
| **R3** | Detectability if wrong | Is a wrong fix loud (layout breaks) or silent (wrong name, `alt=""`, renumbered headings)? |
| **R4** | Non-a11y coupling | Do test selectors, analytics, CSS specificity or SEO read what is being changed? |
| **R5** | Semantic authority | Does the edit assert something about *content or intent* that only a human can own? |

**R3 is the dominant term, and it is inverted from intuition.** The most dangerous fixes are the ones whose
wrongness is *invisible*: a wrong accessible name, a wrongly-decorative image, a renumbered heading
outline, a removed `aria-label`. Each of those produces a diff that looks correct, an oracle that says
PASS, and a reviewer whose suspicion has been pre-emptively satisfied.

### The routing table

Risk is scored as the max over R1–R5 (any single high term makes the fix high-risk).

| | **Low risk** | **Medium risk** | **High risk** |
|---|---|---|---|
| **D0–D1** | **AUTO-FIX** → PR, single reviewer.<br>`lang`, meta-refresh, viewport, undefined `aria-*`, invalid `role`, `aria-hidden` over focusables | **PROPOSE** → PR with computed before/after AX names and a node-count assertion.<br>Miswired label repair at N sites | **PROPOSE or REFUSE**, never auto.<br>Name *removal*; anything with a test-selector co-change; `+FP` classes |
| **D2** | **AUTO-FIX** with the measurement in the PR body.<br>Restoring a deleted focus ring where a UA default exists | **PROPOSE** with the ratio and candidate tokens.<br>Text contrast token swap | **REFUSE** the choice, propose the options.<br>Brand palette changes; 2.4.13 geometry |
| **D3** | **AUTO-FIX** when the fix is *insertion*, not repair.<br>Skip link where none exists; roving tabindex where no `keydown` binds | **PROPOSE**.<br>Dialog entry/containment on a greenfield component | **REFUSE (`+R`)**.<br>Any repair of existing keyboard logic — measured: 3 of 3 refused |
| **D4** | — (rare) | **PROPOSE** with the temporal assertion attached | **REFUSE-AND-ESCALATE** with the skill guidance.<br>Teardown ordering, close-path inert, live-region timing |
| **D5** | **PROPOSE**, labelled with the engine that verified it | **REFUSE-AND-ESCALATE** | **REFUSE-AND-ESCALATE** |
| **D6** | **REFUSE-AND-ESCALATE**, always — routed to the *content or design owner*, not to the platform team | | |

**Four consequences worth stating explicitly.**

1. **Risk controls must themselves be measured, or they license the merge.** The repo has both halves of
   this. The write boundary was "declared in every spec since the beginning and read by nothing", and a
   transform stripped an `aria-label` from a section its ticket never mentioned while **every gate stayed
   green** — because the oracle only inspects the subtree the assertions name (`CLAUDE.md:222-227`). Then
   the line-count ceiling was defeated by a mixed-EOL patch, so "a real, large diff [was] reported as a
   couple of lines changed" (`HANDOFF.md:143-144`). A blast-radius control that mis-measures blast radius
   is worse than no control: it converts an unreviewed change into a reviewed-and-approved one.

2. **The bot's current routing is keyed on difficulty alone** — "does a codemod exist for this key?" — and
   that is structurally why the cheapest tier produced the most dangerous output. Risk must be an
   independent gate evaluated *after* a fix is authored and *before* it is offered, because R2/R4 are
   properties of the produced patch, not of the ticket.
3. **Insertion vs repair is a better auto-fix predicate than declarative vs interactive.** It cuts across
   the A1 gradient: `insert-skip-link` is D3 and safe; `strip-generic-aria-label` is D1 and risky. The
   repo's measured 3-of-3 refusal on repairs already supports this; the routing does not yet use it.
4. **A refusal must be routed by its *cause*.** `abstain:no-key` currently escalates to "the team that owns
   the key space — it is a request for a new template"
   (`packages/inference/src/catalogue.ts:1321-1323`). That is right for a missing template and **wrong for
   every judgment ticket**, which is a request for a human decision, not for a new key. See §7.3.

---

## 7. What the current key namespace gets wrong

The namespace is 33 keys: 23 `act:*`, 7 `pattern:*`, 3 `abstain:*`
(`packages/inference/src/catalogue.ts`). It is unusually well-built — the discriminators are better than
most published taxonomies, and the abstention-as-a-key decision is correct and rare. These are the joints
where, from a domain point of view, it cuts across the grain rather than along it.

### 7.1 The namespace is carved by *what a scanner can decide*, not by *what a fix must establish*

`act:*` keys are ACT rule ids, and ACT rules are deliberately atomic. But real remediations are
**pattern-shaped**, not rule-shaped. A correct modal dialog fix must establish, conjunctively: focus moves
in on open, focus is contained while open, Escape dismisses, focus returns to the invoker, and background
content is inert/hidden from AT. In today's namespace that is
`pattern:focus-moves-into-region-on-open` + `pattern:dialog-focus-management` +
`no-key:focus-returns-to-invoker` + `act:6cfa84` — **four keys, and no ticket ever reports four keys.**

A bot that fixes one key's worth of a dialog ships a partially-correct dialog. That is precisely the
measured human failure chain: `4195` → `5055` → `5071`, where "5055 **deletes 70 of the 138 lines 4195
added — 51% of the first fix reworked**" (`COMPLETENESS.md:126`).

**Proposal.** A `apg:<pattern>` key family whose assertion set is the ARIA-AT **priority-1** set for that
pattern, imported not restated. The data is already vendored and already keyed by pattern name —
`packages/aria-at-data/src/index.ts:53-56` exposes `getRequiredAssertions(pattern)` over 40 APG patterns,
and the module's own comment says "Gate 0 produces a pattern name, and that name indexes straight into the
assertion set." The namespace does not use it that way. This is the largest unrealised asset in the repo.

### 7.2 `namePattern: '.+'` collapses three different dispositions into one key

The naming family conflates:
- **presence** — mechanical, D1;
- **provenance** — is the emitted string quoted from something already true on the page? mechanical, D1;
- **quality** — does it describe the control? D6.

The *transform* layer already implements the split correctly (`wire-existing-label`'s structural router;
`name-card-icon-buttons`' refusal without an explicit effect declaration). The *key* layer does not, so the
classifier cannot express "this is the auto-fixable half." The third disposition exists only as a
`no-key:name-is-not-descriptive` discriminator (:268-273), i.e. as a warning to a model rather than as a
routable answer.

**Proposal.** Split each naming key by source availability — `name:absent-source-available` (auto) vs
`name:absent-no-source` (refuse-to-human) — decided structurally, exactly as `wire-existing-label` decides
it. This converts the founding defect from "a guardrail inside one transform" into "a property of the
namespace."

### 7.3 The abstain family has three codes and needs five

Missing:

- **`abstain:tooling-fp`** — "the scanner is wrong here." `LEARNING.md:222-228` specifies it and it is
  unbuilt: "Today a G1 violation reads as a real defect; a bot that 'repairs' correct markup is the worst
  output it can produce." Without it, every APG activedescendant composite and every Tabster sentinel is a
  fix candidate.
- **`abstain:judgment`** — "the defect is real, a key states it, and the correct fix requires content
  authorship or an intent claim." Today every alt-text, link-purpose, heading-semantics and error-phrasing
  ticket collapses into `abstain:no-key`, whose declared escalation target is "the team that owns the key
  space — it is a request for a new template" (:1321-1323). **That is a misrouting with a domain cause:**
  no new template will ever make "write alt text" decidable, so the bot systematically files
  never-actionable template requests instead of routing to the content owner. It also corrupts the signal
  the repo would use to prioritise new keys.

  Note that the namespace *already demonstrates* the correct instinct one key over: `abstain:ambiguous`
  routes to "an accessibility reviewer with the page in front of them", and `abstain:too-vague` routes to
  "the ticket reporter" (:1347-1373). Each abstention names *who can supply the missing thing*. Judgment
  tickets have a different such person — the content owner or the designer — and no key that says so.
  `NO_KEY_DEFECTS` already carries the `gateExists` flag that distinguishes "a gate exists, only the key is
  missing" from "nothing decides this"; the family needs a third value for "nothing *will* decide this."

### 7.4 Polarity is encoded as prose for a model to read, not as structure that makes the error unreachable

The catalogue *knows* about opposite pairs — it says "THE MOST DANGEROUS PAIR IN THIS CATALOGUE" twice
(:806-813, :1226-1232) — and encodes the knowledge as `decidedBy` prose plus hand-maintained veto strings
(18 of them on `pattern:dialog-focus-management` alone).

Domain point: polarity pairs are the **only** class where a wrong key is anti-correlated with truth. Every
other wrong key yields an inapplicable spec that fails safe; a polarity error yields a *verified* fix to
the mirror-image defect.

**Proposal.** Make it structural: an `opposes: <key>` relation, and a rule that when two opposing keys both
match on cues, the classifier **must** emit the discriminating observation as evidence or return
`abstain:ambiguous`. Prose that warns a model is not the same as a namespace in which the error cannot be
expressed.

### 7.5 Page-scoped vs component-scoped is an architectural partition presented as a domain one

Four keys are marked "Page-scoped: detectable, but outside the fix loop" — `b5c3f8`/`bf051a` (`lang`),
`2779a5` (`<title>`), `b4f0c3` (viewport), `bc659a` (meta refresh). From a domain point of view these are
the **highest-yield, lowest-risk, most-mechanical** fixes in all of accessibility; missing `html[lang]` is a
perennial top-five finding in the WebAIM Million. Three of the four *have working transforms*
(`set-html-lang`, `allow-viewport-zoom`, `remove-meta-refresh`).

The exclusion is a consequence of choosing a component harness as the verification substrate. That is a
defensible engineering choice, but the namespace currently states it as a property of the *rule*, which
will mislead anyone reading the catalogue as a domain taxonomy. It should be a property of the
**substrate**, recorded where substrate is modelled (which `COMPLETENESS.md:100-108` says it currently
is not).

### 7.6 The namespace conflates "can classify" with "can close the loop"

`act:cae760` (iframe accessible name) carries this caveat (:473-476):

> Measured: this template DETECTS but cannot CONFIRM — it flags 4 of 4 broken iframes and then false-FAILs
> all 3 correct ones. In a loop that means the bot re-fixes correct code until the budget runs out. Correct
> key, unusable loop.

And it is not one key. `CLAUDE.md:202-205` measures the split: "**15 of 23 rules are clean in BOTH
directions** — detect *and* confirm a fix, no false-FAILs." Eight of twenty-three `act:` keys therefore
cannot close a loop, and the namespace does not distinguish them from the fifteen that can.

A key whose *fixed* state cannot reach PASS is not a fix key. `edgecases.md` already has exactly the right
vocabulary in its disposition column — **AUTO-FIX / DETECT / HUMAN / NO KEY / PAGE / ENGINE GAP**
(`edgecases.md:14-21`) — and that taxonomy lives only in prose. **Promote `disposition` to a required field
on every catalogue entry, derived from the measured confirm-direction rate.** It is the single
highest-value change to the namespace, because it makes the difficulty/risk routing of §6 expressible in
the same place the key is chosen, and because "correct key, unusable loop" is currently discoverable only
by reading a caveat string.

### 7.7 SC 1.3.1 is covered only at its mechanical fringe

Four keys claim 1.3.1 (`ffd0e9` empty heading, `674b10` invalid role, `bc4a75` required owned elements,
`a25f45` `headers` attribute). The *large* 1.3.1 defects — heading hierarchy, landmark structure, table
header association, list semantics, form grouping via `fieldset`/`legend` — have no key, and the two the
engines could help with are in `KNOWN_ENGINE_GAPS`. "Info and Relationships" is, in practice, the second
most common real-world failure class after names. This is not a defect in what exists; it is the honest
statement of reach that the namespace should carry alongside `NO_KEY_DEFECTS`.

### 7.8 No key expresses the most common *correct* remediation in real work

The first rule of ARIA is: use the native element. The namespace has three attribute-level strips
(`strip-invalid-role`, `strip-aria-not-permitted`, `strip-undefined-aria-attrs`) and nothing that states
"this `div role="button" tabindex="0"` should be a `<button>`." That fix is structural, wide-blast-radius,
and correctly refused — but it should be a **named refusal** carrying the guidance, not an anonymous
`no-key`. A large fraction of real remediation is "delete the ARIA", and a bot whose vocabulary can only
add or strip attributes will keep proposing the second-best fix.

---

## 8. Where this repo's measured record contradicts industry lore

Stated plainly, because these are the claims most likely to be argued with.

1. **Lore: "automated tools catch N % of issues" (pick your N — 30 %, 40 %, 57 %).**
   Every version of this number measures *detection*, and detection was never the binding constraint.
   Measured here, the constraint is **statability**: 8 of 10 real tickets produced no specification at all,
   and 7 of 13 needed properties were "**not statable at all** (schema gap, not template gap)"
   (`COMPLETENESS.md:20-31`). The repo's own G1 comment cites the 57 % figure and then treats the gate as
   "a floor, never the gate" (`gates/rules.ts:67-73`) — which is the right reading. *"Phase 2 therefore
   starts as a schema change, not a template-writing exercise."* A coverage percentage answers "how many
   defects can be seen"; the question that governs a fix bot is "how many can be *said*."

2. **Lore: "names and alt text are the easy wins; focus management is the hard part."**
   Measured: both name tickets in the eval set were N-site (4 files, 10 button definitions), 5 of 10
   tickets required test-selector co-changes, and the single measured **wrong-but-verified** fix was a
   naming fix. Naming is the cheapest to author and the most dangerous to get wrong. Focus management is
   expensive and *loud* when wrong.

3. **Lore: "if axe is green, the automatable part is handled."**
   Measured: `5110`→`5192` is an accessibility fix that broke another accessibility feature **with both
   states axe-clean** (`CLAUDE.md:494-495`); the difference is keyboard behaviour only. And `4196` shipped
   as a false-PASS. Scanner-green is not a floor for anything behavioural.

4. **Lore: "modals must trap focus."**
   Normatively split. For native `<dialog showModal()>`, Tab **may** leave into browser chrome; the
   requirement is that *author* content behind is unreachable, and a custom trap that prevents leaving to
   UA chrome is worse UX (`UNIQUE-CASES.md:176-184`). The repo's own trap logic inverted this once.

5. **Lore: "hidden is hidden."**
   AccName splits it three ways: `opacity: 0` contributes to the name, `display: none` does not, and
   explicit `aria-labelledby`/`aria-describedby` pierce **both** by design. Any fix reasoned from "is it
   visible?" is wrong a large fraction of the time.

6. **Lore: "human-authored accessibility fixes are the gold standard."**
   Measured: **5 of 10** closed tickets are follow-ups to an earlier accessibility fix; one is a 100 %
   partial revert; one shipped a false-PASS in production (`COMPLETENESS.md:122-143`). The correct framing
   of the bot's bar is *stricter than human*, not parity — and the corollary is uncomfortable: **a human
   reviewer signing off a bot PR is not, by itself, a sufficient oracle.**

7. **Lore: "more assertions means safer."**
   Measured: the dominant false-PASS shape in this repo is an assertion that *cannot fail* —
   `attributePresent: {}` reaching PASS in G8, `namePattern: '.*'` matching the empty string, axe rules
   that are disabled or only ever return `incomplete`. **Count assertions that have been proven to reject
   something, not assertions that exist.**

8. **Lore: "a scanner violation is a defect."**
   Measured against the open web: official W3C APG examples fail axe rules; framework focus plumbing floods
   `aria-hidden-focus`; hover contamination and pre-hydration timing manufacture violations. A fix bot's
   first premise needs its own verification.

9. **Lore: "behavioural testing solves the false-positive problem that scanners have."**
   Measured on one correct live widget, **three of this repo's own behaviour keys would have FAILED it**
   (`HANDOFF.md:290-296`). The behavioural tier is more *expressive* than a scanner; it is not more
   *trustworthy* per finding. Both tiers need an abstain class for "the instrument is wrong here."

10. **Lore: "AT-agnostic assertion suites prove you don't need real AT."**
    ARIA-AT priority 1 is 99.5 % satisfiable without a real screen reader — because W3C curated priority 1
    to be AT-agnostic. Priority 2's unsatisfiable rate is 12.5 %, twenty-five times higher
    (`gates/aria-at.ts:15-28, 95-105`). The 99.5 % is a statement about the corpus, not about the domain.
    Likewise, the simulator's green result is "cross-implementation spec conformance, not 'NVDA said this'"
    (`gates/simulator.ts:18-35`) — an honest self-description that most tooling in this space does not make.

11. **Lore: "run the scan, then fix, then re-scan until green."**
    Measured: "A fix→re-scan loop over a weak oracle is measured to give *zero* improvement over one-shot
    at **+52 % cost**" (`CLAUDE.md:17-19`). The engineering belongs in the verifier, not in the loop. This
    is the most transferable finding in the repo and it contradicts the design of most remediation tooling.

---

## 9. Compact reference card

**Levels.** D0 token · D1 computed-tree · D2 pixels · D3 behaviour · D4 lifecycle/ordering · D5
AT/engine-divergent · D6 meaning.

**Modifiers.** `+P` polarity twin exists · `+N` multi-site · `+X` exception-dense · `+FP`
instrument-suspect · `+R` repair-not-insertion · `+A` self-referential absence.

**Placement question.** *What evidence would settle that the criterion now holds — and is that the same
evidence the check reaches?* The gap is the difficulty.

**Routing.** Difficulty sets whether a fix can be *authored* safely. Risk (R1–R5, with R3 dominant) sets
whether it can be *offered* without a human. Auto-fix only at D0–D3 **and** low risk **and** insertion
rather than repair — and only where the risk controls have themselves been measured.

**Three laws, in order of how much they cost to relearn.**

1. *A wrong fix that passes is worse than no fix, because it consumes the review that would have caught it.*
2. *Absence is additive; wrongness is not.* Add-the-missing-thing is safe at every level. Repair-the-wrong-thing is authoring.
3. *A safety argument that holds in one direction is not a safety argument.* Check the other direction —
   the confirm direction, the removal direction, the quiet side of the race.
