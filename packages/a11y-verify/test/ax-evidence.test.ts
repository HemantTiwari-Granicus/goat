import { describe, expect, it } from 'vitest';
import { accessibleNodeEvidence, ARIA_SNAPSHOT_CAPABILITIES, CDP_CAPABILITIES } from '../src/ax/node.js';

describe('AX evidence serialization', () => {
  it.each([ARIA_SNAPSHOT_CAPABILITIES, CDP_CAPABILITIES])('preserves capability members through a JSON round trip', capabilities => {
    const node = { role: 'navigation', name: '', states: {}, source: 'aria-snapshot' as const, capabilities, description: undefined, value: undefined };
    const evidence = accessibleNodeEvidence(node);
    expect(evidence).toEqual(JSON.parse(JSON.stringify(evidence)));
    expect(evidence?.capabilities).toEqual([...capabilities].sort());
    expect(node.capabilities).toBe(capabilities);
  });
  it('preserves measured description and value and represents an absent node as null', () => {
    expect(accessibleNodeEvidence({ role: 'slider', name: 'Volume', states: {}, source: 'cdp-ax-tree', capabilities: CDP_CAPABILITIES, value: 0, description: '' })).toMatchObject({ value: 0, description: '' });
    expect(accessibleNodeEvidence(null)).toBeNull();
    expect(accessibleNodeEvidence(undefined)).toBeNull();
  });
});
