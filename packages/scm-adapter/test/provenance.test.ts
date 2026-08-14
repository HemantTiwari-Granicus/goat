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

  // D1's judgment call: `model:<id>` is not gated by a `model:` prefix match
  // or an allow-list of known provider ids — either would need updating every
  // time `@wcag-bot/fix-agent`'s provider namespace grows, and an allow-list
  // in particular tempts a future author into "known id => may auto-merge",
  // which is the exact direction PatchProvenance's doc says must never happen.
  // Instead the safe side is the *default*: anything not positively matching
  // `codemod:` is model-authored, so an arbitrary/unknown provider id needs no
  // entry anywhere in this package to classify correctly. Pinned here so a
  // future rewrite toward prefix- or allow-list-matching cannot regress it.
  it('an unknown, never-registered provider id is model-authored with no allow-list needed', () => {
    const p = classifyProvenance(patch({ provenance: 'model:some-future-provider-nobody-registered' }));
    expect(p.isModelAuthored).toBe(true);
    expect(p.label).toContain('model:some-future-provider-nobody-registered');
  });

  it('a built provider (bedrock) is model-authored exactly like cursor-agent', () => {
    const p = classifyProvenance(patch({ provenance: 'model:bedrock' }));
    expect(p.isModelAuthored).toBe(true);
  });

  it('is case-sensitive: "Codemod:" is not the recognised prefix', () => {
    const p = classifyProvenance(patch({ provenance: 'Codemod:x' }));
    expect(p.isModelAuthored).toBe(true);
  });
});
