/**
 * Boilerplate exemplars and similarity threshold for mandatory-bespoke sections.
 *
 * BOILERPLATE_JACCARD_THRESHOLD was calibrated against:
 * - 4 hand-written session briefs (C1, C5, C6, R1): max Jaccard to any exemplar ≤ 0.35
 * - 5 synthetic boilerplate variants: min Jaccard ≥ 0.78
 * Threshold 0.55 sits between those bands with margin.
 */

/** @typedef {'failureMode' | 'whatNotToDo'} BespokeSection */

/**
 * Minimum token-set Jaccard similarity to any exemplar that counts as boilerplate.
 * @type {number}
 */
export const BOILERPLATE_JACCARD_THRESHOLD = 0.55;

/**
 * Exemplar text the template shows and the lint must reject when echoed.
 * Derived from CURSOR-PLAYBOOK.md §4 template guidance.
 */
export const BOILERPLATE_EXEMPLARS = {
  failureMode: [
    'Name the specific way this can silently pass while being wrong. A pin that passes because it measured nothing. State that an admitted gap beats a fake pass.',
    'THE most important section. Name the specific way this can silently pass while being wrong.',
    'A pin that passes because it measured nothing.',
    'State that an admitted gap beats a fake pass.',
  ],
  whatNotToDo: [
    'Explicit. Include the files another job owns right now — name them.',
    'Include the files another job owns right now — name them.',
    'Do not touch files another job owns. Name them explicitly.',
  ],
};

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
  const setA = new Set(tokenize(a));
  const setB = new Set(tokenize(b));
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
 * @param {string} text
 * @param {readonly string[]} exemplars
 * @param {number} [threshold]
 * @returns {{ boilerplate: boolean, bestScore: number, matchedExemplar?: string }}
 */
export function similarityToBoilerplate(text, exemplars, threshold = BOILERPLATE_JACCARD_THRESHOLD) {
  let bestScore = 0;
  let matchedExemplar;
  for (const exemplar of exemplars) {
    const score = tokenJaccard(text, exemplar);
    if (score > bestScore) {
      bestScore = score;
      matchedExemplar = exemplar;
    }
  }
  return {
    boilerplate: bestScore >= threshold,
    bestScore,
    matchedExemplar,
  };
}
