/**
 * Decision B: structured node facts — never parsed from prose.
 */
import { describe, it, expect } from 'vitest';
import { captureNodeFacts } from '../src/node-facts.js';

describe('captureNodeFacts', () => {
  it('returns structured tag/role/attributeNames/parentLandmark from the page', async () => {
    const page = {
      evaluate: async (_fn: (sel: string) => unknown, _sel: string) => ({
        tag: 'button',
        role: 'button',
        attributeNames: ['type', 'aria-pressed', 'class'],
        parentLandmark: 'main',
      }),
    };
    const facts = await captureNodeFacts(page, '#go');
    expect(facts).toEqual({
      tag: 'button',
      role: 'button',
      attributeNames: ['type', 'aria-pressed', 'class'],
      parentLandmark: 'main',
    });
  });

  it('returns null for an empty selector or a miss', async () => {
    expect(await captureNodeFacts({ evaluate: async () => null }, '')).toBeNull();
    expect(await captureNodeFacts({ evaluate: async () => null }, '#missing')).toBeNull();
  });
});
