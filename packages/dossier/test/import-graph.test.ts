/**
 * Direct tests of `extractModuleSpecifiersFromSource` — the piece the ticket's
 * "failure mode I am most worried about" is about: "resolves imports with a
 * regex that misses `export * from`" or "only checks direct imports while the
 * real leak would be transitive". This file proves the FIRST half (every
 * static specifier form is captured, and things that merely LOOK like one in
 * text are not); `authoring-only-guard.test.ts` proves the second
 * (transitivity, via a real BFS) and runs the scanner against the actual
 * files on disk end to end.
 */
import { describe, expect, it } from 'vitest';
import { extractModuleSpecifiersFromSource } from './import-graph.js';

describe('extractModuleSpecifiersFromSource — every static specifier form', () => {
  it('a plain named import', () => {
    expect(extractModuleSpecifiersFromSource('f.ts', `import { x } from '@wcag-bot/dossier';`)).toEqual([
      '@wcag-bot/dossier',
    ]);
  });

  it('a default + namespace import', () => {
    expect(extractModuleSpecifiersFromSource('f.ts', `import * as d from '@wcag-bot/dossier';`)).toEqual([
      '@wcag-bot/dossier',
    ]);
  });

  it('a type-only import', () => {
    expect(
      extractModuleSpecifiersFromSource('f.ts', `import type { ComponentDossier } from '@wcag-bot/dossier';`),
    ).toEqual(['@wcag-bot/dossier']);
  });

  it('a bare side-effect import', () => {
    expect(extractModuleSpecifiersFromSource('f.ts', `import '@wcag-bot/dossier';`)).toEqual(['@wcag-bot/dossier']);
  });

  it('"export * from" — the exact form the ticket names as the regex failure mode', () => {
    expect(extractModuleSpecifiersFromSource('f.ts', `export * from '@wcag-bot/dossier';`)).toEqual([
      '@wcag-bot/dossier',
    ]);
  });

  it('"export * as ns from"', () => {
    expect(extractModuleSpecifiersFromSource('f.ts', `export * as dossier from '@wcag-bot/dossier';`)).toEqual([
      '@wcag-bot/dossier',
    ]);
  });

  it('"export { a } from"', () => {
    expect(
      extractModuleSpecifiersFromSource('f.ts', `export { parseDossier } from '@wcag-bot/dossier';`),
    ).toEqual(['@wcag-bot/dossier']);
  });

  it('"export type { a } from"', () => {
    expect(
      extractModuleSpecifiersFromSource('f.ts', `export type { ComponentDossier } from '@wcag-bot/dossier';`),
    ).toEqual(['@wcag-bot/dossier']);
  });

  it('dynamic import()', () => {
    expect(extractModuleSpecifiersFromSource('f.ts', `const d = await import('@wcag-bot/dossier');`)).toEqual([
      '@wcag-bot/dossier',
    ]);
  });

  it('import x = require(...)', () => {
    expect(extractModuleSpecifiersFromSource('f.ts', `import d = require('@wcag-bot/dossier');`)).toEqual([
      '@wcag-bot/dossier',
    ]);
  });

  it('multiple forms in one file are all collected', () => {
    const src = [
      `import { a } from '@wcag-bot/a11y-verify';`,
      `export * from '@wcag-bot/dossier';`,
      `export { b } from '@wcag-bot/gate0';`,
    ].join('\n');
    expect(extractModuleSpecifiersFromSource('f.ts', src).sort()).toEqual(
      ['@wcag-bot/a11y-verify', '@wcag-bot/dossier', '@wcag-bot/gate0'].sort(),
    );
  });
});

describe('extractModuleSpecifiersFromSource — does not fire on text that merely LOOKS like an import', () => {
  it('a specifier mentioned inside a line comment', () => {
    const src = `// see export * from '@wcag-bot/dossier' for the pattern\nconst x = 1;`;
    expect(extractModuleSpecifiersFromSource('f.ts', src)).toEqual([]);
  });

  it('a specifier mentioned inside a block comment', () => {
    const src = `/* import '@wcag-bot/dossier' is the wrong way to do this */\nconst x = 1;`;
    expect(extractModuleSpecifiersFromSource('f.ts', src)).toEqual([]);
  });

  it('a specifier-shaped ordinary string literal, not part of an import/export statement', () => {
    const src = `const warning = "do not import '@wcag-bot/dossier' from a verifier";`;
    expect(extractModuleSpecifiersFromSource('f.ts', src)).toEqual([]);
  });

  it('a specifier inside a JSDoc comment on an unrelated declaration', () => {
    const src = [
      '/**',
      " * Mirrors export * from '@wcag-bot/dossier' conceptually, but is not one.",
      ' */',
      'export function unrelated(): void {}',
    ].join('\n');
    expect(extractModuleSpecifiersFromSource('f.ts', src)).toEqual([]);
  });
});
