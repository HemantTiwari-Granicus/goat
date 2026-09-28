import { createHash } from 'node:crypto';
import { existsSync, lstatSync, readFileSync, readdirSync } from 'node:fs';
import { dirname, join, relative, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

/**
 * The acceptance contract is executed by more than one front end. Keep its
 * identity inputs here so a CLI and an MCP run cannot silently pin different
 * policies. The trees are deliberately bounded to runtime/source output; test
 * fixtures, documentation, maps and compiler bookkeeping are not policy.
 */
export const ACCEPTANCE_POLICY_TREE_ROOTS: readonly string[] = [
  'eval/mosaic',
  'packages/acceptance/src',
  'packages/acceptance/dist',
  'packages/assertion-spec/src',
  'packages/assertion-spec/dist',
  'packages/a11y-verify/src',
  'packages/a11y-verify/dist',
  'packages/cli/src',
  'packages/cli/dist',
  'packages/driver/src',
  'packages/driver/dist',
  'packages/gate0/src',
  'packages/gate0/dist',
  'packages/job-report/src',
  'packages/job-report/dist',
  'packages/mcp-server/src',
  'packages/mcp-server/dist',
  'packages/project-profile/src',
  'packages/project-profile/dist',
  'packages/project-profile/profiles',
  'packages/runner/src',
  'packages/runner/dist',
];

/** Files outside those trees that affect how the acceptance runtime is built or launched. */
export const ACCEPTANCE_POLICY_FILES: readonly string[] = [
  'package.json',
  'pnpm-lock.yaml',
  'pnpm-workspace.yaml',
  'tsconfig.base.json',
  'scripts/fix-oracle.mjs',
  'packages/acceptance/package.json',
  'packages/acceptance/tsconfig.json',
  'packages/assertion-spec/package.json',
  'packages/assertion-spec/tsconfig.json',
  'packages/a11y-verify/package.json',
  'packages/a11y-verify/tsconfig.json',
  'packages/cli/package.json',
  'packages/cli/tsconfig.json',
  'packages/driver/package.json',
  'packages/driver/tsconfig.json',
  'packages/gate0/package.json',
  'packages/gate0/tsconfig.json',
  'packages/job-report/package.json',
  'packages/job-report/tsconfig.json',
  'packages/mcp-server/package.json',
  'packages/mcp-server/tsconfig.json',
  'packages/project-profile/package.json',
  'packages/project-profile/tsconfig.json',
  'packages/runner/package.json',
  'packages/runner/tsconfig.json',
];

const MAX_FILES = 10_000;
const MAX_BYTES = 128 * 1024 * 1024;
const ACCEPTANCE_POLICY_VERSION = 'acceptance-policy-identity-v2';

function isRuntimeFile(path: string): boolean {
  const name = path.split('/').at(-1) ?? path;
  if (name === 'README.md' || name.endsWith('.map') || name.endsWith('.tsbuildinfo') || name.endsWith('.d.ts')) return false;
  return /\.(?:applescript|cjs|css|html|js|json|mjs|mts|ts|tsx|yaml|yml)$/.test(name);
}

function walk(root: string, repo: string): string[] {
  const absoluteRoot = join(repo, root);
  if (!existsSync(absoluteRoot)) throw new Error(`acceptance policy identity unavailable: missing tree ${root}`);
  const files: string[] = [];
  const visit = (directory: string): void => {
    const entries = readdirSync(directory, { withFileTypes: true }).sort((a, b) => a.name < b.name ? -1 : a.name > b.name ? 1 : 0);
    for (const entry of entries) {
      const absolute = join(directory, entry.name);
      if (entry.isSymbolicLink()) throw new Error(`acceptance policy identity unavailable: symlink in policy tree ${relative(repo, absolute)}`);
      if (entry.isDirectory()) {
        if (!['.turbo', 'fixtures', 'node_modules', 'test', 'tests', '__tests__'].includes(entry.name)) visit(absolute);
      }
      else if (entry.isFile() && isRuntimeFile(entry.name)) files.push(relative(repo, absolute).split('\\').join('/'));
    }
  };
  visit(absoluteRoot);
  if (files.length === 0) throw new Error(`acceptance policy identity unavailable: empty tree ${root}`);
  return files;
}

function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  return `{${Object.entries(value as Record<string, unknown>)
    .filter(([, entry]) => entry !== undefined)
    .sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0)
    .map(([key, entry]) => `${JSON.stringify(key)}:${canonical(entry)}`)
    .join(',')}}`;
}

function repositoryRootFrom(start: string): string | null {
  let directory = resolve(start);
  while (true) {
    if (existsSync(join(directory, 'pnpm-workspace.yaml')) && existsSync(join(directory, 'packages'))) return directory;
    const parent = dirname(directory);
    if (parent === directory) return null;
    directory = parent;
  }
}

function defaultRepositoryRoot(): string {
  const fromModule = repositoryRootFrom(dirname(fileURLToPath(import.meta.url)));
  const fromCwd = repositoryRootFrom(process.cwd());
  const root = fromModule ?? fromCwd;
  if (root === null) throw new Error('acceptance policy identity unavailable: repository root not found');
  return root;
}

/**
 * Hash the complete acceptance-policy input set in canonical path order.
 * Missing, unreadable, symlinked or over-sized inputs throw: an unknown policy
 * must never receive a plausible identity and allow old evidence to pass.
 */
export function readAcceptanceHarnessIdentity(goatRepo = defaultRepositoryRoot(), profile?: unknown): string {
  const repo = resolve(goatRepo);
  const paths = new Set<string>();
  for (const path of ACCEPTANCE_POLICY_FILES) {
    const absolute = join(repo, path);
    if (!existsSync(absolute)) throw new Error(`acceptance policy identity unavailable: missing file ${path}`);
    const stat = lstatSync(absolute);
    if (!stat.isFile() || stat.isSymbolicLink()) throw new Error(`acceptance policy identity unavailable: invalid file ${path}`);
    paths.add(path);
  }
  for (const root of ACCEPTANCE_POLICY_TREE_ROOTS) for (const path of walk(root, repo)) paths.add(path);
  const ordered = [...paths].sort((a, b) => a < b ? -1 : a > b ? 1 : 0);
  if (ordered.length > MAX_FILES) throw new Error(`acceptance policy identity unavailable: ${ordered.length} files exceeds bound`);

  const hash = createHash('sha256').update(`${ACCEPTANCE_POLICY_VERSION}\0`);
  let totalBytes = 0;
  for (const path of ordered) {
    const bytes = readFileSync(join(repo, path));
    totalBytes += bytes.length;
    if (totalBytes > MAX_BYTES) throw new Error(`acceptance policy identity unavailable: policy exceeds ${MAX_BYTES} byte bound`);
    hash.update(`${path}\0${bytes.length}\0`).update(bytes);
  }
  hash.update(`profile\0${canonical(profile ?? null)}\0`);
  return hash.digest('hex');
}
