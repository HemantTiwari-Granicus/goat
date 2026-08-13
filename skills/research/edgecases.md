# WCAG edge cases and how this bot handles them

A working catalogue of hard or ambiguous accessibility failures: what the criterion asks for,
why it is an edge case, and what **this bot** does today (detect, fix, escalate, or leave to a human).

Sources: [W3C Understanding WCAG 2.2](https://www.w3.org/WAI/WCAG22/Understanding/),
[WebAIM Million 2026 common failures](https://www.aoda-training.ca/website-accessibility-services/common-failures/),
Deque / industry reflow and keyboard guides, a Stack Overflow scrape (section below),
plus this repo's measured decisions in `CLAUDE.md`, `packages/inference/src/catalogue.ts`
(`NO_KEY_DEFECTS`), and `packages/act-corpus/data/derived/human_list.md`.

## How to read the disposition column

| Disposition | Meaning |
|---|---|
| **AUTO-FIX** | Catalogue key + deterministic codemod + oracle confirms (baseline FAIL → patch → PASS → vacuity). |
| **DETECT** | Spec / gate can fail the defect; no safe codemod (or fix needs judgment). Escalates with evidence. |
| **HUMAN** | Ground truth is in pixels, audio, or meaning. Bot must not invent content or mark decorative wrongly. |
| **NO KEY** | Known defect class, often with a working gate, but Gate 0 has no compile key yet. Classify as `abstain:no-key`. |
| **PAGE** | Detectable at page scope; outside the component fix loop by design. |
| **ENGINE GAP** | Removed from scope (`KNOWN_ENGINE_GAPS`) because axe/oracle cannot decide safely. |

The bot never uses a real screen reader in the loop. Verification is browser AX tree + CDP +
behaviour scenarios + contrast pixels. That shapes every "can we confirm?" answer below.

## Images and non-text content (SC 1.1.1)

### Missing `alt` on a content image

| | |
|---|---|
| **Criterion** | 1.1.1 Non-text Content (A) |
| **Typical ticket** | "This product photo has no alt text" |
| **Why edge** | Presence of *some* name is mechanical; choosing the *right* name (or `alt=""` decorative) needs seeing the image. A wrong decorative call silently hides real content. |
| **Disposition** | **HUMAN** (rule `23a2a8`) |
| **Bot behaviour** | Catalogue key `act:23a2a8` exists for classification and Gate 0 can compile a name-presence assertion, but the ACT triage marks the *fix* HUMAN. No codemod invents alt copy or flips an image to decorative. Escalate with the failing selector; a human authors the text (or deliberately sets `alt=""`). |
| **Wrong-alt / inaccurate alt** | Separate ACT rule `qt1vmo` ("accessible name is descriptive"). Pure judgment over pixels. **HUMAN**, no key for "is this alt accurate?". |

### Decorative vs informative judgment

| | |
|---|---|
| **Criterion** | 1.1.1 |
| **Typical ticket** | "Is this spacer / icon decorative?" |
| **Disposition** | **HUMAN** / `NO_KEY` (`sc-1.1.1-decorative-judgment`) |
| **Bot behaviour** | Explicit veto in the catalogue: if the ticket asks whether to hide or describe, answer `abstain:no-key`. Do not route to `act:23a2a8` and "fix" with `alt=""`. |

### Icon inside a button / link with no accessible name

| | |
|---|---|
| **Criterion** | 4.1.2 Name, Role, Value (A) |
| **Typical ticket** | "The Notes + button has no name" |
| **Disposition** | **AUTO-FIX** when the name can be derived from surrounding UI (card heading / what the control creates); else escalate |
| **Bot behaviour** | Route to `act:97a4e1` (button) or `act:c487ae` (link), **not** `act:23a2a8`. Codemods such as `name-card-icon-buttons` / `name-toolbar-actions` add labels from deterministic signals; if the signal is missing, the transform refuses rather than guessing ("Add Approval" vs "Add Activity"). Oracle: G2a name + G5 regression. |

### Image submit button (`input type="image"`)

| | |
|---|---|
| **Criterion** | 4.1.2 |
| **Disposition** | **DETECT** via `act:59796f` (axe `input-image-alt`) |
| **Bot behaviour** | Chromium invents a default accessible name ("Submit Query"), so a naive namePattern check never fails. Template delegates to the engine rule for that reason. |

### Captions, transcripts, audio description

| | |
|---|---|
| **Criterion** | 1.2.x |
| **Disposition** | **HUMAN** |
| **Bot behaviour** | All media-alternative ACT rules are on `human_list.md`. No automation of caption/transcript authoring. |

## Keyboard traps and focus management

### Unwanted keyboard trap (SC 2.1.2)

| | |
|---|---|
| **Criterion** | 2.1.2 No Keyboard Trap (A) |
| **Typical ticket** | "Tab enters the widget and cannot leave" |
| **Why edge** | Modals *should* trap Tab inside while open. The same observation is a PASS for a dialog pattern and a FAIL for a stuck iframe/plugin. Budget exhaustion is not a trap; only a proven focus *cycle* may decide. |
| **Disposition** | **DETECT** (`act:80af7b` → G6 `no-keyboard-trap`) |
| **Bot behaviour** | Walk Tab/Shift+Tab inside `within`. PASS if focus can leave; FAIL only on a demonstrated cycle; INCONCLUSIVE on truncated walks, iframes inside the region, or engines that cannot Tab (WebKit without Full Keyboard Access). Chromium-only in practice for keyboard behaviour. Additive codemods that inject a second `keydown` listener beside broken logic are refused (see DMSMVR-5192). |

### Modal dialog: trap *required*, Escape, initial focus

| | |
|---|---|
| **Criterion** | 2.1.2 + APG dialog pattern (related 2.4.3) |
| **Typical ticket** | "Dialog does not trap focus / Escape does not close / focus stays on the trigger" |
| **Disposition** | **DETECT** / partial **AUTO-FIX** |
| **Bot behaviour** | `pattern:dialog-focus-management` asserts containment + Escape. `pattern:focus-moves-into-region-on-open` + transform `focus-region-on-open` for move-in. Focus return to invoker is implemented in G6 but has **no catalogue key** (`focus-returns-to-invoker` in `NO_KEY_DEFECTS`). |

### `aria-hidden="true"` on a focusable subtree

| | |
|---|---|
| **Criterion** | 4.1.2 (and practical keyboard/SR void) |
| **Typical ticket** | "I can Tab to something the screen reader skips" |
| **Disposition** | **AUTO-FIX** (`act:6cfa84`) |
| **Bot behaviour** | axe `aria-hidden-focus` via G1; codemod `hide-focusable-from-aria-hidden` removes focusability or the hidden wrapper. Prefer `inert` over hiding focusables in new code. |

### Roving tabindex / arrow keys in composites

| | |
|---|---|
| **Criterion** | 2.1.1 Keyboard (A) + APG |
| **Disposition** | **AUTO-FIX** when no existing `keydown` binds the composite; else **DETECT**/refuse |
| **Bot behaviour** | Patterns for arrow traversal and boundary. `apply-roving-tabindex` refuses when a handler already exists (adding a second listener left focus escaping while reporting success). Several related G6 scenarios still lack catalogue keys (`single-tabbable-in-composite`, `expanded-state-flips`). |

### Focus not visible (SC 2.4.7)

| | |
|---|---|
| **Criterion** | 2.4.7 Focus Visible (AA) |
| **Disposition** | **AUTO-FIX** (`act:oj04fd`) |
| **Bot behaviour** | G6 `focus-visible-at-every-stop` decides by **pixels**, not computed-style tricks (`:focus-within { transform }` painted nothing and still passed byte-diff noise). Codemod `restore-focus-indicator` must not delete the `:focus:not(:focus-visible)` idiom that *preserves* the ring. Indicator *contrast* (SC 1.4.11) has **no key**. |

### Focus not obscured (SC 2.4.11, WCAG 2.2)

| | |
|---|---|
| **Criterion** | 2.4.11 Focus Not Obscured (Minimum) (AA) |
| **Typical failure** | Sticky header / cookie banner covers the focused control |
| **Disposition** | **NO KEY** |
| **Bot behaviour** | Not templated. Related to reflow sticky issues. Escalate / human. Cheap CSS mitigations outside the bot: `scroll-margin` / `scroll-padding`, or unstick at narrow viewports. |

### Skip link missing or broken (SC 2.4.1)

| | |
|---|---|
| **Criterion** | 2.4.1 Bypass Blocks (A) |
| **Disposition** | **AUTO-FIX** (`pattern:bypass-block-skip-link`) |
| **Bot behaviour** | `mustExist` so absence is a FAIL (ordinary missing selectors abstain). Transform `insert-skip-link`. Activating the link must move focus past the named block. |

## Zoom, reflow, and resize

### Page breaks at 400% zoom / 320px width (SC 1.4.10)

| | |
|---|---|
| **Criterion** | 1.4.10 Reflow (AA) |
| **Typical ticket** | "At 400% zoom content overflows / needs horizontal scroll / sticky chrome eats the viewport" (e.g. DMSMVR-4576) |
| **Why edge** | Equivalent to ~320 CSS px width. Exceptions for maps, data tables, and other 2D content. Zoom on a desktop viewport is not identical to narrowing the window (media queries may differ). Sticky headers interact with 2.4.11. |
| **Disposition** | **NO KEY** / **PAGE** (`sc-1.4.10-reflow`) |
| **Bot behaviour** | No Gate 0 template and no component-scoped codemod. Page-scoped layout work stays outside the autonomous loop. Manual / design-system CSS: fluid widths, `max-width: 100%` on media, collapse columns, unfix sticky chrome, never `user-scalable=no`. |

### Viewport blocks zoom (SC 1.4.4)

| | |
|---|---|
| **Criterion** | 1.4.4 Resize Text (AA) |
| **Disposition** | **AUTO-FIX** (`act:b4f0c3`, page) |
| **Bot behaviour** | axe `meta-viewport`; codemod `allow-viewport-zoom` strips `user-scalable=no` / hostile `maximum-scale`. Necessary but not sufficient for reflow. |

### Text spacing (SC 1.4.12)

| | |
|---|---|
| **Criterion** | 1.4.12 Text Spacing (AA) |
| **Disposition** | **NO KEY** |
| **Bot behaviour** | Overrides for line/letter/word/paragraph spacing; clipped text under those overrides. Not templated. |

## Contrast and colour

### Text contrast (SC 1.4.3)

| | |
|---|---|
| **Criterion** | 1.4.3 Contrast (Minimum) (AA) |
| **Disposition** | **DETECT** / partial **AUTO-FIX** (`act:afw4f7`) |
| **Bot behaviour** | G7 measures text vs background. **Abstains** on gradients, background images, opacity, filters, mix-blend-mode, pseudo backgrounds, descendant colour tricks (each previously false-PASSed ~21:1 on invisible text). axe `incomplete` for gradient/bg-image contrast is treated as a gate, not a pass. Codemod `strengthen-text-contrast` when a token swap is mechanical. App-wide "global contrast" tickets with no target (DMSMVR-4577) stay out of the loop. |

### Non-text contrast / UI component contrast (SC 1.4.11)

| | |
|---|---|
| **Criterion** | 1.4.11 Non-text Contrast (AA) |
| **Disposition** | **NO KEY** |
| **Bot behaviour** | Icons, borders, focus rings, chart fills. Catalogue routes text contrast tickets away from this class explicitly. |

## Names, labels, and "is it useful?"

### Empty button / link / form control name

| | |
|---|---|
| **Criterion** | 4.1.2 |
| **Disposition** | **AUTO-FIX** or **DETECT** (`act:97a4e1`, `c487ae`, `e086e5`, …) |
| **Bot behaviour** | Presence of a non-empty name is decidable. `namePattern: '.+'` never proves the name is *good*. |

### Generic "Click here" / link purpose (SC 2.4.4)

| | |
|---|---|
| **Criterion** | 2.4.4 Link Purpose (In Context) (A) |
| **Disposition** | **NO KEY** / judgment (`sc-2.4.4-link-purpose`) |
| **Bot behaviour** | Whether the name conveys destination is meaning, not markup. Same class as descriptive headings/labels (SC 2.4.6). |

### Form instructions not associated (SC 1.3.1 / 4.1.2)

| | |
|---|---|
| **Criterion** | 1.3.1, 4.1.2 |
| **Disposition** | **DETECT** (G2b CDP description; e.g. DMSMVR-4213) |
| **Bot behaviour** | Accessible *description* needs CDP, not Playwright's Aria snapshot. Codemod `wire-existing-label` when the label already exists in the DOM. |

## Widgets, ARIA, and live content

### Wrong role / invalid ARIA / disallowed attributes

| | |
|---|---|
| **Criterion** | 4.1.2 |
| **Disposition** | **AUTO-FIX** for mechanical strip/repair (`act:5f99a7`, `5c01ea`, `674b10`, …) |
| **Bot behaviour** | Codemods strip undefined attrs, invalid roles, not-permitted states. Role→attribute tables are taken from axe at runtime (never restated by hand). Toggle-coded-as-checkbox style tickets (DMSMVR-4204) are role assertions via G2a. |

### Status messages / toasts (SC 4.1.3)

| | |
|---|---|
| **Criterion** | 4.1.3 Status Messages (AA) |
| **Why edge** | Live region must exist *before* content is injected; same-tick inject+content often announces nothing. |
| **Disposition** | **NO KEY** (`sc-4.1.3-status-messages`) |
| **Bot behaviour** | No template. Human / product pattern (persistent polite live region). |

### Error identification and suggestions (SC 3.3.1 / 3.3.3)

| | |
|---|---|
| **Criterion** | 3.3.1, 3.3.3 |
| **Disposition** | **NO KEY** |
| **Bot behaviour** | Not templated. |

### Target size (SC 2.5.8, WCAG 2.2)

| | |
|---|---|
| **Criterion** | 2.5.8 Target Size (Minimum) (AA) |
| **Disposition** | **NO KEY** (`sc-2.5.5-target-size` label in catalogue near-misses) |
| **Bot behaviour** | Hit-area geometry; no template. |

### Dragging without alternative (SC 2.5.7)

| | |
|---|---|
| **Criterion** | 2.5.7 Dragging Movements (AA) |
| **Disposition** | **NO KEY** |
| **Bot behaviour** | Not in the 33-key catalogue. |

## Document / page chrome

| Case | SC | Disposition | Notes |
|---|---|---|---|
| Missing / invalid `lang` | 3.1.1 | **AUTO-FIX** (page) | `act:b5c3f8` / `bf051a`, `set-html-lang` |
| Missing document title | 2.4.2 | **DETECT** (page) | `act:2779a5` |
| Meta refresh | 2.2.1 | **AUTO-FIX** (page) | `act:bc659a`, `remove-meta-refresh`; observe timing in a browser, do not reason from markup alone |
| Language of *parts* | 3.1.2 | **NO KEY** | Passage-level `lang` |
| Session timeout / carousel beyond meta refresh | 2.2.1 | **NO KEY** | Only the meta-refresh key exists |
| Landmark structure only | 1.3.1 / 2.4.1 | **PAGE** | e.g. DMSMVR-4578 |

## Engine and oracle traps (bot-specific edge cases)

These are not WCAG criteria; they are failure modes that made the bot *look* green.

| Trap | What goes wrong | Guard |
|---|---|---|
| axe `incomplete` treated as pass | Gradient contrast never *fails* | Incomplete is a gate outcome |
| Playwright Aria snapshot as full AX tree | No description, range, posinset, aria-required/current/invalid | 78/395 P1 assertions need CDP (G2b) |
| "I could not look" as PASS | Truncated tab walk, shadow blindness, budget exhaustion | Must be INCONCLUSIVE |
| Substring announcement match | `"checked"` matches `"not checked"` | Whole comma-delimited segments |
| Empty / unrecognised expectation keys | Assert nothing → PASS | Reject / abstain in the gate |
| Modal focus cycle on whole-page `body` | Native `<dialog>` + body in focus cycle inverted trap logic | Scope the walk; re-run calibration after review |
| Cross-engine keyboard claims | Firefox traps Tab in iframes; WebKit often cannot Tab to buttons | G6 is Chromium-practical |

## Quick map: user examples → bot answer

| User example | Bot answer in one line |
|---|---|
| Image has **no** alt | Detectable as name absence; **fix is HUMAN** (do not invent alt or mark decorative). |
| Image has **wrong** alt | **HUMAN** judgment (`qt1vmo`); bot does not rewrite meaning. |
| Icon button has no name | **AUTO-FIX** path via button/link naming keys when a deterministic label signal exists. |
| Zoom 400% / layout breaks | **NO KEY** / page-scoped (SC 1.4.10). May still fix blocked zoom (`meta-viewport`). |
| Focus trap (bad) | **DETECT** with G6; FAIL only on a proven cycle. |
| Dialog should trap focus | Opposite assertion via dialog pattern; do not use `80af7b` alone. |
| Focus invisible | **AUTO-FIX** / G6 pixel check + restore indicator (carefully). |
| Sticky header covers focus | SC 2.4.11, **NO KEY**. |

## When the bot should abstain on purpose

Prefer `abstain:no-key`, `abstain:too-vague`, or `abstain:ambiguous` over a confident wrong key.
A wrong key produces a confident fix to the wrong problem, which is worse than an escalation.

Near-miss labels the classifier can name positively (then still abstain) live in
`NO_KEY_DEFECTS` inside `packages/inference/src/catalogue.ts`.

## Stack Overflow scrape (2026-08-13)

Pulled via the public [Stack Exchange API](https://api.stackexchange.com/docs)
(`site=stackoverflow`, sorted by votes). Queries covered tags `wcag` and `accessibility`,
plus targeted searches: `modal focus`, `keyboard trap`, `aria-hidden`, `focus outline`,
`alt text` / decorative images, `reflow`, `zoom`, `skip link`, `placeholder`, `contrast`.

Rough yield after de-duplication: ~150 unique questions across those buckets. Tables below
keep the highest-signal threads (score shown as `[votes]`), mapped to this bot's disposition.
Tooling / ADA-policy / "why does WCAG exist" threads were dropped.

### Images and alt text

| SO thread | Pattern | Bot |
|---|---|---|
| [HTML img: title vs alt](https://stackoverflow.com/questions/872389) `[134]` | Authors confuse `title` (tooltip) with `alt` (accessible name) | **HUMAN** for content; presence of *some* name is `act:23a2a8` detect-only |
| [How to write good alt text](https://stackoverflow.com/questions/1741700) `[9]` | Quality / descriptiveness of alt | **HUMAN** (`qt1vmo`); never auto-rewrite meaning |
| [Alt character limit in WCAG?](https://stackoverflow.com/questions/1750711) `[13]` | Myth that WCAG hard-caps alt length | Policy trivia; bot does not enforce a char limit |
| [Tracking pixels need alt?](https://stackoverflow.com/questions/40409841) `[13]` | 1×1 trackers fail scanners without `alt=""` | Decorative judgment is **HUMAN**; blank alt is a human call, not a codemod default |
| [aria-hidden=true on all images to skip alt?](https://stackoverflow.com/questions/42292514) `[14]` | "Hide every image and skip alt" shortcut | Refuse. Wrong decorative / hidden call is worse than a flag |
| [Decorative / repetitive images](https://stackoverflow.com/questions/44677529) `[11]` | When is `alt=""` correct? | **HUMAN** / `sc-1.1.1-decorative-judgment` |
| [Image inside a link: aria-label vs alt](https://stackoverflow.com/questions/35202809) `[12]` | Logo / linked image naming | Route to link/button name keys (`act:c487ae` / `97a4e1`), not image alt alone |
| [Functional image link alt](https://stackoverflow.com/questions/41729033) `[10]` | Alt should describe action/destination | Same: control naming, not picture description |
| [Product listing image alt](https://stackoverflow.com/questions/71270354) `[6]` | E-commerce: product name vs "image of…" | **HUMAN** content choice |
| [Background images / role=img](https://stackoverflow.com/questions/55953310) `[0]` | CSS backgrounds have no `alt` | Often **NO KEY** / escalate; decorative vs content is human |
| [Null alt when `alt=""` impossible](https://stackoverflow.com/questions/62335884) `[0]` | Framework forbids empty string | Escalate; do not invent prose |
| [Font Awesome / `<i>` icons](https://stackoverflow.com/questions/23015537) `[12]` | Icon fonts fail validators; need names or hide | Icon-in-control → naming keys; pure decoration → human |

### Focus traps and modals

| SO thread | Pattern | Bot |
|---|---|---|
| [Keep focus within modal dialog](https://stackoverflow.com/questions/44452084) `[34]` | WCAG modal must cycle Tab inside while open | **DETECT** via `pattern:dialog-focus-management` (required trap). Do **not** use `act:80af7b` alone (that asserts escape) |
| [Vanilla JS trap focus in modal](https://stackoverflow.com/questions/32996817) `[6]` | Hand-rolled trap bugs | G6 verifies behaviour; additive second `keydown` refused if one already binds |
| [React trap focus / slideout](https://stackoverflow.com/questions/57963038) `[2]` | Tab reaches content behind overlay | Same dialog / region patterns; Escape-close may need `escape-closes` |
| [Trap focus in popup](https://stackoverflow.com/questions/75410940) `[1]` | Tab selects controls behind popup | **DETECT**; fail only on proven cycle when trap is *unwanted* |
| [aria-hidden + focusable in open modal](https://stackoverflow.com/questions/62677291) `[15]` | aXe: hidden ancestor still contains focusables | **AUTO-FIX** path `act:6cfa84` / `hide-focusable-from-aria-hidden` |
| [Accordion aria-hidden focusable descendants](https://stackoverflow.com/questions/66947723) `[11]` | Collapsed panel still tabbable | Same `6cfa84` |
| [Blocked aria-hidden… descendant retained focus](https://stackoverflow.com/questions/79159883) `[48]` | Browser warns: focus left inside `aria-hidden` | Detected class of `aria-hidden` + focus bugs; return focus / remove hidden |
| [Escape: where does focus go?](https://stackoverflow.com/questions/46119864) `[4]` | Focus restore after dismiss | G6 can test it; catalogue key missing (`focus-returns-to-invoker` → `abstain:no-key`) |
| [Radio button keyboard trap](https://stackoverflow.com/questions/10739863) `[1]` | Arrow/Tab interaction wrong in group | Composite / form behaviour; may need pattern or escalate |
| [VoiceOver still reads behind modal](https://stackoverflow.com/questions/72122634) `[2]` | Keyboard trap ≠ AT browse mode | Outside this bot (no real AT in loop); escalate |

### Focus visible and focus obscured

| SO thread | Pattern | Bot |
|---|---|---|
| [Why outline:none is bad practice](https://stackoverflow.com/questions/19455499) `[8]` | Removing outline without replacement | **AUTO-FIX** / `act:oj04fd` + `restore-focus-indicator` (do not delete `:focus:not(:focus-visible)` idiom) |
| [Remove click outline, keep Tab outline](https://stackoverflow.com/questions/42624796) `[12]` | `:focus-visible` intent | Same; G6 decides by pixels |
| [focus-visible on mouse click](https://stackoverflow.com/questions/76123040) `[13]` | Browser quirks showing ring on click | Verification is behavioural/pixel; engine quirks → INCONCLUSIVE if undecidable |
| [Third-party `:focus { outline: 0 }`](https://stackoverflow.com/questions/49391036) `[5]` | Design system strips all rings | Codemod restores indicator in scope |
| [Focused link hidden behind fixed footer](https://stackoverflow.com/questions/54098635) `[6]` | Sticky chrome covers focused control | SC 2.4.11 **NO KEY** |
| [Default focus indicator missing after styles](https://stackoverflow.com/questions/51674380) `[14]` | Custom CSS kills UA focus ring | `oj04fd` |

### Zoom, viewport, reflow

| SO thread | Pattern | Bot |
|---|---|---|
| [Prevent pinch zoom (user-scalable=no)](https://stackoverflow.com/questions/49589861) `[30]` | Authors disable zoom for gesture UX | **AUTO-FIX** strip hostile viewport (`act:b4f0c3`); disabling zoom fails 1.4.4 |
| [iOS still zooms with user-scalable=no](https://stackoverflow.com/questions/4788269) `[15]` | Accessibility Zoom overrides meta | Confirms zoom-block "fixes" are fragile and wrong for WCAG |
| [Browser zoom range for AA?](https://stackoverflow.com/questions/58202627) `[2]` | Confusion between 1.4.4 (200% text) and 1.4.10 (320px / 400%) | 1.4.10 is **NO KEY** / PAGE; 1.4.4 viewport meta is page AUTO-FIX |
| [Pinch zoom should reflow layout](https://stackoverflow.com/questions/79828727) `[2]` | Mobile pinch ≠ CSS zoom / media queries | Exactly why reflow stays out of the component loop |
| [em vs px for accessibility](https://stackoverflow.com/questions/5517893) `[7]` | Relative units vs page zoom | Layout advice; not a Gate 0 key |

### Names, labels, placeholders

| SO thread | Pattern | Bot |
|---|---|---|
| [What is aria-label?](https://stackoverflow.com/questions/22039910) `[555]` | aria-label vs title misuse | Naming keys when ticket is "unnamed control" |
| [aria-labelledby on already labeled input](https://stackoverflow.com/questions/11152323) `[91]` | Redundant labelling | Codemod strip-generic / wire-existing-label territory |
| [Placeholder vs label](https://stackoverflow.com/questions/9157867) `[16]` | Placeholder used as only label | Presence of accessible name may pass while UX fails; usefulness is **NO KEY** (SC 2.4.6 / 3.3.2 class) |
| [Placeholder as label: WCAG compliant?](https://stackoverflow.com/questions/64433235) `[7]` | Legalistic reading of placeholder-only | Escalate / human; bot will not invent a visible label from placeholder alone without a key |
| [Empty link / no link content](https://stackoverflow.com/questions/16791791) `[7]` | `<a href>` with no text | **AUTO-FIX** / DETECT via `act:c487ae` |
| [Cart badge / pill ARIA role](https://stackoverflow.com/questions/68170589) `[17]` | Status count bubble | Often live-region / status (**NO KEY** `sc-4.1.3`) |
| [Current page in nav ARIA](https://stackoverflow.com/questions/19604677) `[10]` | `aria-current` vs `aria-selected` on links | State correctness; may need AX assertion or escalate |

### Contrast and colour

| SO thread | Pattern | Bot |
|---|---|---|
| [Grayed-out links fail Lighthouse contrast](https://stackoverflow.com/questions/63176785) `[5]` | Placeholder / disabled-looking text | G7 text contrast (`act:afw4f7`); abstains on unmodelable paint |
| [Unselected checkbox contrast 4.5 vs 3:1](https://stackoverflow.com/questions/49396998) `[4]` | Confusion 1.4.3 vs 1.4.11 | UI component contrast is **NO KEY** (non-text) |
| [Link vs surrounding text 3:1](https://stackoverflow.com/questions/64141956) `[2]` | Link colour differentiation | Related to 1.4.1 / non-text; not a current key |
| [High-contrast toggle required for AA?](https://stackoverflow.com/questions/57031140) `[2]` | Site fails AA until user toggles | Contrast must hold in default theme; G7 on target text |

### Skip links, headings, misc SO edge cases

| SO thread | Pattern | Bot |
|---|---|---|
| [Auto-focus main instead of skip link](https://stackoverflow.com/questions/75208219) `[0]` | Is focusing `<main>` enough for 2.4.1? | Prefer `pattern:bypass-block-skip-link` + `mustExist`; do not invent page policy |
| [List heading / caption for ul](https://stackoverflow.com/questions/2227437) `[72]` | How to title a list accessibly | Structure / heading judgment; often escalate |
| [Visually hide h1 for SEO+SR](https://stackoverflow.com/questions/32265420) `[16]` | Off-screen / sr-only heading games | Risky; not an auto-fix |
| [Telephone numbers and screen readers](https://stackoverflow.com/questions/21832888) `[9]` | Digits read as large numbers | Announcement / content formatting; **NO KEY** (AT-specific) |
| [SVG a11y causing duplicate IDs](https://stackoverflow.com/questions/44765241) `[5]` | Reused SVG `id`s break refs | Duplicate-id is **ENGINE GAP** (axe rule disabled); escalate |
| [Live region only announces first update in WC](https://stackoverflow.com/questions/79503266) `[1]` | Live region timing in Shadow DOM | SC 4.1.3 **NO KEY** |
| [Nested button inside button (Zoom-style)](https://stackoverflow.com/questions/64522551) `[8]` | Invalid nesting / focus targets | Role / structure; escalate or ARIA-validity keys if mechanical |

### Patterns that show up repeatedly on SO (summary)

1. **Modal authors ask how to trap focus** while WCAG 2.1.2 tickets ask how to *escape* traps. Same observation, opposite keys. Classifier must discriminate dialog pattern vs `80af7b`.
2. **`aria-hidden` + still-focusable** (accordion, modal backdrop, Angular warning) is one of the most repeated scanner findings and one of the safest AUTO-FIX classes here.
3. **Alt text threads split** into (a) missing attribute, (b) decorative judgment, (c) quality of wording. Only (a) is mechanically detectable; (b)/(c) stay HUMAN. SO also shows the anti-pattern "hide all images with aria-hidden".
4. **Zoom/reflow threads** are mostly "how do I disable zoom" (wrong for WCAG) or "pinch does not reflow" (platform). Confirms SC 1.4.10 stays PAGE / NO KEY; only viewport meta is in-loop.
5. **Placeholder-as-label** and **outline:none** are perennial. Name *presence* can still pass while the ticket is really about usefulness or visible focus.
6. **AT-only issues** (VoiceOver browse mode behind modal, phone number pronunciation, NVDA reading whole dialog) are outside the no-real-AT loop; escalate rather than simulate.

### How to refresh this scrape

```bash
# Example: top voted wcag questions
curl -sSG --compressed "https://api.stackexchange.com/2.3/questions" \
  --data-urlencode "order=desc" --data-urlencode "sort=votes" \
  --data-urlencode "tagged=wcag" --data-urlencode "site=stackoverflow" \
  --data-urlencode "pagesize=40" --data-urlencode "filter=withbody"
```

Re-run targeted `search/advanced` queries (`q=keyboard trap`, `aria-hidden`, `alt text`, …) with
`tagged=accessibility`, merge by `question_id`, and add new rows under the matching table.
Drop pure tooling / policy questions.

## Maintenance

When a new edge case is found in the wild, on Stack Overflow, or in an adversarial review round:

1. Add a row under the right heading with disposition and the catalogue key / gate / transform if any.
2. If the gate exists but the key does not, add it to `NO_KEY_DEFECTS` first (cheaper than rediscovering).
3. If the fix needs pixels or prose authorship, put it on the HUMAN list; do not paper over with `alt=""`.
4. Prefer linking the SO thread that proves the pattern is common in the wild.
