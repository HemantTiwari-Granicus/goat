/**
 * A real, AST-based import-graph scanner over `packages/*` on disk.
 *
 * Exists so `authoring-only-guard.test.ts` proves the authoring/verification
 * boundary mechanically: it walks actual files with the TypeScript compiler's
 * own parser, not a hand-maintained allowlist (which rots as packages are
 * added) and not a regex — the ticket names "a regex that misses `export *
 * from`" as the exact way such a guard silently stops proving anything.
 * `ts.isExportDeclaration`'s `.moduleSpecifier` field is populated uniformly
 * for `export * from`, `export * as ns from`, `export {a} from`, and
 * `export type {a} from` — one AST check covers all four, where a
 * `/from\s+['"]/`-style regex applied to source text could also be fooled by
 * a specifier sitting inside a comment or an ordinary string literal (see
 * `import-graph.test.ts` for a direct test of exactly that).
 *
 * `typescript` is already an established dependency in this repo for this
 * purpose: `packages/codemod/src/parse-guard.ts` uses the identical
 * `ts.createSourceFile` idiom, called with its "set parent nodes" flag on, to
 * re-parse edited source. Here it is a devDependency of `@wcag-bot/dossier`
 * only, used by tests — not shipped in `dist/`.
 *
 * Relative-import reach-through is resolved too (`../../other-pkg/src/x.js`
 * instead of the `@wcag-bot/x` alias would otherwise be invisible to a graph
 * built only from `@wcag-bot/*` specifiers), and reachability is a real BFS
 * over the resulting edges, so a transitive path (A imports B, B imports
 * dossier) is caught even though A never mentions dossier directly.
 */
import { readFileSync, readdirSync } from 'node:fs';
import { dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';
import * as ts from 'typescript';

const HERE = fileURLToPath(new URL('.', import.meta.url)); // .../packages/dossier/test/
/** `packages/` — two levels up from `packages/dossier/test/`. */
export const PACKAGES_DIR = resolve(HERE, '..', '..');

export interface WorkspacePackage {
  readonly name: string;
  readonly dir: string;
}

/** Every directory under `packagesDir` with a `package.json` naming an `@wcag-bot/*` package. */
export function discoverPackages(packagesDir: string = PACKAGES_DIR): WorkspacePackage[] {
  const out: WorkspacePackage[] = [];
  for (const entry of readdirSync(packagesDir, { withFileTypes: true })) {
    if (!entry.isDirectory()) continue;
    const dir = join(packagesDir, entry.name);
    try {
      const raw = readFileSync(join(dir, 'package.json'), 'utf8');
      const pkg = JSON.parse(raw) as { name?: unknown };
      if (typeof pkg.name === 'string' && pkg.name.startsWith('@wcag-bot/')) {
        out.push({ name: pkg.name, dir });
      }
    } catch {
      continue; // no readable package.json here — not a workspace package
    }
  }
  return out;
}

const SKIP_DIRS = new Set(['node_modules', 'dist', '.git']);

/** Every `.ts`/`.tsx` file under `dir`, recursively, excluding build/vendor output. */
export function listSourceFiles(dir: string): string[] {
  const out: string[] = [];
  const walk = (d: string): void => {
    let entries: import('node:fs').Dirent[];
    try {
      entries = readdirSync(d, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(join(d, entry.name));
      } else if (entry.isFile() && /\.tsx?$/.test(entry.name)) {
        out.push(join(d, entry.name));
      }
    }
  };
  walk(dir);
  return out;
}

function scriptKindFor(path: string): ts.ScriptKind {
  return path.endsWith('.tsx') ? ts.ScriptKind.TSX : ts.ScriptKind.TS;
}

/**
 * Every static module-specifier string `text` references: `import ... from`,
 * `export ... from` (covers `export *`, `export * as ns`, `export {a}`,
 * `export type {a}` uniformly via `moduleSpecifier`), `import x =
 * require(...)`, bare side-effect `import '...'`, and dynamic `import('...')`.
 *
 * Pure (no filesystem access) so `import-graph.test.ts` can exercise it
 * directly against hand-written source strings, including the adversarial
 * comment/string-literal cases a regex-based scanner would get wrong.
 */
export function extractModuleSpecifiersFromSource(path: string, text: string): string[] {
  const sourceFile = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, /* setParentNodes */ true, scriptKindFor(path));
  const specifiers: string[] = [];

  function visit(node: ts.Node): void {
    if (ts.isImportDeclaration(node) || ts.isExportDeclaration(node)) {
      const spec = node.moduleSpecifier;
      if (spec && ts.isStringLiteral(spec)) specifiers.push(spec.text);
    } else if (ts.isImportEqualsDeclaration(node)) {
      const ref = node.moduleReference;
      if (ts.isExternalModuleReference(ref) && ts.isStringLiteral(ref.expression)) {
        specifiers.push(ref.expression.text);
      }
    } else if (ts.isCallExpression(node) && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
      const arg = node.arguments[0];
      if (arg && ts.isStringLiteral(arg)) specifiers.push(arg.text);
    }
    ts.forEachChild(node, visit);
  }
  visit(sourceFile);
  return specifiers;
}

export function extractModuleSpecifiers(filePath: string): string[] {
  return extractModuleSpecifiersFromSource(filePath, readFileSync(filePath, 'utf8'));
}

/** Is `target` equal to, or inside, `dir`? */
function isPathInside(dir: string, target: string): boolean {
  const rel = relative(dir, target);
  return rel === '' || (!rel.startsWith('..') && !isAbsolute(rel));
}

export interface ImportGraph {
  /** package name -> set of OTHER workspace package names it imports from (direct edges only). */
  readonly edges: ReadonlyMap<string, ReadonlySet<string>>;
}

/**
 * Build the directed package-level import graph for every package under
 * `packagesDir`. An edge `A -> B` means some file in A's own directory tree
 * (source, test, scripts — everything except `node_modules`/`dist`) resolves
 * a module specifier into package B, either via the `@wcag-bot/B` alias or a
 * relative path that reaches into B's directory.
 */
export function buildImportGraph(packagesDir: string = PACKAGES_DIR): ImportGraph {
  const packages = discoverPackages(packagesDir);
  const byName = new Map(packages.map((p) => [p.name, p] as const));
  const edges = new Map<string, Set<string>>();
  for (const p of packages) edges.set(p.name, new Set());

  for (const pkg of packages) {
    for (const file of listSourceFiles(pkg.dir)) {
      for (const spec of extractModuleSpecifiers(file)) {
        if (spec.startsWith('@wcag-bot/')) {
          const pkgName = spec.split('/').slice(0, 2).join('/');
          if (pkgName !== pkg.name && byName.has(pkgName)) {
            edges.get(pkg.name)!.add(pkgName);
          }
        } else if (spec.startsWith('.')) {
          const resolved = resolve(dirname(file), spec);
          for (const other of packages) {
            if (other.name === pkg.name) continue;
            if (isPathInside(other.dir, resolved)) {
              edges.get(pkg.name)!.add(other.name);
              break;
            }
          }
        }
      }
    }
  }
  return { edges };
}

/** Every package transitively reachable from `from` (BFS), not including `from` itself unless a cycle reintroduces it. */
export function reachablePackages(graph: ImportGraph, from: string): Set<string> {
  const seen = new Set<string>();
  const queue: string[] = [from];
  while (queue.length > 0) {
    const current = queue.shift() as string;
    for (const next of graph.edges.get(current) ?? []) {
      if (!seen.has(next)) {
        seen.add(next);
        queue.push(next);
      }
    }
  }
  return seen;
}
