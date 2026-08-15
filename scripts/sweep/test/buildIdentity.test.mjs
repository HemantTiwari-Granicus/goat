import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { hashPaths, expandGlobDirs, compareBuildIdentity } from '../lib/buildIdentity.mjs';

let root;

beforeEach(() => {
  root = mkdtempSync(join(tmpdir(), 'sweep-buildid-'));
  mkdirSync(join(root, 'packages', 'foo', 'dist'), { recursive: true });
  mkdirSync(join(root, 'packages', 'bar', 'dist'), { recursive: true });
  writeFileSync(join(root, 'packages', 'foo', 'dist', 'index.js'), 'console.log("foo")');
  writeFileSync(join(root, 'packages', 'bar', 'dist', 'index.js'), 'console.log("bar")');
});

afterEach(() => {
  rmSync(root, { recursive: true, force: true });
});

describe('expandGlobDirs', () => {
  it('resolves a single "*" wildcard segment to existing directories only', () => {
    const dirs = expandGlobDirs(root, 'packages/*/dist').map((d) => d.replace(root, ''));
    expect(dirs.sort()).toEqual(['/packages/bar/dist', '/packages/foo/dist'].sort());
  });

  it('returns an empty list for a pattern that matches nothing', () => {
    expect(expandGlobDirs(root, 'nonexistent/*/dist')).toEqual([]);
  });
});

describe('hashPaths', () => {
  it('is deterministic across repeated calls with no changes', () => {
    const a = hashPaths(root, ['packages/*/dist']);
    const b = hashPaths(root, ['packages/*/dist']);
    expect(a.digest).toBe(b.digest);
    expect(a.fileCount).toBe(2);
  });

  it('changes when a hashed file\'s content changes', () => {
    const before = hashPaths(root, ['packages/*/dist']);
    writeFileSync(join(root, 'packages', 'foo', 'dist', 'index.js'), 'console.log("foo MUTATED")');
    const after = hashPaths(root, ['packages/*/dist']);
    expect(after.digest).not.toBe(before.digest);
  });

  it('reports zero files for a pattern matching only empty/missing directories, without throwing', () => {
    const r = hashPaths(root, ['nowhere/*/dist']);
    expect(r.fileCount).toBe(0);
    expect(typeof r.digest).toBe('string');
  });
});

describe('compareBuildIdentity', () => {
  it('PASSES when before/after digests match (no rebuild happened mid-sweep)', () => {
    const before = hashPaths(root, ['packages/*/dist']);
    const after = hashPaths(root, ['packages/*/dist']);
    const cmp = compareBuildIdentity(before, after);
    expect(cmp.pass).toBe(true);
  });

  it('RED: FAILS when a file changes between the before and after snapshot (a rebuild happened mid-sweep)', () => {
    const before = hashPaths(root, ['packages/*/dist']);
    // Simulate a concurrent rebuild landing between the two snapshots.
    writeFileSync(join(root, 'packages', 'foo', 'dist', 'index.js'), 'console.log("rebuilt")');
    const after = hashPaths(root, ['packages/*/dist']);
    const cmp = compareBuildIdentity(before, after);
    expect(cmp.pass).toBe(false);
    expect(cmp.reason).toMatch(/CHANGED during the sweep/);
  });

  it('RED: FAILS when a file is added between snapshots, even if existing files are untouched', () => {
    const before = hashPaths(root, ['packages/*/dist']);
    writeFileSync(join(root, 'packages', 'foo', 'dist', 'new-chunk.js'), 'console.log("new")');
    const after = hashPaths(root, ['packages/*/dist']);
    expect(compareBuildIdentity(before, after).pass).toBe(false);
  });
});
