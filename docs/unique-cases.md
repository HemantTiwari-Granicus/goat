# docs/unique-cases.md: unusual WCAG / AT / tooling cases from the open web

**Research date:** 2026-08-13  
**Lens:** WCAG specialist work for an oracle-first fix bot (no real AT in the loop).  
**Companion:** [docs/edgecases.md](./edgecases.md) covers the bot's known dispositions. This file is the *internet scrape*: cases that are rare, counter-intuitive, tool-false, or browser-divergent, and that calibration / ACT fixtures often never see.

**Method:** W3C Understanding pages, AccName 1.2, specialist blogs (Roselli, Hidde de Vries / Scott O'Hara, Hallonbacka, Max Design, Polypane), axe-core GitHub false-positive queue, APG / WHATWG / CSSWG issues. Primary pages were fetched, not summarized from search snippets alone.

**How to read a case**

| Field | Meaning |
|---|---|
| **SC / rule** | Normative hook (or "tooling" when the defect is the scanner) |
| **Why unique** | Why this is not "missing alt" or "low contrast on body text" |
| **Failure shape** | What a ticket or scan would look like |
| **Oracle / bot risk** | What a no-AT bot can miss, falsely PASS, or falsely FAIL |
| **Sources** | Scraped URLs |

## 1. Tooling false positives that are not WCAG failures

### 1.1 Playwright click leaves `:hover` on; axe grades the hover state

| | |
|---|---|
| **SC / rule** | 1.4.1 Use of Color (via axe `link-in-text-block`) |
| **Why unique** | The page *has* underlines in the default state. Failure appears only after a Playwright journey click, and only in Chromium-family browsers. Safari does not apply hover until the cursor moves. |
| **Failure shape** | Journey test: page A OK → click → page B reports "links must be distinguishable without relying on color." Isolated page loads are clean. |
| **Oracle / bot risk** | Any scan that leaves the pointer over a control grades a transient pseudo-class. Hover styles that hide the underline are not a normative 1.4.1 failure while the default state keeps a non-color cue. Reset pointer position (or avoid hover-dependent link cues) before G1. |
| **Sources** | [Hallonbacka transcript (2025-02)](https://mallonbacka.com/blog/2025/02/axe-link-in-text-block/transcript/) |

### 1.2 `scrollable-region-focusable` vs `aria-activedescendant` menus

| | |
|---|---|
| **SC / rule** | 2.1.1 Keyboard (axe `scrollable-region-focusable`) |
| **Why unique** | APG menu-button / combobox patterns scroll the *list* under a focused composite root. Children are not themselves tab stops; focus is virtualized via `aria-activedescendant`. axe still demands a focusable scroll container. |
| **Failure shape** | Official W3C APG "menu button actions active descendant" example fails the rule. Custom selects that `scrollIntoView` the active option look identical. |
| **Oracle / bot risk** | G1 on APG-shaped composites can refuse a correct pattern. Escalating to "make the list tabbable" would *break* the composite. Treat as incomplete / known FP unless the region has neither focusable descendants nor an `aria-activedescendant` owner that owns IDs inside it. |
| **Sources** | [axe-core#4914](https://github.com/dequelabs/axe-core/issues/4914), [APG menu-button active-descendant](https://www.w3.org/WAI/ARIA/apg/patterns/menu-button/examples/menu-button-actions-active-descendant/) |

### 1.3 Fluent / Tabster dummy focusables and `aria-hidden-focus`

| | |
|---|---|
| **SC / rule** | 4.1.2 (axe `aria-hidden-focus`) |
| **Why unique** | Framework injects `data-tabster-dummy` focusable nodes for focus management. Scanners see focusables under `aria-hidden` and flood reports. The pattern is intentional platform plumbing, not an author mistake on every hit. |
| **Failure shape** | Hundreds of identical `aria-hidden-focus` findings on Fluent v9 surfaces; Microsoft documents it as a known issue. |
| **Oracle / bot risk** | Codemod that strips `tabindex` from Tabster dummies can break focus restoration. Prefer allowlisting known framework sentinel attributes over blanket "remove focusability." |
| **Sources** | [accessibility-insights-service#2769](https://github.com/microsoft/accessibility-insights-service/issues/2769) |

### 1.4 Other live axe FP shapes worth pinning

Scraped from the current axe-core issue queue (updated order):

| Issue | Shape |
|---|---|
| [#5283](https://github.com/dequelabs/axe-core/issues/5283) | `p-as-heading` fires on `<p role="heading" aria-level="n">` (explicit heading role) |
| [#5073](https://github.com/dequelabs/axe-core/issues/5073) | `<li>` inside `<menu role="toolbar">` fails list-item parent role |
| [#5223](https://github.com/dequelabs/axe-core/issues/5223) | `target-size` does not skip input fully obscured by a button |
| [#4350](https://github.com/dequelabs/axe-core/issues/4350) | `target-size` FP when translucent target sits in a fake stacking context |
| [#4260](https://github.com/dequelabs/axe-core/issues/4260) | `color-contrast` on empty text inputs |
| [#4755](https://github.com/dequelabs/axe-core/issues/4755) | `color-contrast` on purely decorative text |
| [#4406](https://github.com/dequelabs/axe-core/issues/4406) | contrast of disabled control label via `aria-describedby` |
| [#4703](https://github.com/dequelabs/axe-core/issues/4703) | contrast FP inside particular table layouts |
| [#4750](https://github.com/dequelabs/axe-core/issues/4750) | custom elements using `formAssociated` |
| [#5028](https://github.com/dequelabs/axe-core/issues/5028) | Shadow DOM list false positive |

**Specialist takeaway:** a bot that treats every G1 violation as a fixable WCAG miss will "repair" correct APG markup and framework internals. Catalogue keys need a *tooling FP* abstain class, not only `abstain:no-key`.

## 2. Accessible name computation traps (AccName 1.2)

### 2.1 `opacity:0` is *not* hidden; `display:none` is

| | |
|---|---|
| **SC / rule** | 4.1.2 / AccName |
| **Why unique** | Authors treat "invisible" as one concept. Spec splits it. |
| **Failure shape** | Text at `opacity:0` still joins name-from-content and stays in the AX tree. Same text at `display:none` / `visibility:hidden` / `content-visibility:hidden` / `aria-hidden="true"` is skipped on the *implicit* path. |
| **Oracle / bot risk** | G7 / name gates that equate "not visible to pixels" with "absent from name" will disagree with browsers. Pixel invisibility ≠ AccName hidden. |
| **Sources** | [AccName 1.2](https://www.w3.org/TR/accname-1.2/), [Max Design (2025-12)](https://www.maxdesign.com.au/articles/hidden-content.html) |

### 2.2 Explicit `aria-labelledby` / `aria-describedby` pierce every hide

| | |
|---|---|
| **SC / rule** | 4.1.2 / AccName |
| **Why unique** | Referenced nodes contribute even when `display:none`, `hidden`, or `aria-hidden="true"`. That is by design, not a bug. |
| **Failure shape** | Error text kept `display:none` until validation still describes the field if `aria-describedby` already points at it. Or: decorative SVG text under `aria-hidden` still leaks into a parent's name when a *testing tool* walks the DOM instead of AccName. |
| **Oracle / bot risk** | (a) Real AT matches AccName: hidden-but-referenced text *should* name. (b) Tools that concatenate DOM text under `aria-hidden` SVG children produce **false name regressions** against correct markup ([real-a11y#60](https://github.com/real-a11y/real-a11y-dev/issues/60)). The bot's name reader must follow AccName, not `textContent`. |
| **Sources** | [APG names and descriptions](https://www.w3.org/WAI/ARIA/apg/practices/names-and-descriptions/), [Max Design](https://www.maxdesign.com.au/articles/hidden-content.html), [Igalia Chromium AccName ch. III](https://blogs.igalia.com/jaragunde/2023/01/accessible-name-computation-in-chromium-chapter-iii-name-from-hidden-subtrees/) |

### 2.3 CSS `::before` / `::after` join the name (and Alt text can cancel them)

| | |
|---|---|
| **SC / rule** | AccName / CSS Content Module |
| **Why unique** | Generated content is prepended/appended *without* inserting a space. `content: "*" / ""` (empty alt) must omit the asterisk from the name; Playwright historically mis-parsed the whole `content` string. |
| **Failure shape** | Required-field `*` via `::after` becomes part of the control name ("Email*"). Decorative `#` permalink markers get announced. Or tests fail because the matcher saw `"*" / ""` literally. |
| **Oracle / bot risk** | Name assertions that only read DOM text miss pseudo content. Assertions that scrape CSS `content` without Alt text invent wrong names. Prefer CDP / browser AccName. |
| **Sources** | [AccName 1.2 § name from generated content](https://www.w3.org/TR/accname-1.2/), [Playwright#35977](https://github.com/microsoft/playwright/issues/35977), [w3c/accname#194](https://github.com/w3c/accname/issues/194) |

### 2.4 Shadow roots and slots are in the AccName walk

| | |
|---|---|
| **SC / rule** | AccName |
| **Why unique** | AccName 1.2 explicitly sets rendered children to shadow-root children or slot assigned nodes. Flat DOM readers undercount names for web components. |
| **Failure shape** | Button name lives in light DOM slotted into a shadow label; snapshot of the host alone looks nameless. |
| **Oracle / bot risk** | Already a known class in this repo (shadow piercing). Unique confirmation from the normative algorithm: name computation *requires* shadow/slot awareness, not as an optional enhancement. |
| **Sources** | [AccName 1.2](https://www.w3.org/TR/accname-1.2/) |

## 3. CSS that strips or invents accessibility

### 3.1 `display: contents` on interactive or rich-semantic elements

| | |
|---|---|
| **SC / rule** | 4.1.2, 2.1.1, 1.3.1 |
| **Why unique** | Removes the element's box. Browsers disagree on whether semantics survive; **no engine gives a focusable interactive control a reliable focus ring without a box**. |
| **Failure shape** | `<button style="display:contents">` mouse-activates but is skipped by Tab (Firefox #1791648 and cross-engine). Tables/lists/headings lose or distort roles, especially Safari. |
| **Oracle / bot risk** | AX tree may still show a button while G6 cannot focus it → INCONCLUSIVE or false "no focusables." Codemod should refuse `display:contents` on anything focusable / table / list / heading rather than "fix" with ARIA. |
| **Sources** | [Roselli 2022 (updated through 2025 Safari notes)](https://adrianroselli.com/2022/07/its-mid-2022-and-browsers-mostly-safari-still-break-accessibility-via-display-properties.html), [Firefox 1791648](https://bugzilla.mozilla.org/show_bug.cgi?id=1791648), [csswg-drafts#3040](https://github.com/w3c/csswg-drafts/issues/3040) |

### 3.2 Tables with `display: flex|grid|block` lose table navigation

| | |
|---|---|
| **SC / rule** | 1.3.1 Info and Relationships |
| **Why unique** | Visually perfect responsive "cardified" tables. AT table commands die. Engine support still uneven (Safari historically worst). |
| **Failure shape** | NVDA/JAWS no longer announce row/col counts or headers; swipe/read-all skips the table on iOS. |
| **Oracle / bot risk** | axe may stay green (roles present in some Chromium builds). Behaviour / SR simulation never runs here. Prefer overflow scroll wrappers over display rewriting; ARIA table roles are a fragile last resort. |
| **Sources** | [Roselli: Tables, CSS Display, ARIA](https://adrianroselli.com/2018/02/tables-css-display-properties-and-aria.html), [Smashing Mag responsive tables](https://www.smashingmagazine.com/2022/12/accessible-front-end-patterns-responsive-tables-part1/) |

### 3.3 Forced colors: buttons and focus rings vanish

| | |
|---|---|
| **SC / rule** | 1.4.1 / 1.4.11 / 2.4.7 (practical), via `@media (forced-colors: active)` |
| **Why unique** | ~4% of Windows users (Microsoft). OS strips backgrounds, shadows, many images. Buttons that were "a coloured fill with no border" become invisible rectangles. Focus that was `box-shadow` disappears. |
| **Failure shape** | Primary / danger / secondary buttons indistinguishable; SVG icons keep author fills that clash; `outline: none` + shadow focus = no focus cue. |
| **Oracle / bot risk** | Chromium headless without forced-colors never sees it. G7 contrast on author colours is orthogonal. Unique mitigations: transparent borders that become system-coloured, `outline-color: transparent` instead of `outline: none`, system colour keywords (`ButtonText`, `CanvasText`), SVG `currentColor`. `forced-color-adjust: none` only for genuine colour pickers. |
| **Sources** | [Polypane forced-colors guide](https://polypane.app/blog/forced-colors-explained-a-practical-guide/), [MDN forced-colors](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/At-rules/%40media/forced-colors), [a11y-examples forced-colors](https://a11y-examples.com/examples/forced-colors/) |

### 3.4 `content-visibility`: engine-dependent AX exposure

| | |
|---|---|
| **SC / rule** | 1.3.1 / 2.4.1 (practical) |
| **Why unique** | Spec says `auto` content stays available to find-in-page and a11y; `hidden` is like `display:none`. Implementations diverge: WebKit has exposed `hidden` content; Gecko/WebKit have left off-screen `auto` nodes with empty names while Chromium exposes full names. |
| **Failure shape** | Rotor finds landmarks but skips off-screen headings; or VoiceOver still reads `content-visibility:hidden` panels. |
| **Oracle / bot risk** | Snapshot of "whole page" AX tree is engine-specific. Do not use `content-visibility:hidden` for content that must stay discoverable; prefer `hidden="until-found"` when find-in-page matters. |
| **Sources** | [MDN content-visibility](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Properties/content-visibility), [csswg-drafts#5857](https://github.com/w3c/csswg-drafts/issues/5857), [html-aam#572](https://github.com/w3c/html-aam/issues/572) |

## 4. Modern platform APIs with half-built a11y

### 4.1 Popover API: behaviour ≠ role ≠ dialog

| | |
|---|---|
| **SC / rule** | 4.1.2, 2.4.3, 1.4.13 |
| **Why unique** | Marketing says "accessibility built in." Reality: browsers add *guardrails* (`aria-expanded` on `popovertarget` buttons, sometimes `aria-details`, sometimes fallback `group` role, Tab-order splice, Esc dismiss, focus return). They do **not** assign `dialog` / `menu` / `tooltip` roles, do **not** focus-trap, do **not** inert the background. |
| **Failure shape** | Nameless `div popover` announced as generic/group; script-opened popovers miss `aria-expanded`; CSS `display:block` to "force open" leaves the invoker saying collapsed; Safari may omit `aria-details` / `group`. Authors bolt on a focus trap and accidentally turn a light-dismiss popover into a broken modal. |
| **Oracle / bot risk** | Pattern templates for `dialog` must not auto-apply to `popover`. G6 Escape-closes may PASS while 4.1.2 still fails (no role/name). Distinguish `popover` vs `<dialog showModal()>`. |
| **Sources** | [Hidde + Scott O'Hara: popover accessibility](https://hidde.blog/popover-accessibility/), [MDN Popover API](https://developer.mozilla.org/en-US/docs/Web/API/Popover_API/Using), [a11y-examples popovers](https://a11y-examples.com/examples/popovers/) |

### 4.2 `inert` vs `aria-hidden`: wrong order strands focus

| | |
|---|---|
| **SC / rule** | 2.1.2 / 2.4.3 / Chrome "Blocked aria-hidden" |
| **Why unique** | `inert` correctly kills focus + AX + pointer. `aria-hidden` only kills AX (ghost Tab stops). Chrome warns when focus sits under `aria-hidden`. Closing animations that inert the background *before* restoring focus to a trigger that lives *inside* that background make `.focus()` a silent no-op. |
| **Failure shape** | Modal closes; focus jumps to `<body>` or stays in a fading overlay. Or: `inert` on an ancestor of a top-layer dialog freezes the dialog itself. |
| **Oracle / bot risk** | Sequence is normative for correctness: lift inert → restore focus synchronously → then hide/inert the overlay shell. Vacuity checks that only compare open-state AX miss close-path stranding. |
| **Sources** | [CSS-Tricks: Blocked aria-hidden](https://css-tricks.com/blocked-aria-hidden-fix/), [web.dev inert](https://web.dev/articles/inert), [Neil Osman on aria-modal vs inert](https://www.neilosman.com/posts/aria-modal-programmatically-determined/) |

### 4.3 Native `<dialog showModal()>` does not "trap" into browser chrome

| | |
|---|---|
| **SC / rule** | 2.1.2 interpretation |
| **Why unique** | APG custom dialogs taught "cycle Tab forever inside." APA/WHATWG consensus for *native* modal dialog: Tab may leave the page into browser UI; it must not reach *author* content behind the dialog. |
| **Failure shape** | Tests that FAIL a native dialog because Tab reaches the address bar. Or custom traps that prevent leaving to browser chrome (worse UX). |
| **Oracle / bot risk** | G6 `no-keyboard-trap` must distinguish cycle-through-page-content (FAIL) from escape-to-browser-chrome (PASS for native modal). Whole-page `body` walks already inverted trap logic once in this repo's history. |
| **Sources** | [CSS-Tricks: no need to trap focus on dialog](https://css-tricks.com/there-is-no-need-to-trap-focus-on-a-dialog-element/) |

## 5. WCAG 2.2 criteria with sharp edges

### 5.1 Focus Appearance (2.4.13 AAA): area vs stroke; contrast vs *self*

| | |
|---|---|
| **SC / rule** | 2.4.13 Focus Appearance |
| **Why unique** | Not "is there a ring?" Changed pixel *area* ≥ 2 CSS px perimeter of the unfocused component, and those pixels must contrast **3:1 against their own unfocused colour**, not against the page background. Shadows/glows outside the component do not count toward perimeter. User-agent indicator exception dies if author changes adjacent background pixels (e.g. blue button on blue page + default blue ring). |
| **Failure shape** | Subtle background fill swap on focus (fails area and/or self-contrast). 1px outline debates; rounded / circular components mis-measured against border-box. |
| **Oracle / bot risk** | G6 focus-visible pixels today approximate 2.4.7, not 2.4.13 geometry. Implementing 2.4.13 needs focused/unfocused screenshot diff with area + per-pixel contrast, ignoring antialiasing (normative note). |
| **Sources** | [Understanding 2.4.13](https://www.w3.org/WAI/WCAG22/Understanding/focus-appearance.html), [w3c/wcag#2222](https://github.com/w3c/wcag/issues/2222) |

### 5.2 Focus Not Obscured (2.4.11): author content only

| | |
|---|---|
| **SC / rule** | 2.4.11 Focus Not Obscured (Minimum) |
| **Why unique** | Sticky headers/footers/cookie banners that *fully* cover the focused control fail (F110). Obscuring by **user-agent** chrome (link URL status bubble, incomplete scroll-into-view of a clipped line) is explicitly out of scope. |
| **Failure shape** | Cookie bar covers the last tab stop; chat launcher covers focus at bottom-right. False alarms when the browser's own UI covers a control. |
| **Oracle / bot risk** | Intersect focus rect with `position:fixed|sticky` author layers. Do not fail on viewport clipping alone. Mitigations: `scroll-padding` / `scroll-margin` (C43), modalize the banner, or move focus into the notification. |
| **Sources** | [Understanding 2.4.11](https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html), [F110](https://www.w3.org/WAI/WCAG22/Techniques/failures/F110), [w3c/wcag#3728](https://github.com/w3c/wcag/issues/3728) |

### 5.3 Target Size (2.5.8): five exceptions, stacking contexts

| | |
|---|---|
| **SC / rule** | 2.5.8 Target Size (Minimum) |
| **Why unique** | 24×24 CSS px *or* sufficient spacing. Exceptions: inline in sentence / line-height constrained, user-agent unmodified, essential (maps, dense viz, legal paper-form replicas), identical function already available larger, and spaced offset. Translucent overlays and fake stacking contexts confuse automated geometry (axe #4350, #5223). |
| **Failure shape** | Icon buttons in toolbars; close "×" on chips; map pins (often essential). Scanner flags spaced-but-small targets or misses fully obscured inputs. |
| **Oracle / bot risk** | Pure bounding-box checks without exception logic will false-FAIL prose links and maps. Need hit-testing against obscurers, not just `getBoundingClientRect`. |
| **Sources** | [Understanding 2.5.8](https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html), axe issues above |

### 5.4 Dragging Movements (2.5.7): keyboard ≠ single-pointer

| | |
|---|---|
| **SC / rule** | 2.5.7 Dragging Movements |
| **Why unique** | Passing 2.1.1 with arrow keys does **not** pass 2.5.7. Need a single pointer path without drag (click track, steppers, "move up/down" buttons). Essential (freehand draw/signature) and unmodified user-agent controls (native scrollbar, native range thumb click-on-track) except. Custom JS sliders lose the UA exception. |
| **Failure shape** | Kanban / sortable lists with keyboard only; tip/amount slider that only drags; path-based slider track that also fails 2.5.1. |
| **Oracle / bot risk** | No catalogue key today (`docs/edgecases.md`). Detecting "has drag listeners" without detecting a non-drag alternative is the hard part; false Essential claims are common. |
| **Sources** | [Understanding 2.5.7](https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements), [F108](https://www.w3.org/WAI/WCAG22/Techniques/failures/F108), [Sparkbox write-up](https://sparkbox.com/foundry/understanding_implementing_wcag_dragging_movements_accessibility) |

### 5.5 Accessible Authentication (3.3.8): paste-blocked OTP grids

| | |
|---|---|
| **SC / rule** | 3.3.8 Accessible Authentication (Minimum) |
| **Why unique** | Password + paste/password-manager allowed *is* conforming (mechanism exception). Failures: `autocomplete=off` on passwords, JS that clears autofill, paste blocked, **per-digit OTP inputs that prevent pasting the whole code** (F109), transcription CAPTCHAs without alternative. Object-recognition CAPTCHA is excepted at AA, **not** at AAA (3.3.9). |
| **Failure shape** | Six separate boxes for a 6-digit code; "cannot paste"; custom password fields that are `div`+contenteditable. |
| **Oracle / bot risk** | Cannot be confirmed by AX tree alone. Needs interaction probes: paste into field, observe autofill hooks, detect split inputs. Cognitive test presence is mostly HUMAN / product. |
| **Sources** | [Understanding 3.3.8](https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html), [F109](https://www.w3.org/WAI/WCAG22/Techniques/failures/F109) |

### 5.6 Consistent Help (3.2.6) and Redundant Entry (3.3.7)

| | |
|---|---|
| **SC / rule** | 3.2.6 (A), 3.3.7 (A) |
| **Why unique** | Both are Level A, new in 2.2, and almost invisible to single-page scanners. |
| **Failure shape** | Chat widget top-right on marketing, bottom-left on checkout; Help link order flips across templates. Multi-step checkout clears address after a later-step validation error and forces re-type (unless security/essential/invalid). |
| **Oracle / bot risk** | Requires *set of pages* + DOM relative order (not pixels). User-initiated zoom/orientation changes are excepted. Component harnesses cannot see 3.2.6. |
| **Sources** | [Understanding 3.2.6](https://www.w3.org/WAI/WCAG22/Understanding/consistent-help), [accessibility.build 3.3.7](https://accessibility.build/wcag/3-3-7) |

## 6. Structure and widget patterns scanners under-model

### 6.1 Nested interactive controls (button-in-link cards)

| | |
|---|---|
| **SC / rule** | 4.1.2 (axe `nested-interactive`) |
| **Why unique** | Extremely common card UI. Inner control becomes a silent Tab stop. HTML content model forbids it; ARIA `role=button` wrappers count too. |
| **Failure shape** | Whole card is `<a>`; bookmark/share `<button>` inside. Or `div role=button` wrapping links. |
| **Oracle / bot risk** | Detectable. Fixes are structural (siblings + stretched-link CSS), not attribute toggles. Codemods that unwrap wrongly can destroy navigation. |
| **Sources** | [Deque nested-interactive](https://dequeuniversity.com/rules/axe/4.11/nested-interactive) |

### 6.2 Virtualized lists: stale `aria-posinset` / `aria-setsize`

| | |
|---|---|
| **SC / rule** | 1.3.1, 4.1.2 |
| **Why unique** | DOM has 15 nodes; logical list has 5,000. Without positional ARIA, AT announces "1 of 15." Updating posinset inside `requestAnimationFrame` / `useEffect` lets AT read **stale** indices after recycle. |
| **Failure shape** | react-window / tanstack-virtual lists; grids needing `aria-rowcount` / `aria-rowindex`. |
| **Oracle / bot risk** | This repo already routes posinset/setsize to CDP (G2b). Unique lesson from industry: **synchronous** update before textContent swap; `useLayoutEffect` not `useEffect`. Virtualization is absent from ACT fixtures. |
| **Sources** | [Accessible virtualized list patterns](https://www.accessible-data-interfaces.com/virtualization-charts-dynamic-data-displays/accessible-virtualized-list-patterns/), [MDN aria-setsize](https://developer.mozilla.org/en-US/docs/Web/Accessibility/ARIA/Reference/Attributes/aria-setsize) |

### 6.3 Canvas "fallback" is always in the AX tree

| | |
|---|---|
| **SC / rule** | 1.1.1, 2.1.1 |
| **Why unique** | Unlike `<video>` fallback, canvas *children are exposed even when canvas is supported*. HitRegions were removed from the platform; production apps (e.g. Sheets-like grids) use overlapping invisible DOM instead. Focus inside canvas sub-DOM has no automatic visible ring on the bitmap. |
| **Failure shape** | Chart library injects bare `<canvas>` with empty children; or interactive sub-DOM without drawn focus affordance. |
| **Oracle / bot risk** | Empty canvas → nameless image. Interactive canvas without synced DOM → keyboard dead zone. Prefer `role=img` + `aria-describedby` table fallback for charts; never assume HitRegions. |
| **Sources** | [html-aam#556](https://github.com/w3c/html-aam/issues/556), [Steve Faulkner canvas sub DOM](https://stevefaulkner.github.io/Articles/HTML5%20canvas%20sub%20DOM.html), [whatwg/html#7490](https://github.com/whatwg/html/issues/7490) |

### 6.4 Skeleton loaders and hydration timing

| | |
|---|---|
| **SC / rule** | Tooling / 1.4.3 |
| **Why unique** | Contrast engines score `opacity:0` skeletons or pre-hydration markup as serious contrast failures. Nodes may also lack names for one frame. |
| **Failure shape** | CI axe run immediately after `goto` fails; manual audit after load is clean. |
| **Oracle / bot risk** | Same class as this repo's meta-refresh contamination lesson: **observe settled UI**. Gate on `aria-busy`, network idle, or explicit substrate ready signals; never treat first paint as oracle truth. |
| **Sources** | [wcag-audit.org FP categorization](https://www.wcag-audit.org/automated-scanning-dynamic-content-ingestion/error-categorization-triage-pipelines/categorizing-false-positives-in-automated-scan-results/) |

## 7. Cross-cutting specialist rules (portable)

These recur across the scrape and match this repo's adversarial lessons:

1. **Markup declares; the browser acts.** AccName, forced-colors, popover Tab splicing, inert focus blocking: reason from observed AX/behaviour, not from reading attributes.
2. **Tool failure ≠ WCAG failure.** Hover-state scans, APG activedescendant scroll regions, Tabster dummies.
3. **Engine forks are the product.** `display` on tables, `content-visibility`, popover `aria-details`, WebKit Tab order: Chromium-only keyboard claims stay Chromium-only.
4. **Exceptions are normative.** 2.5.7 Essential, 2.5.8 Inline/Essential, 3.3.8 Mechanism/Object recognition, 2.4.11 author-vs-UA: automation that ignores exceptions is hostile.
5. **ACT / Million lists will not contain these.** Custom elements, virtualization, forced-colors, popover, OTP grids, multi-page help order: same structural blind spot docs/completeness.md measured on Apex tickets.
6. **Import the oracle's definition of hidden/name.** Restating "invisible" as one boolean recreates the AccName footgun the way hand-written ARIA role tables drifted from axe.

## 8. Suggested catalogue / skill seeds (not built)

Candidates that are *unique* relative to the current 33-key catalogue and `docs/edgecases.md` NO_KEY list:

| Seed | Why |
|---|---|
| `tooling:hover-contaminated-scan` | Abstain / reset pointer before G1 |
| `pattern:popover-not-dialog` | Role/name + no false focus-trap |
| `sc-2.4.11-focus-not-obscured` | Sticky/cookie intersection |
| `sc-2.5.8-target-size` | Geometry + exceptions |
| `sc-2.5.7-dragging` | Non-drag single-pointer alternative |
| `sc-3.3.8-auth-paste` | Paste/autofill / split OTP (F109) |
| `css:display-contents-interactive` | Refuse / detect |
| `css:forced-colors-chrome` | Transparent border / outline-color pattern |
| `widget:virtualized-posinset` | Sync CDP assertions |
| `widget:nested-interactive` | Structural escalate |

## 9. Source index (fetched or issue-scraped)

**W3C / specs**

- https://www.w3.org/TR/accname-1.2/
- https://www.w3.org/WAI/ARIA/apg/practices/names-and-descriptions/
- https://www.w3.org/WAI/WCAG22/Understanding/focus-appearance.html
- https://www.w3.org/WAI/WCAG22/Understanding/focus-not-obscured-minimum.html
- https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum.html
- https://www.w3.org/WAI/WCAG22/Understanding/dragging-movements
- https://www.w3.org/WAI/WCAG22/Understanding/accessible-authentication-minimum.html
- https://www.w3.org/WAI/WCAG22/Understanding/consistent-help
- https://www.w3.org/WAI/WCAG22/Techniques/failures/F109
- https://www.w3.org/WAI/WCAG22/Techniques/failures/F110
- https://www.w3.org/WAI/WCAG22/Techniques/failures/F108

**Specialist writing**

- https://mallonbacka.com/blog/2025/02/axe-link-in-text-block/transcript/
- https://hidde.blog/popover-accessibility/
- https://adrianroselli.com/2022/07/its-mid-2022-and-browsers-mostly-safari-still-break-accessibility-via-display-properties.html
- https://adrianroselli.com/2018/02/tables-css-display-properties-and-aria.html
- https://www.maxdesign.com.au/articles/hidden-content.html
- https://css-tricks.com/blocked-aria-hidden-fix/
- https://polypane.app/blog/forced-colors-explained-a-practical-guide/
- https://www.accessible-data-interfaces.com/virtualization-charts-dynamic-data-displays/
- https://web.dev/articles/inert

**Issues / bugs**

- https://github.com/dequelabs/axe-core/issues/4914 (and FP queue listed in §1.4)
- https://github.com/microsoft/accessibility-insights-service/issues/2769
- https://github.com/real-a11y/real-a11y-dev/issues/60
- https://bugzilla.mozilla.org/show_bug.cgi?id=1791648
- https://github.com/w3c/csswg-drafts/issues/3040
- https://github.com/w3c/csswg-drafts/issues/5857
- https://github.com/microsoft/playwright/issues/35977
- https://github.com/w3c/wcag/issues/2222
- https://github.com/w3c/wcag/issues/3728
- https://github.com/w3c/html-aam/issues/556

**Local scrape cache:** `docs/research/axe-rules.md` (axe rule descriptions snapshot from upstream).

## 10. Honest limits of this pass

- No live AT verification (NVDA/JAWS/VO) was run; claims about announcements cite published specialist tests.
- Forced-colors and Safari table bugs are time-sensitive; re-measure before encoding into gates.
- This is deliberately *not* another copy of `docs/edgecases.md`: overlap exists only where the internet scrape adds a sharper mechanism (e.g. 2.4.11 author-vs-UA, AccName opacity split).
- An hour of breadth still undersamples MathML, PDF iframe AT, WebXR, and payment-request flows. Those are next-pass candidates if this file graduates into skills.
