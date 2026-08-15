import { join, posix, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import type { Substrate } from './schema.js';
import { SpecValidationError } from './errors.js';

const DRIVE_LETTER = /^[A-Za-z]:/;

function harnessPathIssue(message: string): never {
  throw new SpecValidationError(`invalid harnessPath: ${message}`, [
    { path: 'substrate.harnessPath', message },
  ]);
}

function repoRootIssue(message: string): never {
  throw new SpecValidationError(message, [{ path: 'repoRoot', message }]);
}

function bothPresentIssue(): never {
  throw new SpecValidationError(
    'component substrate must carry harnessPath or harnessUrl, not both',
    [
      {
        path: 'substrate.harnessPath',
        message: 'mutually exclusive with harnessUrl — supply one or the other',
      },
    ],
  );
}

/** Reject absent, empty, or whitespace-only repo roots at the trust boundary. */
export function requireRepoRoot(repoRoot: string | undefined): string {
  if (repoRoot === undefined) {
    repoRootIssue('repoRoot is required when substrate.harnessPath is set');
  }
  if (repoRoot !== repoRoot.trim() || repoRoot.trim() === '') {
    repoRootIssue('repoRoot must not be empty or whitespace');
  }
  return repoRoot;
}

/**
 * Strict repo-relative POSIX path for file-backed harness fixtures.
 *
 * Non-empty after trim, no leading slash, no drive letter, no backslashes, no
 * `.`/`..` segments, and must not round-trip-normalize to something different.
 */
export function normalizeHarnessPath(raw: string): string {
  if (raw !== raw.trim()) {
    harnessPathIssue('must not have leading or trailing whitespace');
  }
  const trimmed = raw.trim();
  if (trimmed === '') {
    harnessPathIssue('must not be empty or whitespace');
  }
  if (DRIVE_LETTER.test(trimmed)) {
    harnessPathIssue('must not include a drive letter');
  }
  if (trimmed.includes('\\')) {
    harnessPathIssue('must not include backslashes');
  }
  if (trimmed.startsWith('/')) {
    harnessPathIssue('must not start with /');
  }
  for (const segment of trimmed.split('/')) {
    if (segment === '' || segment === '.') {
      harnessPathIssue('must not contain empty or "." path segments');
    }
    if (segment === '..') {
      harnessPathIssue('must not contain ".." segments');
    }
  }
  const normalized = posix.normalize(trimmed);
  if (normalized !== trimmed) {
    harnessPathIssue('must already be normalized (no redundant separators or segments)');
  }
  return normalized;
}

/** Absolute `file://` URL for a harness fixture under `repoRoot`. */
export function harnessUrlFromPath(repoRoot: string, harnessPath: string): string {
  const path = normalizeHarnessPath(harnessPath);
  return pathToFileURL(resolve(repoRoot, path)).href;
}

type ComponentSubstrate = Extract<Substrate, { kind: 'component' }>;

/**
 * When `harnessPath` is set it is the single source of truth: derive
 * `harnessUrl` from `repoRoot` + path. Callers must not supply both fields.
 */
export function resolveComponentSubstrate(
  substrate: ComponentSubstrate,
  repoRoot: string | undefined,
): ComponentSubstrate {
  if (!substrate.harnessPath) {
    if (!substrate.harnessUrl) {
      throw new SpecValidationError(
        'component substrate requires harnessUrl when harnessPath is absent',
        [{ path: 'substrate.harnessUrl', message: 'required when harnessPath is absent' }],
      );
    }
    return substrate;
  }

  if (substrate.harnessUrl !== undefined) {
    bothPresentIssue();
  }

  const path = normalizeHarnessPath(substrate.harnessPath);
  const root = requireRepoRoot(repoRoot);
  const derived = harnessUrlFromPath(root, path);
  return { ...substrate, harnessPath: path, harnessUrl: derived };
}

export function resolveSubstrate(substrate: Substrate, repoRoot?: string): Substrate {
  if (substrate.kind !== 'component') return substrate;
  return resolveComponentSubstrate(substrate, repoRoot);
}
