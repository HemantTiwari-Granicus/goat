/**
 * Boilerplate exemplars and the echo channel for mandatory-bespoke sections.
 *
 * This channel catches *echo of the template*. It is cheap and it works, but it
 * is not a groundedness test — see grounding.mjs for the channel that catches
 * fluent generic filler which echoes nothing.
 *
 * BOILERPLATE_JACCARD_THRESHOLD (0.55) was calibrated against:
 * - 4 hand-written session briefs (C1, C5, C6, R1), 8 bespoke sections: max
 *   whole-section Jaccard to any exemplar 0.110, max windowed 0.213. Both far
 *   below the threshold. (A comment here previously claimed the real-brief max
 *   was "≤ 0.35"; the measured value with the hand-copied exemplars was 0.113,
 *   and 0.110 with the exemplars now derived from the playbook.)
 * - reworded boilerplate: a one-word change scores 0.821, verbatim scores 1.000.
 *
 * Padding defeats whole-section Jaccard — the verbatim guidance sentence scores
 * 1.000 alone but 0.140 wrapped in ~200 words of filler. So the exemplars are
 * also scanned in a sliding window sized to the exemplar, which is invariant to
 * how much text surrounds the echo. Only exemplars of at least
 * MIN_WINDOWED_EXEMPLAR_TOKENS tokens take part: short ones ("State that an
 * admitted gap beats a fake pass.") are idioms the format itself supplies and
 * real briefs legitimately contain them.
 */

import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';

/** @typedef {'failureMode' | 'whatNotToDo'} BespokeSection */

/**
 * Minimum token-set Jaccard similarity to any exemplar that counts as boilerplate.
 * @type {number}
 */
export const BOILERPLATE_JACCARD_THRESHOLD = 0.55;

/** Shortest exemplar that is distinctive enough to scan for inside padding. */
export const MIN_WINDOWED_EXEMPLAR_TOKENS = 10;

/**
 * Frozen copy of what the playbook's §4 template says for the two
 * mandatory-bespoke fields. Used when the playbook cannot be located; a test
 * asserts this stays byte-equal to what the playbook actually says, so drift in
 * either direction is a failing test rather than silent exemplar rot.
 * @type {Record<BespokeSection, string[]>}
 */
export const FROZEN_EXEMPLARS = {
  failureMode: [
    'THE most important section. Name the specific way this can silently pass while being wrong. "A pin that passes because it measured nothing." State that an admitted gap beats a fake pass.',
    'Name the specific way this can silently pass while being wrong.',
    'A pin that passes because it measured nothing.',
    'State that an admitted gap beats a fake pass.',
  ],
  whatNotToDo: [
    'Explicit. Include the files another job owns right now — name them.',
    'Include the files another job owns right now — name them.',
  ],
};

/** Heading in the playbook template that maps to each bespoke field. */
const EXEMPLAR_HEADINGS = {
  failureMode: 'The failure mode I am most worried about',
  whatNotToDo: 'What NOT to do',
};

const scriptDir = dirname(fileURLToPath(import.meta.url));
const repoRoot = join(scriptDir, '..', '..');

/**
 * The playbook moved from the repo root into docs/ mid-reorganization; accept
 * either location rather than hard-coding the one that exists today.
 * @type {string[]}
 */
export const PLAYBOOK_CANDIDATES = [
  join(repoRoot, 'docs', 'cursor-playbook.md'),
  join(repoRoot, 'CURSOR-PLAYBOOK.md'),
];

/**
 * @returns {string | null}
 */
export function readPlaybook() {
  for (const candidate of PLAYBOOK_CANDIDATES) {
    try {
      return readFileSync(candidate, 'utf8');
    } catch {
      // try the next location
    }
  }
  return null;
}

/**
 * Pull the two mandatory-bespoke guidance blocks out of the playbook's §4
 * template so the exemplars cannot rot away from the document they came from.
 * @param {string} playbook
 * @returns {Record<BespokeSection, string[]> | null}
 */
export function deriveExemplars(playbook) {
  const text = playbook.replace(/\r\n/g, '\n').replace(/\r/g, '\n');
  const fence = text.match(/```markdown\n([\s\S]*?)```/);
  if (!fence) return null;

  /** @type {Map<string, string>} */
  const blocks = new Map();
  let heading = null;
  /** @type {string[]} */
  let body = [];
  const flush = () => {
    if (heading !== null) blocks.set(heading, body.join('\n').trim());
  };
  for (const line of fence[1].split('\n')) {
    if (line.startsWith('## ')) {
      flush();
      heading = line.slice(3).trim();
      body = [];
      continue;
    }
    if (heading !== null) body.push(line);
  }
  flush();

  /** @type {Record<string, string[]>} */
  const derived = {};
  for (const [key, wanted] of Object.entries(EXEMPLAR_HEADINGS)) {
    const raw = blocks.get(wanted);
    if (!raw) return null;
    const guidance = raw
      .replace(/^<|>$/g, '')
      .split('\n')
      .map((line) => line.trim())
      .join(' ')
      .trim();
    if (guidance.length === 0) return null;
    const sentences = guidance
      .replace(/"/g, '')
      .split(/(?<=\.)\s+/)
      .map((s) => s.trim())
      .filter((s) => tokenize(s).length >= 5);
    derived[key] = [guidance, ...sentences];
  }
  return /** @type {Record<BespokeSection, string[]>} */ (derived);
}

/**
 * @returns {Record<BespokeSection, string[]>}
 */
export function loadExemplars() {
  const playbook = readPlaybook();
  if (playbook === null) return FROZEN_EXEMPLARS;
  const derived = deriveExemplars(playbook);
  return derived ?? FROZEN_EXEMPLARS;
}

/**
 * Exemplar text the template shows and the lint must reject when echoed.
 * Derived from the playbook's §4 template at load time.
 * @type {Record<BespokeSection, string[]>}
 */
export const BOILERPLATE_EXEMPLARS = loadExemplars();

/**
 * @param {string} text
 * @returns {string[]}
 */
export function tokenize(text) {
  return text
    .toLowerCase()
    .replace(/[*_`#>[\]()]/g, ' ')
    .replace(/[^\p{L}\p{N}\s-]/gu, ' ')
    .split(/\s+/)
    .filter((w) => w.length > 1);
}

/**
 * Token-set Jaccard similarity in [0, 1].
 * @param {string} a
 * @param {string} b
 * @returns {number}
 */
export function tokenJaccard(a, b) {
  return setJaccard(new Set(tokenize(a)), new Set(tokenize(b)));
}

/**
 * @param {Set<string>} setA
 * @param {Set<string>} setB
 * @returns {number}
 */
function setJaccard(setA, setB) {
  if (setA.size === 0 && setB.size === 0) return 1;
  if (setA.size === 0 || setB.size === 0) return 0;
  let intersection = 0;
  for (const token of setA) {
    if (setB.has(token)) intersection += 1;
  }
  const union = setA.size + setB.size - intersection;
  return union === 0 ? 0 : intersection / union;
}

/**
 * Highest Jaccard between an exemplar and any window of `text` sized to that
 * exemplar. Invariant to padding: wrapping an echo in filler cannot lower it.
 * @param {string} text
 * @param {string} exemplar
 * @returns {number}
 */
export function windowedJaccard(text, exemplar) {
  const exemplarTokens = tokenize(exemplar);
  const textTokens = tokenize(text);
  if (exemplarTokens.length === 0 || textTokens.length === 0) return 0;
  if (exemplarTokens.length < MIN_WINDOWED_EXEMPLAR_TOKENS) return 0;
  const size = exemplarTokens.length;
  if (textTokens.length <= size) return setJaccard(new Set(textTokens), new Set(exemplarTokens));

  const exemplarSet = new Set(exemplarTokens);
  let best = 0;
  for (let start = 0; start + size <= textTokens.length; start += 1) {
    const window = new Set(textTokens.slice(start, start + size));
    const score = setJaccard(window, exemplarSet);
    if (score > best) best = score;
  }
  return best;
}

/**
 * @param {string} text
 * @param {readonly string[]} exemplars
 * @param {number} [threshold]
 * @returns {{ boilerplate: boolean, bestScore: number, matchedExemplar?: string, mode?: 'whole' | 'window' }}
 */
export function similarityToBoilerplate(text, exemplars, threshold = BOILERPLATE_JACCARD_THRESHOLD) {
  let bestScore = 0;
  let matchedExemplar;
  /** @type {'whole' | 'window' | undefined} */
  let mode;
  for (const exemplar of exemplars) {
    const whole = tokenJaccard(text, exemplar);
    if (whole > bestScore) {
      bestScore = whole;
      matchedExemplar = exemplar;
      mode = 'whole';
    }
    const windowed = windowedJaccard(text, exemplar);
    if (windowed > bestScore) {
      bestScore = windowed;
      matchedExemplar = exemplar;
      mode = 'window';
    }
  }
  return {
    boilerplate: bestScore >= threshold,
    bestScore,
    matchedExemplar,
    mode,
  };
}
