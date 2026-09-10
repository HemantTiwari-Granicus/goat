import { describe, expect, it } from 'vitest';
import { createHash } from 'node:crypto';
import { parseParameterFacts } from '../src/parameter-facts.js';

function document(overrides: Record<string, unknown> = {}): string {
  return JSON.stringify({
    ticketKey: 'MOS-1910',
    candidateKey: 'pattern:failed-submit-focuses-first-error',
    params: [
      { name: 'form', kind: 'selector', value: 'form' },
      { name: 'submit', kind: 'selector', value: 'form button[aria-label="Save"]' },
      { name: 'errorTarget', kind: 'selector', value: '#email-input' },
      { name: 'orderedFields', kind: 'selector', value: 'form input:not([aria-hidden="true"])' },
    ],
    provenance: {
      source: 'MOS-1910/parameter-facts.json',
      probe: 'keyboard-invalid-email: fill Required=ok, Email=bad, then focus Save',
      observedAt: '2026-09-09T21:15:15.510Z',
      evidenceSha256: 'b'.repeat(64),
    },
    ...overrides,
  });
}

describe('parseParameterFacts', () => {
  it('accepts the exact typed Gate 0 namespace and preserves provenance', () => {
    const raw = document();
    const result = parseParameterFacts(raw, 'MOS-1910');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.facts.factsSha256).toBe(createHash('sha256').update(raw).digest('hex'));
    expect(result.facts.params.map((p) => p.name)).toEqual([
      'form', 'submit', 'errorTarget', 'orderedFields',
    ]);
    expect(result.facts.provenance.probe).toContain('focus Save');
  });

  it.each([
    ['unknown key', { candidateKey: 'pattern:not-real' }, 'not in the catalogue'],
    ['wrong family', { candidateKey: 'abstain:no-key', params: [] }, 'require a pattern:*'],
    ['unknown top field', { unrecognized: 'MOS-1910' }, 'unknown field'],
    ['non-array params', { params: { form: 'form' } }, 'must be an array'],
    ['missing param', {
      params: [
        { name: 'form', kind: 'selector', value: 'form' },
        { name: 'submit', kind: 'selector', value: '#save' },
        { name: 'errorTarget', kind: 'selector', value: '#email-input' },
      ],
    }, 'missing required'],
    ['duplicate param', {
      params: [
        { name: 'form', kind: 'selector', value: 'form' },
        { name: 'form', kind: 'selector', value: '#other' },
      ],
    }, 'duplicate param'],
    ['unknown param', {
      params: [
        { name: 'form', kind: 'selector', value: 'form' },
        { name: 'submit', kind: 'selector', value: '#save' },
        { name: 'errorTarget', kind: 'selector', value: '#email-input' },
        { name: 'orderedFields', kind: 'selector', value: 'input' },
        { name: 'emailField', kind: 'selector', value: '#email-input' },
      ],
    }, 'defines no measured'],
    ['wrong kind', {
      params: [
        { name: 'form', kind: 'count', value: 1 },
        { name: 'submit', kind: 'selector', value: '#save' },
        { name: 'errorTarget', kind: 'selector', value: '#email-input' },
        { name: 'orderedFields', kind: 'selector', value: 'input' },
      ],
    }, 'must declare kind'],
    ['blank selector', {
      params: [
        { name: 'form', kind: 'selector', value: ' ' },
        { name: 'submit', kind: 'selector', value: '#save' },
        { name: 'errorTarget', kind: 'selector', value: '#email-input' },
        { name: 'orderedFields', kind: 'selector', value: 'input' },
      ],
    }, 'must not be empty'],
  ] as const)('refuses %s', (_label, overrides, message) => {
    const result = parseParameterFacts(document(overrides as Record<string, unknown>), 'MOS-1910');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain(message);
  });

  it('refuses facts for a different ticket', () => {
    const result = parseParameterFacts(document({ ticketKey: 'MOS-1909' }), 'MOS-1910');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.reason).toContain('does not match classification ticket');
  });
});
