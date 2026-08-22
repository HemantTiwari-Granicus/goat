import { BlankFieldError, MissingFieldError } from './errors.js';

/**
 * The invisible-codepoint set, built the way `@wcag-bot/job-report`'s `nonBlank`
 * builds it and for the same measured reason: `String.prototype.trim()` removes
 * only the ECMA-262 WhiteSpace/LineTerminator set, so a lone U+200B ZERO WIDTH
 * SPACE survives `.trim()` unchanged and a row keyed on one is accepted.
 *
 * Three of these are not Format or Control, so `\p{Cf}`/`\p{Cc}` alone miss them:
 * U+180E MONGOLIAN VOWEL SEPARATOR (recategorised into Mn), U+3164 HANGUL FILLER
 * (Lo), U+2800 BRAILLE PATTERN BLANK (So).
 */
// Built from numeric code points rather than literal characters: an invisible
// codepoint typed into this file would be as unreviewable in a diff as the bug
// it fixes.
const EXTRA_BLANK_CODE_POINTS = [0x180e, 0x3164, 0x2800].map((cp) => String.fromCodePoint(cp)).join('');
const INVISIBLE_CLASS = `[\\s\\p{Cf}\\p{Cc}${EXTRA_BLANK_CODE_POINTS}]`;
const INVISIBLE_EDGES = new RegExp(`^${INVISIBLE_CLASS}+|${INVISIBLE_CLASS}+$`, 'gu');
const INVISIBLE_ANYWHERE = new RegExp(INVISIBLE_CLASS, 'gu');

/**
 * The one blank check in this package, and the one place edges are stripped.
 *
 * Two failures this replaces, both measured on the rejected branch: three
 * divergent copies of the check, and one call site that ran the check and threw
 * the **return value** away, storing the untrimmed input — so `"MOS-1850 "` and
 * `"MOS-1850"` became two scorecard rows written to two files.
 *
 * Callers must use what this returns. It is the only normalised form.
 */
export function requireVisibleText(path: string, value: unknown): string {
  if (value === undefined || value === null) {
    throw new MissingFieldError(path, 'expected a string that renders as something');
  }
  if (typeof value !== 'string') {
    throw new BlankFieldError(path, value);
  }
  const trimmed = value.replace(INVISIBLE_EDGES, '');
  if (trimmed.replace(INVISIBLE_ANYWHERE, '').length === 0) {
    throw new BlankFieldError(path, value);
  }
  return trimmed;
}
