import { describe, expect, it } from 'vitest';
import { hopCandidates } from '../../../scripts/check-diff-hygiene.mjs';

// The one-hop widening's path arithmetic. Every path here is a git path, which
// is always POSIX, so a backslash anywhere in this output is a defect on
// Windows rather than a cosmetic difference.
describe('hopCandidates', () => {
  it('offers the bare path first, then extensions, then index files', () => {
    const c = hopCandidates('packages/mosaic/src/components/Checkbox/Checkbox.tsx', './Checkbox.styled');
    expect(c[0]).toBe('packages/mosaic/src/components/Checkbox/Checkbox.styled');
    expect(c).toContain('packages/mosaic/src/components/Checkbox/Checkbox.styled.ts');
    expect(c).toContain('packages/mosaic/src/components/Checkbox/Checkbox.styled/index.tsx');
  });

  it('resolves a parent-directory specifier', () => {
    const c = hopCandidates('packages/mosaic/src/components/Checkbox/Checkbox.tsx', '../common/StyledOptionLabel');
    expect(c).toContain('packages/mosaic/src/components/common/StyledOptionLabel.tsx');
  });

  it('resolves two levels up', () => {
    const c = hopCandidates('a/b/c/d.tsx', '../../x');
    expect(c[0]).toBe('a/x');
  });

  it('handles a file at the repo root', () => {
    const c = hopCandidates('index.tsx', './lib');
    expect(c[0]).toBe('lib');
  });

  it('emits no backslash on any platform', () => {
    const c = hopCandidates('a/b/c.tsx', '../d');
    expect(c.some((p) => p.includes('\\'))).toBe(false);
  });

  it('never walks above the repo root', () => {
    // `..` popping an empty stack must not produce `../..` — a path outside
    // the repository is not a path `git show` can read, and silently reaching
    // for one would be the check leaving its boundary.
    const c = hopCandidates('a.tsx', '../../../etc/passwd');
    expect(c[0]).toBe('etc/passwd');
  });
});
