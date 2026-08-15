/**
 * Placeholder detection.
 *
 * Every pattern here is built fresh per call. Module-level `/g` regexes carry
 * `lastIndex` between `.test()` calls, which made detection depend on how many
 * times the process had already linted something — the CLI reported the first
 * bad file and passed the second one in the same run.
 *
 * Distinguishing a placeholder from legitimate angle brackets:
 *  - Fenced code blocks are never scanned. Real briefs put command templates in
 *    them: `node scripts/check-brief.mjs <each of the four real briefs>` is a
 *    gate line in a hand-written brief, not an unsubstituted slot.
 *  - Inline code is not scanned for angle forms either. Real briefs write
 *    `` `<slug>` `` and `` `<...>` `` when *describing* the format.
 *  - In prose, `<` must be preceded by a non-word character, so `Array<string>`
 *    and `Promise<Result>` are not placeholders; a placeholder stands alone.
 *  - The first character inside must be a letter, so `a < b` and `<= 3` are not
 *    placeholders.
 *  - Autolinks are excluded: anything containing `://` or `@`.
 *  - Only `{{identifier}}` is scanned inside code, because an unrendered
 *    template slot is a defect wherever it appears — while `{{...}}` with a
 *    non-identifier body is prose *about* placeholders and is left alone.
 */

/** @typedef {{ kind: string, text: string }} PlaceholderHit */

const MAX_PLACEHOLDER_LENGTH = 200;

/**
 * @param {string} text
 * @returns {string}
 */
export function stripCodeForPlaceholderScan(text) {
  return text.replace(/```[\s\S]*?```/g, ' ').replace(/`[^`]*`/g, ' ');
}

/**
 * @param {string} inner
 * @returns {boolean}
 */
function isAngleSlotBody(inner) {
  if (inner.length === 0 || inner.length > MAX_PLACEHOLDER_LENGTH) return false;
  if (!/^[A-Za-z]/.test(inner)) return false;
  if (/\s$/.test(inner)) return false;
  if (inner.includes('://') || inner.includes('@')) return false;
  if (/[<>]/.test(inner)) return false;
  return true;
}

/**
 * @param {string} text
 * @returns {PlaceholderHit[]}
 */
export function findPlaceholders(text) {
  /** @type {PlaceholderHit[]} */
  const hits = [];
  const prose = stripCodeForPlaceholderScan(text);

  // {{anything}} in prose, and {{identifier}} anywhere including code spans.
  for (const match of prose.matchAll(/\{\{[^{}]*\}\}/g)) {
    hits.push({ kind: 'mustache', text: match[0] });
  }
  for (const match of text.matchAll(/\{\{\s*[A-Za-z_][A-Za-z0-9_.-]*\s*\}\}/g)) {
    if (!hits.some((h) => h.text === match[0])) {
      hits.push({ kind: 'mustache', text: match[0] });
    }
  }

  // Literal ellipsis slot, e.g. <...>
  for (const match of prose.matchAll(/(^|[^\w`])<\.{2,}>/g)) {
    hits.push({ kind: 'ellipsis', text: '<...>' });
  }

  // Angle slots: single token (<slug>) or a whole guidance sentence
  // (<Explicit. Include the files another job owns right now — name them.>).
  for (const match of prose.matchAll(/(^|[^\w`])<([^<>]{1,200})>/g)) {
    const inner = match[2];
    if (!isAngleSlotBody(inner)) continue;
    const singleToken = /^[A-Za-z][A-Za-z0-9_-]*$/.test(inner);
    const phrase = /\s/.test(inner);
    if (!singleToken && !phrase) continue;
    hits.push({ kind: singleToken ? 'angle-token' : 'angle-phrase', text: `<${inner}>` });
  }

  // Bracketed fill-me markers.
  for (const match of prose.matchAll(/\[\s*(TODO|FIXME|TBD|FILL|XXX|PLACEHOLDER)\b[^\]]*\]/gi)) {
    hits.push({ kind: 'todo-marker', text: match[0] });
  }

  return hits;
}

/**
 * @param {string} text
 * @returns {boolean}
 */
export function hasSurvivingPlaceholder(text) {
  return findPlaceholders(text).length > 0;
}
