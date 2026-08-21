/**
 * Focus-utterance projection: accessibility-tree node → what a reader says.
 *
 * This is the layer nothing in the repo currently models. G2b reads the real
 * tree, G4 decides "X is conveyed" from it, G3 runs a DOM-side simulation — but
 * nothing turns tree properties into the sentence a user actually hears, which
 * is the only language accessibility tickets are written in.
 *
 * **What this is not** (constraint C1, and the reason A10 was killed): it is not
 * a second accessibility tree. It consumes the same one tree the gates already
 * read and models only its *rendering* into speech. It has no channel by which
 * it can produce or upgrade a PASS — see `consume.ts`, whose return type has no
 * pass shape at all.
 *
 * **What this is not, second sense**: a recording. Every projection carries the
 * pinned profile it is true at, and every consumer is required to print it. The
 * distinction between "NVDA said this" and "NVDA, at commit 4c2ce75b with
 * default config, would say this" is the whole honesty budget of the package.
 */
import {
  NVDA_CURRENT_WORDS,
  NVDA_HASPOPUP_WORDS,
  NVDA_INHERENTLY_CLICKABLE,
  NVDA_LANDMARK_WORDS,
  NVDA_NOT_CHECKED_ROLES,
  NVDA_POSITIVE_SELECTED_DROPPED_ON,
  NVDA_READONLY_KEPT_ON,
  NVDA_ROLE_PROVENANCE,
  NVDA_ROLE_WORDS,
  NVDA_SELECTABLE_ROLES,
  NVDA_SILENT_ROLES_ON_FOCUS,
  NVDA_SILENT_VALUE_ROLES,
  NVDA_STATE_PROVENANCE,
  NVDA_STATE_WORDS,
  NVDA_SWITCH_WORDS,
  type StateWords,
} from './data/nvda.js';
import {
  JAWS_BLANK_PROVENANCE,
  JAWS_CURRENT_WORDS,
  JAWS_LANDMARK_WORDS,
  JAWS_ROLE_PROVENANCE,
  JAWS_ROLE_WORDS,
  JAWS_SLIDER_ORIENTATION_WORDS,
  JAWS_WEB_OBSERVED_PROVENANCE,
  JAWS_WEB_OBSERVED_ROLE_WORDS,
  JAWS_SORT_WORDS,
  JAWS_STATE_PROVENANCE,
  JAWS_STATE_WORDS,
  JAWS_SWITCH_WORDS,
  JAWS_TUTOR_HINTS,
  JAWS_TUTOR_PROVENANCE,
  jawsHeadingWord,
} from './data/jaws.js';
import {
  VO_CURRENT_WORDS,
  VO_HASPOPUP_WORDS,
  VO_HINTS,
  VO_HINT_PROVENANCE,
  VO_LANDMARK_WORDS,
  VO_ROLE_PROVENANCE,
  VO_ROLE_WORDS,
  VO_STATE_PROVENANCE,
  VO_STATE_WORDS,
  VO_SWITCH_WORDS,
} from './data/voiceover.js';
import { NEEDS_VO_ORDER_CALIBRATION, PROFILE, SETTLED } from './pins.js';
import type {
  AxNodeFacts,
  Lookup,
  Provenance,
  Reader,
  StateFact,
  UtteranceItem,
  UtteranceProjection,
  UtteranceSlot,
} from './types.js';
import { known, unknown } from './types.js';

/**
 * Order in which NVDA emits states (reference §4.2 — "positive then negative,
 * each list ordered by enum value").
 *
 * A declared array rather than the map's insertion order, because relying on
 * `Map` iteration order for a semantic guarantee is the kind of coupling that
 * silently breaks when someone alphabetises the table. The worked example
 * `Search  edit  required  invalid entry  type query` pins `required` before
 * `invalid entry`, and the round-trip test would go red if this moved.
 */
const NVDA_STATE_ORDER: readonly StateFact['kind'][] = [
  'disabled',
  'selected',
  'busy',
  'pressed',
  'checked',
  'readonly',
  'expanded',
  'visited',
  'haspopup',
  'required',
  'invalid',
  'modal',
  'autocomplete',
  'multiline',
  'clickable',
  'sort',
  'samePage',
  'multiSelectable',
];

/** JAWS speaks name → role → state → value; within states the engine table's bit order. */
const JAWS_STATE_ORDER: readonly StateFact['kind'][] = NVDA_STATE_ORDER;

function item(slot: UtteranceSlot, text: string, provenance: Provenance): UtteranceItem {
  return { slot, text, provenance };
}

/** Roles NVDA treats as text-entry widgets, where an empty value speaks the placeholder. */
const TEXT_ENTRY_ROLES: ReadonlySet<string> = new Set(['textbox', 'searchbox', 'password', 'combobox']);

function norm(role: string): string {
  return role.trim().toLowerCase().replace(/[\s_-]/g, '');
}

/**
 * Build a `StateFact` from an ARIA attribute and its value.
 *
 * Returns a `Lookup` rather than `StateFact | undefined` so an unrecognised
 * attribute cannot be quietly dropped on the floor: the caller has to decide
 * what an unknown state means, and in every consumer here it means the
 * projection is incomplete and the verdict abstains.
 */
export function stateFromAria(attribute: string, value: string): Lookup<StateFact> {
  const attr = attribute.trim().toLowerCase();
  const v = value.trim().toLowerCase();
  const tri = (kind: 'checked' | 'pressed'): Lookup<StateFact> => {
    if (v === 'mixed') return known({ kind, value: 'mixed' } as StateFact, NVDA_STATE_PROVENANCE);
    if (v === 'true') return known({ kind, value: true } as StateFact, NVDA_STATE_PROVENANCE);
    if (v === 'false') return known({ kind, value: false } as StateFact, NVDA_STATE_PROVENANCE);
    return unknown(`${attr}="${value}"`, `${attr} accepts true, false or mixed`);
  };

  switch (attr) {
    case 'aria-checked':
      return tri('checked');
    case 'aria-pressed':
      return tri('pressed');
    case 'aria-selected':
      if (v === 'true') return known({ kind: 'selected', value: true }, NVDA_STATE_PROVENANCE);
      if (v === 'false') return known({ kind: 'selected', value: false }, NVDA_STATE_PROVENANCE);
      return unknown(`${attr}="${value}"`, 'aria-selected accepts true or false');
    case 'aria-expanded':
      if (v === 'true') return known({ kind: 'expanded', value: true }, NVDA_STATE_PROVENANCE);
      if (v === 'false') return known({ kind: 'expanded', value: false }, NVDA_STATE_PROVENANCE);
      return unknown(`${attr}="${value}"`, 'aria-expanded accepts true or false');
    case 'aria-required':
    case 'required':
      return v === 'false'
        ? unknown(`${attr}="${value}"`, 'a false required state produces no utterance item')
        : known({ kind: 'required', value: true }, NVDA_STATE_PROVENANCE);
    case 'aria-invalid':
      return v === 'false' || v === ''
        ? unknown(`${attr}="${value}"`, 'a false invalid state produces no utterance item')
        : known({ kind: 'invalid', value: true }, NVDA_STATE_PROVENANCE);
    case 'aria-disabled':
    case 'disabled':
      return known({ kind: 'disabled', value: true }, NVDA_STATE_PROVENANCE);
    case 'aria-readonly':
    case 'readonly':
      return known({ kind: 'readonly', value: true }, NVDA_STATE_PROVENANCE);
    case 'aria-modal':
      return known({ kind: 'modal', value: true }, NVDA_STATE_PROVENANCE);
    case 'aria-multiline':
      return known({ kind: 'multiline', value: true }, NVDA_STATE_PROVENANCE);
    case 'aria-multiselectable':
      return known({ kind: 'multiSelectable', value: true }, NVDA_STATE_PROVENANCE);
    case 'aria-busy':
      return known({ kind: 'busy', value: true }, NVDA_STATE_PROVENANCE);
    case 'aria-haspopup': {
      const token = v === '' ? 'true' : v;
      if (token === 'true' || token === 'menu' || token === 'dialog' || token === 'grid' || token === 'listbox' || token === 'tree') {
        return known({ kind: 'haspopup', value: token }, NVDA_STATE_PROVENANCE);
      }
      return unknown(`${attr}="${value}"`, 'unrecognised aria-haspopup token');
    }
    case 'aria-sort':
      if (v === 'ascending' || v === 'descending' || v === 'other') {
        return known({ kind: 'sort', value: v }, NVDA_STATE_PROVENANCE);
      }
      return v === 'none'
        ? unknown(`${attr}="${value}"`, 'aria-sort="none" produces no utterance item')
        : unknown(`${attr}="${value}"`, 'unrecognised aria-sort token');
    default:
      return unknown(`${attr}="${value}"`, 'not a state this vocabulary models');
  }
}

/**
 * Which states survive the reader's filters (reference §4.3).
 *
 * Filtering is where most "the reader does not announce X" tickets actually
 * live, so each dropped state is dropped for a *named* reason rather than by an
 * unexplained condition.
 */
function keepState(state: StateFact, facts: AxNodeFacts, reader: Reader): boolean {
  const role = norm(facts.role);
  switch (state.kind) {
    case 'checked':
      // `not checked` only on genuinely checkable roles, and never alongside mixed.
      return state.value === false ? NVDA_NOT_CHECKED_ROLES.has(role) || role === 'switch' : true;
    case 'pressed':
      // `not pressed` is toggle-buttons-only, and a checkbox drops `pressed`
      // in *both* polarities — `_processPositiveStates` discards it outright
      // for `Role.CHECKBOX`, because a checkbox that reports pressed is
      // reporting the same fact twice.
      if (reader === 'nvda' && role === 'checkbox') return false;
      return state.value === false ? role === 'togglebutton' : true;
    case 'selected':
      // RECHECK 2026-08-20. This branch previously returned
      // `facts.multiSelectionActive` for both polarities, on the reference's
      // claim that NVDA speaks `selected`/`not selected` only while a
      // multi-selection exists. NVDA's source contains no such condition, and
      // the config flag that *sounds* like it (`reportMultiSelect`) governs
      // something else entirely: whether the `multi-select` word is spoken.
      //
      // The real rules are two different rules over two different role sets:
      if (state.value) {
        // Positive: dropped where the node is selectable and focus already
        // implies selection, so saying it adds nothing.
        return !(reader === 'nvda' && facts.selectable && NVDA_POSITIVE_SELECTED_DROPPED_ON.has(role));
      }
      // Negative: the role must be one NVDA lists, and the browser must mark
      // the node both selectable and focusable. The focusable half is what
      // separates an ARIA grid cell (announces "not selected") from a plain
      // `<table>` cell (silent) — NVDA's own comment names that case.
      //
      // The fourth condition, `reason == FOCUS`, is satisfied by construction:
      // this function only ever projects a focus utterance.
      return NVDA_SELECTABLE_ROLES.has(role) && facts.selectable && facts.focusable;
    case 'readonly':
      // Documents are implicitly read-only, so the state is noise everywhere else.
      return NVDA_READONLY_KEPT_ON.has(role);
    case 'visited':
      return role === 'link';
    case 'samePage':
      // `State.INTERNAL_LINK` is discarded alongside `VISITED` for any role
      // that is not a link — same two lines of `_processPositiveStates`. It was
      // gated for `visited` and not for its twin.
      return role === 'link';
    case 'multiSelectable':
      // `reportMultiSelect` ships false, so NVDA discards this before speech.
      // Not a page-side property at the pinned profile — see
      // `NVDA_DEFAULT_SUPPRESSED['multi-select']`.
      return reader !== 'nvda';
    case 'expanded':
      // A submenu's expanded-ness is suppressed: NVDA discards both `EXPANDED`
      // and `COLLAPSED` on a `MENUITEM` that has a popup, on the grounds that
      // the user does not care. A ticket asking for it cannot be satisfied by
      // changing the page.
      if (reader === 'nvda' && role === 'menuitem') {
        return !facts.states.some((s) => s.kind === 'haspopup');
      }
      return true;
    case 'clickable':
      // Suppressed on inherently-clickable roles: a link never says `clickable`,
      // plain text with a click handler does. That asymmetry is the whole
      // diagnostic value of the token.
      return !NVDA_INHERENTLY_CLICKABLE.has(role);
    case 'haspopup':
      // Implied on a combo box, so saying it would be redundant.
      return role !== 'combobox';
    default:
      return true;
  }
}

/** The per-reader vocabulary bundle, selected once instead of sniffed per call. */
function vocabulary(reader: Reader): {
  readonly states: ReadonlyMap<StateFact['kind'], StateWords>;
  readonly switchWords: StateWords;
  readonly provenance: typeof NVDA_STATE_PROVENANCE;
} {
  switch (reader) {
    case 'nvda':
      return { states: NVDA_STATE_WORDS, switchWords: NVDA_SWITCH_WORDS, provenance: NVDA_STATE_PROVENANCE };
    case 'jaws':
      return { states: JAWS_STATE_WORDS, switchWords: JAWS_SWITCH_WORDS, provenance: JAWS_STATE_PROVENANCE };
    case 'voiceover':
      return { states: VO_STATE_WORDS, switchWords: VO_SWITCH_WORDS, provenance: VO_STATE_PROVENANCE };
  }
}

function stateWord(state: StateFact, facts: AxNodeFacts, reader: Reader): string | null {
  const role = norm(facts.role);
  const { states, switchWords } = vocabulary(reader);
  // A switch's checked-ness is a different word in every reader, and in none of
  // them is it "checked" — this override is role-conditioned, so it cannot live
  // in the state table without teaching that table about roles.
  const words = state.kind === 'checked' && role === 'switch' ? switchWords : states.get(state.kind);
  if (!words) return null;
  switch (state.kind) {
    case 'checked':
    case 'pressed':
      if (state.value === 'mixed') return words.mixed;
      return state.value ? words.positive : words.negative;
    case 'selected':
    case 'expanded':
      return state.value ? words.positive : words.negative;
    case 'haspopup':
      if (reader === 'nvda') return NVDA_HASPOPUP_WORDS.get(state.value) ?? words.positive;
      if (reader === 'voiceover') return VO_HASPOPUP_WORDS.get(state.value) ?? words.positive;
      return words.positive;
    case 'sort':
      if (reader === 'nvda') return `sorted ${state.value === 'other' ? '' : state.value}`.trim();
      // `?? null`, never `?? words.positive`. JAWS ships no word for
      // aria-sort="other" (`JAWS_REFUTED_BY_ARTIFACTS`), and defaulting to the
      // positive word made an unknown sort direction render as `Sorted
      // Ascending` — a confident wrong word, which is worse than silence and is
      // this repo's most-paid-for defect shape.
      if (reader === 'jaws') return JAWS_SORT_WORDS.get(state.value) ?? null;
      // VoiceOver has only sort up / sort down — no word for "sorted, direction
      // unspecified", so aria-sort="other" has no VoiceOver rendering at all.
      return state.value === 'ascending' ? 'sort up' : state.value === 'descending' ? 'sort down' : null;
    default:
      return words.positive;
  }
}

interface Gap {
  readonly query: string;
  readonly reason: string;
}

/**
 * The role word, honouring `aria-roledescription` (which replaces it entirely)
 * and landmark phrasing (`<word> landmark` for NVDA).
 */
function roleProvenance(reader: Reader): typeof NVDA_ROLE_PROVENANCE {
  switch (reader) {
    case 'nvda':
      return NVDA_ROLE_PROVENANCE;
    case 'jaws':
      return JAWS_ROLE_PROVENANCE;
    case 'voiceover':
      return VO_ROLE_PROVENANCE;
  }
}

function roleWord(reader: Reader, facts: AxNodeFacts): Lookup<string> {
  const role = norm(facts.role);
  const prov = roleProvenance(reader);
  if (facts.roleDescription !== null && facts.roleDescription !== '') {
    // aria-roledescription replaces the role word verbatim in all three readers
    // — one of the few behaviours they genuinely agree on.
    return known(facts.roleDescription, prov);
  }
  if (role === 'heading') {
    // Reference §9: NVDA emits `heading` and a separate `level N` item; JAWS and
    // VoiceOver both fold them into one phrase. Two different segment
    // structures for the most common structural element on the web, which is
    // why a heading assertion must never be written verbatim across readers.
    if (reader === 'nvda') return known('heading', prov);
    return known(facts.level === null ? 'heading' : `heading level ${facts.level}`, prov);
  }
  switch (reader) {
    case 'nvda': {
      const landmark = NVDA_LANDMARK_WORDS.get(role);
      if (landmark) return known(`${landmark} landmark`, prov);
      const word = NVDA_ROLE_WORDS.get(role);
      return word === undefined
        ? unknown(`role=${facts.role}`, 'no NVDA role word is recorded for this role')
        : known(word, prov);
    }
    case 'jaws': {
      const landmark = JAWS_LANDMARK_WORDS.get(role);
      if (landmark) return known(landmark, prov);
      // Heard beats read. `JAWS_ROLE_WORDS` mirrors the shipped control-type
      // table faithfully, but for three roles that table holds two candidate
      // strings and does not say which the web path uses — and M1's recordings
      // showed the index we picked was the wrong one each time. Where a word
      // has actually been heard, it wins over the one we inferred.
      if (role === 'slider') {
        // No bare `Slider` exists on the web path, so there is nothing safe to
        // fall back to. Anything that is not one of the two known orientations
        // abstains — including `undefined`, which is reachable because the test
        // tree is not typechecked and a caller in JS is not either. Checking
        // `=== null` alone would let `undefined` fall through to the very word
        // this finding removed.
        if (facts.orientation !== 'horizontal' && facts.orientation !== 'vertical') {
          return unknown(
            `role=${facts.role}`,
            'JAWS names a slider by orientation (`left right slider` / `up down slider`) and ' +
              'never says a bare `Slider` on the web; aria-orientation was not resolved',
          );
        }
        const oriented = JAWS_SLIDER_ORIENTATION_WORDS.get(facts.orientation);
        if (oriented !== undefined) return known(oriented, JAWS_WEB_OBSERVED_PROVENANCE);
      }
      const observed = JAWS_WEB_OBSERVED_ROLE_WORDS.get(role);
      if (observed !== undefined) return known(observed, JAWS_WEB_OBSERVED_PROVENANCE);
      const word = JAWS_ROLE_WORDS.get(role);
      return word === undefined
        ? unknown(`role=${facts.role}`, 'no JAWS role word is recorded for this role')
        : known(word, prov);
    }
    case 'voiceover': {
      const landmark = VO_LANDMARK_WORDS.get(role);
      if (landmark) return known(landmark, prov);
      const word = VO_ROLE_WORDS.get(role);
      return word === undefined
        ? unknown(`role=${facts.role}`, 'no VoiceOver role word is recorded for this role')
        : known(word, prov);
    }
  }
}

/** `jawsHeadingWord` is kept for the buffer/line-reading path, which is not this one. */
void jawsHeadingWord;

/**
 * Project the utterance a reader produces when focus lands on this element.
 *
 * NVDA's slot order is reference §3.1/§3.2; JAWS's is §7.2. They genuinely
 * differ — JAWS is always name→role→state, NVDA inverts to content-first for
 * several widget classes in browse mode — so this is two orderings over one
 * vocabulary, not one ordering with a switch.
 */
export function projectFocusUtterance(reader: Reader, facts: AxNodeFacts): UtteranceProjection {
  const items: UtteranceItem[] = [];
  const gaps: Gap[] = [];
  const role = norm(facts.role);
  const profile = PROFILE[reader];

  // ---- 1. name --------------------------------------------------------------
  if (facts.name !== '') {
    items.push(item('name', facts.name, reader === 'nvda' ? NVDA_ROLE_PROVENANCE : JAWS_ROLE_PROVENANCE));
  }

  // ---- 2. role --------------------------------------------------------------
  //
  // Computed here, but PUSHED at different points per reader. NVDA and JAWS put
  // the role word before the states; **VoiceOver puts it last**, after them.
  //
  // That is not a guess. It was read off VoiceOver's own caption panel on
  // 2026-08-16 (see `VO_OBSERVED_UTTERANCES`), which produced three clean
  // samples in a row: `Subscribe, ticked, Tick box`, `unticked, Subscribe,
  // Tick box`, `Delete, dimmed, button`. Name, then state, then role — every
  // time. This module previously emitted role-before-state for all three
  // readers, which no recording supports.
  const rw = roleWord(reader, facts);
  let roleItem: UtteranceItem | null = null;
  if (!rw.known) {
    gaps.push({ query: rw.query, reason: rw.reason });
  } else {
    // NVDA drops the role word for `silentRolesOnFocus` roles that carry a name
    // or a value — the reason arrowing a list does not say "list item" every
    // time. JAWS has no equivalent suppression: name-before-role, always.
    const silent =
      reader === 'nvda' &&
      NVDA_SILENT_ROLES_ON_FOCUS.has(role) &&
      (facts.name !== '' || (facts.value !== null && facts.value !== ''));
    if (!silent) roleItem = item('role', rw.value, rw.provenance);
  }
  if (roleItem !== null && reader !== 'voiceover') items.push(roleItem);

  // ---- 3. states ------------------------------------------------------------
  const order = reader === 'jaws' ? JAWS_STATE_ORDER : NVDA_STATE_ORDER;
  const stateProvenance = vocabulary(reader).provenance;
  const present = [...facts.states].sort(
    (a, b) => order.indexOf(a.kind) - order.indexOf(b.kind),
  );
  for (const state of present) {
    if (order.indexOf(state.kind) === -1) {
      // An unordered state is a hole in the model, not a state to append at the
      // end. `indexOf` returning -1 and being used as a rank is precisely the
      // `severityRank` defect this repo has already paid for.
      gaps.push({ query: state.kind, reason: 'this state has no recorded position in the utterance order' });
      continue;
    }
    if (!keepState(state, facts, reader)) continue;
    const word = stateWord(state, facts, reader);
    if (word === null) {
      gaps.push({ query: state.kind, reason: `no ${reader} spoken form is recorded for this state in this polarity` });
      continue;
    }
    items.push(item('state', word, stateProvenance));
  }

  // VoiceOver's role word lands here, after the states — see the note at slot 2.
  if (roleItem !== null && reader === 'voiceover') items.push(roleItem);

  // ---- 4. value, or the placeholder standing in for an empty one -------------
  const valueSuppressed = reader === 'nvda' && NVDA_SILENT_VALUE_ROLES.has(role);
  if (!valueSuppressed) {
    if (facts.value !== null && facts.value !== '') {
      items.push(item('value', facts.value, stateProvenance));
    } else if (TEXT_ENTRY_ROLES.has(role)) {
      // An empty text widget. NVDA speaks the placeholder in the value slot.
      //
      // JAWS *may* say `blank` first — its script path codes one and its shipped
      // config disables it, and the two have never been reconciled. That is a
      // ship conflict, not a research gap: no amount of re-reading artifacts
      // settles it, so the item is emitted with calibrate-level confidence and
      // cannot support an accusation until someone runs JAWS.
      //
      // VoiceOver has `blank` and `empty` in its state table but the conditions
      // are not in the extraction, so it is omitted rather than guessed —
      // omitting costs coverage, guessing costs a false FAIL on correct markup.
      if (reader === 'jaws') items.push(item('value', 'blank', JAWS_BLANK_PROVENANCE));
      if (facts.placeholder !== null && facts.placeholder !== '') {
        items.push(item('placeholder', facts.placeholder, stateProvenance));
      }
    }
  }

  // ---- 5. description -------------------------------------------------------
  if (facts.description !== null && facts.description !== '') {
    items.push(item('description', facts.description, stateProvenance));
  }

  if (reader === 'nvda') {
    // ---- NVDA tail: shortcut → current → position → level → error -----------
    if (facts.keyShortcuts !== null && facts.keyShortcuts !== '') {
      items.push(item('shortcut', facts.keyShortcuts, NVDA_STATE_PROVENANCE));
    }
    if (facts.current !== null && facts.current !== '') {
      // Unknown aria-current values fall back to `current` — documented reader
      // behavior, so this is a known outcome and not a gap.
      items.push(item('current', NVDA_CURRENT_WORDS.get(facts.current.toLowerCase()) ?? 'current', NVDA_STATE_PROVENANCE));
    }
    if (facts.posInSet !== null && facts.setSize !== null) {
      items.push(item('position', `${facts.posInSet} of ${facts.setSize}`, NVDA_STATE_PROVENANCE));
    }
    if (facts.level !== null) {
      items.push(item('level', `level ${facts.level}`, NVDA_STATE_PROVENANCE));
    }
    if (facts.errorMessage !== null && facts.errorMessage !== '') {
      // Spoken last, and only when the element actually carries `invalid entry`.
      const invalid = facts.states.some((s) => s.kind === 'invalid');
      if (invalid) items.push(item('error', facts.errorMessage, NVDA_STATE_PROVENANCE));
    }
  } else if (reader === 'jaws') {
    // ---- JAWS tail: position → tutor hint → access key ----------------------
    if (facts.current !== null && facts.current !== '') {
      items.push(item('current', JAWS_CURRENT_WORDS.get(facts.current.toLowerCase()) ?? 'Current', JAWS_STATE_PROVENANCE));
    }
    if (facts.posInSet !== null && facts.setSize !== null) {
      items.push(item('position', `${facts.posInSet} of ${facts.setSize}`, JAWS_STATE_PROVENANCE));
    }
    const hint = JAWS_TUTOR_HINTS.get(role);
    if (hint !== undefined) items.push(item('tutor', hint, JAWS_TUTOR_PROVENANCE));
    if (facts.keyShortcuts !== null && facts.keyShortcuts !== '') {
      items.push(item('shortcut', facts.keyShortcuts, JAWS_STATE_PROVENANCE));
    }
  } else {
    // ---- VoiceOver: the words, in NO claimed order --------------------------
    //
    // These items are emitted in a stable, readable sequence purely so the
    // output is deterministic — it is NOT a prediction of what VoiceOver says
    // first. The assembly engine is in the dyld shared cache and was not read.
    // The `ordering` field below is the load-bearing part, and
    // `renderForEvidence` refuses to join these into a sentence.
    if (facts.current !== null && facts.current !== '') {
      items.push(item('current', VO_CURRENT_WORDS.get(facts.current.toLowerCase()) ?? 'current item', VO_STATE_PROVENANCE));
    }
    if (facts.posInSet !== null && facts.setSize !== null) {
      items.push(item('position', `${facts.posInSet} of ${facts.setSize}`, VO_STATE_PROVENANCE));
    }
    // Hints are ON at the factory profile with a 0.5 s delay, and like JAWS
    // tutor hints they have no page-side cause whatsoever.
    const hint = VO_HINTS.get(role);
    if (hint !== undefined) items.push(item('tutor', hint, VO_HINT_PROVENANCE));
  }

  // VoiceOver's words are as settled as anyone's; its ORDER is not knowable
  // from static extraction. Completeness and ordering are separate claims and
  // this is the case that proves it — a projection can be entirely correct and
  // still have no sequence.
  const ordering = reader === 'voiceover' ? NEEDS_VO_ORDER_CALIBRATION : SETTLED;

  return gaps.length === 0
    ? { complete: true, reader, profile, items, ordering }
    : { complete: false, reader, profile, items, ordering, gaps };
}

/**
 * Render a projection as a single string, for **evidence only**.
 *
 * NVDA joins utterance items with two spaces (`CHUNK_SEPARATOR`, reference
 * §3.6) — that separator is [SRC]. JAWS's final synth-stream separator is not
 * in the extraction, so the JAWS rendering here is a readable approximation and
 * nothing may assert against it.
 *
 * The reference is explicit on this point and NVDA's own tests follow it:
 * **canonical assertions compare the item list, not a flat string.** Use
 * `projection.items` for anything that decides something.
 */
export function renderForEvidence(projection: UtteranceProjection): string {
  const texts = projection.items.map((i) => i.text);
  if (projection.ordering.level === 'calibrate') {
    // Refusing to render a sentence is the whole job here. Joining VoiceOver's
    // words with spaces would produce something that looks exactly like a
    // transcript and is an invented sequence — the failure mode this package
    // exists to prevent, in the reader QE actually uses.
    return texts.length === 0 ? '' : `{ ${texts.join(' · ')} } (order not calibrated)`;
  }
  // NVDA joins items with two spaces (CHUNK_SEPARATOR, reference §3.6) — [SRC].
  // JAWS's final synth separator is not in the extraction, so its rendering is a
  // readable approximation and nothing may assert against the joined string.
  const sep = projection.reader === 'nvda' ? '  ' : ', ';
  return texts.join(sep);
}
