\
# -*- coding: utf-8 -*-
# Final classification of all 91 ACT rules.
# fields: scope [COMPONENT|PAGE], fix [CODEMOD|LLM|HUMAN|DETECT_ONLY],
#         detail (transform for CODEMOD / judgment for LLM / justification for HUMAN / why for DETECT_ONLY),
#         verifier (only meaningful for LLM),
#         webaim (bool), deprecated(bool), composite(bool), notes(optional close-call flag)

R = {}

def add(rid, scope, fix, detail, verifier=None, webaim=False, deprecated=False, composite=False, notes=None):
    R[rid] = dict(scope=scope, fix=fix, detail=detail, verifier=verifier,
                  webaim=webaim, deprecated=deprecated, composite=composite, notes=notes)

# ---------------- CODEMOD ----------------
add('5f99a7', 'COMPONENT', 'CODEMOD',
    'IF attribute name matches /^aria-/ AND is not a defined WAI-ARIA 1.1/1.2 attribute THEN remove the attribute.')
add('5c01ea', 'COMPONENT', 'CODEMOD',
    'IF an aria-* state/property is specified on an element but is not global, not supported/inherited/required by the element\'s semantic role, and not an allowed HTML-mapped feature THEN remove that attribute.')
add('674b10', 'COMPONENT', 'CODEMOD',
    'IF role="..." contains no token that is a valid non-abstract WAI-ARIA role THEN remove the role attribute (element falls back to native/implicit semantics).')
add('6a7281', 'COMPONENT', 'CODEMOD',
    'IF an aria-* value fails its ARIA value-type check THEN (a) for boolean-ish types, normalize known synonyms (yes/1/y -> true, no/0/n -> false); ELSE (b) remove the attribute (never invent a value; dangling ID-reference/URI values are deleted, not guessed).')
add('e6952f', 'COMPONENT', 'CODEMOD',
    'IN the raw HTML/JSX source, IF a start tag repeats the same attribute name THEN delete all but the first occurrence (matches how a browser parser already resolves duplicates).')
add('3ea0c8', 'PAGE', 'CODEMOD',
    'IF two or more elements in the same document/shadow tree share an id THEN rename all but one occurrence to a unique value (e.g. append -2, -3), and rewrite every same-document reference to the old id (aria-labelledby/describedby/controls/owns, label[for], headers, href="#id") to match. Whole-document scan required, so this cannot run as a pure per-component fix.')
add('24afc2', 'COMPONENT', 'CODEMOD',
    'IF an inline style attribute sets letter-spacing with !important THEN strip !important from that declaration (keep the value).')
add('78fd32', 'COMPONENT', 'CODEMOD',
    'IF an inline style attribute sets line-height with !important THEN strip !important from that declaration.')
add('9e45ec', 'COMPONENT', 'CODEMOD',
    'IF an inline style attribute sets word-spacing with !important THEN strip !important from that declaration.')
add('59br37', 'COMPONENT', 'CODEMOD',
    'IF an ancestor clips a visible text node via computed overflow-x/y: hidden|clip at 640x512 viewport (200% zoom) AND the ancestor has a fixed height/max-height THEN change overflow to auto (or remove the height cap) so content scrolls instead of being clipped.',
    notes='Guarantees conformance but is a visible layout change (adds a scrollbar) rather than a pixel-perfect redesign — same trade-off as the spacing !important fixes above.')
add('b4f0c3', 'PAGE', 'CODEMOD',
    'IN <meta name="viewport" content="...">, remove the user-scalable=no token if present, and if maximum-scale is set to a value < 2, remove that token (or raise it to >= 2).', webaim=False)
add('bc659a', 'PAGE', 'CODEMOD',
    'IF <meta http-equiv="refresh" content="N;..."> has N < 72000 (20h) THEN delete the meta tag (or rewrite content to a >=72000s delay). Legacy timed-redirect pattern; accessible alternatives (explicit link/button) replace it.')
add('bisz58', 'PAGE', 'CODEMOD',
    'Same transform as bc659a (delete/extend <meta http-equiv="refresh">); this rule is the stricter variant with no SC 2.2.1 exception carve-out.')
add('0ssw9k', 'COMPONENT', 'CODEMOD',
    'IF an element is scrollable (scrollWidth>clientWidth or scrollHeight>clientHeight beyond padding) AND neither it nor any descendant is part of sequential focus navigation THEN add tabindex="0" to the scrollable element.')
add('4c31df', 'COMPONENT', 'CODEMOD',
    'IF a <video>/<audio> has autoplay && !muted && duration>3s AND no in-page control can pause/mute it THEN inject a visible, focusable button (e.g. aria-label="Pause background audio") wired to call .pause() / set .muted=true on that specific media element.',
    notes='Boilerplate control-chrome text ("Pause audio"), not page content, so it stays inside the no-invented-content bar.')
add('aaa1bf', 'COMPONENT', 'CODEMOD',
    'Alternative to 4c31df within the same composite (80f0bf): IF a <video>/<audio> autoplays unmuted audio for >3s and is not otherwise fixed THEN auto-stop via a scheduled mediaEl.pause() (or mute) at the 3s mark.')
add('80f0bf', 'COMPONENT', 'CODEMOD',
    'Composite: passes once either sub-rule (4c31df control-mechanism, or aaa1bf auto-stop-at-3s) is fixed; apply the 4c31df injected-control codemod as the default path.', composite=True)
add('ye5d6e', 'PAGE', 'CODEMOD',
    'IF no page-wide skip mechanism exists THEN insert `<a href="#main-content" class="skip-link">Skip to main content</a>` as the first focusable element in <body>, and ensure the main-content container has id="main-content" (add if missing).',
    notes='"Skip to main content" is treated as boilerplate UI chrome (like a Submit button default), not authored page content.')
add('cf77f2', 'PAGE', 'CODEMOD',
    'Composite ("Bypass Blocks"): passes once any of its 4 sub-rules passes. Apply the ye5d6e skip-link codemod as the reliable default fix path; the other paths (landmark/heading/collapsible) need judgment — see LLM table.', composite=True)
add('afw4f7', 'COMPONENT', 'CODEMOD',
    'Compute effective foreground/background colors. IF contrast ratio < 4.5:1 (or < 3:1 for text >=18.66px-bold / >=24px) THEN step the TEXT color\'s HSL lightness away from the background (darker on light bg, lighter on dark bg) in fixed increments, preserving hue+saturation, until the ratio target is met (+small margin); emit as a CSS custom-property override, not a scattered inline style.',
    webaim=True,
    notes='Mechanically deterministic (pure math on existing color values, nothing invented) and the single highest-frequency real-world WCAG failure per WebAIM — but unlike the other rows here it always produces a visible brand-color change, so recommend routing the auto-generated diff through a quick design sign-off before merge, even though the fix itself needs no judgment.')
add('09o5cg', 'COMPONENT', 'CODEMOD',
    'Same transform as afw4f7, targeting the AAA thresholds (7:1 normal / 4.5:1 large text).')
add('e086e5', 'COMPONENT', 'CODEMOD',
    'IF an unambiguous label-like text node already exists in the DOM for the field (a <label> element, whether or not correctly wired, or a single unique adjacent text node in a recognized label position) THEN reuse that EXISTING text: give it/the field a stable id and wire label[for]/id, or aria-labelledby, or (only when the label wraps a non-labelable custom-role widget) copy its text into aria-label. Do NOT invent label text — IF no such candidate exists in the DOM (icon-only field, truly empty), do not attempt a codemod; escalate to LLM/HUMAN.',
    webaim=True,
    notes='WebAIM\'s #1 real-world failure. Split rule: verified on live ACT examples that roughly half of failures are this recoverable "orphaned/mis-wired label" pattern (fixable with zero invented content) and half are "no label text exists anywhere" (needs authored content, out of codemod scope). The routing test is purely structural (does a candidate DOM node exist?), not qualitative, which is what keeps it a true codemod rather than an LLM task.')
add('2ee8b8', 'COMPONENT', 'CODEMOD',
    'IF an element\'s visible text content is not contained in its accessible name (aria-label/aria-labelledby overrides/conflicts with the visible label) THEN remove the aria-label/aria-labelledby attribute so the accessible name reverts to the visible text.',
    notes='Fixes a real voice-control-accessibility bug (SC 2.5.3). Safe because deleting the override can only make the spoken name match what a sighted/voice user sees.')
add('307n5z', 'COMPONENT', 'CODEMOD',
    'IF an element has a semantic role whose children must be presentational (e.g. button, checkbox, switch, option) AND a descendant is part of sequential focus navigation THEN add tabindex="-1" to that descendant (removes it from tab order without altering DOM/visual structure).')
add('46ca7f', 'COMPONENT', 'CODEMOD',
    'IF an element is marked decorative (alt="", aria-hidden="true", or role="presentation"/"none") BUT is still exposed in the accessibility tree (e.g. an explicit exposing role, a global ARIA attribute, or tabindex forcing focusability overrides the decorative marking) THEN remove the conflicting override so the decorative intent takes effect.')
add('6cfa84', 'COMPONENT', 'CODEMOD',
    'IF an element has aria-hidden="true" AND has a descendant that is part of sequential focus navigation THEN add tabindex="-1" to each such focusable descendant (leaves the container hidden, which is always technically valid, instead of guessing that it should be revealed).')
add('5b7ae0', 'PAGE', 'CODEMOD',
    'IF the root <html> has both lang and xml:lang with different primary subtags THEN set xml:lang to match lang (lang is authoritative in HTML5).')
add('a25f45', 'COMPONENT', 'CODEMOD',
    'IF a td/th\'s headers="..." attribute contains a token that is not the id of a cell (td/th) within the same table THEN remove that token (dangling/typo\'d/cross-table/self reference); if this empties the attribute, remove it entirely so the browser/AT falls back to default row/column header association.')
add('d0f69e', 'COMPONENT', 'CODEMOD',
    'IF a th/[role=columnheader|rowheader] in a simple (non-spanning, single-level) table or ARIA grid has no cell assigned to it under the default association algorithm THEN add scope="col" (header row position) or scope="row" (first cell of a data row) based on its position, which is enough to make the standard algorithm assign it correctly.',
    notes='Only fixes the "missing scope hint" failure mode. When the table genuinely lacks a data cell for that header (a missing column of real data, confirmed on a live ACT example), that is a content/data gap, not a markup bug — flag those for HUMAN review instead of silently mis-fixing.')
add('de46e4', 'COMPONENT', 'CODEMOD',
    'IF an element\'s lang="..." value is not a recognized BCP47 primary-language subtag THEN (a) correct it via a small alias/typo lookup table (e.g. "english"->"en"); ELSE (b) remove the attribute so the element inherits the (already-correct) ancestor language rather than keep an invalid override.')
add('bf051a', 'PAGE', 'CODEMOD',
    'Root-element version of de46e4: IF <html lang="..."> is not a recognized BCP47 primary subtag THEN correct via alias table, else run the statistical language-detector (see b5c3f8) over the page text and set lang to the detected code.')
add('b5c3f8', 'PAGE', 'CODEMOD',
    'IF <html> has no lang attribute (or it is empty/whitespace) THEN set it from the clearest available signal, in order: the project\'s existing i18n/locale config, the lang already used on the site\'s other pages, or — failing those — statistical language detection over the page\'s own visible text (ACT\'s own rules assume this is algorithmically determinable by word-frequency).',
    webaim=True,
    notes='User\'s own prompt names "add lang" as a canonical codemod example. In a real product codebase the language is normally a known, already-configured value, not invented from nothing.')
add('ucwvc8', 'PAGE', 'CODEMOD',
    'IF <html lang> does not match the page\'s statistically-detected default language THEN update lang to the detected code (same detection approach as b5c3f8).')
add('off6ek', 'COMPONENT', 'CODEMOD',
    'IF an element\'s declared lang differs from the statistically-detected language of its own text content THEN update lang to the detected code; skip (flag instead of auto-fix) text nodes below a length/confidence threshold (~20 words) where detection is unreliable.')
add('oj04fd', 'COMPONENT', 'CODEMOD',
    'IF a focusable element\'s CSS suppresses the focus indicator (outline:none / outline:0 / outline-style:none) with no alternative :focus/:focus-visible style that changes any pixel THEN remove the suppressing declaration, restoring the browser\'s native focus ring (or scope the suppression to :focus-visible-supported browsers only).')

# ---------------- LLM ----------------
add('ff89c9', 'COMPONENT', 'LLM',
    'Element\'s explicit ARIA role requires a specific parent/ancestor role (e.g. listitem needs list) that is missing or blocked by an intervening role. Must decide whether the wrapping element\'s role is a mistake to remove, whether to add role="list" etc. to an ancestor, or whether the whole widget needs restructuring to a known ARIA pattern — verified live examples show real cases where the "obvious" fix (strip the intervening role) would break a legitimately-different widget.',
    verifier='Recompute the accessibility-tree parent chain and confirm the required-context-role constraint is satisfied (this is literally re-running the ACT rule).')
add('bc4a75', 'COMPONENT', 'LLM',
    'Role requires specific owned-element roles (e.g. list must own listitem) that are missing/wrong. Deciding which child role to assign (listitem vs gridcell vs columnheader by position, or that the structure is simply the wrong widget entirely) needs understanding of the intended widget.',
    verifier='Re-run the ACT required-owned-elements check on the resulting tree.')
add('4e8ab6', 'COMPONENT', 'LLM',
    'Element with an explicit role is missing a WAI-ARIA-required state/property that has no default (e.g. aria-checked on role=checkbox). The correct value reflects live component state, so it must be wired to the component\'s actual logic, not a static markup guess.',
    verifier='Static: attribute present and non-empty. Cannot fully verify correctness without runtime testing against real state changes.')
add('73f2c2', 'COMPONENT', 'LLM',
    'autocomplete="..." token is invalid/unrecognized. Correcting it requires inferring the field\'s real purpose (name/id/label/type) to pick the right WHATWG Autofill field token.',
    verifier='Re-run the token-grammar/order check from the rule (deterministic parser); flag if no valid token can be inferred.',
    notes='A pure reordering codemod exists as a cheap pre-pass when every token is already individually valid but out of sequence — worth trying before invoking the LLM.')
add('9bd38c', 'PAGE', 'LLM',
    'Text identifies other content only by visual position/appearance ("the menu on the right") with no non-visual identifier anywhere on the page. Needs the wording rewritten and/or a text/heading anchor added on the referenced content — requires page-wide context to know if an alternative already exists elsewhere.',
    verifier='Re-run the visual-reference-word scan: no remaining visual-reference term lacks a co-located non-visual identifier.')
add('047fe0', 'PAGE', 'LLM',
    'Needs a heading inserted before the page\'s non-repeated content, and its text should reasonably represent that content — simply inserting boilerplate ("Main Content") is a lower-value fix than a real page-specific heading, and picking the insertion point requires identifying which subtree is chrome vs. unique content.',
    verifier='Re-run the ACT bypass-blocks heading check (heading is visible + in AT tree + precedes the first non-repeated node).',
    notes='In most real apps, the cheaper ye5d6e (skip-link) codemod alone already satisfies the parent bypass-blocks requirement, so this path rarely needs to be built first.')
add('b40fd1', 'PAGE', 'LLM',
    'Needs a landmark (<main>/role=main) wrapping the page\'s non-repeated content. The mechanical part (add the role) is trivial; the judgment is identifying which DOM subtree is "the unique content" vs. repeated header/nav/footer chrome on an arbitrary real-world template.',
    verifier='Re-run the ACT landmark check (landmark\'s first perceivable descendant is the non-repeated-content node).')
add('3e12e1', 'PAGE', 'LLM',
    'One of the 4 bypass-blocks paths: make a repeated content block (e.g. nav) collapsible. Requires adding new interactive disclosure behavior (JS state + trigger control), a widget-pattern choice, not a markup transform.',
    verifier='Re-run the ACT check: an instrument exists to hide the block from both the viewport and the accessibility tree.')
add('4b1c6c', 'PAGE', 'LLM',
    'Two or more iframes share an accessible name but embed different resources. Either the names need to be differentiated or the frames should point at equivalent resources — a content/IA decision, but the destination resource (URL) is already available for the model to read.',
    verifier='Re-run the ACT check (names now differ, or resources are confirmed equivalent by fetching both).')
add('akn7bn', 'COMPONENT', 'LLM',
    'A non-focusable (tabindex=-1) iframe still has focusable content reachable by Tab. Fix depends on author intent: either the iframe should be reachable (remove the -1) or its interior content should also be excluded — same-origin only, and requires knowing whether the iframe content provides real functionality.',
    verifier='Re-run the ACT check: no visible focusable elements remain inside the nested browsing context, or the outer iframe is now reachable consistently.')
add('b20e66', 'PAGE', 'LLM',
    'Two+ links share an accessible name but resolve to different resources. Needs either distinct, destination-grounded link text or confirmation the resources are equivalent — the destination pages are fetchable existing content, not fabricated.',
    verifier='Re-run the ACT check after the change (names differ, or destinations resolve to the same/equivalent resource); flag generic phrases ("click here") if produced.',
    webaim=False)
add('fd3a94', 'PAGE', 'LLM',
    'Same judgment as b20e66, scoped to links that additionally share the same surrounding context.',
    verifier='Same as b20e66.')
add('b33eff', 'COMPONENT', 'LLM',
    'A CSS transform:rotate(...) inside an orientation media query counter-rotates content — usually an anti-pattern simulating an orientation lock, but occasionally legitimate (e.g. a game element where a fixed orientation is essential). Removing it blindly risks breaking a deliberate design.',
    verifier='Re-run the ACT check: no matching rotate transform remains conditioned on the orientation feature (or an essentiality exception is documented).')
add('b49b2e', 'COMPONENT', 'LLM',
    'Heading text must describe the content that immediately follows it. The source material (the following section\'s own text) already exists on the page, so a draft can be grounded in it rather than invented from nothing.',
    verifier='Non-empty, and shares salient keywords with the following section\'s text/headings; flag low-overlap drafts for human spot-check.')
add('cc0f0a', 'COMPONENT', 'LLM',
    'Programmatic label text (together with visual context, e.g. an enclosing fieldset/legend) must describe the field\'s purpose. Verified live examples show the common failure is duplicate labels ("Name:") disambiguated only by a visually-hidden heading — the disambiguating text already exists in the DOM and can be folded in.',
    verifier='Label text is unique among sibling fields sharing the same base label, and traceable to text already present in the DOM (legend/heading/field name) rather than fabricated; flag otherwise.')
add('5effbb', 'COMPONENT', 'LLM',
    'Link text plus its programmatic context must describe the link\'s purpose/destination. The destination page is fetchable existing content the model can ground a rewrite in.',
    verifier='New text is not on a generic-phrase blocklist ("click here", "read more", "here") and shares a keyword with the destination page\'s own title/heading.')
add('aizyf1', 'COMPONENT', 'LLM',
    'Same as 5effbb without the "in context" relaxation — link text alone (no surrounding context credit) must describe its purpose.',
    verifier='Same as 5effbb.')
add('2779a5', 'PAGE', 'LLM',
    'Page needs a non-empty <title>. Text should reflect actual page purpose, best grounded in the page\'s own <h1>/main heading rather than invented from nothing.',
    verifier='Non-empty, reasonable length, shares a keyword with the page\'s <h1>; flag if none found.')
add('c4a8a4', 'PAGE', 'LLM',
    'Existing <title> text must describe the page\'s overall content — same drafting task as 2779a5 but for revising an already-present but non-descriptive title.',
    verifier='Same as 2779a5.')
add('cae760', 'COMPONENT', 'LLM',
    'iframe needs a title="..." describing its purpose. The src URL is a strong, already-existing signal (embed platform oEmbed title, path slug, sibling page context) to ground the draft in.',
    verifier='Non-empty, not a generic placeholder ("iframe", "frame", "untitled").')
add('m6b1q3', 'COMPONENT', 'LLM',
    'menuitem needs a non-empty accessible name describing the action it performs — same function-naming task as button (97a4e1), typically inferable from icon class / handler name / sibling menu items.',
    verifier='Non-empty; matches a known action vocabulary or correlates with icon class/data-* hints; low-confidence cases flagged for review.')
add('ffbc54', 'COMPONENT', 'LLM',
    'A single-key (no-modifier) keyboard shortcut has no way to remap/disable/scope it to focus. Fix requires editing the actual keydown-handler code (guard by modifier or by focus), a behavior change, not a markup transform.',
    verifier='Simulate the key press unfocused/focused and confirm the shortcut no longer fires (or requires a modifier) outside its intended scope.')
add('efbfc7', 'COMPONENT', 'LLM',
    'Auto-updating text content needs a pause/stop/hide control wired to whatever mechanism drives the updates (setInterval, CSS animation, WebSocket, carousel library) — integration-specific code, not a generic markup transform.',
    verifier='Automated check: triggering the added control measurably stops/hides the content changes.')
add('a1b64e', 'COMPONENT', 'LLM',
    'Focus cannot cycle out of an element via standard navigation (a real keyboard trap). Fixing means finding and removing/correcting the JS that is swallowing Tab/Shift+Tab — the pattern is well known (remove an errant preventDefault or misconfigured focus-trap) but locating the offending handler needs investigation.',
    verifier='Automated keyboard-navigation simulation (e.g. Playwright): confirm Tab/Shift+Tab from the element eventually reaches the browser UI.',
    notes='If the trap lives in unmodifiable third-party/vendor code, this degrades to DETECT_ONLY in practice — flagged as a real possibility, not the common case.')
add('ebe86a', 'COMPONENT', 'LLM',
    'A non-standard-navigation trap has no visible escape instructions. Needs either a documented escape method or (better) a standard Escape-key handler added — an architecture choice.',
    verifier='Automated check: documented method (or Escape key) reliably returns focus to the browser UI.')
add('80af7b', 'COMPONENT', 'LLM',
    'Composite: passes once either a1b64e or ebe86a\'s fix lands. No independent fix target beyond its two sub-rules.', composite=True,
    verifier='Re-run the composite (either sub-rule passing is sufficient).')
add('7677a9', 'PAGE', 'LLM',
    'A device-motion/orientation event drives a content change with no equivalent UI control. Needs a button wired to call the same handler the motion event calls — a known pattern, but requires locating and reusing that handler.',
    verifier='Automated check: activating the added control produces the same content change as the motion event.')
add('c249d5', 'PAGE', 'LLM',
    'Same event-listener discovery as 7677a9, but the fix is a toggle to disable motion-triggered changes for >=1 minute rather than an equivalent trigger.',
    verifier='Automated check: toggling the control suppresses the motion-triggered change for the required window.')
add('c487ae', 'COMPONENT', 'LLM',
    'Link (often icon-only) has no accessible name. Strong existing signals to ground a name in: destination URL slug/title, surrounding icon class. Try mechanical URL-slug humanization first (kebab-case -> Title Case) before falling back to fetching the destination or reasoning over context.',
    verifier='Non-empty, not a generic-phrase blocklist entry, correlates with the destination URL or icon hint.',
    webaim=True)
add('97a4e1', 'COMPONENT', 'LLM',
    'Button (often icon-only) has no accessible name. Function, not appearance, needs naming — inferable from icon CSS class, onclick/handler name, or surrounding form/dialog context.',
    verifier='Non-empty; matches a known action vocabulary or correlates with icon class/handler name; low-confidence drafts flagged for human review.',
    webaim=True)
add('59796f', 'COMPONENT', 'LLM',
    '<input type="image"> submit button has no (or the browser-default) accessible name. Same function-naming task as 97a4e1 — the label should describe the submit action, inferable from the form\'s purpose/name attribute, not the picture\'s appearance.',
    verifier='Non-empty and not the literal default "Submit Query"; correlates with the form\'s purpose.')
add('ffd0e9', 'COMPONENT', 'LLM',
    'Heading element has no accessible name at all. Same grounding approach as b49b2e (draft from the section that follows), just starting from empty instead of non-descriptive.',
    verifier='Non-empty; shares keywords with the following section\'s content.')
add('36b590', 'COMPONENT', 'LLM',
    'A form field\'s error indicator must identify which value is invalid, well enough to act on. Verified live examples split roughly evenly between "message text is fine but not exposed" (a wiring bug) and "message text itself is generic" ("Please enter the correct text") — the routing decision between those two requires judging message QUALITY, not just DOM structure, which is why (unlike e086e5) this is not treated as a pure codemod.',
    verifier='aria-describedby target resolves to a non-empty, non-generic-phrase string that is actually exposed in the accessibility tree (not display:none/aria-hidden).',
    notes='Close call vs. HUMAN/CODEMOD — see notes in final write-up.')

# ---------------- HUMAN ----------------
add('qt1vmo', 'COMPONENT', 'HUMAN',
    'Whether existing alt/accessible-name text is an ACCURATE description of what the image actually shows — the canonical "is this alt text accurate" judgment call; ground truth lives in pixels, not in any text already in the codebase.')
add('23a2a8', 'COMPONENT', 'HUMAN',
    'img/canvas/svg-as-img has no accessible name at all. Fixing it means either authoring an accurate description of the image\'s content, or judging that it is purely decorative (alt="") — both require seeing and understanding the image, and a wrong decorative call silently hides real content from screen-reader users, which is worse than leaving it flagged.',
    webaim=True)
add('7d6734', 'COMPONENT', 'HUMAN',
    'SVG explicitly marked with an img-like role (img/graphics-document/graphics-symbol) has no accessible name — same visual-content-description problem as 23a2a8.')
add('8fc3b6', 'COMPONENT', 'HUMAN',
    '<object> embedding an image/audio/video resource has no accessible name — same visual/media-content-description problem as 23a2a8.')
add('e88epe', 'COMPONENT', 'HUMAN',
    'An image is excluded from the accessibility tree (marked decorative) but may actually be informative (e.g. a chart image hidden by role=presentation). Reversing this requires judging the image\'s real content and then authoring a real description — same ground-truth-in-pixels problem.')
add('9eb3f6', 'COMPONENT', 'HUMAN',
    'DEPRECATED rule: accessible name is literally the image\'s filename (e.g. alt="IMG_1234.jpg"), a classic bad-alt-text pattern. Detecting it is trivial; fixing it requires authoring a real, accurate description — the filename gives no usable signal.', deprecated=True)
add('1a02b0', 'COMPONENT', 'HUMAN',
    'A silent (audio+visual) video needs a full text transcript of everything shown and heard — genuine long-form content authoring (transcription), the user\'s own canonical "captions/transcripts must not be automated silently" case.')
add('2eb176', 'COMPONENT', 'HUMAN',
    'Playing/playable audio needs a full text transcript — same transcription-authoring problem as 1a02b0.')
add('afb423', 'COMPONENT', 'HUMAN',
    'Audio content must be fully reproduced as visible, accessible-tree text — equivalent to writing a complete, accurate transcript.')
add('4c31df_UNUSED', 'COMPONENT', 'HUMAN', 'placeholder-not-used')  # will be removed
add('ab4d13', 'COMPONENT', 'HUMAN',
    'Video content must be fully reproduced as visible text serving as a video alternative — full transcription/description authoring.')
add('ac7dc6', 'COMPONENT', 'HUMAN',
    'DEPRECATED rule: a silent video\'s visuals need a synchronized description track. Writing and timing a narration script is content authoring.', deprecated=True)
add('f196ce', 'COMPONENT', 'HUMAN',
    'DEPRECATED rule: a video\'s visual information not conveyed by its own audio needs a synchronized audio-description track — narration authoring.', deprecated=True)
add('1ea59c', 'COMPONENT', 'HUMAN',
    'A video\'s visual information must be conveyed via its existing audio or a new audio-description track — deciding "is the audio already sufficient" and/or writing+recording description narration is content judgment.')
add('d7ba54', 'COMPONENT', 'HUMAN',
    'A silent video\'s visual information must be made available through a new audio track — recording/authoring narrated audio.')
add('ee13b5', 'COMPONENT', 'HUMAN',
    'A silent video needs a full text transcript of its visual information — transcription authoring.')
add('fd26cf', 'COMPONENT', 'HUMAN',
    'A silent video\'s content must be fully reproduced as text serving as its alternative — full transcription authoring.')
add('f51b46', 'COMPONENT', 'HUMAN',
    'A video\'s audio information must be available as captions — writing and time-syncing captions is exactly the user\'s own "are these captions correct" example.')
add('e7aa44', 'COMPONENT', 'HUMAN',
    'Composite: passes only via 2eb176 (transcript) or afb423 (media-alternative) — both HUMAN content-authoring tasks, so the composite has no non-HUMAN path.', composite=True)
add('eac66b', 'COMPONENT', 'HUMAN',
    'Composite: passes only via ab4d13 (media-alternative) or f51b46 (captions) — both HUMAN.', composite=True)
add('c3232f', 'COMPONENT', 'HUMAN',
    'Composite: passes only via fd26cf (media-alternative), ee13b5 (transcript), or d7ba54 (audio-track) — all three are HUMAN content-authoring tasks.', composite=True)
add('c5a4ea', 'COMPONENT', 'HUMAN',
    'Composite: passes only via 1ea59c (audio description), f51b46-style transcript, or ab4d13 (media-alternative) — all HUMAN.', composite=True)
add('1ec09b', 'COMPONENT', 'HUMAN',
    'Composite: passes only via 1ea59c (audio description) or ab4d13 (media-alternative) — both HUMAN.', composite=True)
add('0va7u6', 'COMPONENT', 'DETECT_ONLY',
    'Text is baked into the pixels of a raster/vector image resource (e.g. a marketing banner with text drawn into the graphic). The only real fix is regenerating the image asset without embedded text (or re-authoring the surrounding page to carry the text as real HTML) — a graphic-design/asset task, not a code transform a codemod or coding-LLM can produce.')
add('9bd38c', 'PAGE', 'LLM', 'DUPLICATE_SKIP')  # guard, will assert later

del R['4c31df_UNUSED']
del R['9bd38c']  # remove the accidental duplicate add; the correct one was added above already
add('9bd38c', 'PAGE', 'LLM',
    'Text identifies other content only by visual position/appearance ("the menu on the right") with no non-visual identifier anywhere on the page. Needs the wording rewritten and/or a text/heading anchor added on the referenced content — requires page-wide context to know if an alternative already exists elsewhere.',
    verifier='Re-run the visual-reference-word scan: no remaining visual-reference term lacks a co-located non-visual identifier.')

# Paths used to be hard-coded into one now-dead session's scratchpad
# (/private/tmp/.../82710327.../scratchpad/wcag/...) — broken by default on
# any machine but the one that wrote it, exactly the "optional env var with a
# safe-looking default" shape this repo's own rule names as a defect smell,
# except here there was not even an env var: the path was unconditional.
# `BASE`-relative, matching the same pattern already used correctly by
# packages/aria-at-data/scripts/{classify,extract}.py. `ruleids.txt` never
# existed anywhere in this repo — the canonical 91 rule ids are just the keys
# of the real upstream data this package already ships, so read them from
# there instead of a second file that would have to be kept in sync by hand.
import json
import os

BASE = os.path.dirname(os.path.abspath(__file__))
DATA_RAW = os.path.join(BASE, '..', 'data', 'raw')
DATA_DERIVED = os.path.join(BASE, '..', 'data', 'derived')

print('total classified:', len(R))
rules_merged_path = os.path.join(DATA_RAW, 'rules-merged.json')
with open(rules_merged_path, encoding='utf-8') as f:
    canonical = {m['ruleId'] for m in json.load(f)}
missing = canonical - set(R.keys())
extra = set(R.keys()) - canonical
print('MISSING (in canonical 91, not classified):', sorted(missing))
print('EXTRA (classified but not in canonical 91):', sorted(extra))
os.makedirs(DATA_DERIVED, exist_ok=True)
out_path = os.path.join(DATA_DERIVED, 'rule-classification.json')
with open(out_path, 'w', encoding='utf-8') as f:
    json.dump(R, f, indent=2)
print('wrote', out_path)
