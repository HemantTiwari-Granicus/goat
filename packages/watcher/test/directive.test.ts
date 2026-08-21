import { describe, expect, it } from 'vitest';
import { DIRECTIVE_VERBS, isUnknownDirective, parseDirectives } from '../src/directive.js';

describe('parseDirectives', () => {
  it('reads a verb on a line of its own, anywhere in the body', () => {
    const d = parseDirectives('some prose\n\nwcag-bot: defect-alive\n\nmore prose');
    expect(d).toHaveLength(1);
    expect(d[0]?.signal).toBe('defect-alive');
  });

  it('tolerates the quoting and list markup a tracker adds', () => {
    expect(parseDirectives('> wcag-bot: rework')[0]?.signal).toBe('pr-changes-requested');
    expect(parseDirectives('- wcag-bot: no-action')[0]?.signal).toBe('no-action');
    expect(parseDirectives('WCAG-BOT:  QE-Pass ')[0]?.signal).toBe('ticket-closed-passed');
  });

  it('returns EVERY directive, not the first', () => {
    // Returning the first would let `no-action` written above `defect-alive`
    // silence a stop-the-line report.
    const d = parseDirectives('wcag-bot: no-action\nwcag-bot: defect-alive');
    expect(d.map((x) => x.signal)).toEqual(['no-action', 'defect-alive']);
  });

  it('reports an unrecognised verb rather than reading it as prose', () => {
    // `wcag-bot:` is the escape from prose, so a typo inside it must not fall
    // back to being prose.
    const d = parseDirectives('wcag-bot: defect-alve');
    expect(d).toHaveLength(1);
    expect(isUnknownDirective(d[0]!)).toBe(true);
    expect(d[0]?.raw).toBe('wcag-bot: defect-alve');
  });

  it('carries a reject label, and reports a bare reject as unknown', () => {
    expect(parseDirectives('wcag-bot: reject wrong-component')[0]).toMatchObject({ signal: 'reject', label: 'wrong-component' });
    expect(parseDirectives('wcag-bot: reject: wrong-component')[0]?.label).toBe('wrong-component');
    // A reject with no label is not a reject with an empty label: the driver
    // refuses a blank one because ARCHITECTURE §6 makes that label the input to
    // prompt and pattern-library work.
    expect(isUnknownDirective(parseDirectives('wcag-bot: reject')[0]!)).toBe(true);
  });

  it('ignores a mention that is not on its own line', () => {
    expect(parseDirectives('write `wcag-bot: defect-alive` to halt the campaign')).toHaveLength(0);
  });

  it('finds nothing in ordinary prose', () => {
    expect(parseDirectives('the focus ring is missing on the second tab')).toEqual([]);
  });

  it('publishes its vocabulary so a human can be told what to type', () => {
    expect(DIRECTIVE_VERBS).toContain('defect-alive');
    expect(DIRECTIVE_VERBS).toContain('no-action');
    expect(DIRECTIVE_VERBS).toContain('reject');
  });
});
