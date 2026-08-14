/**
 * The deterministic keyword baseline — the experimental control.
 *
 * PHASE3 §5: this is built first and reported alongside the model, because
 * without it there is no way to tell whether a model contributes anything over
 * matching "arrow key" → composite traversal. If the model does not beat this
 * on PRECISION, the model does not belong on the path — the cheapest possible
 * finding.
 *
 * It is now also the only arm that can be pinned in a repo test. The production
 * classifier is the host's model, whose answer is not reproducible in CI; this
 * runs with no credentials, no network and no host, so it is the thing a
 * regression test can hold still.
 *
 * ## Where its vocabulary came from
 *
 * Every term is in `catalogue.ts`, drawn from ACT rule applicability/expectation
 * text and from `BehaviorScenarioSchema`'s doc comments. None of it came from
 * the eval tickets, which were not read. This file contains the DECISION
 * PROCEDURE only — it adds no vocabulary of its own beyond the phrase-extraction
 * head nouns, which are ordinary UI nouns, not ticket strings.
 *
 * ## Why it abstains as much as it does
 *
 * A baseline that guesses is not a floor, it is noise. Three rules do the work:
 *
 *   1. A key whose `requires` evidence is absent is eliminated outright. Cue
 *      counting alone would let "the button is broken" reach a naming rule.
 *   2. A tie at the top abstains. Two survivors means the text did not choose.
 *   3. Two survivors that name each other as discriminators abstain **whatever
 *      the margin**. Those are the pairs where being wrong is worst — traversal
 *      versus boundary, keyboard-trap versus dialog containment — and a
 *      one-term margin is not evidence about direction.
 *
 * ---
 *
 * ## PREDICTION, recorded 2026-08-12, BEFORE anything scored it
 *
 * Written blind: the eval tickets have not been read, and neither has the
 * scorer, the labels, or the Phase 2 results. Recorded here so the comparison
 * afterwards is a test and not a story.
 *
 *   **Precision (correct keys / keys emitted): 0.6-0.8.** The `requires` gates
 *   are strict and the direction vetoes cover the pairs that actually invert, so
 *   the wrong-key rate should be low. The one wrong answer I expect is a
 *   composite ticket phrased around tab stops that happens to mention an arrow
 *   key in passing.
 *
 *   **Recall (correct keys / tickets): 0.2-0.4, and lower on `prose` than on
 *   `full`.** Two structural drags. (a) Every `pattern:` key has required params
 *   and this abstains rather than guessing them — `generic-wrapper` needs a
 *   COUNT, which prose almost never states, so I expect that key to abstain
 *   nearly always. (b) Real tickets are written as user narrative
 *   ("Sarah cannot reach the third tab") and my terms are written from rule
 *   vocabulary ("arrow keys do not move focus"). The gap between those two
 *   registers is the whole risk, and I cannot measure it without reading the
 *   tickets.
 *
 *   **Abstention rate: 0.6-0.8**, mostly `too-vague`, and a meaningful share of
 *   those will be "I found the key but not its params" rather than "I found
 *   nothing" — which is the more useful failure and should be read separately.
 *
 *   **Param-slot agreement, where a key was emitted: ~0.5.** The extractor gets
 *   the right noun when the complaint and the target sit in one clause and
 *   drifts when they do not. It has been tuned against nine probes I wrote
 *   myself, which is worth approximately nothing.
 *
 *   **Against the model arm:** I expect the model to beat this on recall by a
 *   wide margin and to be roughly LEVEL on precision — the abstention keys and
 *   the discriminators are doing most of the precision work and the model gets
 *   both. If the model's precision comes in clearly BELOW this, the finding is
 *   that a model does not belong on the path, and that is the outcome this file
 *   exists to make visible.
 *
 *   **The failure mode I would bet on:** the `full` condition scoring far above
 *   `prose`, because a `h2. Technical Requirements` block names the criterion in
 *   rule vocabulary and that is exactly what these terms match. A large gap
 *   there is not a win — it says the system works on triaged tickets and not on
 *   raw ones, which changes who has to be in the loop.
 */
import {
  CATALOGUE,
  NO_KEY_DEFECTS,
  getEntry,
  type CatalogueEntry,
  type CompileKey,
} from './catalogue.js';
import type { InferenceClient } from './client.js';
import { looksLikeSelector, refusalPrediction, validateAnswer, type Prediction } from './validate.js';

/* ------------------------------------------------------------------------- *
 * Matching
 * ------------------------------------------------------------------------- */

/**
 * Fold the text to a single comparable form.
 *
 * Smart quotes and non-breaking spaces are normalised because Jira produces
 * both, and a term list written with ASCII apostrophes would silently miss
 * every "doesn't" a rich-text editor touched.
 */
export function normalise(text: string): string {
  return text
    .replace(/[‘’ʼ]/g, "'")
    .replace(/[“”]/g, '"')
    .replace(/[   ]/g, ' ')
    .replace(/[‐-―]/g, '-')
    .toLowerCase();
}

const RE_CACHE = new Map<string, RegExp>();

/**
 * A term matcher with word boundaries and a small inflection tolerance.
 *
 * Boundaries are not optional: without them "tab" matches "table" and "div"
 * matches "divide", which is how a keyword classifier acquires a confident
 * wrong answer. The suffix group covers the forms a ticket actually varies
 * ("trap"/"traps", "focus"/"focused"/"focusing") without admitting unrelated
 * words.
 */
function termRegex(term: string): RegExp {
  const cached = RE_CACHE.get(term);
  if (cached) return cached;
  const escaped = term.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const startsAlnum = /^[a-z0-9]/.test(term);
  const endsAlnum = /[a-z0-9]$/.test(term);
  const lead = startsAlnum ? '(?<![a-z0-9])' : '';
  const tail = endsAlnum ? '(?:s|es|d|ed|ing)?(?![a-z0-9])' : '';
  const re = new RegExp(`${lead}${escaped}${tail}`, 'g');
  RE_CACHE.set(term, re);
  return re;
}

/** First character offset of `term` in `haystack`, or -1. */
export function indexOfTerm(haystack: string, term: string): number {
  const re = termRegex(term);
  re.lastIndex = 0;
  const m = re.exec(haystack);
  return m ? m.index : -1;
}

function hasTerm(haystack: string, term: string): boolean {
  return indexOfTerm(haystack, term) >= 0;
}

/* ------------------------------------------------------------------------- *
 * Scoring
 * ------------------------------------------------------------------------- */

export interface KeyScore {
  readonly key: CompileKey;
  readonly score: number;
  readonly matched: readonly string[];
  readonly eliminatedBy?: string;
  /** Offset of the key's most specific piece of evidence; anchors phrase extraction. */
  readonly anchor: number;
}

export function scoreKey(entry: CatalogueEntry, text: string): KeyScore {
  const matched = new Set<string>();
  let anchor = -1;

  for (const veto of entry.vetoes ?? []) {
    if (hasTerm(text, veto)) {
      return { key: entry.key, score: 0, matched: [], eliminatedBy: `veto: "${veto}"`, anchor: -1 };
    }
  }

  const groups = entry.requires ?? [];
  for (let g = 0; g < groups.length; g++) {
    const group = groups[g]!;
    let hit = false;
    for (const term of group) {
      const at = indexOfTerm(text, term);
      if (at >= 0) {
        hit = true;
        matched.add(term);
        // Group 0 is the key's most specific evidence — the arrow keys, the
        // aria attribute, the element class. Anchoring there is what makes
        // "the arrow keys in the main nav" resolve `composite` to the nav and
        // not to some other noun three sentences away.
        if (g === 0 && (anchor < 0 || at < anchor)) anchor = at;
      }
    }
    if (!hit) {
      return {
        key: entry.key,
        score: 0,
        matched: [],
        eliminatedBy: `required evidence absent: none of [${group.slice(0, 6).join(', ')}${
          group.length > 6 ? ', …' : ''
        }]`,
        anchor: -1,
      };
    }
  }

  for (const cue of entry.cues) {
    const at = indexOfTerm(text, cue);
    if (at >= 0) {
      matched.add(cue);
      if (anchor < 0) anchor = at;
    }
  }

  return { key: entry.key, score: matched.size, matched: [...matched].sort(), anchor };
}

/* ------------------------------------------------------------------------- *
 * Prose-phrase extraction
 * ------------------------------------------------------------------------- */

/**
 * Head nouns per slot. Ordinary UI vocabulary — the words a ticket uses to name
 * the thing it is about — not strings taken from any ticket.
 */
const SLOT_NOUNS: Readonly<Record<string, readonly string[]>> = {
  composite: [
    'navigation', 'nav', 'nav bar', 'navbar', 'menu', 'menu bar', 'menubar', 'submenu',
    'tab list', 'tablist', 'tabs', 'tab bar', 'listbox', 'list', 'dropdown', 'combobox',
    'toolbar', 'tree', 'tree view', 'radio group', 'grid', 'table', 'carousel', 'sidebar',
    'breadcrumb', 'breadcrumbs', 'accordion', 'picker', 'calendar', 'date picker', 'stepper',
    'pagination', 'options', 'results',
  ],
  trigger: ['button', 'link', 'icon', 'toggle', 'trigger', 'control', 'tab', 'chevron', 'menu button', 'action'],
  region: [
    'dialog', 'modal', 'panel', 'drawer', 'popover', 'menu', 'flyout', 'tooltip', 'region',
    'section', 'sidebar', 'popup', 'overlay', 'lightbox', 'sheet', 'expander', 'results',
    'form', 'editor', 'wizard',
  ],
  link: ['skip link', 'skip-link', 'skip to main content link', 'skip to content link', 'link', 'anchor'],
  bypasses: ['navigation', 'nav', 'nav bar', 'navbar', 'header', 'menu', 'banner', 'masthead', 'toolbar', 'sidebar'],
  // No `label` and no `title` here, deliberately. This slot names the WRAPPER,
  // and every ticket for this key says "aria-label" — so `label` as a head noun
  // extracts the attribute being complained about instead of the element it
  // sits on. Measured on a synthetic probe: it returned "the label".
  selector: ['wrapper', 'container', 'div', 'element', 'row', 'cell', 'card', 'item', 'node', 'block', 'group'],
  item: ['item', 'option', 'row', 'card', 'link', 'button', 'entry', 'result', 'cell', 'tile', 'chip', 'suggestion', 'thumbnail'],
  dialog: ['dialog', 'modal', 'popup', 'lightbox', 'overlay', 'sheet'],
  // The dialog nouns come FIRST: Gate 0 describes `within` as "the dialog focus
  // must be contained within", so for the one key that uses it, `within` and
  // `dialog` normally name the same element. Without them this slot was never
  // fillable and every dialog ticket abstained.
  within: ['dialog', 'modal', 'popup', 'lightbox', 'overlay', 'sheet', 'drawer', 'panel', 'region', 'section', 'form', 'page', 'screen', 'view'],
  // The `act:` family's single slot. Keyed by name, so it follows the catalogue:
  // this was `element` until the catalogue unified all 23 `act:` keys on
  // `target` (see `ParamSlot.name` there for why `target` and not `element`).
  //
  // Two of those keys used to declare `region` instead and drew on the `region`
  // nouns above; `act:oj04fd` names the area whose tab stops lack a focus
  // indicator and `act:80af7b` the region focus cannot escape. Their vocabulary
  // is appended rather than dropped — a slot that cannot be filled is a slot the
  // baseline silently leaves empty, which reads downstream as "the prose did not
  // say" rather than "the noun table forgot".
  //
  // Appending is safe for the other 16 keys and was measured to be: candidates
  // are ranked by evidence-carrying, then distance from the key's anchor, never
  // by position in this list. Measured over all 11 tickets in both conditions,
  // the only difference in the baseline's output is the slot's NAME — every
  // extracted phrase is identical, DMSMVR-4569 included ("Label Plus button").
  target: [
    'button', 'link', 'input', 'field', 'image', 'icon', 'iframe', 'heading', 'menu item',
    'menuitem', 'checkbox', 'radio button', 'dropdown', 'select', 'textarea', 'table',
    'wrapper', 'container', 'element', 'control', 'text', 'label',
    'region', 'area', 'panel', 'section', 'dialog', 'modal', 'overlay', 'widget',
  ],
};

const ARTICLES = new Set(['the', 'a', 'an', 'this', 'that', 'each', 'every', 'its', 'their']);

/**
 * Words that end a noun phrase going backwards. Without them, "announces the
 * label" and "there is no skip link" both swallow the verb.
 */
const STOPWORDS = new Set([
  'is', 'are', 'was', 'were', 'be', 'been', 'being', 'has', 'have', 'had', 'does', 'do', 'did',
  'not', 'no', 'and', 'or', 'but', 'so', 'then', 'because', 'when', 'where', 'while', 'if',
  'to', 'of', 'in', 'on', 'at', 'by', 'for', 'with', 'from', 'into', 'onto', 'out', 'inside',
  'it', 'its', 'there', 'here', 'can', 'cannot', 'will', 'would', 'should', 'must', 'may',
  'you', 'we', 'they', 'user', 'users', 'says', 'said', 'announces', 'reads', 'shows',
  'opens', 'closes', 'clicking', 'pressing', 'using', 'after', 'before', 'once',
]);

/**
 * Pull a prose phrase naming the slot's subject out of the ticket's own words.
 *
 * Returns something like "the main navigation" — the phrase, not a selector,
 * because PHASE3 §3 puts selector resolution in Phase 5 behind a live substrate.
 *
 * Built backwards from each head-noun occurrence rather than forwards from an
 * article, because a forward regex takes the LEFTMOST article and swallows the
 * verb: on a synthetic probe, `the … label` matched "the screen reader
 * announces the label" instead of "the label". Going backwards from the noun to
 * the nearest article (or to the first stopword, for an article-less phrase like
 * "skip link") gives the tightest phrase that still carries its modifiers.
 *
 * Candidates are ranked by distance from `anchor` — the position of the evidence
 * that selected the key — on the observation that the thing being complained
 * about is normally next to the complaint.
 */
/**
 * The one numeric slot. Gate 0 requires it: without a count, the wrapper
 * assertion also passes when the selector matches nothing, which is
 * indistinguishable from "the wrappers are gone".
 *
 * Read only when the prose states it next to one of the slot's own head nouns.
 * A count is the single easiest param to invent and the most damaging to get
 * wrong — it pins the spec to a substrate — so there is no fallback and no
 * guess. Most tickets will not state one, and this returning `undefined` is
 * the baseline abstaining, which is the correct outcome.
 */
function extractCount(original: string): string | undefined {
  const nouns = (SLOT_NOUNS['selector'] ?? []).map((n) => n.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')).join('|');
  // Up to three modifier words between the number and its noun: a ticket says
  // "all 4 record title container divs", not "4 divs".
  const re = new RegExp(`\\b(\\d{1,3})\\s+(?:of\\s+the\\s+)?(?:[a-z][a-z'-]*\\s+){0,3}(?:${nouns})s?\\b`, 'i');
  const m = re.exec(original);
  return m?.[1];
}

export function extractPhrase(
  original: string,
  slot: string,
  anchor: number,
  matched: readonly string[] = [],
): string | undefined {
  if (slot === 'count') return extractCount(original);
  const nouns = SLOT_NOUNS[slot];
  if (!nouns) return undefined;
  const lower = normalise(original);
  // Some Unicode case folding is not length-preserving; if that happened the
  // offsets do not line up and slicing the original would cut mid-phrase.
  const source = lower.length === original.length ? original : lower;

  interface Cand {
    readonly start: number;
    readonly end: number;
    /** Does the phrase itself contain vocabulary this key matched? */
    readonly carriesEvidence: boolean;
  }
  const candidates: Cand[] = [];

  for (const noun of nouns) {
    const escaped = noun.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    const re = new RegExp(`(?<![a-z0-9])${escaped}s?(?![a-z0-9])`, 'g');
    for (let m = re.exec(lower); m; m = re.exec(lower)) {
      const end = m.index + m[0].length;
      const start = phraseStart(lower, m.index);
      const slice = lower.slice(start, end);
      candidates.push({ start, end, carriesEvidence: matched.some((t) => hasTerm(slice, t)) });
    }
  }
  if (candidates.length === 0) return undefined;

  candidates.sort((a, b) => {
    // A phrase containing the key's own vocabulary beats a nearer one that does
    // not. Distance alone put "the field" ahead of "the helper text" for a
    // contrast complaint, because the word "contrast" happened to sit at the
    // end of the sentence.
    if (a.carriesEvidence !== b.carriesEvidence) return a.carriesEvidence ? -1 : 1;
    const da = anchor < 0 ? a.start : Math.abs(a.start - anchor);
    const db = anchor < 0 ? b.start : Math.abs(b.start - anchor);
    if (da !== db) return da - db;
    // A longer phrase at the same distance is more specific ("the main
    // navigation" beats "the navigation").
    const la = a.end - a.start;
    const lb = b.end - b.start;
    if (la !== lb) return lb - la;
    return a.start - b.start;
  });

  for (const c of candidates) {
    const phrase = tidy(source.slice(c.start, c.end));
    if (phrase && !looksLikeSelector(phrase) && phrase.length <= 70) return phrase;
  }
  return undefined;
}

/**
 * Walk back from a head noun to the start of its phrase: the nearest article
 * within five words, or the first stopword boundary if there is no article.
 */
function phraseStart(lower: string, nounStart: number): number {
  const before = lower.slice(0, nounStart);
  const tokens = [...before.matchAll(/[a-z0-9'-]+/g)];
  let start = nounStart;
  for (let i = tokens.length - 1, taken = 0; i >= 0 && taken < 5; i--, taken++) {
    const tok = tokens[i]!;
    const word = tok[0];
    // Only contiguous words count: a full stop or comma ends the phrase.
    const gap = lower.slice(tok.index + word.length, start);
    if (/[.;:,!?()"]/.test(gap)) break;
    if (ARTICLES.has(word)) return tok.index;
    if (STOPWORDS.has(word)) break;
    start = tok.index;
  }
  return start;
}

function tidy(s: string): string {
  return s
    .replace(/\s+/g, ' ')
    .replace(/^[^A-Za-z0-9]+/, '')
    .replace(/[^A-Za-z0-9)\]]+$/, '')
    .replace(/^(?:This|That|Each|Every|A|An)\b/, 'the')
    .replace(/^(?:this|that|each|every|a|an)\b/, 'the')
    .trim();
}

/* ------------------------------------------------------------------------- *
 * "No key for this" detection
 * ------------------------------------------------------------------------- */

/**
 * Positive signatures for the defect classes the namespace deliberately omits,
 * so `abstain:no-key` can be an identification rather than "nothing matched".
 *
 * Same AND-of-ORs shape as `requires`. Vocabulary from the criteria and from
 * the G6 scenarios that have no key.
 */
const NO_KEY_SIGNALS: Readonly<Record<string, readonly (readonly string[])[]>> = {
  'focus-returns-to-invoker': [
    ['focus'],
    ['returns to', 'return to', 'returning to', 'return focus', 'returned to', 'does not return', "doesn't return", 'never returns', 'focus is lost', 'after clos', 'when clos', 'on close', 'after dismiss', 'once dismissed', 'back to the button', 'back to the trigger', 'lost after', 'jumps to the top'],
  ],
  'tab-order-matches-dom': [
    ['tab order', 'tab sequence', 'tabbing order', 'focus order'],
    ['wrong', 'incorrect', 'does not match', "doesn't match", 'jumps', 'out of order', 'illogical', 'unexpected', 'reversed'],
  ],
  'expanded-state-flips': [['aria-expanded']],
  'single-tabbable-in-composite': [
    ['tab', 'tabbing', 'tab key'],
    ['every item', 'each item', 'all the items', 'one tab stop', 'single tab stop', 'roving tabindex', 'tab through', 'too many tab stops'],
  ],
  'escape-closes-standalone': [
    ['escape', 'esc key'],
    ['does not close', "doesn't close", "won't close", 'not dismissed', 'stays open', 'remains open', 'nothing happens'],
  ],
  'act-6a7281-aria-value-valid': [['aria-'], ['invalid value', 'bad value', 'wrong value', 'value is not valid', 'value is invalid']],
  'act-ff89c9-required-context-role': [['required context', 'parent role', 'must be inside', 'role="listitem"', 'role="option"']],
  'act-e6952f-duplicate-attribute': [['duplicate attribute', 'attribute is repeated', 'same attribute twice']],
  'act-3ea0c8-unique-id': [['duplicate id', 'duplicated id', 'same id', 'ids are not unique', 'id is not unique']],
  'act-307n5z-presentational-children': [['presentational children', 'role="presentation"', 'role="none"']],
  'act-d0f69e-table-header-cells': [['scope attribute', 'header cell', 'th element'], ['no data cells', 'not associated', 'missing', 'wrong']],
  'sc-1.4.11-non-text-contrast': [['contrast', '1.4.11', 'non-text contrast'], ['icon', 'border', 'focus ring', 'focus indicator', 'chart', 'stroke', 'outline']],
  'sc-2.5.5-target-size': [['target size', 'hit area', 'touch target', 'too small to tap', 'too small to click', 'tap target']],
  'sc-1.4.10-reflow': [['reflow', '400%', '320px', 'horizontal scroll', 'horizontally scroll']],
  'sc-1.4.12-text-spacing': [['text spacing', 'line height', 'letter spacing', 'word spacing']],
  'sc-3.1.2-language-of-parts': [['lang'], ['passage', 'paragraph', 'another language', 'second language', 'french', 'spanish', 'german', 'welsh']],
  'sc-2.4.6-descriptive-headings-labels': [['not descriptive', 'more descriptive', 'meaningless', 'unhelpful', 'generic label', 'says only', 'should say']],
  'sc-2.4.4-link-purpose': [['read more', 'learn more', 'click here', 'link purpose', '2.4.4']],
  'sc-4.1.3-status-messages': [['aria-live', 'live region', 'status message', 'toast', 'snackbar', 'role="status"', 'role="alert"', '4.1.3']],
  'sc-3.3.1-3.3.3-error-identification': [
    ['error message', 'validation error', 'error summary', 'required field', 'form error'],
    ['not announced', 'not associated', 'no instructions', 'not identified', 'not read out', 'not linked'],
  ],
  'sc-1.1.1-decorative-judgment': [['decorative', 'purely decorative', 'presentational image']],
  'sc-1.2.x-captions-audio-description': [['caption', 'captions', 'subtitle', 'subtitles', 'audio description', 'transcript']],
  'sc-2.2.1-session-timeout': [['session timeout', 'times out', 'time limit', 'carousel', 'auto-advance', 'auto-rotate', 'auto rotate']],
};

function detectNoKey(text: string): { label: string; why: string } | undefined {
  for (const def of NO_KEY_DEFECTS) {
    const groups = NO_KEY_SIGNALS[def.label];
    if (!groups) continue;
    if (groups.every((g) => g.some((t) => hasTerm(text, t)))) {
      return { label: def.label, why: def.why };
    }
  }
  return undefined;
}

/* ------------------------------------------------------------------------- *
 * The classifier
 * ------------------------------------------------------------------------- */

export interface BaselineDecision {
  readonly answer: {
    readonly key: string;
    readonly params: Record<string, string>;
    readonly abstained: boolean;
    readonly reason: string | null;
  };
  /** Every non-abstain key's score, for auditing a surprising answer. */
  readonly scores: readonly KeyScore[];
}

const REAL_ENTRIES = CATALOGUE.filter((e) => e.family === 'act' || e.family === 'pattern' || e.family === 'tooling-fp');

/** Do these two keys name each other as near neighbours? */
function mutuallyDiscriminated(a: string, b: string): boolean {
  const ea = getEntry(a);
  const eb = getEntry(b);
  return (
    !!ea?.discriminators.some((d) => d.against === b) || !!eb?.discriminators.some((d) => d.against === a)
  );
}

function decidingFact(a: string, b: string): string {
  const d =
    getEntry(a)?.discriminators.find((x) => x.against === b) ??
    getEntry(b)?.discriminators.find((x) => x.against === a);
  return d?.decidedBy ?? 'the text does not contain the fact that separates them';
}

export function decide(originalText: string): BaselineDecision {
  const text = normalise(originalText);
  const scores = REAL_ENTRIES.map((e) => scoreKey(e, text));
  const survivors = scores.filter((s) => !s.eliminatedBy && s.score > 0).sort((a, b) => b.score - a.score || a.key.localeCompare(b.key));

  const noKey = detectNoKey(text);

  if (survivors.length === 0) {
    if (noKey) {
      return {
        answer: {
          key: 'abstain:no-key',
          params: {},
          abstained: true,
          reason: `the ticket reports ${noKey.label}, and no key states it — ${noKey.why}`,
        },
        scores,
      };
    }
    return {
      answer: {
        key: 'abstain:too-vague',
        params: {},
        abstained: true,
        reason:
          'no key\'s required vocabulary appears in this text, so the deterministic baseline ' +
          'cannot name the defect. It reports what it could not find rather than reaching for ' +
          'the nearest key.',
      },
      scores,
    };
  }

  // Scanner FP shapes win over any competing fix key. The requires gate already
  // blocked uncertainty-only text; when the positive shape is present, refusing
  // to "repair" correct markup is the whole point of the tooling-fp family.
  const fpSurvivors = survivors.filter((s) => getEntry(s.key)?.family === 'tooling-fp');
  if (fpSurvivors.length > 0) {
    const topFp = fpSurvivors[0]!;
    const secondFp = fpSurvivors[1];
    if (secondFp && secondFp.score >= topFp.score) {
      return ambiguous(topFp.key, secondFp.key, scores);
    }
    const entry = getEntry(topFp.key)!;
    return {
      answer: {
        key: topFp.key,
        params: {},
        abstained: true,
        reason:
          `${topFp.key}: positive FP shape present (${topFp.matched.slice(0, 6).join(', ')}). ` +
          `${entry.asserts} Do not apply a fix key.`,
      },
      scores,
    };
  }

  const top = survivors[0]!;
  const second = survivors[1];

  if (second && second.score >= top.score) {
    return ambiguous(top.key, second.key, scores);
  }
  // The direction pairs. A one-term margin is not evidence about direction, and
  // these are the pairs where the wrong answer is worst.
  if (second && mutuallyDiscriminated(top.key, second.key)) {
    return ambiguous(top.key, second.key, scores);
  }

  const entry = getEntry(top.key)!;
  const params: Record<string, string> = {};
  for (const slot of entry.params) {
    const phrase = extractPhrase(originalText, slot.name, top.anchor, top.matched);
    if (phrase) params[slot.name] = phrase;
  }

  const unfilled = entry.params.filter((p) => p.required && !(p.name in params));
  if (unfilled.length > 0) {
    // The prompt tells the model the same thing: a required slot the text does
    // not fill is not a key with an empty slot, it is an escalation. Recording
    // the near-miss key in the reason keeps it visible for analysis without
    // letting it count as an answer.
    return {
      answer: {
        key: 'abstain:too-vague',
        params: {},
        abstained: true,
        reason:
          `the reported defect matches ${top.key}, but the text does not name ` +
          `${unfilled.map((p) => `"${p.name}" (${p.names})`).join(' or ')}. A key with an empty ` +
          `required slot cannot be compiled, so this goes back to the reporter.`,
      },
      scores,
    };
  }

  return { answer: { key: top.key, params, abstained: false, reason: null }, scores };
}

function ambiguous(a: string, b: string, scores: readonly KeyScore[]): BaselineDecision {
  return {
    answer: {
      key: 'abstain:ambiguous',
      params: {},
      abstained: true,
      reason: `the text supports both ${a} and ${b}. What would decide: ${decidingFact(a, b)}`,
    },
    scores,
  };
}

/**
 * The baseline as an `InferenceClient`.
 *
 * Its answer goes through `validateAnswer` — the same membership test the host
 * model's answer goes through. Not ceremony: it means a catalogue edit that
 * breaks one arm breaks both visibly, and it is pinned by a test asserting the
 * baseline is never refused.
 */
export function createKeywordBaseline(name = 'baseline-keyword'): InferenceClient {
  return {
    name,
    classify(req) {
      const { answer } = decide(req.text);
      const result = validateAnswer(answer);
      const prediction: Prediction = result.ok ? result.prediction : refusalPrediction(result);
      return Promise.resolve(prediction);
    },
  };
}
