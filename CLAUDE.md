# WCAG Fix Bot

A standalone bot that fixes WCAG accessibility tickets and verifies the fixes **without running any real
screen reader**. Ships as an MCP server (Cursor, Claude Code, Codex, …), a CLI, and optionally a service.

**Starting a new session? Read [ROADMAP.md](./ROADMAP.md) first** — the phased plan to an autonomous
ticket→PR bot. [NEXT.md](./NEXT.md) is the short-horizon queue and the defect list.

**Read before changing anything:** [PLAN.md](./PLAN.md) (why) · [ARCHITECTURE.md](./ARCHITECTURE.md) (how) ·
[BUILD.md](./BUILD.md) (measured facts + backlog) · [decisions/](./decisions/) (ADRs).

## The two constraints that shape everything

1. **No NVDA, no JAWS, no VoiceOver — ever, in the loop.** Replaced by browser AX tree + a simulator +
   W3C ARIA-AT's priority-1 assertions, which are AT-agnostic by construction. Measured: **393 of 395
   priority-1 assertions (99.5%) are satisfiable without a real AT.**
2. **The oracle is the product, not the loop.** A fix→re-scan loop over a weak oracle is measured to give
   *zero* improvement over one-shot at +52% cost. Engineering goes into verification, not into making the
   fixer cleverer.

## Rules that will otherwise get re-litigated

- **No RAG, no vector store, no embeddings.** Gate 0 produces a *key* (ACT rule id, APG pattern, component),
  so retrieval is dictionary lookup. Similarity search also makes the eval non-reproducible. See PLAN §12.
- **No agent framework.** Fixed gates + a bounded loop = ordinary control flow and a Postgres queue.
- **Build the oracle before the fixer.** Phase 0c (<1% false-PASS on 1,134 ACT cases) is a hard gate on
  everything downstream. An uncalibrated oracle makes every number meaningless.
- **Node/TS is settled** — [ADR 0001](./decisions/0001-node-typescript.md) — because 4 of 7 gates are JS
  injected into the page and the codemods rewrite TSX. Python stays for the eval harness only.
- **Never couple verification to a host repo's existing e2e suite.** Their infra flake gets attributed to
  the bot and destroys precision-at-merge.

## Traps that cost real time to rediscover

- **13 of 40 ARIA-AT patterns have no `assertions.csv`** — pre-2021 schema, assertions inline in `tests.csv`
  with a `"2:"` priority prefix. A naive fetcher silently loses a third of the corpus *including both
  patterns carrying the unsatisfiable assertions*. Tests in `aria-at-data` fail loudly if this regresses.
- **Playwright's ARIA snapshot is not the accessibility tree.** An `AriaNode` carries no accessible
  description, no range values (`valuenow`/`valuetext`/min/max), no posinset/setsize/editable, and no
  `aria-required`/`aria-current`/`aria-invalid` — verified in Playwright's own source. **78 of 395
  priority-1 assertions (19.7%) require CDP instead.** Routing them to the snapshot gate passes them
  *vacuously*. This was recorded as 56 until 2026-08-12; 22 were misrouted and could not fail. Pinned
  exactly in `corpus.test.ts`, with a structural test for the class — the old guard was
  `toBeGreaterThan(0)`, which a single correctly-routed assertion satisfies.
- **`page.accessibility.snapshot()` was removed in Playwright 1.57.** Raw CDP is the only path, and there is
  no Locator→CDP bridge — go `DOM.getDocument` → `DOM.querySelector` → `getPartialAXTree`.
- **axe `incomplete` is a gate, not a footnote.** Gradient/background-image contrast never *fails* — it
  lands in `incomplete`. A `violations.length === 0` check ships those green having never checked them.
- **axe has no baseline/diff**, and its `target` field is maintainer-acknowledged unstable. IBM Equal Access
  ships `getDiffResults`/`assertCompliance` — it owns the regression gate.
- **Missing alt text stays HUMAN** despite being the most common failure in the wild. Ground truth is in
  pixels; a wrong "decorative" call silently hides real content.

## State

| Package | Status |
|---|---|
| `packages/aria-at-data` | **Done.** 40 patterns, 539 assertions, 395 P1, per-assertion gate routing. 17 tests green. |
| `packages/act-corpus` | **Vendored.** 1,134 ACT cases, 91 rules, fixability triage, 35-rule codemod backlog. |
| `packages/assertion-spec` | **Done.** IR + zod validation + tamper-evident hash + **enforced write boundary** (`checkScope`). 23 tests. |
| `packages/gate0` | **Done.** Deterministic rule→spec compiler, 23 templates (13 delegating to axe), refuses what it cannot decide. 8 tests. |
| `packages/a11y-verify` | **Every gate built** — G1, G2a, G2b, G3, G4, **G5**, G6, G7, G8. 232 tests. |

208 tests green, typecheck and build clean. **Three adversarial review rounds have found 37 defects,
25 of them false-PASSes**; a fourth pass (engine-rule discrimination) found 4 more, and a fifth
(confirm-direction, below) found the vacuous-expectation false-PASS. Every round so far has found more;
assume a sixth would too. Do not treat "tests green" as evidence a gate is sound — every one of those 25
was green when written.

**The confirm direction is now tested, not just the detect direction.** A false-PASS gate only ever asks
"does the oracle catch breakage?" — nothing measured whether it can recognise a *fix*, which is the
question the whole loop depends on. `test/real-tickets.test.ts` now drives four real Jira tickets
(DMSMVR-4200/4204/4213/4585) baseline-FAIL → fix → PASS, each with a vacuity guard proving the PASS was
caused by the fix. Measured on the corpus, **three templates detect but can never confirm** — `cae760`
flags 4 of 4 broken iframes and then false-FAILs all 3 correct ones, which in a loop means the bot
re-fixes correct code until the budget runs out.

**Build before testing across packages.** Tests import the *built* `dist/`, so a `src` edit in
`assertion-spec` or `aria-at-data` is invisible to `a11y-verify`'s tests until `pnpm build`. Two
apparent test failures in round 3 were stale builds, not defects — run `pnpm build && pnpm test`.

**Validated against the real backlog** — see [BACKLOG-TRIAGE.md](./BACKLOG-TRIAGE.md). The oracle
reproduces four genuinely-reported defects (DMSMVR-4200/4204/4213/4585) from their own markup, and a
simulated fix flips the baseline FAIL to PASS. Two findings change the plan: **the fixes belong in
sv-mosaic, not Apex** (20 of 24 tickets say "confirm when Mosaic has implemented"), and the deck's
"63 open" does not reproduce against any Jira query.

**Phase 0c PASSES** — [CALIBRATION.md](./CALIBRATION.md). **0 false-PASSes on 106 cases known to fail**,
against a <1% gate, across the full gate stack via Gate 0. Coverage is **28.1%** of the corpus and six
rules were removed from scope rather than fixed (`KNOWN_ENGINE_GAPS`). False-FAIL sits at 8.9%.
Re-run after adversarial rounds 6-8: **every number identical**, so 60+ defect fixes caused no regression.

**But the ACT corpus cannot see what those rounds found.** Measured over all 1,134 fixtures: **0** have
custom elements, slots, RTL, CSS transitions, `outline-offset`, a native `<dialog>`, a modern colour
syntax, or an accessible name needing YAML quoting; 9 have shadow DOM. Round 8's worst finding — the
snapshot parser rejecting any name Playwright had to quote, on the majority route — **moves zero ACT
cases**, because no fixture has a name like `"Sort by: Name"`. **Calibration and adversarial review
measure disjoint things.** A green calibration after a review round means "no regression", never
"verified".

**Two traps from re-running it**, both of which looked like oracle regressions and were not:
- **Harness contamination reads as a gate defect.** A same-origin `<meta refresh>` armed by one case
  fires during a later case's `page.goto`; 4 of the 14 errors landed in the `failed` bucket and dropped
  correctly-FAILed from 92 to 88. The worker now goes to `about:blank` between cases.
- **Calibration caught an over-reach 217 unit tests did not.** The native-`<dialog>` fix (body sits in
  Chromium's modal focus cycle) inverted `no-keyboard-trap` on a whole-page scope, where body is exactly
  where focus goes on leaving the content. **Re-run calibration after every review round** — the unit
  suite cannot see this class.

**15 of 23 rules are clean in BOTH directions** — detect *and* confirm a fix, no false-FAILs (112 of 229
scored cases). That second direction is the one a false-PASS gate never asks about, and it is what the
fix loop depends on: `cae760` flags 4 of 4 broken iframes and then false-FAILs all 3 correct ones, which
in a loop means re-fixing correct code until the budget runs out.

**The engine-rule audit is done** — `scripts/audit-engine-rules.mjs`, standing guard in
`test/engine-rules.test.ts`. It found 4 templates delegating to axe rules that never fire, invisible to
five runs of a false-PASS gate because a rule that never fires *abstains*. **A silent template is a
coverage lie, not a safety problem — and only the false-PASS column was being watched.**

Two traps it left behind:
- **Rule existence is not rule enablement.** axe ships 9 rules disabled by default (`duplicate-id`,
  `target-size`, `color-contrast-enhanced`, …). `axe.getRules()` lists all 105 regardless. Check
  `_audit`'s `enabled` flag; the set is pinned in `engine-rules.test.ts`.
- **The axe on the import graph is not the axe that runs.** `@axe-core/playwright@4.12.1` bundles its
  own copy; the `axe-core@^4.13.0` dependency supplies types only. Interrogate the injected one.

~~**Blocked:** G5~~ — **built 2026-08-12**, [ADR 0002](./decisions/0002-fingerprint-identity-blocks-g5.md)
resolved. Nothing is blocked now.

**The write boundary is enforced** — `checkScope()` in `@wcag-bot/assertion-spec`, on the fixer's path.
It was declared in every spec since the beginning and read by nothing, which is not theoretical: a
transform stripped an `aria-label` from a section its ticket never mentioned and every gate stayed green,
because the oracle only inspects the subtree the assertions name. Deny beats allow; paths are normalised
before matching so a traversal segment cannot satisfy a glob by its prefix. **Wire any future runner's
diff through it rather than reimplementing.**

**Hard-won invariants** (each was a measured false-PASS, do not soften):
- Gates declare `mutatesPage`; `verify()` forces read-only gates first. Otherwise a mutating gate creates
  the state a later gate is asked to verify — the oracle manufacturing its own evidence.
- G6 resets (reload + replay `substrate.setup`) between assertions, or the verdict depends on the order
  the spec happened to list them in.
- **Any code path turning a selector into an accessible node must call `isRetargetedToDescendant`**
  (`ax/retarget.ts`). A roleless wrapper's snapshot is its child's; skipping the guard let three
  ARIA-AT priority-1 assertions pass against a plain `<div>`. A shared reader re-opened this after a
  gate had already fixed it — which is why the guard now lives in its own module.
- **Never substring-match an announcement.** `"checked"` matched `"…, not checked"`, so the gate for
  verifying what a screen reader says passed the exact opposite of the truth. Match whole
  comma-delimited segments (`announces()`).
- **A negative corpus assertion ("X is not conveyed") must abstain, not invert.** The expectation model
  only expresses equality; producing `{value:"0"}` for "value '0' is not conveyed" asserts the opposite.
- **G7 abstains on any paint mechanism it cannot model** — opacity, filter, mix-blend-mode,
  pseudo-element backgrounds, descendant text colour. Each previously reported 21.00:1 on text whose
  true ratio was ~1:1.
- **`minRatio` may only tighten the WCAG floor, never relax it**, or the spec author sets its own bar.
- **"I could not look" is never a pass.** Truncated tab walks, failure to focus into a region, budget
  exhaustion, shadow roots and iframes all return INCONCLUSIVE. Three separate false-PASSes came from
  treating one of these as a pass.
- **An expectation the gate cannot interpret must abstain, not pass.** `matchExpectation` collected
  mismatches and passed on zero — so an `expect` with no recognised key asserted nothing and returned
  PASS. `expect: { checked: true }` (a plausible misspelling of `state: { checked: true }`) passed
  against an *unchecked* element; `state: {}` did the same with a recognised key. **`parseSpec` rejects
  both, but `verify()` never calls it** — only Gate 0 does, so every hand-built spec skipped validation
  entirely. Guards belong in the gate, not in a validator that is not on the path.
- A focus *cycle* proves a trap; budget exhaustion does not. Only the cycle may decide.
- Focusability is established by attempting focus, never by a selector heuristic — `<input type="hidden">`
  matched the old query, silently failed to focus, and made a trapped dialog report as escapable.

~~**`verify()` does not validate its spec.**~~ **Stale — `verify()` calls `parseSpec` at `index.ts:65`.**
Verified 2026-08-12: `expect: {}` and `attributeAbsent: []` are both rejected before any gate runs. The
remaining exposure is narrower and real: a validator that counts *keys* passes an expectation with zero
*checkable properties*. `attributePresent: {}` slipped through the schema and reached PASS in G8 — the
same hole `evaluateExpectation` closed for `state: {}`, reopened by a gate written afterwards. **Count
checkable entries in the gate; never trust key presence, and never assume the validator covers you.**

**Open defects.** Fixed 2026-08-12, with tests: `expectedAssertionIds` is now **required** (it defaulted
to `[]` — fail-open, and three test call sites were silently skipping the check) · the AX gate no longer
reports "no element matched the selector" when the DOM matched and the element is merely absent from the
accessibility tree; the message names the real cause, and an expectation asserting *only* absence abstains
· `aria-at-data`'s CDP routing undercounted by **22** assertions — the floor is **78 of 395 (19.7%)**, not
56, because posinset/setsize/editable and `aria-required`/`aria-current`/`aria-invalid` have no `AriaNode`
field. It survived because the only guard was `toBeGreaterThan(0)`; now pinned exactly plus a structural
test that catches the class · Gate 0's default scope no longer forbids the target repo's own layout.

Already guarded, contrary to earlier notes: `namePattern: '.*'` (schema rejects empty-matching patterns)
and `allowedWritePaths: ['**']` (schema rejects catch-all globs).

**Round 6 (adversarial pass over round 5's own new code) found 11 more, 5 of them false-PASSes.** All were
live while 208 tests were green and the pipeline reported 7 solved. Fixed, with regression tests in
`test/adversarial-round6.test.ts`. The ones worth carrying forward as rules:

- **`aria-activedescendant` means nothing once focus leaves the composite.** Reading it off the root when
  focus had escaped reported a current item while focus sat on a sibling button, making the escape
  detector unreachable — both composite scenarios PASSed the exact DMSMVR-5192 defect.
- **A computed-style change is not a focus indicator.** `:focus-within { transform: translateZ(0) }`
  paints nothing and made every stop under it claim a ring. Decided by pixels now — and note the
  instrument: **comparing screenshots as PNG *bytes* does not work.** PNG is entropy-coded and layer
  promotion shifts antialiasing, so that case produced *92% differing bytes* while painting nothing.
  Decode and threshold, or the check is noise.
- **A piercing query cannot just re-run the selector at each shadow root.** `#host .thing` — the shape
  every real spec uses — never matches when re-rooted inside the shadow tree. G2b resolved 1 of 2 nodes
  and PASSed while claiming "every match satisfies"; it now abstains when its count disagrees with the
  locator's. G8 uses `locator.evaluateAll`, which pierces correctly, rather than reimplementing it.
- **A whole-file regex is not a scope.** The roving-tabindex refusal guard used a 400-character window
  and refused a composite that binds nothing, because an unrelated `getElementById` sat nearby.
- **A duplicate attribute is silently discarded by the parser**, so a transform that appends
  `tabindex`/`role` to an element that already has them reports a change it did not make — the DMSMVR-4196
  shape that shipped a false-PASS the first time.

**Round 7 (three agents over the surface rounds 1-6 never touched) found 27 more, 10 of them
false-PASSes.** Fixed, with regression tests in `test/adversarial-round6.test.ts` and
`adversarial-round7.test.ts`. The generalisable lessons:

- **Fix a class, not an instance.** Round 6 closed shadow-root blindness in G2b and G8. G7 and
  `retarget.ts` had the identical defect and were not revisited — G7 checked 1 of 2 nodes and PASSed,
  and the retarget guard let three ARIA-AT priority-1 assertions pass against an element whose real role
  is `generic`, on the *majority* evidence route. When a defect is found in one gate, sweep every gate.
- **Vary which NODE IN THE SUBTREE carries the thing.** G7's abstention list walked self-and-ancestors;
  the same mechanisms one level down produced a confident 21.00:1 on invisible text. Its WCAG floor was
  read off the selected element, so a 32px wrapper dropped the floor for 12px text inside it.
- **A coverage failure is reported under its own rule id.** axe reports an unenterable frame as
  `frame-tested`, so G1's per-rule-id filter passed every asserted rule while its violations sat
  unexamined inside the frame.
- **The validator and the consumer must agree on "empty".** `z.string().min(1)` accepted `' '` while
  `rules.ts` treats a whitespace selector as absent and falls back to an unscoped whole-page scan.
- **A zod `.default()` rewrites the object**, which breaks the `specId` content hash taken before
  validation. Use an exported constant.

**G5 is BUILT** — ADR 0002 resolved. Both positional schemes were measured against its own
sibling-insertion attack: axe ancestry gives 3 keys for one unchanged element, xpath 2, and IBM Equal
Access 4.0.30's `BaselineManager` reduces every issue to `{ruleId, xpath}` — read from its source, so
option 3 imports the blocker. `ax/identity.ts` is content-addressed on rule + author-controlled
attributes + role; **position, ancestry and text are all excluded** (text because a fix changes it, and
a fix that adds a name must read as *fixed*). Two things the build forced: framework-generated ids
(React `useId`, MUI) are worse than no id and are filtered, and the diff is a **multiset** — set
difference reports zero when one broken button becomes two. G5 reports node-level only when every
finding is identifiable, per-rule counts otherwise, and `inconclusive` with no baseline.

**G6 now sees inside web components.** The walk resolved focus with `document.activeElement`, which
retargets to the host, so it abstained on every shadow root — blind on exactly the first adopter's
surface. It pierces now; an iframe still abstains, but **only when it is inside the region under test**
(one unrelated iframe used to make every behaviour assertion on the page INCONCLUSIVE).

**Cross-engine G6 is measured, and two of three engines cannot support it:**
- **Firefox** — focus enters an iframe and NEVER leaves from the parent document, so the walk burned its
  budget and blamed the budget. The skip is bounded now: seeing the same frame twice abstains with the
  iframe reason.
- **WebKit** — Tab reaches neither buttons nor most controls unless macOS "Full Keyboard Access" is on,
  which Playwright does not expose. Measured on three plain buttons: Chromium walks all three, WebKit
  yields `iframe → BODY → iframe → BODY`. "No focusable elements" was a confident lie about correct
  markup; the gate now proves they are programmatically focusable and says the engine's tab order
  excludes them.
- **Keyboard behaviour is therefore Chromium-only in practice.** Not a limitation to paper over — an
  engine that cannot Tab to a button cannot verify keyboard access.

**Still open (measured, not fixed):** G7 measures `display:none` text — *fixed*, see above · nothing
enforces `allowedWritePaths` because no runner exists · the 7/10 ticket run is against reproduced
markup, not a live Apex.

**Phase 1 is done — [COMPLETENESS.md](./COMPLETENESS.md), and it redefines Phase 2.** Measured against 10
closed Apex tickets whose human fix is in git history: **only 2 of 10 compile to a spec at all.** The
predicted failure (a complete fix of an incomplete spec) is real but secondary — the dominant one is that
Gate 0 refuses 8 of 10 real tickets. Safe, correct, and a hard cap on autonomy at 20%.

The blocker underneath is a **vocabulary gap, not a template gap**: 7 of 13 properties real fixes
establish cannot be stated in the IR at all, and 4 of the 8 `BehaviorScenarioSchema` scenarios were needed
by no real ticket. **Phase 2 opens with a schema change** — writing templates first produces templates
that cannot say what they need to say.

Four more traps it found, each cheap to fix and expensive to rediscover:
- **`allowedWritePaths: ['src/**']` forbids 16 of 16 files** both compilable tickets need — Apex is
  `containers/react/src/…`, which does not start with `src/`. `maxFilesChanged: 5` is below what 4 of 10
  real fixes needed. Schema-validated, **enforced nowhere** — latent until the runner exists.
- **The ticket names one instance; the fix touches N.** 2 of 2 name tickets: 4569 named the Notes "+" and
  the human fixed 4 buttons; 4913 named Restore and the human fixed 10.
- **Spec breadth ≠ substrate coverage.** `97a4e1` asserts over all buttons, so it *would* catch all 4 — on
  a page substrate. A component harness (Storybook, the chosen adopter surface) renders one at a time and
  catches one. The verdict looks identical either way.
- **5 of 10 fixes had to update test selectors in lockstep.** Change an `aria-label` used as a Playwright
  hook and CI goes red — the PR is rejected regardless of the oracle's verdict.

**Humans do not hit 100% per ticket either.** 5 of 10 tickets are follow-ups to an earlier a11y fix:
`5055` reworked 51% of `4195`'s added lines, `5192` is a 100% partial revert of `5110`, and `4196` is a
shipped false-PASS (the first skip-link fix put `id="main-content"` on a wrapper div). Keep the 100% bar,
but state it as *stricter than human*, not parity. And note `5110`→`5192` is an a11y fix breaking another
a11y feature with both states axe-clean — **exactly what G5 exists to catch, and G5 is blocked.**

**The real Jira label is `Apex-Accessibility`** (43 total / 28 open / 15 closed), not `wcag` (148/60).
`BACKLOG-TRIAGE.md` never found it. Neither query alone finds the set — 3 of these 10 carry no
accessibility label at all and surfaced only through commit messages.

**Phase 2 ran the 10 tickets end to end — [eval/phase2/RESULTS.md](./eval/phase2/RESULTS.md). 7 solved,
3 refused, 0 false PASSes.** "Solved" = baseline FAILs → deterministic transform (no model) → PASS →
vacuity guard. The vocabulary gap is closed: 5 new behaviour scenarios, `mustExist`, and **G8** (a
DOM-attribute gate for properties about markup that keeps a node *out of* the AX tree). 208 tests green.

Four things that run taught, each of which cost a rewrite:

- **An additive codemod cannot repair wrong logic.** The APG roving-tabindex recipe fixes 5055 and 5110
  outright, but on 5192 the defect *is* an existing handler: injecting a second listener left focus
  escaping exactly as before while the transform **reported success**. It now refuses when the composite
  already binds `keydown`. Of the ten, three were repairs of existing logic and all three refused.
- **A transform must refuse rather than name plausibly.** 4569's first version singularised the card
  heading — right 3 times of 4, and "Add Approval" where the human wrote "Add Activity" (that card's "+"
  adds an Activity). **Every gate passed it.** `namePattern: '.+'` verifies a name exists, never that it
  describes the control. Now derived from what the button creates, and it escalates the whole ticket when
  that signal is missing.
- **The oracle could not reproduce a baseline for an absence** — every gate calls a missing element
  `inapplicable`, so "there is no skip link" escalated forever. `mustExist` is the opt-in; ordinary
  missing-selector abstention is untouched.
- **"Has no accessible name" is not statable via an AX gate** — a nameless roleless element is not a node
  in the tree. That is what G8 is for.

Phase order: 0a data → 0b oracle → **0c calibration** → **1 completeness** → **2 schema + fixer** — all
done — → **3 ticket→rule (NEXT)** → 4 codemods at scale → 5 loop → 6 direct merge.
**[ROADMAP.md](./ROADMAP.md) is the handoff**: what to run, what to build next, and what is honestly
broken.

## Working here

```bash
pnpm install
pnpm --filter @wcag-bot/aria-at-data build:data   # regenerate corpus JSON
pnpm test                                          # all packages
pnpm typecheck
```

Tests assert measured numbers **exactly**, not approximately. If one moves, that is a finding to
investigate — not a test to relax.

## Open questions

- What kinds of codebases will this fix? JS frontends only, or server-rendered templates (Rails/Django/JSP)?
  Changes the codemod layer, and is the one input that could reverse ADR 0001.
- First adopter repo, and whether it has an isolated component harness (adoption gate #1).
- Product shape — internal / sellable / OSS. Decides multi-tenancy before Phase 3.
