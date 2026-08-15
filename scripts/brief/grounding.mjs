/**
 * Groundedness of a mandatory-bespoke section: does it name concrete things
 * from *this* ticket, at a rate proportional to its own length?
 *
 * Why not a raw count of grounded tokens: a plain count is defeated by
 * verbosity. A 150-word fluent generic passage accumulates enough incidental
 * matches to clear any absolute floor (measured: such a passage scored 7 on a
 * raw grounded-token count whose real-brief floor was 5). Every measure here is
 * therefore a *density* — grounded types per word — so adding filler moves the
 * score monotonically down, never up. Repetition is neutralized the same way:
 * grounded hits are counted as distinct types, never occurrences.
 *
 * Two kinds of evidence count as grounded:
 *  - anchors: paths, file names, code spans, identifiers, doc/§ references,
 *    numerals — things generic prose does not contain at all;
 *  - ticket terms: content words this brief's own Situation / What-to-build
 *    sections use. A failure-mode line about this ticket names this ticket's
 *    nouns; filler cannot, without the author knowing the ticket.
 *
 * Both are filtered through a generic vocabulary derived from the template's
 * own fixed text (standing rules, gate boilerplate, playbook guidance). Words
 * and paths the *format* supplies are not evidence of ticket knowledge.
 */

/**
 * Grounded types required per word of section length.
 *
 * Measured on the four hand-written briefs' eight bespoke sections: density
 * 0.129 – 0.206. On a 161-word generic filler passage: 0.037. On the toy
 * fixture's deliberately minimal sections: 0.069 and 0.083. 0.06 sits below
 * every real section (2.15x margin under the real floor) and above the filler
 * (1.6x). Raising it further is possible only by rejecting the toy fixture.
 */
export const GROUNDING_DENSITY = 0.06;

/** Floor so a one-line section still has to name something. */
export const GROUNDING_MIN_TYPES = 1;

/**
 * Length floor per bespoke field, in words.
 *
 * Density cannot separate *short* lazy lines from short bespoke ones: measured,
 * a 16-word lazy line carrying two incidental ticket words scores density 0.125
 * while the toy fixture's legitimate 29-word failure mode scores 0.069. The
 * lazy line dominates it, so no threshold on (words, grounded) can pass one and
 * reject the other. Length is the extra dimension, and for the failure-mode
 * field the playbook already states the contract — it is "THE most important
 * section", the single highest-leverage line in the brief. One clause naming a
 * generic risk is not that section. Measured: lazy failure-mode lines run
 * 14–19 words, real ones 165–226.
 *
 * What-NOT-to-do gets no length floor: its contract is naming files, checked
 * categorically by namesAFile(), and a two-line fence that names them is a
 * legitimate section.
 */
export const BESPOKE_MIN_WORDS = {
  failureMode: 25,
  whatNotToDo: 0,
};

/** Ticket-context words shorter than this are too common to be evidence. */
const MIN_TERM_LENGTH = 4;

const CODE_FENCE = /```[\s\S]*?```/g;
const INLINE_CODE = /`[^`\n]*`/g;

const FILE_EXTENSIONS =
  'ts|tsx|js|jsx|mjs|cjs|json|md|ya?ml|vue|svelte|css|scss|html|sql|sh|toml|lock|txt';

/** Closed-class English words: never evidence of anything. */
const STOPWORDS = new Set(
  (
    'the a an and or but if then than that this these those there here it its it-s is are was were be been being ' +
    'do does did doing done not no nor so such as at by for from in into of off on onto out over to up with within without ' +
    'about after again against all also any because before below between both cannot could down during each few further ' +
    'had has have having how i me my more most much must never now once only other others our ours out own same should ' +
    'since some still take taken tell than they them their theirs when where which while who whom why will would you your ' +
    'yours we us can may might make makes made just even ever every very via per upon what whatever whenever wherever ' +
    'one two three four five six seven eight nine ten first second third'
  ).split(/\s+/),
);

/**
 * @param {string} text
 * @returns {string}
 */
export function normalizeEolText(text) {
  return text.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
}

/**
 * Strip list markers so "1." and "-" never read as content.
 * @param {string} text
 * @returns {string}
 */
function stripListMarkers(text) {
  return normalizeEolText(text)
    .split('\n')
    .map((line) => line.replace(/^\s*(?:[-*+]|\d+[.)])\s+/, ''))
    .join('\n');
}

/**
 * @param {string} text
 * @returns {{ code: string[], prose: string }}
 */
export function splitCode(text) {
  /** @type {string[]} */
  const code = [];
  const withoutFences = normalizeEolText(text).replace(CODE_FENCE, (block) => {
    code.push(block.replace(/```[a-z]*\n?/gi, ''));
    return ' ';
  });
  const prose = withoutFences.replace(INLINE_CODE, (span) => {
    code.push(span.slice(1, -1));
    return ' ';
  });
  return { code, prose };
}

/**
 * Concrete references a generic sentence cannot produce.
 * @param {string} text
 * @returns {Set<string>}
 */
export function extractAnchors(text) {
  const { code, prose } = splitCode(stripListMarkers(text));
  /** @type {Set<string>} */
  const anchors = new Set();

  for (const span of code) {
    const normalized = span.trim().toLowerCase().replace(/\s+/g, ' ');
    if (normalized.length > 0 && /[a-z0-9]/.test(normalized)) {
      anchors.add(`code:${normalized}`);
    }
  }

  const patterns = [
    // path-like: has a separator with alphanumerics on both sides
    /\b[A-Za-z0-9_.@*-]+\/[A-Za-z0-9_.\/*-]*[A-Za-z0-9_*]/g,
    // file name with a known extension
    new RegExp(`\\b[A-Za-z0-9_.-]+\\.(?:${FILE_EXTENSIONS})\\b`, 'g'),
    // camelCase / PascalCase-with-lowercase identifiers
    /\b[a-z][a-z0-9]*[A-Z][A-Za-z0-9]*\b/g,
    // snake_case and SCREAMING_SNAKE
    /\b[A-Za-z][A-Za-z0-9]*_[A-Za-z0-9_]+\b/g,
    // call syntax
    /\b[A-Za-z_][A-Za-z0-9_]*\(\)/g,
    // dotted member access
    /\b[A-Za-z_][A-Za-z0-9_]*\.[A-Za-z_][A-Za-z0-9_]+\b/g,
    // SCREAMING-KEBAB document names (SESSION-REPORT, TICKET-CALIBRATION)
    /\b[A-Z][A-Z0-9]{2,}(?:-[A-Z0-9]+)+\b/g,
    // section references
    /§\s*\d+(?:\.\d+)*/g,
    // numerals, including decimals and percentages
    /\b\d+(?:[.,]\d+)*%?\b/g,
  ];

  for (const pattern of patterns) {
    for (const match of prose.matchAll(pattern)) {
      const value = match[0].trim().toLowerCase();
      if (value.length > 0) anchors.add(`ref:${value}`);
    }
  }

  return anchors;
}

/**
 * Content words usable as ticket vocabulary.
 * @param {string} text
 * @returns {Set<string>}
 */
export function contentWords(text) {
  const { prose } = splitCode(stripListMarkers(text));
  /** @type {Set<string>} */
  const words = new Set();
  for (const raw of prose.toLowerCase().split(/[^\p{L}\p{N}-]+/u)) {
    const word = raw.replace(/^-+|-+$/g, '');
    if (word.length < MIN_TERM_LENGTH) continue;
    if (STOPWORDS.has(word)) continue;
    words.add(word);
  }
  return words;
}

/**
 * Words a section supplies for free — the template's own fixed text.
 * @param {readonly string[]} genericTexts
 * @returns {{ words: Set<string>, anchors: Set<string> }}
 */
export function buildGenericVocabulary(genericTexts) {
  /** @type {Set<string>} */
  const words = new Set();
  /** @type {Set<string>} */
  const anchors = new Set();
  for (const text of genericTexts) {
    for (const word of contentWords(text)) words.add(word);
    for (const anchor of extractAnchors(text)) anchors.add(anchor);
  }
  return { words, anchors };
}

/**
 * @param {string} text
 * @returns {number}
 */
export function wordCount(text) {
  const { prose, code } = splitCode(stripListMarkers(text));
  const proseWords = prose.split(/\s+/).filter((w) => /[\p{L}\p{N}]/u.test(w)).length;
  // A code span is one reference, not its character length.
  return proseWords + code.length;
}

/**
 * @typedef {object} GroundingContext
 * @property {Set<string>} ticketWords   content words from Situation + What to build
 * @property {Set<string>} ticketAnchors anchors from Situation + What to build
 * @property {Set<string>} genericWords  words the template itself supplies
 * @property {Set<string>} genericAnchors anchors the template itself supplies
 */

/**
 * @typedef {object} GroundingResult
 * @property {number} words
 * @property {number} grounded    distinct grounded types found
 * @property {number} required    distinct grounded types needed at this length
 * @property {number} density     grounded / words
 * @property {boolean} ok
 * @property {string[]} anchors   the grounded anchors (for reporting)
 * @property {string[]} terms     the grounded ticket terms (for reporting)
 */

/**
 * @param {string} section
 * @param {GroundingContext} context
 * @returns {GroundingResult}
 */
export function measureGrounding(section, context) {
  const words = wordCount(section);

  /** @type {string[]} */
  const anchors = [];
  for (const anchor of extractAnchors(section)) {
    if (context.genericAnchors.has(anchor)) continue;
    anchors.push(anchor);
  }

  /** @type {string[]} */
  const terms = [];
  for (const word of contentWords(section)) {
    if (context.genericWords.has(word)) continue;
    if (!context.ticketWords.has(word)) continue;
    terms.push(word);
  }

  const grounded = anchors.length + terms.length;
  const required = Math.max(GROUNDING_MIN_TYPES, Math.ceil(words * GROUNDING_DENSITY));
  return {
    words,
    grounded,
    required,
    density: words === 0 ? 0 : grounded / words,
    ok: grounded >= required,
    anchors: anchors.sort(),
    terms: terms.sort(),
  };
}

/**
 * Does the section name at least one file, path, or code reference?
 * The playbook's rule for What-NOT-to-do is literally "name them".
 * @param {string} section
 * @returns {boolean}
 */
export function namesAFile(section) {
  for (const anchor of extractAnchors(section)) {
    if (anchor.startsWith('code:')) return true;
    if (/^ref:.*[\/]/.test(anchor)) return true;
    if (new RegExp(`^ref:.*\\.(?:${FILE_EXTENSIONS})$`, 'i').test(anchor)) return true;
  }
  return false;
}
