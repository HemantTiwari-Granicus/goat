import { describe, expect, it } from 'vitest';
import {
  extensionOf,
  isKnownType,
  scanArtifacts,
  strayShape,
} from '../../../scripts/diff-hygiene/artifacts.mjs';

describe('extensionOf', () => {
  it('reads an ordinary extension, lowercased', () => {
    expect(extensionOf('src/Checkbox.TSX')).toBe('tsx');
  });

  it('reads the last extension of a multi-dot name', () => {
    expect(extensionOf('types/index.d.ts')).toBe('ts');
  });

  it('returns null for a name with no extension', () => {
    expect(extensionOf('Makefile')).toBeNull();
  });

  it('does not read a leading dot as an extension', () => {
    expect(extensionOf('.gitignore')).toBeNull();
  });
});

describe('strayShape', () => {
  // The one that started this: BSD `sed -i` given GNU's argument order writes
  // a full duplicate of the file beside it. Committed on 2026-08-25 and the
  // gate exited 0.
  it('flags the BSD sed artifact that passed the gate on 2026-08-25', () => {
    const found = strayShape('packages/mosaic/src/components/Checkbox/Checkbox.tsx-e');
    expect(found).not.toBeNull();
    expect(found.shape).toBe('-e');
  });

  for (const [label, path] of [
    ['a patch backup', 'src/App.jsx.orig'],
    ['a rejected hunk', 'src/App.jsx.rej'],
    ['a hand-rolled backup', 'config/webpack.config.js.bak'],
    ['a vim swap file', 'src/.App.jsx.swp'],
    ['an emacs backup', 'src/App.jsx~'],
    ['a Finder artifact', 'src/components/.DS_Store'],
    ['a Windows Explorer artifact', 'assets/Thumbs.db'],
  ]) {
    it(`flags ${label}`, () => {
      expect(strayShape(path)).not.toBeNull();
    });
  }

  for (const [label, path] of [
    ['an ordinary component', 'src/components/Checkbox.tsx'],
    ['a declaration file', 'src/index.d.ts'],
    ['a dotfile', '.npmrc'],
    ['a kebab name that merely ends in e', 'src/utils/parse-node.ts'],
    ['a directory-ish name ending in e', 'src/theme'],
  ]) {
    it(`does not flag ${label}`, () => {
      expect(strayShape(path)).toBeNull();
    });
  }

  it('does not flag a bare -e suffix with no extension before it', () => {
    // `scripts/run-e` is a plausible real filename. The shape this check means
    // is an extension followed by `-e`, which is what `sed` writes.
    expect(strayShape('scripts/run-e')).toBeNull();
  });
});

describe('isKnownType', () => {
  for (const path of [
    'src/App.tsx',
    'docs/notes.md',
    'assets/logo.svg',
    'pnpm-lock.yaml',
    'LICENSE',
    'Dockerfile',
    '.editorconfig',
  ]) {
    it(`recognises ${path}`, () => {
      expect(isKnownType(path)).toBe(true);
    });
  }

  it('does not recognise an invented extension', () => {
    expect(isKnownType('src/thing.qqq')).toBe(false);
  });

  it('does not recognise a bare name that is not a known convention', () => {
    expect(isKnownType('src/scratch')).toBe(false);
  });
});

describe('scanArtifacts', () => {
  it('separates strays from unknown types', () => {
    const r = scanArtifacts([
      'src/Checkbox.tsx',
      'src/Checkbox.tsx-e',
      'src/thing.qqq',
    ]);
    expect(r.examined).toBe(3);
    expect(r.strays.map((s) => s.path)).toEqual(['src/Checkbox.tsx-e']);
    expect(r.unknown).toEqual(['src/thing.qqq']);
  });

  it('reports an empty scan as examined 0, not as a clean result', () => {
    const r = scanArtifacts([]);
    expect(r).toEqual({ examined: 0, strays: [], unknown: [] });
  });

  it('leaves a branch of ordinary additions with nothing to report', () => {
    const r = scanArtifacts(['src/A.tsx', 'src/A.test.tsx', 'docs/a.md']);
    expect(r.examined).toBe(3);
    expect(r.strays).toEqual([]);
    expect(r.unknown).toEqual([]);
  });

  it('counts a stray only once, and never also as unknown', () => {
    // `.tsx-e` has an unrecognised extension AND is a stray shape. Reporting
    // it twice would put one file in a FAIL list and a WARN list at the same
    // time, and a reader would have to work out they are the same file.
    const r = scanArtifacts(['src/A.tsx-e']);
    expect(r.strays).toHaveLength(1);
    expect(r.unknown).toEqual([]);
  });
});
