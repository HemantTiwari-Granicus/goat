import { describe, expect, it } from 'vitest';
import { ProfileError, loadProfile, parseProfile } from '../src/profile.js';

const VALID = {
  id: 'demo',
  description: 'a demo project',
  sourceRoots: ['src'],
  commands: { install: 'pnpm i', test: 'pnpm test', build: 'pnpm build' },
  ui: {
    kind: 'storybook',
    root: 'sb',
    storiesRoot: 'sb/stories',
    serve: 'pnpm sb dev',
    port: 6006,
    substrate: { watchesSource: true, rebuild: null },
    libraryPrefixes: ['#lib'],
  },
};

const without = (path: string): unknown => {
  const clone = structuredClone(VALID) as Record<string, unknown>;
  const parts = path.split('.');
  let cursor = clone;
  for (const part of parts.slice(0, -1)) cursor = cursor[part] as Record<string, unknown>;
  delete cursor[parts[parts.length - 1] as string];
  return clone;
};

describe('parseProfile', () => {
  it('accepts a complete profile', () => {
    expect(parseProfile(VALID, 'test').id).toBe('demo');
  });

  // The defect shape CLAUDE.md names: optional, with a safe-looking default.
  // Every one of these fields, absent, would render into a fix prompt as a
  // blank line — and a seat handed a blank invents a command.
  for (const field of [
    'id',
    'description',
    'sourceRoots',
    'commands.install',
    'commands.test',
    'commands.build',
    'ui.kind',
    'ui.root',
    'ui.storiesRoot',
    'ui.serve',
    'ui.port',
    'ui.substrate',
    'ui.libraryPrefixes',
  ]) {
    it(`refuses a profile missing ${field}`, () => {
      expect(() => parseProfile(without(field), 'test')).toThrow(ProfileError);
    });
  }

  it('refuses a missing watchesSource rather than assuming the substrate watches', () => {
    // The whole reason this field exists. A default of `true` here would make
    // `packages/runner` wait for a rebuild that never happens, and report a
    // fail-closed verdict against a fix that is real.
    const raw = structuredClone(VALID);
    delete (raw.ui.substrate as Partial<typeof raw.ui.substrate>).watchesSource;
    expect(() => parseProfile(raw, 'test')).toThrow(/watchesSource/);
  });

  it('refuses watchesSource:false with no rebuild command', () => {
    const raw = structuredClone(VALID);
    raw.ui.substrate = { watchesSource: false, rebuild: null };
    expect(() => parseProfile(raw, 'test')).toThrow(/rebuild/);
  });

  it('refuses watchesSource:true carrying a rebuild command', () => {
    const raw = structuredClone(VALID);
    raw.ui.substrate = { watchesSource: true, rebuild: 'pnpm build' } as never;
    expect(() => parseProfile(raw, 'test')).toThrow(/rebuild/);
  });

  it('accepts watchesSource:false with a rebuild command', () => {
    const raw = structuredClone(VALID);
    raw.ui.substrate = { watchesSource: false, rebuild: 'pnpm build:esm' } as never;
    expect(parseProfile(raw, 'test').ui.substrate.rebuild).toBe('pnpm build:esm');
  });

  it('refuses a blank command, which would render as an empty prompt line', () => {
    const raw = structuredClone(VALID);
    raw.commands.test = '   ';
    expect(() => parseProfile(raw, 'test')).toThrow(ProfileError);
  });

  it('refuses a command made only of invisible codepoints', () => {
    const raw = structuredClone(VALID);
    raw.commands.test = String.fromCodePoint(0x200b, 0x2800);
    expect(() => parseProfile(raw, 'test')).toThrow(ProfileError);
  });

  it('refuses an absolute path — a profile must not carry a machine location', () => {
    const raw = structuredClone(VALID);
    raw.sourceRoots = ['/Users/someone/repo/src'];
    expect(() => parseProfile(raw, 'test')).toThrow(/repo-relative/);
  });

  it('refuses a Windows drive-letter path', () => {
    const raw = structuredClone(VALID);
    raw.ui.root = 'C:/repo/sb';
    expect(() => parseProfile(raw, 'test')).toThrow(/repo-relative/);
  });

  it('refuses a path that escapes the repo with ..', () => {
    const raw = structuredClone(VALID);
    raw.ui.storiesRoot = '../outside/stories';
    expect(() => parseProfile(raw, 'test')).toThrow(/repo-relative/);
  });

  it('refuses an empty sourceRoots list', () => {
    const raw = structuredClone(VALID);
    raw.sourceRoots = [];
    expect(() => parseProfile(raw, 'test')).toThrow(ProfileError);
  });

  it('names every failing field in one message', () => {
    const raw = structuredClone(VALID);
    raw.commands.test = '';
    raw.commands.build = '';
    try {
      parseProfile(raw, 'test');
      expect.unreachable('should have thrown');
    } catch (err) {
      expect((err as Error).message).toMatch(/commands\.test/);
      expect((err as Error).message).toMatch(/commands\.build/);
    }
  });
});

describe('loadProfile', () => {
  it('loads the sv-mosaic profile that ships with this repository', () => {
    const p = loadProfile('sv-mosaic');
    expect(p.id).toBe('sv-mosaic');
    expect(p.ui.kind).toBe('storybook');
    expect(p.sourceRoots).toEqual(['packages/mosaic/src']);
  });

  // Measured on the real checkout: `packages/storybook` depends on
  // `@simpleview/sv-mosaic: workspace:*`, whose `exports` resolve to
  // `dist/esm`, and neither vite.config.ts nor .storybook/main.ts aliases the
  // package to src. Storybook serves prebuilt output.
  it('records that mosaic storybook does NOT watch source, and names the rebuild', () => {
    const p = loadProfile('sv-mosaic');
    expect(p.ui.substrate.watchesSource).toBe(false);
    expect(p.ui.substrate.rebuild).toBe('pnpm --filter @simpleview/sv-mosaic build:esm');
  });

  it('refuses an id that is not a safe file name', () => {
    expect(() => loadProfile('../../etc/passwd')).toThrow(ProfileError);
  });

  it('refuses an unknown id with a readable message', () => {
    expect(() => loadProfile('does-not-exist')).toThrow(/cannot read profile/);
  });
});
