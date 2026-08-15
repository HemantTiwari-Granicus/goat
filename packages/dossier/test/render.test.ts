import { describe, expect, it } from 'vitest';
import { renderDossierForBrief, truncateToUtf8ByteBudget } from '../src/render.js';
import { parseDossier } from '../src/parse.js';
import type { ComponentDossier } from '../src/types.js';
import { validDossierInput } from './dossier-fixture.js';

function bytesOf(s: string): number {
  return Buffer.byteLength(s, 'utf8');
}

function bigDossier(): ComponentDossier {
  const result = parseDossier({
    ...validDossierInput(),
    propChain: {
      status: 'known',
      value: Array.from({ length: 40 }, (_, i) => ({
        component: `Hop${i}`,
        file: `src/components/Hop${i}.tsx`,
        props: ['onClose', 'anchorEl', 'disablePortal'],
      })),
    },
    consumers: { status: 'known', value: Array.from({ length: 200 }, (_, i) => `src/pages/Consumer${i}.tsx`) },
    knownQuirks: {
      status: 'known',
      value: Array.from({ length: 100 }, (_, i) => `Quirk number ${i}: MUI does something non-obvious here.`),
    },
  });
  if (!result.ok) throw new Error('fixture dossier failed to parse');
  return result.dossier;
}

describe('truncateToUtf8ByteBudget', () => {
  it('returns the input unchanged when it already fits', () => {
    expect(truncateToUtf8ByteBudget('hello', 100)).toBe('hello');
  });

  it('never cuts through a multi-byte codepoint, and never exceeds the budget', () => {
    // "hello " = 6 bytes, the emoji is 4 bytes (UTF-8), " world" = 6 bytes.
    const s = 'hello \u{1F600} world';
    for (let n = 0; n <= bytesOf(s) + 2; n++) {
      const out = truncateToUtf8ByteBudget(s, n);
      const outBytes = bytesOf(out);
      expect(outBytes, `budget ${n} produced ${outBytes} bytes: ${JSON.stringify(out)}`).toBeLessThanOrEqual(n);
      // And it must not contain the replacement character U+FFFD, which is
      // what a naive `Buffer.subarray(0, n).toString('utf8')` emits when the
      // cut lands inside the emoji's 4-byte sequence.
      expect(out.includes('�')).toBe(false);
    }
  });

  it('returns "" for a non-positive budget', () => {
    expect(truncateToUtf8ByteBudget('hello', 0)).toBe('');
    expect(truncateToUtf8ByteBudget('hello', -5)).toBe('');
  });
});

describe('renderDossierForBrief — never exceeds the budget', () => {
  it('fits a generous budget without truncating', () => {
    const dossier = bigDossier();
    const generous = 1_000_000;
    const result = renderDossierForBrief(dossier, { maxBytes: generous });
    expect(result.truncated).toBe(false);
    expect(result.bytes).toBeLessThanOrEqual(generous);
    expect(result.text).toContain(dossier.componentPath);
    expect(result.text).toContain('Consumer199.tsx');
    expect(result.text).toContain('Quirk number 99');
  });

  it('truncates a large dossier to fit a small budget, and the byte count is exact', () => {
    const dossier = bigDossier();
    const result = renderDossierForBrief(dossier, { maxBytes: 500 });
    expect(result.truncated).toBe(true);
    expect(result.bytes).toBeLessThanOrEqual(500);
    expect(result.bytes).toBe(bytesOf(result.text));
  });

  it('drops knownQuirks before consumers before propChain, keeping the header longest', () => {
    const dossier = bigDossier();
    // A budget big enough for the header + propChain + consumers, but not
    // knownQuirks (knownQuirks alone is ~100 lines of prose).
    const full = renderDossierForBrief(dossier, { maxBytes: 1_000_000 });
    const withoutQuirksOnly = full.text.split('### Known quirks')[0] as string;
    const budget = bytesOf(withoutQuirksOnly) + 200; // headroom for the truncation note

    const result = renderDossierForBrief(dossier, { maxBytes: budget });
    expect(result.truncated).toBe(true);
    expect(result.text).toContain('### Prop chain');
    expect(result.text).toContain('### Consumers');
    expect(result.text).not.toContain('### Known quirks');
    expect(result.text).toContain(dossier.componentPath);
  });

  it('holds for a wide range of budgets, never once exceeding maxBytes', () => {
    const dossier = bigDossier();
    for (const maxBytes of [0, 1, 2, 5, 10, 50, 100, 200, 500, 1000, 5000, 50_000]) {
      const result = renderDossierForBrief(dossier, { maxBytes });
      expect(result.bytes, `maxBytes=${maxBytes}`).toBeLessThanOrEqual(maxBytes);
      expect(result.bytes, `maxBytes=${maxBytes}`).toBe(bytesOf(result.text));
    }
  });

  it('an impossibly tiny budget still returns without throwing', () => {
    const dossier = bigDossier();
    expect(() => renderDossierForBrief(dossier, { maxBytes: 1 })).not.toThrow();
    const result = renderDossierForBrief(dossier, { maxBytes: 1 });
    expect(result.bytes).toBeLessThanOrEqual(1);
    expect(result.truncated).toBe(true);
  });

  it('maxBytes: 0 renders nothing, never throws, never exceeds 0 bytes', () => {
    const dossier = bigDossier();
    const result = renderDossierForBrief(dossier, { maxBytes: 0 });
    expect(result).toEqual({ text: '', truncated: true, bytes: 0 });
  });

  it('a multi-byte character in the header is never split into a replacement character, at any tiny budget', () => {
    // Section-dropping (knownQuirks/consumers/propChain) only ever includes a
    // section WHOLE or excludes it entirely — the only place this module ever
    // cuts mid-content is the last-resort raw byte truncation of the bare
    // header. So the emoji has to be IN the header, and the budget swept
    // across a small range, to actually force a cut through it rather than
    // just dropping the section that contains it (which would prove nothing
    // about boundary safety — it would just make the emoji absent).
    const result = parseDossier({ ...validDossierInput(), componentPath: 'src/components/\u{1F600}Tooltip.tsx' });
    if (!result.ok) throw new Error('fixture failed to parse');
    const headerBytes = bytesOf(renderDossierForBrief(result.dossier, { maxBytes: 1_000_000 }).text.split('\n\n### ')[0] as string);

    for (let maxBytes = 1; maxBytes <= headerBytes; maxBytes += 1) {
      const rendered = renderDossierForBrief(result.dossier, { maxBytes });
      expect(rendered.bytes, `maxBytes=${maxBytes}`).toBeLessThanOrEqual(maxBytes);
      expect(rendered.bytes, `maxBytes=${maxBytes}`).toBe(bytesOf(rendered.text));
      expect(rendered.text.includes('�'), `maxBytes=${maxBytes} produced ${JSON.stringify(rendered.text)}`).toBe(false);
    }
  });

  it('explicitly states "unknown" fields in the rendered text rather than omitting the section silently', () => {
    const result = parseDossier({
      ...validDossierInput(),
      consumers: { status: 'unknown', reason: 'did not look for consumers' },
    });
    if (!result.ok) throw new Error('fixture failed to parse');
    const rendered = renderDossierForBrief(result.dossier, { maxBytes: 1_000_000 });
    expect(rendered.text).toContain('unknown');
    expect(rendered.text).toContain('did not look for consumers');
  });
});

describe('renderDossierForBrief — the dossier is what gets cut, never the ticket or the assertions', () => {
  /**
   * `renderDossierForBrief` never sees ticket or assertion text at all — it
   * cannot truncate what it was never given. This test proves the practical
   * consequence: a toy brief-composer that reserves its OWN budget for
   * ticket+assertions up front, and hands this function only the remainder,
   * always gets the ticket and assertions back byte-for-byte, however small
   * the total budget gets — only the dossier's own block shrinks.
   */
  function composeToyBrief(ticketText: string, assertionsText: string, dossier: ComponentDossier, totalBudget: number): string {
    const reserved = bytesOf(ticketText) + bytesOf(assertionsText);
    const dossierBudget = Math.max(0, totalBudget - reserved);
    const dossierBlock = renderDossierForBrief(dossier, { maxBytes: dossierBudget });
    return `${ticketText}\n\n${assertionsText}\n\n${dossierBlock.text}`;
  }

  it('keeps the ticket and assertions fully intact as the total budget shrinks toward just barely enough', () => {
    const dossier = bigDossier();
    const ticketText = 'TICKET: DMSMVR-9999 — Tooltip has no accessible description on focus.';
    const assertionsText = 'ASSERTIONS: focus-exposes-description on .tooltip-trigger must hold.';

    for (const totalBudget of [10_000_000, 5000, 1000, 400, bytesOf(ticketText) + bytesOf(assertionsText) + 50]) {
      const brief = composeToyBrief(ticketText, assertionsText, dossier, totalBudget);
      expect(brief, `totalBudget=${totalBudget}`).toContain(ticketText);
      expect(brief, `totalBudget=${totalBudget}`).toContain(assertionsText);
    }
  });
});
