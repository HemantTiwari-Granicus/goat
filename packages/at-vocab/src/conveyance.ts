/**
 * Conveyance and cross-reader divergence.
 *
 * Two questions, both of which the verifier currently cannot answer:
 *
 * 1. *Does this property reach the user at all?* — the tree can expose
 *    something perfectly and the reader still say nothing about it. That is the
 *    difference between a page defect and a reader configuration, and getting
 *    it wrong produces the wrong-PR failure mode.
 * 2. *Is this phrasing safe to assert?* — NVDA and JAWS disagree on wording,
 *    ordering and even on which structures exist. An assertion written from one
 *    reader's transcript and run against the other (or against the simulator)
 *    manufactures false FAILs at scale.
 */
import { NVDA_DEFAULTS_PROVENANCE, NVDA_DEFAULT_SUPPRESSED, NVDA_LANDMARK_WORDS } from './data/nvda.js';
import { JAWS_STRUCTURE_CONVEYANCE, JAWS_VERBOSITY_PROVENANCE } from './data/jaws.js';
import { VO_CONVEYANCE_PROVENANCE, VO_STRUCTURE_CONVEYANCE } from './data/voiceover.js';
import { PROFILE } from './pins.js';
import type { AxNodeFacts, Conveyance, Lookup, Reader } from './types.js';
import { known, unknown } from './types.js';

/**
 * Whether `property` reaches the user under `reader` at the pinned default
 * profile.
 *
 * `property` is a structure or feature name — a landmark role (`banner`,
 * `main`), a structure (`list`, `table`, `blockquote`), or a formatting feature
 * (`emphasis`, `font-attributes`). Unknown names return `Unknown`; they do not
 * return "conveyed", which would be the reassuring default and therefore the
 * wrong one.
 */
export function conveyanceOf(reader: Reader, property: string): Lookup<Conveyance> {
  const key = property.trim().toLowerCase();
  if (reader === 'jaws') {
    const found = JAWS_STRUCTURE_CONVEYANCE.get(key);
    return found === undefined
      ? unknown(`jaws:${key}`, 'no JAWS conveyance is recorded for this structure at the pinned profile')
      : known(found, JAWS_VERBOSITY_PROVENANCE);
  }
  if (reader === 'voiceover') {
    const found = VO_STRUCTURE_CONVEYANCE.get(key);
    return found === undefined
      ? unknown(`voiceover:${key}`, 'no VoiceOver conveyance is recorded for this structure at the factory profile')
      : known(found, VO_CONVEYANCE_PROVENANCE);
  }
  const suppressed = NVDA_DEFAULT_SUPPRESSED.get(key);
  if (suppressed) return known(suppressed, NVDA_DEFAULTS_PROVENANCE);
  const landmark = NVDA_LANDMARK_WORDS.get(key);
  if (landmark) {
    // NVDA announces every landmark at its default profile — the systematic
    // difference from JAWS, and the reason the same ticket can be a real defect
    // for one reader's users and a non-event for the other's.
    return known({ state: 'conveyed', spoken: `${landmark} landmark` }, NVDA_DEFAULTS_PROVENANCE);
  }
  const KNOWN_STRUCTURES = new Set(['list', 'table', 'blockquote', 'figure', 'group', 'frame', 'region']);
  return KNOWN_STRUCTURES.has(key)
    ? known({ state: 'conveyed', spoken: key }, NVDA_DEFAULTS_PROVENANCE)
    : unknown(`nvda:${key}`, 'no NVDA conveyance is recorded for this structure at the pinned profile');
}

/**
 * A property both readers expose, but phrase differently enough that no single
 * assertion can be true of both.
 *
 * These are the entries an assertion author must be prevented from writing, and
 * the plan is explicit about why: asserting verbatim strings from one reader
 * against another implementation "would manufacture a false-FAIL wave".
 */
export interface Divergence {
  readonly topic: string;
  readonly nvda: string;
  readonly jaws: string;
  /** VoiceOver's behaviour — the reader QE runs, so this column decides most arguments. */
  readonly voiceover: string;
  /** Why an assertion must not be written on this topic. */
  readonly consequence: string;
}

/**
 * The full pinned divergence set (reference §8).
 *
 * A moved row here is a finding, never a test to relax — the same rule
 * `KNOWN_SIMULATOR_GAPS` and the ACT corpus carry.
 */
export const DIVERGENCES: readonly Divergence[] = [
  {
    topic: 'slider orientation',
    nvda: '`slider`',
    jaws: '`left right slider` / `up down slider` — never a bare `Slider`',
    voiceover: '`slider`',
    consequence:
      'found by M1 on 2026-08-20, from 4,940 recorded JAWS utterances. JAWS names the ' +
      'orientation and the other two do not, so `slider` left AGREED_ROLE_WORDS. An assertion ' +
      'carrying the word would have failed on JAWS against a correct page — and it was reachable, ' +
      'because sliders are common ticket subjects',
  },
  {
    topic: 'role vocabulary',
    nvda: '`check box`, `edit`, `graphic`, `dialog`',
    jaws: '`check box`, `Edit`, `Graphic`, `dialog`',
    voiceover: '`checkbox`, `text field`, `image`, `web dialog`',
    consequence:
      'the single highest-volume divergence — see VOICEOVER_ROLE_DIVERGENCES. An assertion ' +
      'authored from the two Windows readers fails on the reader QE runs, and looks like a defect',
  },
  {
    topic: 'negative state polarity',
    nvda: '`not checked`, `half checked`, `unavailable`',
    jaws: '`not checked`, `partially checked`, `Unavailable`',
    voiceover: '`unchecked`, `mixed`, `dimmed`',
    consequence:
      '`not checked` is the most-asserted phrase in accessibility suites and is wrong for VoiceOver; ' +
      'assert the polarity as a concept, never the words',
  },
  {
    topic: 'heading phrasing',
    nvda: '`heading` and a separate `level 2` item',
    jaws: 'the single phrase `heading level 2`',
    voiceover: 'the single phrase `heading level 2` (level rides in AXValue)',
    consequence: 'assert the level as a concept, never the phrase; the segment boundaries differ',
  },
  {
    topic: 'table dimensions',
    nvda: '`table with 3 rows and 4 columns` — rows first',
    jaws: '`table with 4 columns and 3 rows` — columns first',
    voiceover: '`3 rows, 4 columns` — rows first, like NVDA',
    consequence: 'JAWS is the odd one out; asserting its order flips on both other readers',
  },
  {
    topic: 'table cell coordinates',
    nvda: 'coordinates before the cell content',
    jaws: 'coordinates after the cell content',
    voiceover: '`row R of N` phrasing; position within the utterance not calibrated',
    consequence: 'any ordering assertion spanning coordinate and content is unsafe on all three',
  },
  {
    topic: 'container boundaries',
    nvda: 'exits — `out of list`; landmark exits are silent',
    jaws: 'ends — `list end`, `main region end`; landmarks do get ends',
    voiceover: 'symmetric transitions — `Entering …` and `Leaving …`, landmarks included',
    consequence: 'three different words for the same event, and three different rules about landmarks',
  },
  {
    topic: 'landmark announcement at default profile',
    nvda: 'every landmark announced',
    jaws: 'banner, complementary, contentinfo, search and form are silent at the shipped Medium verbosity',
    voiceover: 'every landmark announced, in both directions — no verbosity gate at all',
    consequence:
      'a JAWS report of a missing landmark announcement is usually configuration; the same report ' +
      'against VoiceOver or NVDA is not, because neither suppresses them',
  },
  {
    topic: 'interaction hints',
    nvda: 'none',
    jaws: '`To activate press Enter.` after links and buttons, at every verbosity level',
    voiceover: '`You are currently on a link. To click this link, press Control-Option-Space.` — on by default, 0.5 s delay',
    consequence: 'hints have no page-side cause in either reader that has them; nothing in markup adds or removes one',
  },
  {
    topic: 'link state ordering',
    nvda: 'states before the role — `visited link`',
    jaws: 'name, then role, then states — always',
    voiceover: 'assembly order not calibrated',
    consequence: 'an ordering assertion over role and state is true of at most one reader, and unknown for a second',
  },
  {
    topic: 'page load',
    nvda: 'title + states, no summary, then auto-reads',
    jaws: '`Page has Nframes, N Regions, N headings and N links`, then auto-reads (user-layer override)',
    voiceover: '`<Title> loaded.`, then auto-speaks the page',
    consequence: 'all three auto-read; only JAWS gives a summary, and none of it is a page property',
  },
  {
    topic: 'quick-nav at the document end',
    nvda: 'does not wrap; says `no next heading`',
    jaws: 'wraps by default, saying `wrapping to top`',
    voiceover: 'does not wrap; `Heading not found` / `Last heading`; wrap cues are sounds',
    consequence: 'end-of-document behavior is reader configuration in all three',
  },
  {
    topic: 'empty text field',
    nvda: 'speaks the placeholder in the value slot',
    jaws: 'may say `blank` first — the script path and the shipped config disagree (unresolved)',
    voiceover: 'has `blank` and `empty` in its table; the conditions are not in the extraction',
    consequence: 'the presence of a `blank` segment is unpredictable in two of the three readers',
  },
  {
    topic: 'punctuation at default',
    nvda: 'Some — dashes and parentheses are silent',
    jaws: 'Most — dashes and parentheses are spoken',
    voiceover: 'Some, like NVDA',
    consequence:
      'the same accessible name renders differently out of the box; never assert a name containing ' +
      'punctuation without normalising it first',
  },
  {
    topic: 'line segmentation',
    nvda: '100-character buffer lines, screen layout on',
    jaws: '150-character buffer lines, Simple Layout (the shipped default)',
    voiceover: 'no buffer at all — the cursor walks elements in DOM order',
    consequence:
      'VoiceOver has no line concept, so any assertion phrased in terms of what one down-arrow ' +
      'covers is meaningless for it',
  },
  {
    topic: 'progress bars',
    nvda: 'beeps, pitch-encoded — no speech',
    jaws: 'spoken percentages every 5 seconds',
    voiceover: '`progress indicator` and a percentage value',
    consequence: 'NVDA emits no words at all here, so a text assertion cannot pass on it',
  },
];

/**
 * The questions no amount of reading artifacts will answer — each with the
 * harness that would answer it.
 *
 * Reference §11.6.4. This is a work queue, not a disclaimer: every row names a
 * concrete run. Ordered by cost, and the ordering has a consequence worth
 * noticing — **the cheapest one is VoiceOver**, which is also the reader that
 * decides the QE verdict. It needs no Windows host, no licence and no capture
 * harness, because VoiceOver ships an AppleScript property that returns the
 * rendered utterance.
 */
export const CALIBRATION_QUEUE: readonly {
  readonly reader: Reader;
  readonly question: string;
  readonly harness: string;
  readonly blockedOn: string;
}[] = [
  {
    reader: 'voiceover',
    question:
      'the en-US words — the 2026-08-16 capture ran on an en_IN machine, which speaks British ' +
      'strings (`Tick box`, `ticked`, `dialogue`), so no word from it can confirm or refute this ' +
      "package's en-US tables",
    harness: 'set VoiceOver speech language to US English (VoiceOver Utility → Speech → Voices), then re-run the fixture',
    blockedOn: 'one VoiceOver setting — cheapest item on this list, and it invalidates every word capture until done',
  },
  {
    reader: 'voiceover',
    question: 'whether the Safari/WebKit role words match — the captures so far ran in Chromium-based browsers',
    harness: 'open packages/at-vocab/fixtures/voiceover-calibration.html in Safari and re-run',
    blockedOn: 'nothing — Safari is installed; the earlier runs simply used a different browser',
  },
  {
    reader: 'voiceover',
    question: 'the full slot order for text fields, where value/selection can precede the name',
    harness: 'AppleScript `content of last phrase` over a fixture page (reference §8.10)',
    blockedOn:
      'enabling "Allow VoiceOver to be controlled with AppleScript" in VoiceOver Utility — a ' +
      'system accessibility setting, so a human must turn it on',
  },
  {
    reader: 'jaws',
    question: 'does an empty text field speak `blank`? (script path and shipped config disagree)',
    harness: 'JAWS Inspect, or a script-layer tap mirroring spoken output to a file',
    blockedOn: 'a Windows host with a JAWS licence',
  },
  {
    reader: 'jaws',
    question: 'does `heading level N` precede or follow the heading text in line reading?',
    harness: 'the same tap over a fixture page of h1–h6',
    blockedOn: 'a Windows host with a JAWS licence',
  },
  {
    reader: 'jaws',
    question: 'do assertive live regions flush the speech queue, and does busy=true cache?',
    harness: 'the same tap over a live-region fixture',
    blockedOn: 'a Windows host with a JAWS licence',
  },
  {
    reader: 'nvda',
    question: 'dialog auto-read ordering on aria-modal open',
    harness: 'the spy synth driver + Robot remote server NVDA uses for its own system tests',
    blockedOn: 'a Windows host',
  },
];

/**
 * The units of this element's utterance that are stable across **both** readers
 * at their pinned default profiles.
 *
 * This is the authoring rule from the plan, in code: `expectPhrases` are written
 * from semantic units that survive both readers — the name, the role word
 * family, the polarity of a state — and never from a verbatim transcript.
 *
 * **Third-implementation caveat, stated rather than assumed.** G3's instrument
 * is the Virtual Screen Reader, which is a third independent implementation and
 * not either of these readers. Agreement between VSR and these units is
 * something P3 *measures*; nothing here asserts it. A unit being stable across
 * NVDA and JAWS makes it a good candidate for an assertion, not a guarantee
 * that VSR says it.
 */
export function stableSemanticUnits(facts: AxNodeFacts): readonly string[] {
  const units: string[] = [];
  if (facts.name !== '') units.push(facts.name);

  const role = facts.role.trim().toLowerCase();
  const word = AGREED_ROLE_WORDS.get(role);
  if (word !== undefined) units.push(word);

  for (const state of facts.states) {
    switch (state.kind) {
      case 'checked':
        // The one state all three agree on — but only in the positive polarity
        // and only for switches in both. `not checked` is NOT stable: VoiceOver
        // says `unchecked`.
        if (role === 'switch') units.push(state.value === true ? 'on' : 'off');
        else if (state.value === true) units.push('checked');
        break;
      case 'expanded':
        units.push(state.value ? 'expanded' : 'collapsed');
        break;
      case 'selected':
        if (state.value === true) units.push('selected');
        break;
      case 'required':
        units.push('required');
        break;
      default:
        // Everything else differs in wording between at least two readers, or
        // is filtered by one of them. Silence is the conservative answer: a unit
        // omitted costs coverage, a unit wrongly included costs a false FAIL on
        // a correct page — in the reader that decides the QE verdict.
        break;
    }
  }
  return units;
}

/**
 * Role words all **three** readers say, once case is normalised.
 *
 * **Adding VoiceOver shrank this table, and that is the finding.** The
 * two-reader version agreed on `check box`, `edit`, `graphic`, `dialog`,
 * `list item`, `row header`, `column header` and `tree view item`. VoiceOver
 * says `checkbox`, `text field`, `image`, `web dialog`, `list item`, `row`,
 * `column` and `outline row` — so every one of those except `list item` is now
 * disqualified. Assertions authored against the two Windows readers would have
 * failed on the reader QE actually runs, and would have looked like page
 * defects.
 *
 * Exported so a brief can show the working rather than assert the conclusion.
 */
export const AGREED_ROLE_WORDS: ReadonlyMap<string, string> = new Map([
  ['link', 'link'],
  ['button', 'button'],
  ['radio', 'radio button'],
  // `slider` was here until 2026-08-20. **M1 removed it**, and this is the
  // second time this table has shrunk on new evidence rather than grown.
  //
  // All three readers looked like they said `slider`, and two of them do. JAWS
  // does not: in 4,940 recorded JAWS utterances a bare `Slider` never occurs as
  // a control type. It says `left right slider` or `up down slider`, naming the
  // orientation. An assertion carrying the word `slider` would therefore have
  // failed on JAWS against a perfectly correct page.
  //
  // The pattern is exactly the one adding VoiceOver produced: a third source of
  // evidence SHRINKS the safe-assertion set, it does not grow it. Sliders are
  // common in a11y tickets, so this one was well placed to cost a false FAIL.
  ['list', 'list'],
  ['listitem', 'list item'],
  ['table', 'table'],
  ['cell', 'cell'],
  ['tab', 'tab'],
  ['separator', 'separator'],
]);

/**
 * Roles left out of the agreed table because a reader has **no recorded word**
 * for them, which is a different problem from disagreeing.
 *
 * `switch` is the one worth knowing: NVDA and VoiceOver both say `switch`, and
 * the JAWS role table simply has no entry for it — so "all three agree" is
 * unprovable rather than false. Its *state* (`on` / `off`) is agreed and stays
 * in the stable set; only the role word is withheld.
 *
 * The distinction matters because these are cheap to close (one lookup in the
 * right table) while the `VOICEOVER_ROLE_DIVERGENCES` rows never can be.
 */
export const UNPROVABLE_ROLE_WORDS: readonly { readonly role: string; readonly missingFor: Reader }[] = [
  { role: 'switch', missingFor: 'jaws' },
  { role: 'toolbar', missingFor: 'jaws' },
  { role: 'menu', missingFor: 'jaws' },
  { role: 'menuitem', missingFor: 'jaws' },
  { role: 'group', missingFor: 'jaws' },
];

/**
 * Role words that were safe across NVDA and JAWS and are **not** safe once
 * VoiceOver is included — with what each reader actually says.
 *
 * This table is the receipt for the paragraph above. It is the single most
 * useful thing to hand someone about to write an announcement assertion.
 */
export const VOICEOVER_ROLE_DIVERGENCES: readonly {
  readonly role: string;
  readonly windows: string;
  readonly voiceover: string;
}[] = [
  { role: 'checkbox', windows: 'check box', voiceover: 'checkbox' },
  // CONFIRMED in Safari 2026-08-16 — and it cost `combobox` its place in AGREED_ROLE_WORDS.
  { role: 'combobox', windows: 'combo box', voiceover: 'pop-up button' },
  { role: 'textbox', windows: 'edit', voiceover: 'text field' },
  { role: 'searchbox', windows: 'Search edit', voiceover: 'search text field' },
  { role: 'password', windows: 'password edit', voiceover: 'secure text field' },
  { role: 'img', windows: 'graphic', voiceover: 'image' },
  { role: 'dialog', windows: 'dialog', voiceover: 'web dialog' },
  { role: 'rowheader', windows: 'row header', voiceover: 'row' },
  { role: 'columnheader', windows: 'column header', voiceover: 'column' },
  { role: 'treeitem', windows: 'tree view item', voiceover: 'outline row' },
  { role: 'tree', windows: 'tree view', voiceover: 'outline' },
  { role: 'spinbutton', windows: 'spin button', voiceover: 'stepper' },
  { role: 'progressbar', windows: 'progress bar', voiceover: 'progress indicator' },
  { role: 'status', windows: 'status bar', voiceover: 'application status' },
];

/**
 * State words with the same problem, in the polarity that matters most.
 *
 * `not checked` is the single most-asserted phrase in accessibility test
 * suites, and it is wrong for VoiceOver.
 */
export const VOICEOVER_STATE_DIVERGENCES: readonly {
  readonly state: string;
  readonly nvda: string;
  readonly jaws: string;
  readonly voiceover: string;
}[] = [
  { state: 'aria-checked=false', nvda: 'not checked', jaws: 'not checked', voiceover: 'unchecked' },
  { state: 'aria-checked=mixed', nvda: 'half checked', jaws: 'partially checked', voiceover: 'mixed' },
  { state: 'aria-pressed=true', nvda: 'pressed', jaws: 'Pressed', voiceover: 'checked (mapped to AXCheckBox:AXToggle)' },
  { state: 'aria-invalid=true', nvda: 'invalid entry', jaws: 'invalid entry', voiceover: 'invalid data' },
  { state: 'disabled', nvda: 'unavailable', jaws: 'Unavailable', voiceover: 'dimmed' },
  { state: 'aria-selected=false', nvda: 'not selected', jaws: '(not spoken)', voiceover: 'unselected' },
];

/** The divergences that actually bear on this element, so a brief can list them. */
export function divergencesFor(facts: AxNodeFacts): readonly Divergence[] {
  const role = facts.role.trim().toLowerCase();
  const topics: string[] = [];
  // Role vocabulary applies whenever this element's role is one the readers
  // disagree about — checked against the receipt table rather than a second
  // hand-maintained list that could drift from it.
  if (VOICEOVER_ROLE_DIVERGENCES.some((d) => d.role === role)) topics.push('role vocabulary');
  if (facts.states.some((s) => s.kind === 'checked' || s.kind === 'pressed' || s.kind === 'invalid' || s.kind === 'disabled')) {
    topics.push('negative state polarity');
  }
  if (role === 'heading') topics.push('heading phrasing');
  if (role === 'table' || role === 'grid') topics.push('table dimensions', 'table cell coordinates');
  if (role === 'cell' || role === 'gridcell') topics.push('table cell coordinates');
  if (role === 'link') topics.push('link state ordering', 'interaction hints');
  if (role === 'button' || role === 'checkbox' || role === 'switch') topics.push('interaction hints');
  if (role === 'list' || role === 'listitem') topics.push('container boundaries');
  if (NVDA_LANDMARK_WORDS.has(role)) topics.push('landmark announcement at default profile', 'container boundaries');
  if (role === 'textbox' || role === 'searchbox') topics.push('empty text field');
  if (role === 'progressbar') topics.push('progress bars');
  const wanted = new Set(topics);
  return DIVERGENCES.filter((d) => wanted.has(d.topic));
}

/** The pinned profile string for a reader, for consumers that must print it. */
export function profileOf(reader: Reader): string {
  return PROFILE[reader];
}
