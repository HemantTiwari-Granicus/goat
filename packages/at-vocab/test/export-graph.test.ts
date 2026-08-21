/**
 * Constraint C3, mechanically: **[UNVERIFIED] and behavior-level [JAWS-BIN]
 * entries are not importable by decision paths.**
 *
 * The plan asks for this to be "enforced by a test on the package's export
 * graph", and the reason it is a graph walk rather than a lint rule is the one
 * `packages/dossier/test/import-graph.ts` already learned here: a regex misses
 * `export * from`, and a hand-maintained allowlist rots the moment a file is
 * added. This walks the real module graph from the real entry point with the
 * TypeScript parser, so a *transitive* leak — index imports X, X imports
 * advisory — is caught too, even though index never names advisory.
 *
 * **Proof that this guard can fail.** On 2026-08-16 `src/conveyance.ts` was
 * temporarily given `import { ADVISORY_CLAIMS } from './advisory.js';`, this
 * suite was run, and it went red with exactly:
 *
 *     AssertionError: advisory.ts is reachable from the decision-path entry point:
 *       index.ts → conveyance.ts → advisory.ts: expected [ …(3) ] to be null
 *
 * The probe was reverted before committing. A guard nobody has seen fail is not
 * a guard — and note the second and third tests below, which exist so that a
 * broken path resolver cannot make the first one pass vacuously ("reaches
 * nothing" and "does not reach advisory" are otherwise the same result).
 */
import { readFileSync, existsSync } from 'node:fs';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import * as ts from 'typescript';

const SRC = resolve(dirname(fileURLToPath(import.meta.url)), '..', 'src');

/**
 * Module specifiers of every import AND export declaration in a file.
 *
 * `ts.isExportDeclaration(...).moduleSpecifier` is populated uniformly for
 * `export * from`, `export * as ns from`, `export {a} from` and
 * `export type {a} from` — one AST check covers all four, where matching on
 * source text could also be fooled by a specifier inside a comment or an
 * ordinary string literal.
 */
function specifiersOf(file: string): string[] {
  const source = ts.createSourceFile(file, readFileSync(file, 'utf8'), ts.ScriptTarget.ES2022, false);
  const out: string[] = [];
  const visit = (node: ts.Node): void => {
    if (
      (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) &&
      node.moduleSpecifier !== undefined &&
      ts.isStringLiteral(node.moduleSpecifier)
    ) {
      out.push(node.moduleSpecifier.text);
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(source, visit);
  return out;
}

/** Resolve a relative `./x.js` specifier back to the `.ts` file on disk. */
function resolveLocal(from: string, spec: string): string | null {
  if (!spec.startsWith('.')) return null;
  const asTs = resolve(dirname(from), spec.replace(/\.js$/, '.ts'));
  return existsSync(asTs) ? asTs : null;
}

/** Every path from `entry` to `target`, as a BFS over the real module graph. */
function pathTo(entry: string, target: string): string[] | null {
  const queue: string[][] = [[entry]];
  const seen = new Set([entry]);
  while (queue.length > 0) {
    const path = queue.shift()!;
    const head = path[path.length - 1]!;
    for (const spec of specifiersOf(head)) {
      const next = resolveLocal(head, spec);
      if (next === null || seen.has(next)) continue;
      const extended = [...path, next];
      if (next === target) return extended;
      seen.add(next);
      queue.push(extended);
    }
  }
  return null;
}

describe('C3 — the advisory entry point is unreachable from the decision path', () => {
  it('src/index.ts does not reach src/advisory.ts, directly or transitively', () => {
    const found = pathTo(resolve(SRC, 'index.ts'), resolve(SRC, 'advisory.ts'));
    const rendered = found?.map((p) => p.slice(SRC.length + 1)).join(' → ') ?? '';
    expect(
      found,
      `advisory.ts is reachable from the decision-path entry point:\n  ${rendered}`,
    ).toBeNull();
  });

  it('the walk actually traverses the graph — it reaches a module it should reach', () => {
    // Without this, a broken resolver would make the test above pass vacuously:
    // "reaches nothing" and "does not reach advisory" are the same result.
    expect(pathTo(resolve(SRC, 'index.ts'), resolve(SRC, 'data', 'lexicon.ts'))).not.toBeNull();
    expect(pathTo(resolve(SRC, 'index.ts'), resolve(SRC, 'utterance.ts'))).not.toBeNull();
  });

  it('and it finds transitive paths, not just direct imports', () => {
    // index → consume → conveyance is two hops; consume is imported by index,
    // conveyance is not.
    const found = pathTo(resolve(SRC, 'index.ts'), resolve(SRC, 'pins.ts'));
    expect(found).not.toBeNull();
  });
});
