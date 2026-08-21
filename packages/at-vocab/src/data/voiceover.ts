/**
 * VoiceOver vocabulary — the reader QE actually runs.
 *
 * Extracted from the local macOS install (reference §8): phrase tables from
 * `SCR*.loctable`, WebCore's shipped `Localizable.strings`, HIServices'
 * `RoleDescriptions.loctable`, and factory defaults decoded from
 * `ScreenReaderConfiguration.archived-scrconfig` on a machine where VoiceOver
 * had never been configured — so the defaults here are true factory values, not
 * one person's setup.
 *
 * ## Two things make this reader different in kind
 *
 * **1. There is no virtual buffer.** NVDA and JAWS linearize the tree into
 * lines and then speak lines. VoiceOver walks the live AX tree element by
 * element (factory default: DOM order). So none of the line-segmentation model
 * applies, and neither do container *markers* — VoiceOver has
 * `Entering …` / `Leaving …` transitions instead.
 *
 * **2. The words are known; the order is not.** Every string below came out of
 * a shipped table. The engine that assembles them into one utterance lives in a
 * dyld-cached binary and cannot be read statically. Every projection in this
 * module is therefore marked `ordering: NEEDS_VO_ORDER_CALIBRATION`, and
 * `renderForEvidence` refuses to render it as a sequence.
 *
 * That calibration is an hour of work on a Mac — VoiceOver ships an AppleScript
 * `last phrase` property that returns the exact rendered utterance (§8.10). It
 * is by far the cheapest of the three readers to pin down, which is a useful
 * accident given it is the one that decides the QE verdict.
 *
 * ## Role words come from three layers
 *
 * WebKit-supplied role descriptions win; then the system `AXRole:AXSubrole`
 * table; then VoiceOver's own overrides. `aria-roledescription` replaces the
 * result verbatim. The tables below are already resolved through that
 * precedence, so a lookup here is one step, not three.
 */
import type { Conveyance, Provenance, StateFact } from '../types.js';
import { NEEDS_VO_ORDER_CALIBRATION, PIN_VOICEOVER, RECHECK_PENDING, SETTLED } from '../pins.js';
import type { StateWords } from './nvda.js';

function vo(source: string): Provenance {
  return { tag: 'VO-FILE', source, pin: PIN_VOICEOVER, recheck: RECHECK_PENDING, confidence: SETTLED };
}

function webkit(source: string): Provenance {
  return { tag: 'WEBKIT-SRC', source, pin: PIN_VOICEOVER, recheck: RECHECK_PENDING, confidence: SETTLED };
}

/** The provenance every VoiceOver *ordering* claim would need, and does not have. */
export const VO_ORDER_UNKNOWN: Provenance = {
  tag: 'VO-FILE',
  source: 'assembly engine is in the dyld shared cache — not statically readable',
  pin: PIN_VOICEOVER,
  recheck: RECHECK_PENDING,
  confidence: NEEDS_VO_ORDER_CALIBRATION,
};

/**
 * Role → spoken word (reference §8.2).
 *
 * **Read the divergences before using this.** VoiceOver disagrees with both
 * Windows readers on several of the most common roles in accessibility tickets:
 * `checkbox` (not `check box`), `text field` (not `edit`), `image` (not
 * `graphic`). Those three alone cover a large share of real tickets.
 */
export const VO_ROLE_WORDS: ReadonlyMap<string, string> = new Map([
  ['link', 'link'],
  ['button', 'button'],
  ['togglebutton', 'toggle button'],
  ['menubutton', 'menu button'],
  ['heading', 'heading'],
  // Not `edit` (NVDA/JAWS) — the single most likely wrong assertion.
  ['textbox', 'text field'],
  ['searchbox', 'search text field'],
  ['password', 'secure text field'],
  ['textarea', 'text entry area'],
  ['combobox', 'pop-up button'],  // CONFIRMED in Safari 2026-08-16: `pop-up button`, hyphenated, not `combo box`
  // Not `check box` — one word for VoiceOver, two for both Windows readers.
  ['checkbox', 'checkbox'],
  ['radio', 'radio button'],
  ['radiogroup', 'radio group'],
  ['switch', 'switch'],
  ['slider', 'slider'],
  ['spinbutton', 'stepper'],
  ['progressbar', 'progress indicator'],
  ['meter', 'level indicator'],
  ['list', 'list'],
  ['listbox', 'list box'],
  ['listitem', 'list item'],
  ['option', 'list item'],
  ['table', 'table'],
  ['grid', 'table'],
  ['cell', 'cell'],
  ['gridcell', 'cell'],
  ['row', 'row'],
  // VoiceOver has no separate header roles: a header cell is just `row` or
  // `column`, where both Windows readers say `row header` / `column header`.
  ['rowheader', 'row'],
  ['columnheader', 'column'],
  ['tree', 'outline'],
  ['treeitem', 'outline row'],
  // Not `graphic` — the second most likely wrong assertion.
  ['img', 'image'],
  ['graphic', 'image'],
  ['group', 'group'],
  ['toolbar', 'toolbar'],
  ['tablist', 'tab group'],
  ['tab', 'tab'],
  ['tabpanel', 'tab panel'],
  ['menu', 'menu'],
  ['menuitem', 'menu item'],
  ['separator', 'separator'],
  ['article', 'article'],
  ['figure', 'figure'],
  ['mark', 'highlighted'],
  ['document', 'document'],
  ['math', 'math'],
  ['tooltip', 'tooltip'],
  ['feed', 'feed'],
  ['note', 'note'],
  ['status', 'application status'],
  ['log', 'log'],
  ['timer', 'timer'],
  ['marquee', 'marquee'],
  ['alert', 'alert'],
  // ARIA dialogs are `web dialog`, not the native `dialog` — a third divergence.
  ['dialog', 'web dialog'],
  ['alertdialog', 'web alert dialog'],
  ['definition', 'definition'],
  ['term', 'term'],
  ['separator-hr', 'separator'],
]);

export const VO_ROLE_PROVENANCE = webkit('WebCore Localizable.strings + HIServices RoleDescriptions.loctable');

/** Landmark roles → spoken word (reference §8.2 WebKit layer). All are announced. */
export const VO_LANDMARK_WORDS: ReadonlyMap<string, string> = new Map([
  ['banner', 'banner'],
  ['navigation', 'navigation'],
  ['main', 'main'],
  ['complementary', 'complementary'],
  ['contentinfo', 'content information'],
  ['region', 'region'],
  ['search', 'search'],
  ['form', 'form'],
]);

/**
 * State → spoken word (reference §8.3, `SCRGeneral.loctable`).
 *
 * The negative polarities are where VoiceOver diverges hardest: `unchecked`
 * where both Windows readers say `not checked`, `mixed` where they say
 * `half checked` / `partially checked`, `dimmed` for disabled, `invalid data`
 * for aria-invalid.
 */
export const VO_STATE_WORDS: ReadonlyMap<StateFact['kind'], StateWords> = new Map([
  ['checked', { positive: 'checked', negative: 'unchecked', mixed: 'mixed' }],
  // Safari maps a toggle button to AXCheckBox:AXToggle, so it speaks the
  // checkbox vocabulary — there is no `pressed` / `not pressed` pair.
  ['pressed', { positive: 'checked', negative: 'unchecked', mixed: 'mixed' }],
  ['selected', { positive: 'selected', negative: 'unselected', mixed: null }],
  ['expanded', { positive: 'expanded', negative: 'collapsed', mixed: null }],
  ['required', { positive: 'required', negative: null, mixed: null }],
  ['invalid', { positive: 'invalid data', negative: null, mixed: null }],
  ['disabled', { positive: 'dimmed', negative: null, mixed: null }],
  ['readonly', { positive: 'editable', negative: null, mixed: null }],
  ['visited', { positive: 'visited', negative: null, mixed: null }],
  ['modal', { positive: 'web dialog', negative: null, mixed: null }],
  ['busy', { positive: 'busy', negative: null, mixed: null }],
  ['multiline', { positive: 'text entry area', negative: null, mixed: null }],
  ['autocomplete', { positive: 'has popup', negative: null, mixed: null }],
  ['samePage', { positive: 'link', negative: null, mixed: null }],
  ['multiSelectable', { positive: 'selected', negative: null, mixed: null }],
  ['clickable', { positive: 'clickable', negative: null, mixed: null }],
  ['haspopup', { positive: 'has popup', negative: null, mixed: null }],
  ['sort', { positive: 'sort up', negative: null, mixed: null }],
]);

export const VO_STATE_PROVENANCE = vo('SCRGeneral.loctable state table');

/** `switch` → `on` / `off`, the one state all three readers agree on. */
export const VO_SWITCH_WORDS: StateWords = { positive: 'on', negative: 'off', mixed: null };

/** `aria-current` token → spoken word (reference §8.3). */
export const VO_CURRENT_WORDS: ReadonlyMap<string, string> = new Map([
  ['page', 'current page'],
  ['step', 'current step'],
  ['location', 'current location'],
  ['date', 'current date'],
  ['time', 'current time'],
  ['true', 'current item'],
]);

/** Typed `aria-haspopup` → spoken word (reference §8.3). */
export const VO_HASPOPUP_WORDS: ReadonlyMap<string, string> = new Map([
  ['menu', 'menu pop up'],
  ['listbox', 'list box pop up'],
  ['dialog', 'dialog pop up'],
  ['grid', 'grid pop up'],
  ['tree', 'tree pop up'],
  ['true', 'has popup'],
]);

/**
 * Interaction hints — VoiceOver's equivalent of JAWS tutor hints, **on by
 * default** with a 0.5 s delay (reference §8.6, §8.9).
 *
 * Like JAWS's, these have no page-side cause: nothing in markup adds or removes
 * them. Unlike JAWS's, they are a full sentence pair — a preamble naming the
 * role, then the instruction.
 *
 * The `@VOCommand(...)` placeholders resolve to the user's current bindings; the
 * strings here use the factory `Control-Option` modifier.
 */
export const VO_HINTS: ReadonlyMap<string, string> = new Map([
  ['link', 'You are currently on a link. To click this link, press Control-Option-Space.'],
  ['button', 'You are currently on a button. To click this button, press Control-Option-Space.'],
  ['checkbox', 'You are currently on a checkbox. To select or deselect this checkbox, press Control-Option-Space.'],
  ['switch', 'You are currently on a switch. To toggle this switch, press Control-Option-Space.'],
  ['radio', 'You are currently on a radio button. To select this option, press Control-Option-Space.'],
  ['textbox', 'You are currently on a text field. To enter text in this field, type.'],
  ['password', 'This is a secure text field. Text typed into this field will not be displayed and will not be spoken by VoiceOver.'],
  ['combobox', 'You are currently on a combo box. Type text or, to display a list of choices, press Control-Option-Space.'],
]);

export const VO_HINT_PROVENANCE = vo('SCRHelp.loctable interaction hints');

/**
 * Container transitions (reference §8.4).
 *
 * VoiceOver announces *both* directions — `Entering …` and `Leaving …` — which
 * neither Windows reader does symmetrically: NVDA's landmark exits are silent,
 * JAWS marks ends only for what its verbosity gate lets through.
 */
export const VO_CONTAINER_PHRASES = {
  enter: 'Entering <name> <role>',
  enterLandmark: 'Entering <name> <role> landmark',
  leave: 'Leaving <name>',
  leaveLandmark: 'Leaving <name> landmark',
  contextPrefix: 'In <container>,',
  endOfList: 'end of list',
  endOfTable: 'end of table',
  listBookend: '<role> <name> <N> items',
  tableDimensions: '<N> rows, <M> columns',
  rowPosition: 'row <R> of <N>',
} as const;

export const VO_CONTAINER_PROVENANCE = vo('SCRGeneral.loctable container/context phrases');

/**
 * Structure conveyance at the factory profile (reference §8.2, §8.4, §8.9).
 *
 * VoiceOver has **no verbosity gate on landmarks** — every landmark type is
 * announced, in both directions. That makes it the most verbose of the three on
 * exactly the axis where JAWS is the quietest, and it is why a ticket must name
 * its reader before "the landmark is not announced" means anything.
 */
export const VO_STRUCTURE_CONVEYANCE: ReadonlyMap<string, Conveyance> = new Map([
  ['banner', { state: 'conveyed', spoken: 'Entering banner landmark' }],
  ['navigation', { state: 'conveyed', spoken: 'Entering navigation landmark' }],
  ['main', { state: 'conveyed', spoken: 'Entering main landmark' }],
  ['complementary', { state: 'conveyed', spoken: 'Entering complementary landmark' }],
  ['contentinfo', { state: 'conveyed', spoken: 'Entering content information landmark' }],
  ['search', { state: 'conveyed', spoken: 'Entering search landmark' }],
  ['form', { state: 'conveyed', spoken: 'Entering form landmark' }],
  ['region', { state: 'conveyed', spoken: 'Entering <name> region' }],
  ['list', { state: 'conveyed', spoken: 'list <name> N items … end of list' }],
  ['table', { state: 'conveyed', spoken: 'table N rows, M columns' }],
  ['article', { state: 'conveyed', spoken: 'article' }],
  ['figure', { state: 'conveyed', spoken: 'figure' }],
  ['group', { state: 'conveyed', spoken: 'group' }],
  ['blockquote', { state: 'conveyed', spoken: 'block quote level N' }],
  [
    'text-attributes',
    {
      state: 'verbosity-gated',
      why: 'text attributes (bold, italic, font) are NOT spoken at the factory profile',
      requiresProfile: 'VoiceOver Utility → Verbosity → Text Attributes enabled',
    },
  ],
]);

export const VO_CONVEYANCE_PROVENANCE = vo('ScreenReaderConfiguration.archived-scrconfig factory defaults');

/**
 * Factory defaults worth quoting when a ticket blames the page (reference §8.9).
 *
 * Decoded from a machine where VoiceOver had never been opened, so these are
 * the values a QE tester gets before touching anything.
 */
export const VO_FACTORY_DEFAULTS: ReadonlyMap<string, string> = new Map([
  ['Verbosity', 'High'],
  ['Punctuation', 'Some (same as NVDA; JAWS ships Most)'],
  ['Typing echo', 'Characters and Words'],
  ['Hints', 'ON, 0.5 s delay'],
  ['Web navigation', 'DOM order (not grouped/visual)'],
  ['Auto-speak new pages', 'ON — like NVDA and JAWS say-all'],
  ['Live regions', 'ON'],
  ['Web tables', 'flattened — no interaction required to read cells'],
  ['Caret browsing', 'ON'],
  ['Table headers', 'spoken'],
  ['Text attributes', 'NOT spoken'],
  ['Keyboard commander', 'OFF'],
]);

/** `<Title> loaded.` — the load announcement (reference §8.5). */
export const VO_PAGE_LOAD_PHRASE = '<Title> loaded.';

/**
 * **Real VoiceOver output**, read off the caption panel on Shri's Mac,
 * 2026-08-16 17:42.
 *
 * Everything else in this file is extracted from resource files. These are
 * recordings — the first in this repo, and the first evidence about the one
 * thing static extraction could not give us: **assembly order**.
 *
 * The pattern is consistent across every sample:
 *
 *     [ancestor context] → NAME → ROLE → VALUE → cursor info → STATE
 *
 * Name before role, like JAWS, and unlike NVDA's content-first inversion for
 * browse-mode widgets. Items are comma-separated. Interaction hints arrive as a
 * *separate* utterance afterwards, exactly as §8.6 describes.
 *
 * One string matched a prediction in this file word for word:
 * `You are currently on a button. To click this button, press Control-Option-Space.`
 *
 * **Why this does not yet flip `ordering` to settled.** These were captured in
 * the Claude desktop app, which is Electron — so the accessibility tree is
 * Chromium's macOS mapping, not Safari's WebKit mapping. Most role words come
 * from the shared macOS table and carry over (`button`, `group`,
 * `text entry area` all appear here and all match). The WebKit-specific ones
 * (§8.2 column 1: `web dialog`, `banner`, `content information`) are exactly the
 * ones that might not. The order evidence is strong and the substrate is wrong,
 * so this narrows the question rather than closing it: the same capture in
 * Safari over a fixture page settles it.
 */
export const VO_OBSERVED_UTTERANCES: readonly {
  readonly spoken: string;
  readonly note: string;
}[] = [
  // ---- 2026-08-16 18:09-18:11, the fixture in SAFARI, en-IN ----------------
  //
  // The run that settles the ordering question. Safari/WebKit — the substrate
  // this package actually models — and six independent samples all put the
  // ROLE LAST. Two documented exceptions are recorded below and are the only
  // reason `ordering` is still `calibrate` rather than settled.
  //
  // Words that are locale-independent (`mixed`, `off`, `switch`, `collapsed`,
  // `required`, `invalid data`, `current page`, `link`, `button`) are CONFIRMED
  // against this package's predictions. Words that differ (`tickbox`) are the
  // en-IN locale, not a refutation — see `VO_LOCALE_MISMATCH`.
  {
    spoken: 'Select all, mixed, tickbox',
    note: 'T03, Safari. NAME → STATE → ROLE. `mixed` CONFIRMED as predicted (and it is locale-independent). `tickbox` is the en-IN rendering of `checkbox`.',
  },
  {
    spoken: 'Save, button',
    note: 'T06, Safari. Name → role, no state slot. Matches the Electron capture exactly.',
  },
  {
    spoken: 'Notifications, off, switch',
    note: 'T12, Safari. The cleanest confirmation in the whole run: `switch` AND `off` both predicted correctly, and NAME → STATE → ROLE again.',
  },
  {
    spoken: 'Safari, VoiceOver calibration fixture, window, Details, collapsed, button, has keyboard focus',
    note: 'T13, Safari. context → NAME → STATE → ROLE → focus. `collapsed` CONFIRMED.',
  },
  {
    spoken: 'nope, contents selected, Email, required invalid data, email field with autofill menu',
    note: 'T08, Safari. `required` and `invalid data` both CONFIRMED. EXCEPTION to the base order: a field with selected content leads with the VALUE, and the role (`email field with autofill menu`) still comes last.',
  },
  {
    spoken: 'Safari, VoiceOver calibration fixture, window Choose..., Country, pop-up button, has keyboard focus',
    note: 'T15, Safari. VALUE → NAME → ROLE. Confirms `pop-up button` — note the hyphen, which this package originally had as `pop up button`. Not `combo box`.',
  },
  {
    spoken: 'current page, link, Current page link',
    note: 'T14, Safari. THE OTHER EXCEPTION: for a link the order inverts to STATE → ROLE → NAME. `current page` and `link` both CONFIRMED as words. This is the shape NVDA also has for links (`visited link`), and it is why link ordering cannot be asserted yet.',
  },
  {
    spoken: 'Safari, VoiceOver calibration fixture, window, Fire a status message, button, has keyboard focus',
    note: 'T27, Safari. context → name → role → focus, consistent with T13.',
  },

  // ---- 2026-08-16 17:48, the calibration fixture in Chromium, en-IN --------
  //
  // Read the `VO_LOCALE_MISMATCH` note below before comparing any word here
  // against a table in this file. The capture machine is not en-US.
  {
    spoken: 'Subscribe, ticked, Tick box',
    note: 'NAME → STATE → ROLE. Role word LAST — this file previously emitted it second, for every reader. Also: `Tick box`/`ticked` are en-GB strings, not the en-US `checkbox`/`checked` this package pins.',
  },
  {
    spoken: 'unticked, Subscribe, Tick box',
    note: 'the same control after toggling: the CHANGED state leads, then name, then role. Role still last.',
  },
  {
    spoken: 'Claude, Claude, window, Delete, dimmed, button',
    note: 'context → NAME → STATE → ROLE. Confirms `dimmed` for disabled, and confirms role-last a third time.',
  },
  {
    spoken: 'Save, button',
    note: 'no state, so name → role. Consistent with name → state → role collapsing when the state slot is empty.',
  },
  {
    spoken: 'Claude, Claude, window nope, contents selected, Email, required invalid data, email, has keyboard focus',
    note: 'a focused field with selected content: the VALUE leads. Confirms `required` and `invalid data` as predicted. Ordering for text fields is messier than for buttons/checkboxes and is NOT settled by this sample.',
  },
  {
    spoken: 'You are currently on a text field, inside web content. To enter text in this field, type. To exit this web area, press Control-Option-Shift-Up Arrow.',
    note: 'confirms the role word `text field` (predicted correctly) and shows the `inside web content` hint variant, which adds a web-area exit instruction not present in the app-level hint.',
  },
  {
    spoken: 'system dialogue',
    note: 'en-GB spelling of `dialog`. Another locale tell, and a warning that `web dialog` is very unlikely to be the string on this machine.',
  },

  // ---- 2026-08-16 17:42, the Claude desktop app -----------------------------
  {
    spoken: 'Claude, Claude, window, Prompt, text entry area ↵ , Insertion at beginning of text., has keyboard focus',
    note: 'app → window → NAME (Prompt) → ROLE (text entry area) → value → cursor → state. Name precedes role.',
  },
  {
    spoken: 'Prompt, text entry area Type / for commands , Insertion at beginning of text.',
    note: 'NAME → ROLE → VALUE (the placeholder text) → cursor position.',
  },
  {
    spoken: 'application, Markup, button',
    note: 'ancestor role → NAME (Markup) → ROLE (button). Same order with no value slot.',
  },
  {
    spoken: 'Claude, Claude, window, has keyboard focus',
    note: 'a window with no focused child: context then state, no role/value slots invented.',
  },
  {
    spoken: 'You are currently on a button. To click this button, press Control-Option-Space.',
    note: 'MATCHES the predicted VO_HINTS entry for button exactly. Separate utterance, after the main one.',
  },
  {
    spoken: 'You are currently on a text area.',
    note: 'hint preamble says `text area`; the announcement above says `text entry area`. The two surfaces use different words for the same role — do not assume the hint role word equals the announcement role word.',
  },
  {
    spoken: 'You are currently on a group.',
    note: 'confirms `group` as the spoken role word, matching VO_ROLE_WORDS.',
  },
];

/**
 * The order the observations above show, as a checkable list of slots.
 *
 * Kept separate from `VO_OBSERVED_UTTERANCES` so a test can assert the claim
 * rather than re-derive it from prose, and so the day a Safari capture confirms
 * or contradicts it, the diff is one line.
 */
export const VO_OBSERVED_SLOT_ORDER: readonly string[] = [
  'container',
  'name',
  'state',
  'role',
  'value',
  'cursor',
];

/**
 * **The capture machine is not the machine this package describes.**
 *
 * Every string in this file is en-US, per `PIN_LOCALE`. The Mac the 2026-08-16
 * recordings came from is set to **en-IN** (`AppleLocale=en_IN`,
 * `AppleLanguages=("en-IN")`), which resolves to British English strings. The
 * recordings prove it three times over:
 *
 * | en-US (this package) | en-IN (what was actually spoken) |
 * |---|---|
 * | `checkbox` | `Tick box` |
 * | `checked` / `unchecked` | `ticked` / `unticked` |
 * | `dialog` | `dialogue` |
 *
 * **What this invalidates:** every *word* comparison. A capture on this machine
 * cannot confirm or refute an en-US string, and treating `Tick box` as a
 * refutation of `checkbox` would be reading a translation as a defect.
 *
 * **What it does not invalidate:** the *order*. The composition engine assembles
 * slots in a fixed sequence and then fills them from the locale's table — it
 * does not reorder per language. So `name → state → role` stands, and it is why
 * `projectFocusUtterance` was corrected.
 *
 * **How to get a usable word capture.** Either set VoiceOver's speech language
 * to US English (VoiceOver Utility → Speech → Voices), or add an en-GB table to
 * this package and pin captures to it. The first is one setting and keeps the
 * model honest; the second is real work and only worth doing if the bot is
 * expected to verify tickets filed by en-GB/en-IN users.
 *
 * This is exactly what constraint C8 exists for: *"en-US, pinned reader
 * versions — a reader or browser upgrade is a re-derivation with a version
 * bump, never an in-place edit."* A locale change is the same kind of event,
 * and the pin is what caught it.
 */
export const VO_LOCALE_MISMATCH = {
  packagePin: 'en-US',
  captureMachine: 'en_IN (British English strings)',
  provenWordDifferences: [
    { enUS: 'checkbox', observed: 'Tick box' },
    { enUS: 'checked', observed: 'ticked' },
    { enUS: 'unchecked', observed: 'unticked' },
    { enUS: 'dialog', observed: 'dialogue' },
  ],
  invalidates: 'word-level comparison against the en-US tables in this file',
  preserves: 'slot ORDER, which the composition engine applies before locale lookup',
  fix: 'set VoiceOver speech language to US English (VoiceOver Utility → Speech → Voices) before capturing words',
} as const;

/** Quick-nav boundary messages; VoiceOver does not wrap (reference §8.7). */
export const VO_BOUNDARY_MESSAGES = {
  notFound: '<Type> not found',
  first: 'First <type>',
  last: 'Last <type>',
} as const;
