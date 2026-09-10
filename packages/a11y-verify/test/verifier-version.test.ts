/**
 * B14: `VERIFIER_VERSION` must cover the oracle's *behavior*, not just its
 * *shape*. Before this fix, `VERIFIER_VERSION` was `sha256(VERIFIER_COMPOSITION)`
 * — the gate id list, the kind→gate map, and `pipelineOnly: ['G5']` — and
 * nothing else. Editing the logic inside a gate (a threshold, a selector, a
 * scoring rule) changed what the oracle decided and moved the version not at
 * all, so two runs could report the identical `VERIFIER_VERSION` while being
 * graded by two different oracles.
 *
 * Measured proof this was true, captured against the real built `dist/`
 * before this fix landed (not reproduced as a test here, because the property
 * being tested — "content changes don't move the hash" — is the defect, and a
 * fixed codebase can no longer demonstrate its own former bug without
 * reintroducing it): flipping the WCAG large-text threshold in the compiled
 * `dist/gates/contrast.js` from `fontPx >= 24` to `fontPx >= 28` — a real
 * behavior change to G7 — left `VERIFIER_VERSION` at `oracle-c967892dbaa5` in
 * both cases. See the session report for the transcript.
 *
 * These tests assert the PROPERTY the fix establishes, never a literal
 * version string — the fix folds in a hash over the actually-emitted module
 * bytes (`dist/` in production, `src/` under vitest: different bytes, both
 * correct, see `hashModuleTree`'s doc comment), so the exact hash is
 * environment-dependent by design.
 */
import { mkdtempSync, rmSync, writeFileSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import ts from 'typescript';
import { hashModuleTree, verifierVersionFromInputs, walkModuleFiles } from '../src/verifier-version.js';
import { VERIFIER_VERSION } from '../src/index.js';

const tempDirs: string[] = [];

function makeTempDir(): string {
  const dir = mkdtempSync(join(tmpdir(), 'wcag-verifier-version-'));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir) rmSync(dir, { recursive: true, force: true });
  }
});

describe('hashModuleTree — fails closed on an empty walk', () => {
  it('throws when the directory has no eligible files', () => {
    const dir = makeTempDir();
    expect(() => hashModuleTree(dir)).toThrow(/zero files/);
  });

  it('throws when every file present is excluded (.d.ts, .map, .tsbuildinfo)', () => {
    const dir = makeTempDir();
    writeFileSync(join(dir, 'gate.d.ts'), 'export declare function f(): void;');
    writeFileSync(join(dir, 'gate.js.map'), '{}');
    writeFileSync(join(dir, 'tsconfig.tsbuildinfo'), '{}');
    expect(() => hashModuleTree(dir)).toThrow(/zero files/);
  });

  it('never falls back to a composition-only value — it throws instead', () => {
    // The one behavior this suite exists to forbid: an empty walk producing
    // *some* string that looks like a normal hash. A silent fallback here is
    // B14 one level down — a version that quietly stops covering anything.
    const dir = makeTempDir();
    expect(() => hashModuleTree(dir)).toThrow();
  });
});

describe('hashModuleTree — an in-place content change moves the hash', () => {
  it('editing one file\'s bytes changes the tree hash', () => {
    const dir = makeTempDir();
    writeFileSync(join(dir, 'contrast.js'), 'export const LARGE_TEXT_PX = 24;\n');
    const before = hashModuleTree(dir);

    // Simulate exactly the B14 scenario: an in-place edit to a gate's logic,
    // not its shape — same file, same export name, different behavior.
    writeFileSync(join(dir, 'contrast.js'), 'export const LARGE_TEXT_PX = 28;\n');
    const after = hashModuleTree(dir);

    expect(after).not.toBe(before);
  });

  it('a gate file nested under a subdirectory is covered by the walk', () => {
    const dir = makeTempDir();
    mkdirSync(join(dir, 'gates'));
    writeFileSync(join(dir, 'index.js'), 'export {};\n');
    writeFileSync(join(dir, 'gates', 'contrast.js'), 'export const LARGE_TEXT_PX = 24;\n');
    const before = hashModuleTree(dir);

    writeFileSync(join(dir, 'gates', 'contrast.js'), 'export const LARGE_TEXT_PX = 28;\n');
    const after = hashModuleTree(dir);

    expect(after).not.toBe(before);
  });

  it('renaming a file (same bytes, different path) also moves the hash', () => {
    const dir = makeTempDir();
    writeFileSync(join(dir, 'a.js'), 'export const x = 1;\n');
    const before = hashModuleTree(dir);

    rmSync(join(dir, 'a.js'));
    writeFileSync(join(dir, 'b.js'), 'export const x = 1;\n');
    const after = hashModuleTree(dir);

    expect(after).not.toBe(before);
  });

  it('is deterministic — hashing the same tree twice gives the same value', () => {
    const dir = makeTempDir();
    mkdirSync(join(dir, 'gates'));
    writeFileSync(join(dir, 'index.js'), 'export {};\n');
    writeFileSync(join(dir, 'gates', 'a.js'), 'export const a = 1;\n');
    writeFileSync(join(dir, 'gates', 'b.js'), 'export const b = 2;\n');
    expect(hashModuleTree(dir)).toBe(hashModuleTree(dir));
  });
});

describe('hashModuleTree — over-inclusion is the safe direction, not a bug', () => {
  it('adding a new module file (e.g. a new gate) moves the hash even though nothing else changed', () => {
    const dir = makeTempDir();
    writeFileSync(join(dir, 'index.js'), 'export {};\n');
    const before = hashModuleTree(dir);

    writeFileSync(join(dir, 'new-gate.js'), 'export const id = "G9";\n');
    const after = hashModuleTree(dir);

    expect(after).not.toBe(before);
  });
});

describe('walkModuleFiles — exclusion list', () => {
  it('excludes .d.ts, .map and .tsbuildinfo but keeps .js and .ts', () => {
    const dir = makeTempDir();
    writeFileSync(join(dir, 'gate.js'), 'export {};\n');
    writeFileSync(join(dir, 'gate.d.ts'), 'export declare const x: number;\n');
    writeFileSync(join(dir, 'gate.js.map'), '{}');
    writeFileSync(join(dir, 'gate.d.ts.map'), '{}');
    writeFileSync(join(dir, '.tsbuildinfo'), '{}');
    expect(walkModuleFiles(dir).sort()).toEqual(['gate.js']);
  });

  it('.d.ts/.map/.tsbuildinfo churn never moves the hash — only real module bytes do', () => {
    const dir = makeTempDir();
    writeFileSync(join(dir, 'gate.js'), 'export const x = 1;\n');
    const withoutSidecars = hashModuleTree(dir);

    writeFileSync(join(dir, 'gate.d.ts'), 'export declare const x: number;\n');
    writeFileSync(join(dir, 'gate.js.map'), JSON.stringify({ version: 3 }));
    writeFileSync(join(dir, 'build.tsbuildinfo'), JSON.stringify({ v: Math.random() }));
    const withSidecars = hashModuleTree(dir);

    expect(withSidecars).toBe(withoutSidecars);
  });
});

/**
 * The trade-off `removeComments: true` (packages/a11y-verify/tsconfig.json)
 * exists to buy: a comment-only source edit must not move `VERIFIER_VERSION`.
 * This exercises the REAL TypeScript compiler (not a regex comment-stripper —
 * CLAUDE.md is explicit that a regex here would be "a second parser") with the
 * same `removeComments` option the package's build uses, so the claim is
 * about actual compiled output, not an approximation of it.
 */
describe('removeComments makes a comment-only source edit invisible to the hash', () => {
  const compilerOptions: ts.CompilerOptions = {
    removeComments: true,
    module: ts.ModuleKind.NodeNext,
    target: ts.ScriptTarget.ES2022,
  };

  function compile(source: string): string {
    return ts.transpileModule(source, { compilerOptions }).outputText;
  }

  it('adding a comment produces byte-identical emitted output', () => {
    const withoutComment = compile('export const LARGE_TEXT_PX = 24;\n');
    const withComment = compile(
      '// WCAG 1.4.3: 24px (or 18.66px bold) counts as large text.\nexport const LARGE_TEXT_PX = 24;\n',
    );
    expect(withComment).toBe(withoutComment);
  });

  it('a JSDoc block comment is also stripped, so the tree hash does not move', () => {
    const dir = makeTempDir();
    writeFileSync(join(dir, 'contrast.js'), compile('export const LARGE_TEXT_PX = 24;\n'));
    const before = hashModuleTree(dir);

    const commented = compile(
      [
        '/**',
        ' * The threshold in the spec is authoritative, but report the WCAG',
        ' * large-text allowance so a FAIL is actionable rather than cryptic.',
        ' */',
        'export const LARGE_TEXT_PX = 24;',
        '',
      ].join('\n'),
    );
    writeFileSync(join(dir, 'contrast.js'), commented);
    const after = hashModuleTree(dir);

    expect(after).toBe(before);
  });

  it('by contrast, an actual logic edit through the same compiler DOES move the hash', () => {
    const dir = makeTempDir();
    writeFileSync(join(dir, 'contrast.js'), compile('export const LARGE_TEXT_PX = 24;\n'));
    const before = hashModuleTree(dir);

    writeFileSync(join(dir, 'contrast.js'), compile('export const LARGE_TEXT_PX = 28;\n'));
    const after = hashModuleTree(dir);

    expect(after).not.toBe(before);
  });
});

describe('VERIFIER_VERSION — format is a property, never a pinned literal', () => {
  it('matches oracle-<12 hex chars>, whatever the current hash happens to be', () => {
    expect(VERIFIER_VERSION).toMatch(/^oracle-[0-9a-f]{12}$/);
  });
});

describe('VERIFIER_VERSION — external engine bytes are part of the identity', () => {
  it('moves when axe source bytes change while local module bytes stay fixed', () => {
    const input = {
      composition: { gates: ['G1', 'G5'] },
      atVocabVersion: 'at-v1',
      moduleHash: 'same-local-module-tree',
      axeEngine: { name: 'axe-core', version: '4.13.0', sourceSha256: 'a'.repeat(64) },
    };
    expect(verifierVersionFromInputs(input)).not.toBe(
      verifierVersionFromInputs({
        ...input,
        axeEngine: { ...input.axeEngine, sourceSha256: 'b'.repeat(64) },
      }),
    );
  });
});
