/**
 * JAWS vocabulary and verbosity rules.
 *
 * Tag discipline here is the load-bearing part (constraint C3). Strings read
 * out of shipped script/config/message files are [JAWS-FILE]; strings proven to
 * exist in the engine's binary tables are [JAWS-BIN-STRING]; anything about
 * *timing or sequencing* inferred from a binary symbol is [JAWS-BIN-BEHAVIOR]
 * and lives in `advisory.ts`, not here.
 *
 * The reason the split is enforced rather than noted: the reference document is
 * explicit that JAWS "reverse-engineered function bodies" are speculation, and
 * a table that mixed proven strings with inferred behavior would have put
 * speculation on a decision path.
 */
import type { Conveyance, Provenance, StateFact } from '../types.js';
import {
  PIN_JAWS,
  RECHECK_CHROMIUM_BRIDGE_PENDING,
  RECHECK_JAWS_VERIFIED,
  SETTLED,
} from '../pins.js';
import type { StateWords } from './nvda.js';

function file(source: string): Provenance {
  return { tag: 'JAWS-FILE', source, pin: PIN_JAWS, recheck: RECHECK_JAWS_VERIFIED, confidence: SETTLED };
}

function binString(source: string): Provenance {
  return {
    tag: 'JAWS-BIN-STRING',
    source,
    pin: PIN_JAWS,
    recheck: RECHECK_JAWS_VERIFIED,
    confidence: SETTLED,
  };
}

/**
 * The `blank` an empty edit may or may not speak.
 *
 * Its own provenance because it is the package's clearest example of a claim
 * that is *sourced* and still not *settled*: the script path and the shipped
 * config disagree (see `JAWS_SHIP_CONFLICTS`), so no amount of re-reading
 * artifacts decides it. Only a reader in front of a page does.
 */
export const JAWS_BLANK_PROVENANCE: Provenance = {
  tag: 'JAWS-FILE',
  source:
    'Scripts/IA2Browser.jss:739 (`let sLine = cmsgBlank1`) and Scripts/common.jsm:2607 ' +
    '(`cmsgBlank1` = "blank"), against SETTINGS/enu/Default.JCF [options] SayBlankForEmptyEdit=0',
  pin: PIN_JAWS,
  // Re-read on 2026-08-20 — and re-reading is what showed the two sides are
  // narrower than recorded, not that they resolve. The script path is real but
  // it is scoped: `cmsgBlank1` is substituted for a blank **edit-combo value**
  // under the PC cursor (`getObjectSubtypeCode() == WT_EDITCOMBO`), not for a
  // plain empty text field. So the shipped config and the script may not even
  // be talking about the same control, which is a *third* possibility the
  // original two-way conflict did not allow for. Still undecidable here.
  recheck: RECHECK_JAWS_VERIFIED,
  confidence: {
    level: 'calibrate',
    question:
      'does an empty text field speak `blank` before its placeholder — and is the WT_EDITCOMBO ' +
      'path the only one that says it at all?',
    harness: 'JAWS Inspect or a script-layer tap over a fixture with an empty labelled input',
  },
};

/**
 * Where the role word sits relative to element text when the virtual cursor
 * reads a line (reference §7.2.1).
 *
 * Links are a strong inference — and the 2026-08-20 recheck made it stronger
 * and drew its boundary exactly. In the WT_-indexed control-type table, trailing
 * spaces occur on precisely four entries: `Link ` (47), `Send Mail Link ` (48),
 * `FTP Link ` (49) and `Image Map Link ` (50). Every other entry in the table,
 * including the two link types that are *not* in that run — `news link` (59)
 * and `same page link` (60) — has none. Four adjacent strings carrying a
 * trailing space that no neighbour has is what `"Link " + text` concatenation
 * looks like, and the run boundary is now measured rather than asserted.
 *
 * Headings remain *not determinable from artifacts*: `heading level 1`…`6` are
 * whole entries in the same table (68–73), so the table shows the words and
 * says nothing about which side of the text they land on. Anything depending on
 * heading marker placement must still calibrate.
 */
export const JAWS_LINK_PREFIX = 'Link ';

export const JAWS_HEADING_PLACEMENT_PROVENANCE: Provenance = {
  tag: 'JAWS-BIN-STRING',
  source:
    'jfw.exe control-type table entries 68–73 (`heading level 1` … `heading level 6`) — the ' +
    'words are in the table; their position in an utterance is not',
  pin: PIN_JAWS,
  recheck: RECHECK_JAWS_VERIFIED,
  confidence: {
    level: 'calibrate',
    question: 'does `heading level N` precede or follow the heading text in virtual-cursor line reading?',
    harness: 'JAWS Inspect or a script-layer tap over a fixture page of h1–h6',
  },
};

/**
 * Role → spoken word (reference §7.3).
 *
 * Capitalisation is preserved exactly as the engine tables carry it (`Link`,
 * `Button`, `Edit`, but lowercase `check box`, `list item`). It is inconsistent
 * in the product and copying it faithfully is the point — a prediction that
 * tidied the casing would not match a ticket quoting real output.
 */
export const JAWS_ROLE_WORDS: ReadonlyMap<string, string> = new Map([
  ['link', 'Link'],
  ['button', 'Button'],
  ['togglebutton', 'Toggle button'],
  ['splitbutton', 'split button'],
  ['menubutton', 'button menu'],
  ['textbox', 'Edit'],
  ['searchbox', 'Search edit'],
  ['password', 'password edit'],
  ['combobox', 'Combo box'],
  ['checkbox', 'check box'],
  ['radio', 'radio button'],
  ['group', 'group box'],
  ['list', 'list'],
  ['listbox', 'List box'],
  ['listitem', 'list item'],
  ['option', 'list item'],
  ['table', 'table'],
  ['grid', 'table'],
  ['cell', 'cell'],
  ['gridcell', 'cell'],
  ['row', 'row'],
  ['rowheader', 'row header'],
  ['columnheader', 'column header'],
  ['img', 'Graphic'],
  ['graphic', 'Graphic'],
  ['frame', 'frame'],
  ['document', 'document'],
  ['dialog', 'dialog'],
  ['alertdialog', 'dialog'],
  ['tab', 'Tab'],
  ['tree', 'Tree view'],
  ['treeitem', 'tree view item'],
  ['slider', 'Slider'],
  ['spinbutton', 'spin control'],
  ['progressbar', 'Progress bar'],
  ['separator', 'separator'],
]);

/**
 * Provenance for the role words, and the one place the index mapping is stated.
 *
 * `jfw.exe` carries **two** control-type string tables and they are not the
 * same table: a WORD-length-prefixed run whose position *N* corresponds to
 * `WT_` code *N*, and a NUL-terminated run that omits several entries (`Button`,
 * `Edit`, `Slider`, `Link `) while adding others the first lacks (`embedded
 * object`, `Search edit`, `Split Pane`). Which one the speech path reads is not
 * determinable from artifacts — so both are in the snapshot, and every word in
 * `JAWS_ROLE_WORDS` was checked against the union.
 *
 * The index correspondence in the prefixed table was verified at 18 independent
 * anchors spanning codes 0–88 (`WT_UNKNOWN`, `WT_BUTTON`, `WT_EDIT`,
 * `WT_SPINBOX`, `WT_CHECKBOX`, `WT_TABCONTROL`, `WT_LINK`, `WT_Table`,
 * `WT_TREEVIEWITEM`, `WT_TABLECELL`, `WT_HTML_HEADING1`, `WT_SPLITBUTTON`,
 * `WT_ROW`, `WT_ROWHEADER`, `WT_COLUMNHEADER`, `WT_LIST`, `WT_LISTITEM`,
 * `wt_Separator`), all of which matched. Past code 93 it stops being 1:1 —
 * `WT_EMBEDDEDOBJECT` (94) and `WT_BLOCK` (101) have no entry, and the run ends
 * at `WT_MathContent` (117), so `WT_Switch` (118), `WT_SearchBox` (119),
 * `WT_FIGURE` (120), `WT_FEED` (121) and `WT_Meter` (123) have no word in it at
 * all. That is why `switch` stays in `UNPROVABLE_ROLE_WORDS` rather than
 * graduating: the table this index model covers genuinely does not answer it.
 */
export const JAWS_ROLE_PROVENANCE: Provenance = {
  tag: 'JAWS-BIN-STRING',
  source:
    'jfw.exe control-type tables (length-prefixed run indexed by WT_ codes from ' +
    'Scripts/HJConst.JSH, plus the NUL-terminated variant), verified at 18 anchors over codes 0–88',
  pin: PIN_JAWS,
  // Pending, not verified — and the distinction is the same one NVDA's role
  // words carry, for the same reason. The *words* were re-read out of the
  // shipped engine. Getting from `role="checkbox"` to `WT_CHECKBOX` is a
  // different journey: it runs through the browser's IA2 role mapping, which
  // `PIN_BROWSER_SEMANTICS` names but does not pin to a released version.
  //
  // Marking this verified would have made every role-token claim accusable off
  // the back of half a path. `test/fail-closed.test.ts` asserts exactly that it
  // is not — for JAWS and NVDA alike.
  recheck: RECHECK_CHROMIUM_BRIDGE_PENDING,
  confidence: SETTLED,
};

/**
 * JAWS folds the level into one phrase: `heading level 2`.
 *
 * NVDA emits `heading` and `level 2` as separate items (§8). This is the
 * clearest example of a divergence that must never be asserted verbatim across
 * both readers.
 */
export function jawsHeadingWord(level: number | null): string {
  return level === null ? 'heading' : `heading level ${level}`;
}

/**
 * Landmark roles → JAWS's word, read out of `FsDomSrv.enu`'s string table.
 *
 * **Six of these eight were wrong before 2026-08-20**, and every one was wrong
 * in the same direction: title-cased, the way a document describing JAWS writes
 * it, rather than the way JAWS ships it. The shipped table is lowercase
 * throughout except `Form`, and `main`/`navigation` ship with the word `region`
 * already inside the string — they are not a bare noun the caller appends to.
 *
 * That matters more here than anywhere else in this file, because this map
 * exists to be matched against a ticket quoting real output. `Content
 * information` never appears on a user's screen; `content information` does.
 * The string ids are stable citations — RT_STRING ids, not ordinals this repo
 * invented — so a JAWS upgrade that renumbers them is a visible diff.
 */
export const JAWS_LANDMARK_WORDS: ReadonlyMap<string, string> = new Map([
  ['main', 'main region'], // id 101
  ['navigation', 'navigation region'], // id 102
  ['search', 'search region'], // id 103 — absent from this map entirely before the recheck
  ['banner', 'banner'], // id 104
  ['article', 'article'], // id 105
  ['complementary', 'complementary information'], // id 107
  ['contentinfo', 'content information'], // id 108
  ['region', 'region'], // id 109
  // `form` ships twice: id 117 `Form` and id 190 `form`, with id 192 `%s form`
  // for the named case. The buffer-marker family (190–193) is the one that
  // matches the other landmark markers, so it is the one recorded; id 117 sits
  // with UI labels. Which one the buffer emits is not decidable from artifacts,
  // and this is the only landmark where the casing is still a guess.
  ['form', 'form'], // id 190
]);

export const JAWS_LANDMARK_PROVENANCE: Provenance = {
  tag: 'JAWS-BIN-STRING',
  source: 'FsDomSrv.enu RT_STRING ids 101–109, 117, 190–193',
  pin: PIN_JAWS,
  recheck: RECHECK_JAWS_VERIFIED,
  confidence: SETTLED,
};

/** State → spoken word (reference §7.4). Casing preserved from the engine table. */
export const JAWS_STATE_WORDS: ReadonlyMap<StateFact['kind'], StateWords> = new Map([
  ['checked', { positive: 'checked', negative: 'not checked', mixed: 'partially checked' }],
  ['pressed', { positive: 'Pressed', negative: 'Not pressed', mixed: null }],
  ['selected', { positive: 'selected', negative: null, mixed: null }],
  ['expanded', { positive: 'expanded', negative: 'collapsed', mixed: null }],
  ['required', { positive: 'Required', negative: null, mixed: null }],
  ['invalid', { positive: 'invalid entry', negative: null, mixed: null }],
  ['disabled', { positive: 'Unavailable', negative: null, mixed: null }],
  ['readonly', { positive: 'Read Only', negative: null, mixed: null }],
  ['visited', { positive: 'visited', negative: null, mixed: null }],
  ['modal', { positive: 'Modal', negative: null, mixed: null }],
  // Modelled, and JAWS says nothing. Neither `busy` nor `multi select` occurs
  // anywhere in jfw.exe — see `JAWS_REFUTED_BY_ARTIFACTS`. They are kept as
  // rows so the three readers still model the same key set, which is what
  // `fail-closed` uses to catch a state going silently unmodelled.
  ['busy', { positive: null, negative: null, mixed: null }],
  ['multiSelectable', { positive: null, negative: null, mixed: null }],
  ['multiline', { positive: 'multi line', negative: null, mixed: null }],
  ['autocomplete', { positive: 'Supports AutoComplete', negative: null, mixed: null }],
  ['samePage', { positive: 'same page link', negative: null, mixed: null }],
  ['clickable', { positive: 'clickable', negative: null, mixed: null }],
  ['haspopup', { positive: 'Has Popup', negative: null, mixed: null }],
  ['sort', { positive: 'Sorted Ascending', negative: null, mixed: null }],
]);

export const JAWS_STATE_PROVENANCE: Provenance = {
  tag: 'JAWS-BIN-STRING',
  source: 'jfw.exe ControlState table (NUL-terminated wide run, `checked` … `Vertical`)',
  pin: PIN_JAWS,
  recheck: RECHECK_JAWS_VERIFIED,
  confidence: SETTLED,
};

/**
 * States JAWS ships that this package does **not** model.
 *
 * Recorded rather than quietly ignored, because "we predict nothing here" and
 * "there is nothing here" are different claims, and a reader of this file
 * cannot tell them apart from an absence. `Horizontal`/`Vertical` are the
 * expensive ones: `aria-orientation` is routinely ticketed, and the two words
 * sitting in the shipped table mean the tree exposing it is not the whole
 * question.
 */
export const JAWS_UNMODELLED_STATES: readonly string[] = [
  'sub menu',
  'closed',
  'Draggable',
  'Grabbed',
  'Droppable',
  'Contains Controls',
  'Application Control',
  'Horizontal',
  'Vertical',
];

/**
 * Claims the shipped artifacts **refuted** on 2026-08-20, kept as a tombstone.
 *
 * Each of these was a `positive` word this package would have predicted, and
 * none of the three strings exists anywhere in `jfw.exe` — not in the state
 * table, not in the control-type tables, not loose in the image. They were
 * plausible (JAWS does have `aria-busy`, `aria-multiselectable` and
 * `aria-sort=other` handling; it just does not say these words for them), which
 * is exactly why deleting them silently would have been the wrong repair: the
 * next derivation pass would reinvent them.
 *
 * They are listed, not modelled. A ticket quoting any of these is quoting
 * something other than JAWS 2026 en-US at the pinned profile.
 */
export const JAWS_REFUTED_BY_ARTIFACTS: readonly {
  readonly claim: string;
  readonly predicted: string;
  readonly finding: string;
}[] = [
  {
    claim: "state `busy` → 'busy'",
    predicted: 'busy',
    finding: 'the string `busy` does not occur in jfw.exe in any form',
  },
  {
    claim: "state `multiSelectable` → 'multi select'",
    predicted: 'multi select',
    finding:
      'the string `multi select` does not occur in jfw.exe. `MultiSelect ListBox` is a control ' +
      'type, not a state word, and is not it',
  },
  {
    claim: "aria-sort=other → 'Sorted Other'",
    predicted: 'Sorted Other',
    finding:
      'the ControlState table carries `Sorted Ascending` and `Sorted Descending` and stops there; ' +
      '`Sorted Other` does not occur in jfw.exe',
  },
];

/** `switch` → `Off` on the negative side (reference §7.4). */
export const JAWS_SWITCH_WORDS: StateWords = { positive: 'On', negative: 'Off', mixed: null };

/** `aria-current` token → the `Current …` family (reference §7.4). */
export const JAWS_CURRENT_WORDS: ReadonlyMap<string, string> = new Map([
  ['page', 'Current Page'],
  ['step', 'Current Step'],
  ['location', 'Current Location'],
  ['date', 'Current Date'],
  ['time', 'Current Time'],
  ['true', 'Current'],
]);

/**
 * `aria-sort` token → spoken word.
 *
 * `other` is deliberately absent: the shipped table stops after ascending and
 * descending (see `JAWS_REFUTED_BY_ARTIFACTS`). A page using
 * `aria-sort="other"` has no predicted JAWS word here, which is the honest
 * result — not `Sorted Other`, and not silently falling back to `ascending`.
 */
export const JAWS_SORT_WORDS: ReadonlyMap<string, string> = new Map([
  ['ascending', 'Sorted Ascending'],
  ['descending', 'Sorted Descending'],
]);

/**
 * Tutor hints, spoken **last** and enabled at every verbosity level, but in the
 * virtual cursor only for buttons, check boxes, toggle buttons and links
 * (reference §7.7, `TutorialHelp_jsm/jss`).
 *
 * NVDA has no equivalent at all. A ticket quoting "To activate press Enter."
 * is quoting JAWS, and that alone identifies the reader.
 */
export const JAWS_TUTOR_HINTS: ReadonlyMap<string, string> = new Map([
  // All five link subtypes (WT_LINK, WT_MailTo_link, wt_ImageMap_link,
  // WT_News_link, WT_THISPAGE_LINK) dispatch to the *same* message as a
  // web button: `msgEnterButton`. There is no `msgLink`.
  ['link', 'To activate press Enter.'],
  // Correct on the web, and for a reason the flat map cannot show. The
  // dispatch is: disabled → silence; else virtual cursor or forms mode →
  // `msgEnterButton` ("To activate press Enter."); else `msgButton`, which is
  // **"To activate press spacebar."** Since every page this verifier looks at
  // is in the virtual cursor or forms mode, Enter is right here — but the word
  // is a property of the *cursor mode*, not of the button, and a prediction
  // made for a native Windows button from this row would be wrong.
  ['button', 'To activate press Enter.'],
  ['togglebutton', 'To toggle the state press spacebar.'],
  // Unchecked only. The checked branch says something different — see
  // `JAWS_CHECKBOX_TUTOR_HINTS`, which is the row that should be consulted
  // whenever the state is known.
  ['checkbox', 'To check press Spacebar.'],
]);

/**
 * The check box tutor hint is **state-dependent**, and modelling it as one
 * string quietly predicted the wrong sentence for half of all check boxes.
 *
 * `TutorialHelp.jss` branches on `ControlIsChecked()`. A ticket quoting "To
 * clear checkmark press Spacebar." is quoting a *checked* box, and reading it
 * as a mismatch against "To check press Spacebar." would have looked like a
 * page defect.
 */
export const JAWS_CHECKBOX_TUTOR_HINTS: Readonly<Record<'checked' | 'unchecked', string>> = {
  checked: 'To clear checkmark press Spacebar.',
  unchecked: 'To check press Spacebar.',
};

/**
 * A **disabled** button gets no tutor hint at all — the dispatch returns before
 * speaking one.
 *
 * Worth its own export because the absence is the assertion. "JAWS said nothing
 * after the control name" on a disabled button is shipped behaviour, and a
 * page-side fix for it is the wrong-PR failure mode.
 */
export const JAWS_TUTOR_SILENT_WHEN_DISABLED = true;

/**
 * The control types that get a tutor hint **in the virtual cursor at all**.
 *
 * Out of `ShouldSkipTutorialHelpForVirtualPcCursor`. Everything not in this
 * list is silent while browsing — but note the gate returns early when forms
 * mode is active, so inside a form *every* control type gets its hint back.
 * That asymmetry is why this is a list rather than a boolean.
 */
export const JAWS_TUTOR_VIRTUAL_CURSOR_TYPES: readonly string[] = [
  'WT_BUTTON',
  'WT_CHECKBOX',
  'WT_LINK',
  'WT_MailTo_link',
  'WT_News_link',
  'WT_THISPAGE_LINK',
  'WT_TOGGLE_BUTTON',
  'wt_ImageMap_link',
];

export const JAWS_TUTOR_PROVENANCE: Provenance = {
  tag: 'JAWS-FILE',
  source: 'Scripts/TutorialHelp.jsm (messages) and Scripts/TutorialHelp.jss (dispatch)',
  pin: PIN_JAWS,
  recheck: RECHECK_JAWS_VERIFIED,
  confidence: SETTLED,
};

/**
 * The verbosity gates that decide whether a structure is announced at all
 * (reference §7.5, `[VirtualCursorVerbosity]` in `L/enu_Default_JCF`, default
 * level Medium).
 *
 * **This map is the single most useful thing in the package.** Out of the box,
 * JAWS is silent about banner / contentinfo / complementary / search / form
 * landmarks that the tree exposes correctly and that NVDA announces. Every
 * ticket saying "JAWS does not announce the footer landmark" is this row, and
 * fixing the page in response is the wrong-PR failure mode the north-star calls
 * the worst output this system can produce.
 */
export const JAWS_STRUCTURE_CONVEYANCE: ReadonlyMap<string, Conveyance> = new Map([
  ['table', { state: 'conveyed', spoken: 'table with N columns and M rows' }],
  ['grid', { state: 'conveyed', spoken: 'grid with N columns and M rows' }],
  ['editable-section', { state: 'conveyed', spoken: 'Editable Section Start' }],
  ['list', { state: 'conveyed', spoken: 'list of N items' }],
  ['blockquote', { state: 'conveyed', spoken: 'block quote' }],
  ['figure', { state: 'conveyed', spoken: 'figure' }],
  ['group', { state: 'conveyed', spoken: 'group start <name>' }],
  ['tabpanel', { state: 'conveyed', spoken: 'tab panel start <name>' }],
  ['toolbar', { state: 'conveyed', spoken: 'toolbar' }],
  ['region', { state: 'conveyed', spoken: '<name> region' }],
  ['main', { state: 'conveyed', spoken: 'main region' }],
  ['navigation', { state: 'conveyed', spoken: 'navigation region' }],
  ['article', { state: 'conveyed', spoken: 'article' }],
  [
    'banner',
    {
      state: 'verbosity-gated',
      why: 'the banner landmark marker is High-verbosity only; the shipped default is Medium',
      requiresProfile: 'Virtual Cursor Verbosity = High',
    },
  ],
  [
    'complementary',
    {
      state: 'verbosity-gated',
      why: 'the complementary landmark marker is High-verbosity only; the shipped default is Medium',
      requiresProfile: 'Virtual Cursor Verbosity = High',
    },
  ],
  [
    'contentinfo',
    {
      state: 'verbosity-gated',
      why: 'the content-info landmark marker is High-verbosity only; the shipped default is Medium',
      requiresProfile: 'Virtual Cursor Verbosity = High',
    },
  ],
  [
    'search',
    {
      state: 'verbosity-gated',
      why: 'the search landmark marker is High-verbosity only; the shipped default is Medium',
      requiresProfile: 'Virtual Cursor Verbosity = High',
    },
  ],
  [
    'form',
    {
      state: 'verbosity-gated',
      why: 'the form landmark marker is High-verbosity only; the shipped default is Medium',
      requiresProfile: 'Virtual Cursor Verbosity = High',
    },
  ],
  [
    'frame',
    {
      state: 'verbosity-gated',
      why: 'frame markers are High-verbosity only; the shipped default is Medium',
      requiresProfile: 'Virtual Cursor Verbosity = High',
    },
  ],
  [
    'clickable',
    {
      state: 'verbosity-gated',
      why: 'the buffer "Clickable Elements" indication is High-verbosity only',
      requiresProfile: 'Virtual Cursor Verbosity = High',
    },
  ],
  [
    'feed',
    { state: 'conveyed', spoken: 'feed' },
  ],
  [
    'log',
    { state: 'conveyed', spoken: 'log' },
  ],
  [
    'note',
    { state: 'conveyed', spoken: 'note' },
  ],
  // The expensive one. `aria-describedby` is exposed on the tree, NVDA reads
  // it, and JAWS is **silent about it at the shipped Medium default** — the
  // marker is High-verbosity only. "JAWS does not read the description" is
  // therefore usually a configuration report, not a page defect, and this row
  // is the difference between abstaining and shipping a wrong PR.
  [
    'described-by',
    {
      state: 'verbosity-gated',
      why: 'the DescribedBy marker is High-verbosity only; the shipped default is Medium',
      requiresProfile: 'Virtual Cursor Verbosity = High',
    },
  ],
  [
    'flash-object',
    {
      state: 'verbosity-gated',
      why: 'the FlashObject marker is High-verbosity only; the shipped default is Medium',
      requiresProfile: 'Virtual Cursor Verbosity = High',
    },
  ],
  // `ApplicationRegion` and `DocumentRegion` are separate shipped keys that
  // happen to share a value. They were one row before the recheck, which read
  // as one setting and would have hidden a divergence between them.
  [
    'application',
    { state: 'suppressed', why: 'ApplicationRegion is 0 at every verbosity level, including High' },
  ],
  [
    'document',
    { state: 'suppressed', why: 'DocumentRegion is 0 at every verbosity level, including High' },
  ],
  [
    'element-description',
    { state: 'suppressed', why: 'ElementDescription is 0 at every verbosity level, including High' },
  ],
]);

export const JAWS_VERBOSITY_PROVENANCE: Provenance = {
  tag: 'JAWS-FILE',
  source: 'SETTINGS/enu/Default.JCF [VirtualCursorVerbosity], VirtualCursorVerbosityLevel=1 (Medium)',
  pin: PIN_JAWS,
  recheck: RECHECK_JAWS_VERIFIED,
  confidence: SETTLED,
};

/**
 * Properties dropped by the **master** verbosity matrix at non-default levels
 * (reference §7.8, `[OutputModes]`).
 *
 * The shipped default is Beginner (`Verbosity=0`), which speaks the most — so
 * at the pinned profile these are all conveyed, and this table exists to say
 * *which knob* would silence them. A ticket filed by someone running Advanced
 * verbosity is reporting their configuration.
 */
export const JAWS_DROPPED_AT_ADVANCED: readonly string[] = [
  'APP_START', // Application Start Message
  'ANNOUNCE_POSITION_AND_COUNT', // Announce Position and Count when navigating in lists
  'JAWS_MESSAGE', // JAWS Message
  'CONTROL_GROUP_NAME', // Control Group Name
  'SMART_HELP', // Smart Help Messages
  'SELECT', // Select
];

/**
 * Properties `[OutputModes]` ships as **0 at every verbosity level**, including
 * the Beginner default this package pins.
 *
 * Split out because folding them into "dropped at Advanced" was wrong in the
 * reassuring direction: it implied they are available at the shipped profile
 * and merely lost if a user turns verbosity up. They are never spoken at all.
 *
 * `CONTROL_DESCRIPTION` is the one that costs money. `aria-description` and a
 * `title` that survives to the description property are a common suggested
 * remedy on tickets, and at the pinned profile JAWS says none of it — so a fix
 * that adds a description and verifies green on the tree plane can still fail
 * QE's JAWS pass.
 */
export const JAWS_NEVER_SPOKEN_AT_ANY_VERBOSITY: readonly string[] = [
  'TOOL_TIP', // Tool Tip
  'CONTROL_DESCRIPTION', // Control Description
  'DEBUG', // Debug Message
  'FTUTOR', // Tutor, Fusion variant
];

/**
 * The correction that produced the two lists above.
 *
 * `POSITION` (Position Information) was recorded as dropped at Advanced and is
 * **not**: it ships `1|2|2`, so at Advanced it becomes a *short* message rather
 * than silence. The row that does drop is `ANNOUNCE_POSITION_AND_COUNT`
 * (`1|2|0`). One reads "JAWS stops saying position", the other reads "JAWS says
 * it more briefly", and only the second is true of `POSITION`.
 */
export const JAWS_OUTPUT_MODE_LEVELS = '0 = off, 1 = long message, 2 = short message' as const;

/**
 * `[HTML]` defaults that shape output (reference §7.8, `L/enu_Default_JCF`).
 *
 * Kept as data because two of them are routinely mistaken for defects:
 * `WrapNavigation=1` means JAWS wraps at the end of the document where NVDA
 * reports `no next heading`, and the punctuation default differs from both other
 * readers.
 *
 * **Two rows here were wrong in the first revision of this package**, corrected
 * from the second research pass — and both were wrong in the *confident*
 * direction, which is the pattern worth noticing:
 *
 * - `SayAllOnDocumentLoad` was recorded as 0, "JAWS does NOT auto-read". The
 *   base `enu_Default_JCF` does ship 0, but the shipped **user layer**
 *   `enu_virtual.jsi` sets 1 and wins. JAWS auto-reads, like the other two.
 *   Reading one config file and stopping produced a claim about the product.
 * - The layout default was taken from the first-pass extraction as Screen
 *   Layout; `DocumentPresentationMode=0` is **Simple Layout**.
 *
 * Both are the reason `recheck` exists as a required field.
 */
export const JAWS_HTML_DEFAULTS: ReadonlyMap<string, string> = new Map([
  ['[HTML] DocumentPresentationMode', '0 — the file\'s own comment calls this "standard layout"'],
  ['[HTML] HeadingIndication', '2 (say "heading" and level)'],
  ['[HTML] IdentifyLinkType', '1 (say `same page link` / `Send Mail Link`)'],
  ['[HTML] IdentifySamePageLinks', '1'],
  [
    '[HTML] SayAllOnDocumentLoad',
    '0 in the base JCF, overridden to 1 by the shipped user layer ' +
      'SETTINGS/enu/PersonalizedSettings/virtual.jsi — JAWS DOES auto-read the page',
  ],
  ['[HTML] WrapNavigation', '1 (wraps with `wrapping to top`; NVDA says `no next <type>`)'],
  ['[HTML] MaxLineLength', '150 (NVDA uses 100 — line segmentation differs by design)'],
  ['[HTML] AnnounceLiveRegionUpdates', '1'],
  ['[HTML] FilterConsecutiveDuplicateLinks', '0 — see JAWS_SHIP_CONFLICTS'],
  ['[options] Verbosity', '0 (Beginner — the most speech; long `_L` message variants)'],
  ['[options] SayBlankForEmptyEdit', '0 — see JAWS_SHIP_CONFLICTS'],
  ['[options] GeneralizeBullets', '0 (distinct bullet names: `bullet`, `white bullet`, …)'],
  ['[options] ProgressBarUpdateInterval', '5000 ms, spoken percentages (NVDA beeps instead)'],
  ['[VirtualCursorVerbosity] VirtualCursorVerbosityLevel', '1 (Medium)'],
]);

/**
 * Settings this package asserted a default for that **are not in any shipped
 * file**.
 *
 * Both were recorded as `[HTML]` defaults. Neither key occurs in `Default.JCF`
 * at all — not in `[HTML]`, not in `[options]`, not anywhere — and neither is
 * in the shipped `Eloquence.vpf` voice profile either. `Punctuation=3` does
 * appear, but only in *application-specific* JCFs (`msenv.JCF`, `Script
 * Manager.jcf`), which describe those apps and say nothing about the web.
 *
 * This is the third gate of the recheck model doing its job: the citation was
 * the right *kind* of evidence and was genuinely re-read, and the source turned
 * out not to contain the answer. The honest status is `calibrate`, not a
 * quieter default — and `PROFILE.jaws` must not claim a punctuation level it
 * cannot show.
 */
export const JAWS_UNSOURCED_PROFILE_CLAIMS: readonly {
  readonly setting: string;
  readonly wasRecordedAs: string;
  readonly finding: string;
}[] = [
  {
    setting: 'Punctuation',
    wasRecordedAs: 'Most',
    finding:
      'no `Punctuation` key in Default.JCF or Eloquence.vpf. Only app-specific JCFs set it ' +
      '(msenv, Script Manager, Keyboard Manager, mathServer — all `Punctuation=3`), and none of ' +
      'those governs a web page. The related key that does ship is `[options] ' +
      'JAWSPunctuationEnabled=1`, which says JAWS rather than the synthesiser controls ' +
      'punctuation — not which level',
  },
  {
    setting: 'SpeechScheme',
    wasRecordedAs: 'Classic',
    finding: 'no `SpeechScheme` key occurs in any shipped settings file',
  },
];

/**
 * Shipped settings that **contradict each other**, and therefore cannot be
 * predicted from artifacts at all (reference §7.8, §11.6.4).
 *
 * These are not gaps in the research — they are genuine conflicts inside the
 * product's own shipped configuration, where two files or a file and the
 * in-product help disagree. A predictor that picked a side would be guessing
 * with a confident face.
 */
export const JAWS_SHIP_CONFLICTS: readonly {
  readonly setting: string;
  readonly conflict: string;
  readonly affects: string;
}[] = [
  {
    setting: 'SayBlankForEmptyEdit',
    conflict: 'the JCF ships 0, while the script path codes an explicit `blank` (cmsgBlank1) for empty edits',
    affects: 'whether an empty text field speaks `blank` before its placeholder',
  },
  {
    setting: 'FilterConsecutiveDuplicateLinks',
    conflict: 'the JCF ships 0 while the Quick Settings help states it is On',
    affects: 'whether repeated adjacent links are collapsed when reading',
  },
];

/**
 * Where the shipped control-type word is **not** what JAWS says on the web.
 *
 * ## What M1 found
 *
 * The 2026-08-20 differential against the recorded ARIA-AT corpus checked every
 * word in `JAWS_ROLE_WORDS` against what JAWS was actually heard to say. Three
 * were wrong, and all three were wrong in the over-confident direction — the
 * package predicted a word JAWS does not use for that role on a web page.
 *
 * ## The part that matters more than the three fixes
 *
 * This was **not** a bad extraction. Every one of the six strings below — the
 * three we predicted and the three JAWS actually says — is present in
 * `jaws-artifacts.snapshot.json`, in `jfw.exe`'s own control-type tables. The
 * artifact contains both candidates and does not say which one the web path
 * reads. So the error was in choosing an index, which is precisely the crossing
 * `JAWS_ROLE_PROVENANCE` marks as `RECHECK_CHROMIUM_BRIDGE_PENDING`.
 *
 * **The abstention was load-bearing and it paid.** Role-token claims have never
 * been allowed to accuse, for exactly this reason, and three of them turn out
 * to have been wrong. This is the first measured evidence in this repo that the
 * fail-closed design prevented a real false FAIL rather than merely costing
 * coverage.
 *
 * `group` also answers a question the JAWS re-check listed as unsettled —
 * *"Which control-type table the speech path reads"*. `group box` occurs only
 * in the length-prefixed table and `group` only in the NUL-terminated one, so
 * for this role the web path demonstrably reads the NUL-terminated table.
 *
 * ## Why these still cannot accuse
 *
 * They are `confidence: 'calibrate'`. The recordings are JAWS 2025.2506–2508 on
 * Chrome; `PIN_JAWS` is J2026.2608.25.400. A word confirmed at one version is
 * not a word confirmed at another — that is constraint C8, and it applies to
 * evidence that agrees with us exactly as much as to evidence that does not.
 * These entries make the *prediction* right. They do not make it accusing.
 */
export const JAWS_WEB_OBSERVED_ROLE_WORDS: ReadonlyMap<string, string> = new Map([
  // `group box` (length-prefixed index 21) is the native Windows control.
  // Recorded on the web: 8 machine-captured, 415 independently transcribed.
  ['group', 'group'],
  // `slider` is deliberately ABSENT from this flat map. `Slider` (index 11)
  // never appears as a control type in 4,940 JAWS rows, and the two words that
  // do — `left right slider`, `up down slider` — depend on orientation. A
  // single entry here would have to pick one, which is the same over-confident
  // move this table exists to correct. See `JAWS_SLIDER_ORIENTATION_WORDS`.
  // `spin control` (index 12) never appears. Recorded: `edit spin box`.
  ['spinbutton', 'edit spin box'],
]);

/**
 * JAWS names a slider's orientation, which no other reader here does.
 *
 * Kept separate from the map above because a single word cannot express it, and
 * flattening it to one would reintroduce the same defect at half strength:
 * predicting `left right slider` for a vertical slider is still predicting a
 * word JAWS does not say.
 */
export const JAWS_SLIDER_ORIENTATION_WORDS: ReadonlyMap<'horizontal' | 'vertical', string> = new Map([
  ['horizontal', 'left right slider'],
  ['vertical', 'up down slider'],
]);

/**
 * Provenance for the two tables above: heard, not read.
 *
 * `recheck` is `verified` because the evidence is committed to this repo and a
 * test diffs against it — the same standard the NVDA and JAWS artifact
 * re-reads had to meet. `confidence` is `calibrate` because the recorded
 * versions are not the pinned version.
 */
export const JAWS_WEB_OBSERVED_PROVENANCE: Provenance = {
  tag: 'AT-RECORDED',
  source:
    'src/data/aria-at-recordings.snapshot.json — W3C ARIA-AT finalized reports, JAWS on Chrome, ' +
    'confirmed in both the machine-captured and the independently-transcribed channel',
  pin: 'jaws@2025.2506.170-2025.2508.120 via aria-at.w3.org, harvested 2026-08-20',
  recheck: {
    state: 'verified',
    on: '2026-08-20',
    against:
      'the committed recordings snapshot, re-derived by scripts/differential-vs-recordings.mjs ' +
      'and asserted by test/jaws-web-observed.test.ts',
  },
  confidence: {
    level: 'calibrate',
    question:
      `do these words still hold at ${PIN_JAWS}? They are confirmed on JAWS 2025.2506-2508 with ` +
      'Chrome, which is not the pinned release.',
    harness:
      'a capture round at the pinned JAWS version — or a re-harvest of aria-at.w3.org once ' +
      'reports against a 2026 JAWS build are finalized there',
  },
};
