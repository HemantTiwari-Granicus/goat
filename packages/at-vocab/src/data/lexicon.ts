/**
 * The ticket-phrase lexicon: spoken token ↔ accessibility-tree property.
 *
 * Real tickets quote reader output — "JAWS reads the button as blank", "NVDA
 * says clickable twice", "it doesn't announce the footer". This table is the
 * deterministic reverse map from that language into a property the gates can
 * actually look at.
 *
 * **It is a dictionary keyed by exact string.** That is not a limitation, it is
 * the rule: no RAG, no vector store, no embeddings (CLAUDE.md). Similarity
 * search would also make the eval non-reproducible, which is worse than missing
 * a phrasing.
 */
import type { Reader } from '../types.js';

/**
 * What a spoken token means.
 *
 * `defaultProfileNote` is the field that earns the package its keep. When it is
 * populated, the quoted behavior is *the reader working as designed* and a
 * page-side fix would be a wrong PR — so the entry is evidence for an
 * abstention, not a starting point for a patch.
 */
export interface LexiconEntry {
  /** The exact spoken token, normalised to lower case. */
  readonly token: string;
  /** Which readers say this. A token unique to one reader identifies the reader. */
  readonly readers: readonly Reader[];
  /**
   * The tree property or markup condition that produces it. This is the string
   * a triage prompt can act on.
   */
  readonly axProperty: string;
  /** Plain-English meaning, for PR and ticket prose. */
  readonly meaning: string;
  /**
   * Set when the token describes **reader default behavior rather than a page
   * defect**. Null means the token maps to a real page-side property.
   *
   * Required rather than optional: `defaultProfileNote?: string` would make
   * "this is a real defect" and "nobody filled this in" the same value, and
   * that is the exact defect shape this repo has paid for ten times.
   */
  readonly defaultProfileNote: string | null;
}

function entry(
  token: string,
  readers: readonly Reader[],
  axProperty: string,
  meaning: string,
  defaultProfileNote: string | null = null,
): LexiconEntry {
  return { token, readers, axProperty, meaning, defaultProfileNote };
}

const BOTH: readonly Reader[] = ['nvda', 'jaws'];

/**
 * The lexicon, in the direction tickets are written: spoken → property.
 *
 * Ordered by how often the phrasing shows up in real accessibility tickets, not
 * alphabetically — the top of this list is the working set.
 */
export const LEXICON: readonly LexiconEntry[] = [
  entry('blank', BOTH, 'accessible name is empty', 'the element has no computed accessible name'),
  entry(
    'unlabeled graphic',
    ['jaws'],
    'role=img with no accessible name',
    'an image with no alt text and no aria-label',
  ),
  entry('graphic', BOTH, 'role=img', 'the element is exposed as an image'),
  entry('button', BOTH, 'role=button', 'the element is exposed as a button'),
  entry('link', BOTH, 'role=link', 'the element is exposed as a link'),
  entry('edit', BOTH, 'role=textbox', 'the element is exposed as a text input'),
  entry('check box', BOTH, 'role=checkbox', 'the element is exposed as a checkbox'),
  entry('checked', BOTH, 'aria-checked=true', 'the control is in its checked state'),
  entry('not checked', BOTH, 'aria-checked=false', 'the control is in its unchecked state'),
  entry('half checked', ['nvda'], 'aria-checked=mixed', 'tri-state checkbox in its mixed state'),
  entry('partially checked', ['jaws'], 'aria-checked=mixed', 'tri-state checkbox in its mixed state'),
  entry('pressed', BOTH, 'aria-pressed=true', 'a toggle button in its pressed state'),
  entry('not pressed', ['nvda'], 'aria-pressed=false', 'a toggle button in its unpressed state'),
  entry('expanded', BOTH, 'aria-expanded=true', 'a disclosure control that is open'),
  entry('collapsed', BOTH, 'aria-expanded=false', 'a disclosure control that is closed'),
  entry('required', BOTH, 'aria-required=true or the required attribute', 'the field must be filled in'),
  entry('invalid entry', BOTH, 'aria-invalid=true', 'the field has failed validation'),
  entry('unavailable', ['nvda'], 'disabled / aria-disabled=true', 'the control is disabled'),
  entry('read only', ['nvda'], 'readonly / aria-readonly=true', 'the field cannot be edited'),
  entry('current page', BOTH, 'aria-current="page"', 'this link is the current page'),
  entry('has details', ['nvda'], 'aria-details', 'the element points at an annotation'),
  entry('opens dialog', ['nvda'], 'aria-haspopup="dialog"', 'activating this opens a dialog'),
  entry('submenu', ['nvda'], 'aria-haspopup="menu" or "true"', 'activating this opens a menu'),
  entry('has popup', ['jaws'], 'aria-haspopup (any value)', 'activating this opens a popup'),
  entry('level', BOTH, 'aria-level or heading rank', 'the heading or tree depth'),
  entry('landmark', ['nvda'], 'a landmark role', 'a region of the page with a landmark role'),
  entry('region', BOTH, 'role=region with an accessible name', 'a named region of the page'),
  entry('switch', BOTH, 'role=switch', 'a two-state switch'),
  entry('on', BOTH, 'role=switch with aria-checked=true', 'the switch is on'),
  entry('off', BOTH, 'role=switch with aria-checked=false', 'the switch is off'),
  entry('same page link', ['jaws'], 'href to a fragment in the same document', 'an in-page anchor'),
  entry('send mail link', ['jaws'], 'href starting with mailto:', 'an email link'),
  entry('visited', BOTH, ':visited history state', 'the link has been followed'),
  entry('modal', BOTH, 'aria-modal=true', 'a dialog that traps the reading cursor'),
  entry('alert', BOTH, 'role=alert', 'an assertive live region announced immediately'),
  entry('multi line', BOTH, 'a textarea or aria-multiline=true', 'a multi-line text field'),
  entry('sorted ascending', BOTH, 'aria-sort="ascending"', 'the column is sorted ascending'),

  // ---- tokens that are reader behavior, not page defects ---------------------
  //
  // Everything below carries a `defaultProfileNote`, which routes it to an
  // evidence-carrying abstention instead of a patch.
  entry(
    'clickable',
    ['nvda'],
    'a click handler on a non-interactive element',
    'NVDA announces `clickable` for the outermost clickable layout container',
    'NVDA suppresses `clickable` on inherently-clickable roles, so hearing it means the handler ' +
      'is on a plain element. Announced once per outermost container by design — a report of ' +
      'hearing it "twice" usually means two nested handlers, not a reader bug.',
  ),
  entry(
    'list item',
    ['nvda'],
    'role=listitem',
    'the element is a list item',
    'NVDA drops the role word for list items that have a name (`silentRolesOnFocus`), so ' +
      '"it does not say list item on every item" is NVDA working as designed.',
  ),
  entry(
    'banner',
    BOTH,
    'role=banner or <header> at document scope',
    'the page banner landmark',
    'JAWS is silent about the banner landmark at its shipped Medium virtual-cursor verbosity, ' +
      'even when the tree exposes it correctly. NVDA announces it. A page-side fix for the ' +
      'JAWS report would be a wrong PR.',
  ),
  entry(
    'content information',
    BOTH,
    'role=contentinfo or <footer> at document scope',
    'the page footer landmark',
    'JAWS is silent about contentinfo at its shipped Medium virtual-cursor verbosity. ' +
      'NVDA announces it as `content info landmark`.',
  ),
  entry(
    'complementary information',
    BOTH,
    'role=complementary or <aside>',
    'a supporting region of the page',
    'JAWS is silent about complementary at its shipped Medium virtual-cursor verbosity.',
  ),
  entry(
    'not selected',
    ['nvda'],
    'aria-selected=false',
    'an unselected item in a selectable widget',
    'NVDA speaks `not selected` only while a multi-selection exists, and drops `selected` ' +
      'entirely when the item is the only selected one. A ticket asking for it unconditionally ' +
      'is asking for behavior NVDA does not have.',
  ),
  entry(
    'to activate press enter.',
    ['jaws'],
    'no page-side property — a JAWS tutor hint',
    'JAWS appends an interaction hint after links and buttons',
    'Tutor hints are a JAWS feature with no page-side cause and no NVDA equivalent. Nothing in ' +
      'the markup produces or suppresses them.',
  ),
  entry(
    'out of list',
    ['nvda'],
    'no page-side property — a container exit announcement',
    'NVDA announces leaving a container while line-reading',
    'Exits are skipped entirely on Tab and quick-nav, and landmark exits are always silent. ' +
      'JAWS marks ends instead (`list end`), so the two readers cannot both be asserted here.',
  ),
];

/** Exact-string index, both readers merged. Lower-cased keys. */
const BY_TOKEN = new Map<string, LexiconEntry>();
for (const e of LEXICON) BY_TOKEN.set(e.token.toLowerCase(), e);

export function lexiconEntry(token: string): LexiconEntry | undefined {
  return BY_TOKEN.get(token.trim().toLowerCase());
}

/** Every token that maps to a given tree property — the forward direction. */
export function tokensForProperty(axProperty: string): readonly LexiconEntry[] {
  const needle = axProperty.trim().toLowerCase();
  return LEXICON.filter((e) => e.axProperty.toLowerCase().includes(needle));
}
