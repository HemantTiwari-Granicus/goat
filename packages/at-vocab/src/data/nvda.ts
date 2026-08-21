/**
 * NVDA vocabulary and filter rules.
 *
 * Every entry is [SRC], and as of 2026-08-20 every one of them has been
 * **re-read against NVDA's actual source** rather than against the research
 * document that first transcribed it. The re-read is mechanical and repeatable:
 * `scripts/extract-nvda-source.py` parses NVDA's own modules into
 * `nvda-source.snapshot.json`, and `test/nvda-source.test.ts` fails the build if
 * any table below drifts from it. See `RECHECK_NVDA_VERIFIED`.
 *
 * It found eight disagreements. Each is marked `// RECHECK 2026-08-20` at the
 * line it changed, because a corrected table with no scar tissue teaches the
 * next reader nothing.
 *
 * **Two provenance strengths live in this file, and the split is not cosmetic.**
 * NVDA's tables are keyed by its `Role`/`State` enums. A claim that reaches
 * those enums from an ARIA attribute token — landmarks, `aria-haspopup`, every
 * state word — is settled entirely inside NVDA's source and is `verified`. A
 * claim keyed by a *role token* has to cross Chromium's web-role → IA2-role
 * mapping first, which this pin does not cover, so it carries
 * `RECHECK_CHROMIUM_BRIDGE_PENDING` and cannot accuse. `NVDA_ROLE_TOKEN_TO_ENUM`
 * is that crossing, written down instead of assumed.
 */
import type { Conveyance, Provenance, StateFact } from '../types.js';
import {
  PIN_NVDA,
  RECHECK_CHROMIUM_BRIDGE_PENDING,
  RECHECK_NVDA_VERIFIED,
  SETTLED,
} from '../pins.js';

/** A claim settled inside NVDA's own source. Re-read 2026-08-20; may accuse. */
function src(source: string): Provenance {
  return { tag: 'SRC', source, pin: PIN_NVDA, recheck: RECHECK_NVDA_VERIFIED, confidence: SETTLED };
}

/**
 * A claim that is correct about NVDA but reaches NVDA through Chromium's role
 * mapping. Re-read on the NVDA side, still pending on the browser side.
 */
function srcViaBridge(source: string): Provenance {
  return {
    tag: 'SRC',
    source,
    pin: PIN_NVDA,
    recheck: RECHECK_CHROMIUM_BRIDGE_PENDING,
    confidence: SETTLED,
  };
}

const ROLE_SRC = srcViaBridge('controlTypes/role.py:208-536');

/**
 * Web role token → the NVDA `Role` enum member it arrives as, over
 * `chromium-ia2`.
 *
 * **This table is the reason the role words below can be checked at all.**
 * NVDA's `_roleLabels` is keyed by `Role.CHECKMENUITEM`, not by
 * `"menuitemcheckbox"`; without writing the crossing down, "NVDA says *check
 * menu item*" is unfalsifiable prose. With it, the test can assert
 * `NVDA_ROLE_WORDS.get(token) === roleLabels[NVDA_ROLE_TOKEN_TO_ENUM.get(token)]`
 * against NVDA's real source, and every word in this file becomes refutable.
 *
 * The crossing is two hops, and only the second is inside this pin:
 *
 * 1. Chromium maps the web role to an MSAA/IA2 role
 *    (`ui/accessibility/platform/ax_platform_node_win.cc`, `MSAARole()` and
 *    `ComputeIA2Role()`).
 * 2. NVDA maps that to a `Role` (`IAccessibleHandler/__init__.py:~140-190`),
 *    then applies a few `xml-roles` fix-ups
 *    (`virtualBuffers/gecko_ia2.py:182-201`) — notably `switch`, which arrives
 *    as `IA2_ROLE_TOGGLE_BUTTON` and is rewritten to `Role.SWITCH` with
 *    `CHECKED` becoming `ON`.
 *
 * Hop 1 is why this table's provenance is `srcViaBridge` and not `src`.
 *
 * **A caution the re-read earned.** `aria.py`'s `ariaRolesToNVDARoles` looks
 * like this table and is not: it is used only by the legacy MSHTML and UIA
 * paths, never by Chromium/Firefox over IA2. Reading it as the mapping produces
 * confidently wrong answers — it sends `menuitemcheckbox` to `Role.MENUITEM`
 * ("menu item") where the real path yields `Role.CHECKMENUITEM` ("check menu
 * item"). The snapshot carries that table too, purely so the next reader can
 * see the trap rather than fall into it.
 */
export const NVDA_ROLE_TOKEN_TO_ENUM: ReadonlyMap<string, string> = new Map([
  ['link', 'LINK'],
  ['button', 'BUTTON'],
  ['togglebutton', 'TOGGLEBUTTON'],
  ['menubutton', 'MENUBUTTON'],
  ['splitbutton', 'SPLITBUTTON'],
  ['heading', 'HEADING'],
  ['textbox', 'EDITABLETEXT'],
  ['searchbox', 'EDITABLETEXT'],
  // RECHECK 2026-08-20: was PASSWORDEDIT. `Role.PASSWORDEDIT` is assigned only
  // on the Java Access Bridge path (`NVDAObjects/JAB/__init__.py:57`) — nothing
  // in the IA2 path ever produces it. Chromium exposes `<input type=password>`
  // as `ROLE_SYSTEM_TEXT` with `STATE_SYSTEM_PROTECTED`, so NVDA sees an
  // ordinary edit that happens to be protected.
  ['password', 'EDITABLETEXT'],
  ['combobox', 'COMBOBOX'],
  ['checkbox', 'CHECKBOX'],
  ['radio', 'RADIOBUTTON'],
  ['switch', 'SWITCH'],
  ['slider', 'SLIDER'],
  ['spinbutton', 'SPINBUTTON'],
  ['progressbar', 'PROGRESSBAR'],
  ['status', 'STATUSBAR'],
  // RECHECK 2026-08-20: was mapped to the label "text", i.e. `Role.STATICTEXT`.
  // Chromium sends `kGenericContainer` to `IA2_ROLE_SECTION` and NVDA maps that
  // to `Role.SECTION`, whose label is "section". `statictext` below is the role
  // that really does say "text".
  ['generic', 'SECTION'],
  ['section', 'SECTION'],
  ['statictext', 'STATICTEXT'],
  ['paragraph', 'PARAGRAPH'],
  ['group', 'GROUPING'],
  ['caption', 'CAPTION'],
  ['menubar', 'MENUBAR'],
  ['menu', 'POPUPMENU'],
  ['menuitem', 'MENUITEM'],
  ['menuitemcheckbox', 'CHECKMENUITEM'],
  ['menuitemradio', 'RADIOMENUITEM'],
  ['tree', 'TREEVIEW'],
  ['treeitem', 'TREEVIEWITEM'],
  ['list', 'LIST'],
  ['listitem', 'LISTITEM'],
  ['listbox', 'LIST'],
  ['option', 'LISTITEM'],
  ['table', 'TABLE'],
  ['grid', 'TABLE'],
  ['cell', 'TABLECELL'],
  ['gridcell', 'TABLECELL'],
  ['row', 'TABLEROW'],
  ['rowheader', 'TABLEROWHEADER'],
  ['columnheader', 'TABLECOLUMNHEADER'],
  ['img', 'GRAPHIC'],
  ['graphic', 'GRAPHIC'],
  ['dialog', 'DIALOG'],
  ['alertdialog', 'DIALOG'],
  ['alert', 'ALERT'],
  ['application', 'APPLICATION'],
  ['document', 'DOCUMENT'],
  ['landmark', 'LANDMARK'],
  ['region', 'REGION'],
  ['article', 'ARTICLE'],
  ['figure', 'FIGURE'],
  ['mark', 'MARKED_CONTENT'],
  ['blockquote', 'BLOCKQUOTE'],
  ['separator', 'SEPARATOR'],
  ['form', 'FORM'],
  ['tab', 'TAB'],
  ['tablist', 'TABCONTROL'],
  ['toolbar', 'TOOLBAR'],
  ['math', 'MATH'],
  ['comment', 'COMMENT'],
  ['insertion', 'INSERTED_CONTENT'],
  ['deletion', 'DELETED_CONTENT'],
  ['note', 'NOTE'],
]);

export const NVDA_ROLE_TOKEN_TO_ENUM_PROVENANCE = srcViaBridge(
  'IAccessibleHandler/__init__.py:140-190 + virtualBuffers/gecko_ia2.py:182-201, ' +
    'crossed with Chromium ax_platform_node_win.cc MSAARole()/ComputeIA2Role()',
);

/**
 * Role → spoken word (reference §4.1).
 *
 * Keys are the ARIA/computed role tokens a browser accessibility tree emits, so
 * this table can be indexed straight from an AXNode without a second mapping
 * step. NVDA's own enum names are in the citation, not in the keys.
 */
export const NVDA_ROLE_WORDS: ReadonlyMap<string, string> = new Map([
  ['link', 'link'],
  ['button', 'button'],
  ['togglebutton', 'toggle button'],
  ['menubutton', 'menu button'],
  ['splitbutton', 'split button'],
  ['heading', 'heading'],
  ['textbox', 'edit'],
  ['searchbox', 'edit'],
  // RECHECK 2026-08-20: was `password edit`. That is `Role.PASSWORDEDIT`'s
  // label, and PASSWORDEDIT is reachable only over the Java Access Bridge. A
  // web password field is an `edit` that NVDA additionally treats as protected
  // (`NVDAObjects/__init__.py:1132`), so its *value* is obscured — the role
  // word is not the thing that changes.
  ['password', 'edit'],
  ['combobox', 'combo box'],
  ['checkbox', 'check box'],
  ['radio', 'radio button'],
  ['switch', 'switch'],
  ['slider', 'slider'],
  ['spinbutton', 'spin button'],
  ['progressbar', 'progress bar'],
  ['status', 'status bar'],
  // RECHECK 2026-08-20: `generic` was `text`. Chromium's `kGenericContainer`
  // becomes `IA2_ROLE_SECTION`, which NVDA calls `section`. `text` is
  // `Role.STATICTEXT`, now keyed separately below — the old entry answered the
  // wrong question with a plausible-sounding word.
  ['generic', 'section'],
  ['section', 'section'],
  ['statictext', 'text'],
  ['paragraph', 'paragraph'],
  ['group', 'grouping'],
  ['caption', 'caption'],
  ['menubar', 'menu bar'],
  ['menu', 'menu'],
  ['menuitem', 'menu item'],
  ['menuitemcheckbox', 'check menu item'],
  ['menuitemradio', 'radio menu item'],
  ['tree', 'tree view'],
  ['treeitem', 'tree view item'],
  ['list', 'list'],
  ['listitem', 'list item'],
  ['listbox', 'list'],
  ['option', 'list item'],
  ['table', 'table'],
  ['grid', 'table'],
  ['cell', 'cell'],
  ['gridcell', 'cell'],
  ['row', 'row'],
  ['rowheader', 'row header'],
  ['columnheader', 'column header'],
  ['img', 'graphic'],
  ['graphic', 'graphic'],
  ['dialog', 'dialog'],
  ['alertdialog', 'dialog'],
  ['alert', 'alert'],
  ['application', 'application'],
  ['document', 'document'],
  ['landmark', 'landmark'],
  ['region', 'region'],
  ['article', 'article'],
  ['figure', 'figure'],
  ['mark', 'highlighted'],
  ['blockquote', 'block quote'],
  ['separator', 'separator'],
  ['form', 'form'],
  ['tab', 'tab'],
  ['tablist', 'tab control'],
  ['toolbar', 'tool bar'],
  ['math', 'math'],
  ['comment', 'comment'],
  ['insertion', 'inserted'],
  ['deletion', 'deleted'],
  ['note', 'note'],
]);

export const NVDA_ROLE_PROVENANCE = ROLE_SRC;

/** Landmark roles → the word NVDA prefixes to `landmark` (reference §4.4, `aria.py:77-92`). */
export const NVDA_LANDMARK_WORDS: ReadonlyMap<string, string> = new Map([
  ['banner', 'banner'],
  ['complementary', 'complementary'],
  ['contentinfo', 'content info'],
  ['main', 'main'],
  ['navigation', 'navigation'],
  ['search', 'search'],
  ['form', 'form'],
]);

export const NVDA_LANDMARK_PROVENANCE = src('aria.py:77-92');

/**
 * Heading levels fold into the role word (`heading 2`), rather than producing a
 * separate `level 2` item — the divergence from JAWS's single `heading level 2`
 * phrase is in the *word*, not the structure (reference §8).
 */
export function nvdaHeadingWord(level: number | null): string {
  return level === null ? 'heading' : `heading ${level}`;
}

// Two spans, not one. The reference cited `114-232`, which is the union of the
// positive and negative label dicts with the gap between them papered over;
// `_stateLabels` ends at 217 and `_negativeStateLabels` starts at 220. Both are
// load-bearing here, so both are named.
const STATE_SRC = src('controlTypes/state.py:114-217,220-232');

/**
 * Positive and negative spoken forms per state (reference §4.2).
 *
 * `negative: null` means the state has no negative form NVDA ever speaks — not
 * that one was forgotten. The distinction matters: a ticket saying "NVDA never
 * says not expanded" is describing `collapsed`, not a missing announcement.
 */
export interface StateWords {
  /**
   * The word for the true side — or `null` where the reader models the state
   * and ships no word for it.
   *
   * Nullable since 2026-08-20, when re-reading JAWS's shipped tables found two
   * states (`busy`, `multiSelectable`) it has no word for at all. Deleting the
   * rows was the first repair and it was wrong twice over: it broke the
   * cross-reader key parity that `fail-closed` uses to catch silent holes, and
   * it routed those states into a `?? words.positive` fallback that answered
   * with a *different* state's word. An explicit `null` says "modelled, and the
   * reader says nothing", which is a claim; an absent row says nothing at all.
   */
  readonly positive: string | null;
  readonly negative: string | null;
  readonly mixed: string | null;
}

export const NVDA_STATE_WORDS: ReadonlyMap<StateFact['kind'], StateWords> = new Map([
  ['checked', { positive: 'checked', negative: 'not checked', mixed: 'half checked' }],
  ['pressed', { positive: 'pressed', negative: 'not pressed', mixed: 'half pressed' }],
  ['selected', { positive: 'selected', negative: 'not selected', mixed: null }],
  // aria-expanded has no `not expanded`: the false side is its own word.
  ['expanded', { positive: 'expanded', negative: 'collapsed', mixed: null }],
  ['required', { positive: 'required', negative: null, mixed: null }],
  ['invalid', { positive: 'invalid entry', negative: null, mixed: null }],
  ['disabled', { positive: 'unavailable', negative: null, mixed: null }],
  ['readonly', { positive: 'read only', negative: null, mixed: null }],
  ['visited', { positive: 'visited', negative: null, mixed: null }],
  ['modal', { positive: 'modal', negative: null, mixed: null }],
  ['busy', { positive: 'busy', negative: null, mixed: null }],
  ['multiline', { positive: 'multi line', negative: null, mixed: null }],
  ['autocomplete', { positive: 'has auto complete', negative: null, mixed: null }],
  ['samePage', { positive: 'same page', negative: null, mixed: null }],
  ['multiSelectable', { positive: 'multi-select', negative: null, mixed: null }],
  ['clickable', { positive: 'clickable', negative: null, mixed: null }],
  ['haspopup', { positive: 'subMenu', negative: null, mixed: null }],
  ['sort', { positive: 'sorted', negative: null, mixed: null }],
]);

export const NVDA_STATE_PROVENANCE = STATE_SRC;

/**
 * `switch` never says "checked" — it says `on` / `off` (reference §4.4).
 *
 * Separate from the table above because it is a role-conditioned override of
 * the *same* underlying state, and folding it into `NVDA_STATE_WORDS` would
 * have required the table to know about roles.
 */
export const NVDA_SWITCH_WORDS: StateWords = { positive: 'on', negative: 'off', mixed: null };

/** `aria-haspopup` token → spoken word (reference §4.4, `aria.py:118-125`). */
export const NVDA_HASPOPUP_WORDS: ReadonlyMap<string, string> = new Map([
  ['true', 'subMenu'],
  ['menu', 'subMenu'],
  ['dialog', 'opens dialog'],
  ['grid', 'opens grid'],
  ['listbox', 'opens list'],
  ['tree', 'opens tree'],
]);

/** `aria-current` token → spoken text (reference §4.4). Unknown values → `current`. */
export const NVDA_CURRENT_WORDS: ReadonlyMap<string, string> = new Map([
  ['page', 'current page'],
  ['step', 'current step'],
  ['location', 'current location'],
  ['date', 'current date'],
  ['time', 'current time'],
  ['true', 'current'],
]);

/**
 * Roles whose role word is dropped when the object has a name or value
 * (`silentRolesOnFocus`, reference §3.1, `controlTypes/role.py:539-552`).
 *
 * This is why arrowing through a list does not say "list item" on every item —
 * and why a ticket demanding that it should is describing NVDA's design, not a
 * page defect.
 */
export const NVDA_SILENT_ROLES_ON_FOCUS: ReadonlySet<string> = new Set([
  'pane',
  'rootpane',
  'frame',
  'unknown',
  'application',
  'cell',
  'gridcell',
  'listitem',
  'option',
  'menuitem',
  'menuitemcheckbox',
  // RECHECK 2026-08-20: `menuitemradio` was here and does not belong.
  // `silentRolesOnFocus` contains `Role.CHECKMENUITEM` but **not**
  // `Role.RADIOMENUITEM`, so NVDA does say "radio menu item" on focus while
  // staying silent for a checkable one. The package was predicting silence and
  // would have called a correct page defective.
  'treeitem',
  'statictext',
  // RECHECK 2026-08-20: `generic` was here. It resolves to `Role.SECTION`,
  // which is not in the set.
  'border',
]);

export const NVDA_SILENT_ROLES_PROVENANCE = srcViaBridge('controlTypes/role.py:539-552');

/**
 * Roles whose value is never spoken (`silentValuesForRoles`, `role.py:555-562`).
 *
 * RECHECK 2026-08-20: `progressbar` was in this set and is not in NVDA's.
 * NVDA's sixth member is `Role.BUSY_INDICATOR`, which is a *different role* —
 * `roleAndStateSpecialCases.transformRoleStates` rewrites `PROGRESSBAR` to
 * `BUSY_INDICATOR` only when the bar is indeterminate. A determinate progress
 * bar keeps its role and NVDA speaks its value. The old entry silenced it, so a
 * ticket reporting "NVDA never reads the progress percentage" would have been
 * explained away as NVDA's design instead of investigated.
 *
 * The indeterminate case needs no entry here: a bar with no `aria-valuenow` has
 * no value to suppress.
 */
export const NVDA_SILENT_VALUE_ROLES: ReadonlySet<string> = new Set([
  'checkbox',
  'radio',
  'link',
  'menuitem',
  'application',
]);

export const NVDA_SILENT_VALUES_PROVENANCE = srcViaBridge('controlTypes/role.py:555-562');

/**
 * Roles that are inherently clickable, so NVDA suppresses `clickable` on them.
 *
 * RECHECK 2026-08-20: this was a paraphrase of `clickableRoles`, not a copy of
 * it. Three members were invented (`menubutton`, `switch`, `option`) and four
 * were missing (`slider`, `document`, `menuitemcheckbox`, `menuitemradio`). It
 * is now the exact pre-image of `role.py:565-577` under
 * `NVDA_ROLE_TOKEN_TO_ENUM`, and the test keeps it that way.
 *
 * `switch` mattered most: NVDA has no `Role.SWITCH` in `clickableRoles`, so a
 * `role="switch"` with a click handler *does* say "clickable" — the package
 * predicted the opposite.
 */
export const NVDA_INHERENTLY_CLICKABLE: ReadonlySet<string> = new Set([
  'link',
  'button',
  'togglebutton',
  'checkbox',
  'radio',
  'menuitem',
  'menuitemcheckbox',
  'menuitemradio',
  'tab',
  'slider',
  'document',
]);

export const NVDA_CLICKABLE_ROLES_PROVENANCE = srcViaBridge('controlTypes/role.py:565-577');

/**
 * Roles on which `read only` survives filtering.
 *
 * NVDA discards `READONLY` unless the role is `EDITABLETEXT` or `CHECKBOX`
 * (`_processPositiveStates`). All three text tokens here resolve to
 * `EDITABLETEXT` — including `password`, which is why correcting its role word
 * did not change this set.
 */
export const NVDA_READONLY_KEPT_ON: ReadonlySet<string> = new Set([
  'textbox',
  'searchbox',
  'password',
  'checkbox',
]);

/**
 * Roles on which `not checked` is spoken.
 *
 * NVDA's condition is `role in (CHECKBOX, RADIOBUTTON, CHECKMENUITEM) or
 * State.CHECKABLE in states`, and the second half is what keeps
 * `menuitemradio` in this set: `Role.RADIOMENUITEM` is absent from the tuple,
 * but Chromium marks the node checkable, so the `or` catches it. Written down
 * because the two halves look interchangeable and are not — a role that is
 * checkable without being one of those three still gets "not checked".
 */
export const NVDA_NOT_CHECKED_ROLES: ReadonlySet<string> = new Set([
  'checkbox',
  'radio',
  'menuitemcheckbox',
  'menuitemradio',
]);

/**
 * Roles that can carry `not selected` at all.
 *
 * RECHECK 2026-08-20, two corrections. `tab` was in this set and `Role.TAB` is
 * not in NVDA's tuple, so NVDA never says "not selected" on an unselected tab —
 * the single most likely place for a tablist ticket to be misjudged. And
 * `columnheader`/`rowheader` were missing, though
 * `Role.TABLECOLUMNHEADER`/`TABLEROWHEADER` are both in it.
 */
export const NVDA_SELECTABLE_ROLES: ReadonlySet<string> = new Set([
  'option',
  'listitem',
  'treeitem',
  'row',
  'cell',
  'gridcell',
  'columnheader',
  'rowheader',
  'checkbox',
]);

/**
 * Roles whose *positive* `selected` NVDA drops.
 *
 * The half that was missing entirely. `_processPositiveStates` discards
 * `SELECTED` when the role is one of these **and** the node is selectable —
 * because focus already implies selection there, so saying it adds nothing. A
 * focused, selected list item therefore does not say "selected", which reads
 * like a bug and is not one.
 *
 * Note `MENUITEM` appears here but not in `NVDA_SELECTABLE_ROLES`: a menu item
 * drops positive `selected` and never gains negative `not selected`.
 */
export const NVDA_POSITIVE_SELECTED_DROPPED_ON: ReadonlySet<string> = new Set([
  'listitem',
  'option',
  'treeitem',
  'menuitem',
  'row',
  'checkbox',
]);

export const NVDA_STATE_FILTER_PROVENANCE = srcViaBridge(
  'controlTypes/processAndLabelStates.py:_processPositiveStates,_processNegativeStates',
);

/**
 * Properties NVDA does **not** convey at the default profile, with the reason.
 *
 * This is the abstention half of the model. Each entry means: the tree exposes
 * this correctly and NVDA still says nothing, so a page-side fix would be a
 * wrong PR.
 */
export const NVDA_DEFAULT_SUPPRESSED: ReadonlyMap<string, Conveyance> = new Map([
  [
    'emphasis',
    {
      state: 'verbosity-gated',
      why: '`reportEmphasis` is off by default, so <strong>/<em> produce no speech',
      requiresProfile: 'Document formatting → Emphasis enabled',
    },
  ],
  [
    'font-attributes',
    {
      state: 'verbosity-gated',
      why: '`fontAttributeReporting` is off by default — bold/italic/underline are silent',
      requiresProfile: 'Document formatting → Font attributes enabled',
    },
  ],
  [
    'article',
    {
      state: 'verbosity-gated',
      why: 'article reporting is off by default in NVDA',
      requiresProfile: 'Document formatting → Articles enabled',
    },
  ],
  [
    'layout-table',
    {
      state: 'suppressed',
      why: 'tables marked `layout-guess` are ignored unless "include layout tables" is enabled',
    },
  ],
  [
    'landmark-exit',
    {
      state: 'suppressed',
      why: 'landmark exits are silent in NVDA — there is no `out of main` (§3.3)',
    },
  ],
  [
    'tooltip',
    { state: 'verbosity-gated', why: 'tooltip reporting is off by default', requiresProfile: 'Object presentation → Tooltips' },
  ],
  [
    // RECHECK 2026-08-20, and this one was hiding in plain sight. `multi-select`
    // sat in `NVDA_STATE_WORDS` as an ordinary spoken word, so the package
    // predicted NVDA announcing `aria-multiselectable`. It does not:
    // `reportMultiSelect` ships **false** (`configSpec.py:139`), and
    // `_processPositiveStates` discards `MULTISELECTABLE` outright when it is
    // off. The word is real; the announcement is not, at the shipped profile.
    //
    // This is the exact ticket shape the package exists to abstain on — "NVDA
    // does not say the list is multi-selectable" is reader configuration, and
    // no page change can produce it.
    'multi-select',
    {
      state: 'verbosity-gated',
      why: '`reportMultiSelect` ships false, so `aria-multiselectable` is discarded before speech',
      requiresProfile: 'Object presentation → Report multi-select state enabled',
    },
  ],
]);

export const NVDA_DEFAULTS_PROVENANCE = src('config/configSpec.py');

/**
 * Shipped config defaults this package's claims depend on, as data.
 *
 * Extracted rather than described, so `test/nvda-source.test.ts` can diff them
 * against `configSpec.py` directly. Every "NVDA does not say X at the default
 * profile" claim above is one of these values, and a default flipping upstream
 * silently converts such a claim from true to false.
 */
export const NVDA_CONFIG_DEFAULTS: ReadonlyMap<string, string> = new Map([
  ['reportMultiSelect', 'false'],
  ['reportTooltips', 'false'],
  ['reportEmphasis', 'false'],
  ['fontAttributeReporting', '0'],
  ['reportArticles', 'false'],
  ['includeLayoutTables', 'false'],
  ['reportClickable', 'true'],
  ['reportLinkType', 'true'],
  ['reportLandmarks', 'true'],
  ['reportHighlight', 'true'],
  ['reportFigures', 'true'],
  ['useScreenLayout', 'true'],
  ['maxLineLength', '100'],
]);
