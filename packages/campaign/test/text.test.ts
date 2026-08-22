import { describe, expect, it } from 'vitest';
import { BlankFieldError, MissingFieldError } from '../src/errors.js';
import { requireVisibleText } from '../src/text.js';

/**
 * The eleven invisible codepoints `.trim()` lets through, plus the three Unicode
 * does not classify as Format or Control so `\p{Cf}`/`\p{Cc}` alone would miss
 * them. A scorecard row keyed on any of these was accepted on the rejected
 * branch.
 */
const INVISIBLE = [
  '\u200b', // ZERO WIDTH SPACE
  '\u200c', // ZERO WIDTH NON-JOINER
  '\u200d', // ZERO WIDTH JOINER
  '\u200e', // LEFT-TO-RIGHT MARK
  '\u200f', // RIGHT-TO-LEFT MARK
  '\u2060', // WORD JOINER
  '\u2061', // FUNCTION APPLICATION
  '\u061c', // ARABIC LETTER MARK
  '\u180e', // MONGOLIAN VOWEL SEPARATOR — Mn, not Cf
  '\u3164', // HANGUL FILLER — Lo
  '\u2800', // BRAILLE PATTERN BLANK — So
  '\u0000', // NULL
  '\ufeff', // ZERO WIDTH NO-BREAK SPACE
];

describe('requireVisibleText', () => {
  it('accepts real content and returns it unchanged', () => {
    expect(requireVisibleText('k', 'MOS-1850')).toBe('MOS-1850');
  });

  it('strips whitespace edges and returns the value the caller must store', () => {
    expect(requireVisibleText('k', '  MOS-1850\t')).toBe('MOS-1850');
    expect(requireVisibleText('k', '\r\nMOS-1850\r\n')).toBe('MOS-1850');
  });

  it('strips invisible edges too, not only the ECMA whitespace set', () => {
    expect(requireVisibleText('k', '\u200bMOS-1850\u200b')).toBe('MOS-1850');
    expect(requireVisibleText('k', '\u2800 MOS-1850 \u180e')).toBe('MOS-1850');
  });

  it.each(INVISIBLE)('refuses a value made only of %j', (cp) => {
    expect(() => requireVisibleText('k', cp)).toThrow(BlankFieldError);
    expect(() => requireVisibleText('k', ` ${cp} ${cp}`)).toThrow(BlankFieldError);
  });

  it('refuses empty and whitespace-only', () => {
    for (const v of ['', ' ', '\t\n', '\u00a0', '\u3000']) {
      expect(() => requireVisibleText('k', v), JSON.stringify(v)).toThrow(BlankFieldError);
    }
  });

  it('keeps a value that has an invisible codepoint *between* visible characters', () => {
    // Deliberately narrow: a joined emoji or a bidi-marked string still has real
    // content, and stripping it would corrupt the value rather than reject it.
    expect(requireVisibleText('k', 'MOS\u200b1850')).toBe('MOS\u200b1850');
  });

  it('separates absent from blank, because the operator actions differ', () => {
    expect(() => requireVisibleText('k', undefined)).toThrow(MissingFieldError);
    expect(() => requireVisibleText('k', null)).toThrow(MissingFieldError);
    expect(() => requireVisibleText('k', 42)).toThrow(BlankFieldError);
  });

  it('names the field in the refusal', () => {
    try {
      requireVisibleText('tickets[3].ticketKey', '\u200b');
      expect.unreachable('should have refused');
    } catch (err) {
      expect((err as Error).message).toContain('tickets[3].ticketKey');
    }
  });
});
