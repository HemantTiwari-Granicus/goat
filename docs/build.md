# WCAG Fix Bot — Concrete Build Plan

Measured, not assumed. Every number here came from fetching the source, August 2026.
Supersedes estimates in [docs/plan.md](./plan.md) and corrects [docs/architecture.md](./architecture.md) where noted.

---

## Part I — What was measured

### 1. The core argument holds (ARIA-AT satisfiability)

All 40 APG patterns, every priority-1 assertion classified by what evidence satisfies it:

| Bucket | Count | % | Meaning |
|---|---|---|---|
| `AX_STATIC` | 351 | 88.9% | Readable from the accessibility tree at rest |
| `AX_DELTA` | 25 | 6.3% | Needs a before/after tree capture |
| `VSR` | 17 | 4.3% | Needs simulated announcement output |
| **`UNSAT`** | **2** | **0.5%** | **Genuinely needs a real AT** |

- **393 / 395 (99.5%)** satisfiable with AX tree + simulator, zero real screen readers.
- **376 / 395 (95.2%)** satisfiable with the AX tree *alone* — no simulator at all.
- **38 / 40 patterns fully covered.**

**The 2 UNSAT assertions, in full:**

| Pattern | Assertion | Why it's unsatisfiable |
|---|---|---|
| `combobox-select-only` | `textFocusedOptionPopup` | Depends on whether the AT's browse-mode reading cursor auto-follows into newly-expanded content — a JAWS-virtual-cursor / NVDA-browse-mode / VO-QuickNav product convention, not a page property |
| `menubar-editor` | `changeModeFromReading` | Asserts the AT switched its own reading→interaction mode *and announced it*. The AT's own state machine. |

Both are the same underlying phenomenon: AT-internal navigation-mode semantics. **Handling: these two patterns' specs carry `unsatisfiable: [assertionId]` and the verifier reports `INCONCLUSIVE` on them rather than claiming a pass.** Never silently claim coverage there.

**Honest caveats from the analysis, carried forward:**
- 27 of 395 (6.8%) assertions are arguably bucketed. Worst-case strict reading moves UNSAT from 2 → 9 (0.5% → 2.3%). Verdict unchanged either way.
- 6 `rating-slider` assertions rest on "the AT follows the spec-mandated `aria-valuetext` override." A simulator that implements the spec will agree with itself and miss exactly the class of bug ARIA-AT exists to catch. **Do not count these as strong evidence.**
- The same "mode switch" assertion appears in 15 patterns and is priority-**2** in 14 of them. P2's UNSAT rate is 12.5% vs P1's 0.5% — W3C were already informally filtering AT-specific assertions out of P1. Gate 4 requiring P1-only is therefore well-founded, and **P2 must stay advisory**.

### 2. The simulator needs only 3 capabilities

The 17 VSR-bucket assertions reduce to three distinct behaviours:

| # | Capability | Assertions | What it requires |
|---|---|---|---|
| 1 | **Structural boundary announcement** | 11 | Detect ancestor-container change between tree-order-adjacent nodes (landmark ×6, group ×4, list ×1) |
| 2 | **Reading-cursor containment at a trap** | 4 | Linear AX walk respecting `aria-hidden`/`inert`, confirm it loops inside the modal subtree (`modal-dialog` only) |
| 3 | **Live-region modelling** | 2 | Implicit `aria-live` per role, insertion-vs-mutation triggers; assert announcement *and its absence* (`alert`, `meter`) |

**This is the de-risking finding for the biggest dependency.** `@guidepup/virtual-screen-reader` is at 0.32.1, last released May 2025 — ~15 months stale, while its sibling `@guidepup/playwright` shipped two days ago. If it goes unmaintained, three capabilities is a bespoke implementation, not a rewrite. Build Gate 3 behind an interface from day one.

### 3. ARIA-AT data ingestion has a schema trap

**13 of 40 patterns have no `assertions.csv`** — that URL 404s. They use the pre-2021 schema: assertions inline in `tests.csv` as `assertion1…assertionN` columns, priority encoded as a `"2:"` prefix (no prefix = P1) rather than a column.

Affected: `banner`, `breadcrumb`, `checkbox-tri-state`, `combobox-autocomplete-both-updated`, `combobox-select-only`, `complementary`, `contentinfo`, `form`, `main`, `menubar-editor`, `meter`, `rating-slider`, `slider-multithumb`.

The conversion logic is in aria-at's own `scripts/v2maker.js` (lines 211–228). **Port it; do not hand-roll.** A naive fetcher silently loses a third of the corpus — including `combobox-select-only` and `menubar-editor`, the two patterns that carry the UNSAT assertions.

### 4. 38.5% of the work needs no AI

91 ACT rules triaged:

| Fixability | Count | % |
|---|---|---|
| **CODEMOD** — deterministic, no judgment | **35** | **38.5%** |
| **LLM** — needs context or a choice | 33 | 36.3% |
| **HUMAN** — needs meaning/content | 22 | 24.2% |
| **DETECT_ONLY** | 1 | 1.1% |

Scope: **70 COMPONENT (77%) / 21 PAGE (23%)**. Of the 68 automatable rules, **47 are component-scoped and loop-eligible**; 21 are page-scoped and need a whole-document pass outside the loop.

WebAIM's six most common real-world failures split cleanly across tiers:

| Real-world failure | ACT rule | Tier |
|---|---|---|
| Low contrast text | `afw4f7` | CODEMOD |
| Missing form input labels | `e086e5` | CODEMOD |
| Missing document language | `b5c3f8` | CODEMOD |
| Empty links | `c487ae` | LLM |
| Empty buttons | `97a4e1` | LLM |
| Missing alt text | `23a2a8` | **HUMAN** |

The single most common failure in the wild is the one that must never be silently automated — a wrong "decorative" call hides real content and is worse than leaving the ticket open.

---

## Part II — Corrections to docs/architecture.md

Four findings invalidate what's written there. Apply before building.

### C1 — Gate 2 was mis-specified: "the AX tree" is three different things

Verified by reading Playwright's `packages/injected/src/ariaSnapshot.ts` and `roleUtils.ts`:

**Playwright's ARIA snapshot excludes** — accessible *description* (`aria-describedby`/`aria-description`/`title`), and **all range values** (`valuenow`/`valuetext`/`valuemin`/`valuemax`). The description algorithm exists in `roleUtils.ts` and is simply never called from `ariaSnapshot.ts`. Also missing: live-region properties, relationship targets, `haspopup`, `keyshortcuts`, `roledescription`, `orientation`.

Consequence: a ticket like *"the volume slider announces 70%"* (4.1.2) or *"the invalid field's error is wired"* (3.3.1/3.3.3) is **structurally invisible** to `toMatchAriaSnapshot`.

**Also — and this is the uncomfortable one:** axe-core, IBM ACE, `dom-accessibility-api`, Guidepup VSR and Playwright's snapshot are *all* independent DOM-layer JS reimplementations of accname/role. **None read the browser's native accessibility computation.** Only CDP's `Accessibility` domain reads Chromium's own internal tree — and even that is one OS-translation layer from what NVDA receives.

**Fix — Gate 2 splits in two:**

| | Source | Scope | Use for |
|---|---|---|---|
| **G2a** | `locator.ariaSnapshot(): Promise<string>` | Cross-browser (Chromium/Firefox/WebKit) | Default structural signal — role/name/state tree shape, golden diffing |
| **G2b** | CDP `Accessibility.getPartialAXTree` | **Chromium only** | Range values, description/error wiring, live-region props, and `ignoredReasons` (why a node was dropped) |

G2b runs only for assertion kinds that need it. Accept Chromium-only for that slice.

**Rename the claim, everywhere.** A green gate is *cross-implementation spec conformance*, not "screen-reader verified." Nobody on the team gets to say the latter.

### C2 — `page.accessibility.snapshot()` is gone

Removed in Playwright **1.57** after 3 years deprecated; current is 1.62.1. Raw CDP is the only remaining path — this is not an API we overlooked.

Also: **there is no supported Locator → CDP `backendNodeId` bridge** (open issue microsoft/playwright#32114). Any scoped AX query must go through CDP's own DOM domain:

```ts
const client = await page.context().newCDPSession(page)
await client.send('Accessibility.enable')
const { root } = await client.send('DOM.getDocument', { depth: -1, pierce: true })
const { nodeId } = await client.send('DOM.querySelector', { nodeId: root.nodeId, selector })
const { nodes } = await client.send('Accessibility.getPartialAXTree', { nodeId, fetchRelatives: true })
```

### C3 — IBM Equal Access owns the regression gate, not axe

axe-core has **no baseline/diff feature**, and `node.target` — the obvious identity field — is called out by axe's own maintainers as unstable under generated ids/classes, with a rework in flight. If hand-rolling, the fingerprint must be `rule.id + ancestry` (opt-in `ancestry: true`), never `target`.

But `accessibility-checker` **4.0.30** ships this natively: `assertCompliance(report)`, `getDiffResults(label)`, `getBaseline(label)`, `diffResultsWithExpected()` — baseline comparison keyed on xpath + ruleId. That is precisely Gate 5's "zero new violations" primitive, already built and maintained.

**Decision: axe-core is the primary strict gate; IBM Equal Access runs as the delta/regression layer using its own baseline tooling.** Do not sell the union as closing a measured coverage gap — no maintained axe-vs-IBM rule comparison exists publicly, and citing a percentage would be inventing one.

Bonus, worth a spike: IBM ships experimental `aChecker.getSimulation()` returning screen-reader-style announcements — a second independent signal in the same shape as Gate 3.

### C4 — `incomplete` is a gate, not a footnote

axe-core's colour-contrast is reliable only for solid-on-solid. **Gradients and background images do not fail — they land in `incomplete`.** A naive `violations.length === 0` gate never looks there, so a contrast fix on a gradient background ships green having never been checked.

**Gate contract:** `violations.length === 0` **AND** every `incomplete` entry is either resolved or explicitly waived with a reason recorded on the PR. An unexamined `incomplete` is a FAIL.

### C5 — Virtual Screen Reader: two corrections

- Its AOM feature-detect targets `getComputedAccessibleNode()`, which is **flag-gated in Chrome, flag-gated in Firefox, unimplemented in Safari**. Playwright launches stock Chromium, so the detect never fires and it always uses its own DOM walk. "Adopts the browser's computed names when available" is true and practically never true. What genuinely differs browser-vs-jsdom is *layout* fidelity, not AX data.
- It runs in a real browser (ships an ESM browser build), but **there is no official Playwright recipe** — the integration is `page.evaluate` with a dynamic import, and `StartOptions.container` is typed `Node`, so it must be obtained in-page. Serve the bundle from `node_modules` via a route, never from unpkg, or CI determinism dies.

---

## Part III — The build backlog

### Phase 0a — ARIA-AT ingestion `@wcag-bot/aria-at-data`

| # | Task | Done when |
|---|---|---|
| 1 | Vendor `w3c/aria-at` at a pinned commit | Data in-repo; zero network at verify time |
| 2 | Port the v2maker legacy-schema converter (§I.3) | All **40** patterns parse; 395 P1 assertions extracted; the 13 legacy patterns present |
| 3 | Typed lookup: `getAssertions(pattern, priority)` | Returns P1 set for any pattern by key |
| 4 | Encode the classification (AX_STATIC / AX_DELTA / VSR / UNSAT) per assertion | Every P1 assertion carries its bucket |
| 5 | Mark the 2 UNSAT assertions | `combobox-select-only` and `menubar-editor` specs emit `INCONCLUSIVE`, never PASS |

### Phase 0b — The oracle `@wcag-bot/a11y-verify`

| Gate | Implementation | Notes |
|---|---|---|
| **G1** | `@axe-core/playwright` 4.12.1, `.include()/.exclude()` scoping | Primary strict gate. `incomplete` per C4. |
| **G2a** | `locator.ariaSnapshot()` → YAML string | Cross-browser. Cheap. Default. |
| **G2b** | CDP `getPartialAXTree` via DOM.querySelector (C2) | Chromium-only. Range values, descriptions, live regions, `ignoredReasons`. |
| **G3** | VSR 0.32.1 behind `ScreenReaderSimulator` interface | Only 3 capabilities needed (§I.2). Interface makes replacement cheap. |
| **G4** | ARIA-AT P1 assertions vs G2a/G2b/G3 evidence | P2 advisory only. |
| **G5** | IBM `accessibility-checker` 4.0.30 `getDiffResults` + AX-tree diff + visual diff | C3. |
| **G6** | Playwright keyboard driving | 8 behaviour scenarios per ARCHITECTURE §4. |
| **G7** | axe `afw4f7`/`09o5cg` + computed styles | Gradients → `incomplete` → C4. |

Cross-check: run `dom-accessibility-api` 0.7.1 via `page.evaluate` against G2a's names. Disagreement is a *bug detector for our own pipeline*, not a tie-breaker.

### Phase 0c — Calibration (hard gate on everything downstream)

| # | Task | Done when |
|---|---|---|
| 1 | Run the full stack over ACT's 1,134 cases | **False-PASS < 1% on `failed` cases** |
| 2 | Run G3+G4 over the 38 fully-covered APG reference implementations | All P1 assertions pass on known-good markup |
| 3 | Fidelity spike on VSR's 3 capabilities | Documented behaviour on structural boundaries, modal containment, live regions |

**Nothing downstream starts until (1) passes.**

### Phase 1 — Codemods (no LLM, ship first)

35 rules classified CODEMOD, with concrete transforms already specified. Build in this order — the first four are the highest frequency × ease:

| Order | Rule | Transform | WebAIM top-6 |
|---|---|---|---|
| 1 | `b5c3f8` html lang | Set `<html lang>` from i18n config → sibling pages → statistical detection | **yes** |
| 2 | `e086e5` form field name | Reuse an existing label-like node: wire `for`/`id`, `aria-labelledby`, or copy to `aria-label`. **Never invent label text** — no candidate ⇒ escalate | **yes** |
| 3 | `afw4f7` contrast | Step text-colour HSL lightness away from background, preserve hue+saturation, emit as a CSS custom-property override | **yes** |
| 4 | `5f99a7` / `5c01ea` / `6a7281` / `674b10` ARIA validity | Remove undefined `aria-*`; remove attributes not permitted for the role; normalise boolean synonyms else remove; remove invalid `role` | |
| 5 | `3ea0c8` duplicate id | Rename all but one, rewrite every same-document reference (`labelledby`/`describedby`/`controls`/`owns`, `label[for]`, `headers`, `href="#id"`) | |
| 6 | `6cfa84` / `307n5z` aria-hidden + focusable | Add `tabindex="-1"` to focusable descendants (hide, don't guess at revealing) | |
| 7 | `oj04fd` focus visible | Remove `outline:none` where no alternative `:focus`/`:focus-visible` style changes a pixel | |
| 8 | `24afc2` / `78fd32` / `9e45ec` text spacing | Strip `!important` from inline letter/line/word-spacing | |
| 9 | Remaining 22 | Per the full table | |

**Two carve-outs, both from the triage:**
- **Contrast codemods are deterministic but always change a brand colour.** Auto-generated PR with design sign-off — never auto-merge, regardless of gate colour.
- `d0f69e` table-header scope only covers the missing-`scope`-hint case. A table genuinely missing a data cell is a content gap; the codemod must not paper over it.

### Phase 2 — Loop (LLM tier)

33 LLM-tier rules, each with a deterministic post-fix verifier already identified. Start with the two WebAIM-frequency items:
- `c487ae` empty links — ground the name in destination slug/title or icon class; try mechanical `kebab-case → Title Case` before invoking a model
- `97a4e1` empty buttons — needs a *function* name, not an appearance description

`73f2c2` autocomplete hides a free win: reordering already-valid tokens is a pure codemod pre-pass before any LLM call.

### Never automated

22 HUMAN rules. Two families:
- **Ground truth is in pixels or audio** — `23a2a8`, `qt1vmo`, `e88epe`, `7d6734`, `8fc3b6`
- **Long-form content authoring** — transcripts, captions, audio description (15 rules, mostly the video/audio composite family)

Plus `0va7u6` (text baked into image pixels) — DETECT_ONLY; the fix is regenerating an asset.

---

## Part IV — What was not measured

Two planned investigations were cut for time. Neither blocks Phase 0.

1. **Component harness reference implementation** — Storybook `index.json` enumeration, URL-addressable args, the Vite fallback. Needed before Phase 0b's substrate driver; specifiable in a day.
2. **Full WCAG 2.2 A/AA coverage matrix** — largely subsumed: the ACT triage already gives component-vs-page scope and automatability for 91 rules covering most Level A/AA criteria.

Still open from earlier and unchanged: whether a given first-adopter repo has a harness, and whether its closed a11y tickets are replayable from git (PLAN §7.2).
