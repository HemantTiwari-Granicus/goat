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
 * `harnessUrl` from `repoRoot` + path and hard-error on mismatch.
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

  const path = normalizeHarnessPath(substrate.harnessPath);

  if (substrate.harnessUrl !== undefined) {
    if (repoRoot === undefined || repoRoot.trim() === '') {
      return { ...substrate, harnessPath: path };
    }
    const derived = harnessUrlFromPath(repoRoot, path);
    if (substrate.harnessUrl !== derived) {
      throw new SpecValidationError(
        'harnessUrl disagrees with harnessPath-derived URL',
        [
          {
            path: 'substrate.harnessUrl',
            message: `expected ${derived} from repoRoot + harnessPath, got ${substrate.harnessUrl}`,
          },
        ],
      );
    }
    return { ...substrate, harnessPath: path, harnessUrl: derived };
  }

  if (repoRoot === undefined || repoRoot.trim() === '') {
    throw new SpecValidationError(
      'repoRoot is required when substrate.harnessPath is set and harnessUrl is absent',
      [{ path: 'repoRoot', message: 'required to derive harnessUrl from harnessPath' }],
    );
  }

  const derived = harnessUrlFromPath(repoRoot, path);
  return { ...substrate, harnessPath: path, harnessUrl: derived };
}

export function resolveSubstrate(substrate: Substrate, repoRoot?: string): Substrate {
  if (substrate.kind !== 'component') return substrate;
  return resolveComponentSubstrate(substrate, repoRoot);
}
