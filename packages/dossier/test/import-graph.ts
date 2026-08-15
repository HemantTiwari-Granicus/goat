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
 * `ts.createSourceFile` idiom to re-parse edited source. Here it is a
 * devDependency of `@wcag-bot/dossier` only, used by tests — not shipped in
 * `dist/`.
 *
 * One deliberate difference from `parse-guard.ts`: that call passes the "set
 * parent nodes" flag ON, this one passes it OFF. The visitor below only ever
 * descends (`ts.forEachChild`) and never reads `node.parent`, so building the
 * parent pointers is pure overhead — measured at roughly a quarter of the
 * parse time across the ~300 files this walks. Do not flip it back without a
 * visitor that actually needs `.parent`; and note it changes nothing about
 * WHICH specifiers are found, only how fast they are found.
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

/**
 * Vendor and build-output directories, skipped before descending into them —
 * both to keep the walk honest (only first-party source can create an edge
 * that ships) and to keep it cheap (`node_modules` in a pnpm workspace dwarfs
 * the source tree by orders of magnitude).
 *
 * Skipping generated output cannot hide a real leak: anything reachable only
 * from `dist/` or `.turbo/` is a copy of source that is itself scanned, or the
 * residue of a source file that no longer exists. Either way the shipping code
 * is covered. Never add a first-party source directory here.
 */
const SKIP_DIRS = new Set(['node_modules', 'dist', '.git', '.turbo']);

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
  const sourceFile = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, /* setParentNodes */ false, scriptKindFor(path));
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

  /**
   * Resolved absolute path -> the workspace package that owns it (or `null`
   * for "outside every package"). Relative specifiers repeat heavily — a
   * package's files mostly import their own siblings, and every one of those
   * used to re-scan all ~16 package directories to conclude "not another
   * package". Ownership is a property of the path alone, so it is memoized
   * once and reused; the self-package case is filtered at the call site, which
   * is what the old inner `continue` did.
   */
  const ownerCache = new Map<string, string | null>();
  const ownerOf = (resolved: string): string | null => {
    const cached = ownerCache.get(resolved);
    if (cached !== undefined) return cached;
    let owner: string | null = null;
    for (const other of packages) {
      if (isPathInside(other.dir, resolved)) {
        owner = other.name;
        break;
      }
    }
    ownerCache.set(resolved, owner);
    return owner;
  };

  for (const pkg of packages) {
    for (const file of listSourceFiles(pkg.dir)) {
      for (const spec of extractModuleSpecifiers(file)) {
        if (spec.startsWith('@wcag-bot/')) {
          const pkgName = spec.split('/').slice(0, 2).join('/');
          if (pkgName !== pkg.name && byName.has(pkgName)) {
            edges.get(pkg.name)!.add(pkgName);
          }
        } else if (spec.startsWith('.')) {
          const owner = ownerOf(resolve(dirname(file), spec));
          if (owner !== null && owner !== pkg.name) {
            edges.get(pkg.name)!.add(owner);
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
