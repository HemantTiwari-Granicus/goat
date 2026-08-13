import { describe, expect, it } from 'vitest';
import { classifyProvenance, readProvenance } from '../src/provenance.js';
import type { RunnerPatch } from '../src/types.js';

const patch = (over: Record<string, unknown> = {}): RunnerPatch =>
  ({ files: [], changes: [], ...over }) as unknown as RunnerPatch;

describe('readProvenance', () => {
  it('reads a string provenance field', () => {
    expect(readProvenance(patch({ provenance: 'codemod:name-card-icon-buttons' }))).toBe(
      'codemod:name-card-icon-buttons',
    );
  });

  it('is undefined when the field is absent — the real Patch type today', () => {
    expect(readProvenance(patch())).toBeUndefined();
  });

  it('trims whitespace', () => {
    expect(readProvenance(patch({ provenance: '  codemod:x  ' }))).toBe('codemod:x');
  });

  it('treats an empty or whitespace-only string as absent', () => {
    expect(readProvenance(patch({ provenance: '' }))).toBeUndefined();
    expect(readProvenance(patch({ provenance: '   ' }))).toBeUndefined();
  });

  it('treats a non-string value as absent, defensively', () => {
    expect(readProvenance(patch({ provenance: 42 }))).toBeUndefined();
    expect(readProvenance(patch({ provenance: null }))).toBeUndefined();
    expect(readProvenance(patch({ provenance: { kind: 'codemod' } }))).toBeUndefined();
  });
});

describe('classifyProvenance — the safe-side rule', () => {
  it('absent provenance is model-authored', () => {
    const p = classifyProvenance(patch());
    expect(p.raw).toBeUndefined();
    expect(p.isModelAuthored).toBe(true);
    expect(p.label).toMatch(/model-authored/);
  });

  it("'codemod:' prefixed provenance is NOT model-authored", () => {
    const p = classifyProvenance(patch({ provenance: 'codemod:name-card-icon-buttons' }));
    expect(p.raw).toBe('codemod:name-card-icon-buttons');
    expect(p.isModelAuthored).toBe(false);
    expect(p.label).toContain('codemod:name-card-icon-buttons');
  });

  it("'model:' prefixed provenance is model-authored", () => {
    const p = classifyProvenance(patch({ provenance: 'model:cursor-agent' }));
    expect(p.isModelAuthored).toBe(true);
    expect(p.label).toContain('model:cursor-agent');
  });

  it('an unrecognised prefix stays on the safe side (model-authored)', () => {
    const p = classifyProvenance(patch({ provenance: 'human:jane' }));
    expect(p.isModelAuthored).toBe(true);
  });

  it('is case-sensitive: "Codemod:" is not the recognised prefix', () => {
    const p = classifyProvenance(patch({ provenance: 'Codemod:x' }));
    expect(p.isModelAuthored).toBe(true);
  });
});
