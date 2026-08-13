/**
 * Append-only JSONL writer, namespaced per target repo.
 *
 * Store layout (LEARNING.md §8 decision 2):
 *   <root>/<targetRepo>/records.jsonl
 *
 * Patches must not leak across tenants; the namespace is the isolation boundary.
 */
import { appendFile, mkdir, readFile, readdir, stat } from 'node:fs/promises';
import { join, resolve, sep } from 'node:path';
import {
  assertSafeLedgerPath,
  parseLedgerRecord,
  type LedgerRecord,
} from './types.js';

export interface LedgerWriterOptions {
  /** Store root, e.g. `ledger` at the bot repo root. */
  readonly rootDir: string;
  /** Tenant slug. Sanitised; path traversal refused. */
  readonly targetRepo: string;
}

export interface LedgerWriter {
  readonly rootDir: string;
  readonly targetRepo: string;
  /** Absolute path of this tenant's JSONL file. */
  readonly recordsPath: string;
  append(record: LedgerRecord): Promise<void>;
  readAll(): Promise<readonly LedgerRecord[]>;
}

export function sanitiseTargetRepo(raw: string): string {
  const trimmed = raw.trim();
  if (!trimmed) throw new Error('targetRepo must be non-empty');
  if (trimmed.includes('..') || trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('\0')) {
    throw new Error(`targetRepo must be a single path segment, got ${JSON.stringify(raw)}`);
  }
  if (/^[A-Za-z]:/.test(trimmed) || trimmed.startsWith('.')) {
    throw new Error(`targetRepo looks unsafe: ${JSON.stringify(raw)}`);
  }
  return trimmed;
}

export function createLedgerWriter(opts: LedgerWriterOptions): LedgerWriter {
  const targetRepo = sanitiseTargetRepo(opts.targetRepo);
  const rootDir = resolve(opts.rootDir);
  const tenantDir = join(rootDir, targetRepo);
  const recordsPath = join(tenantDir, 'records.jsonl');

  // Refuse a root that somehow resolves outside itself after join (defence in depth).
  if (!recordsPath.startsWith(rootDir + sep) && recordsPath !== join(rootDir, targetRepo, 'records.jsonl')) {
    throw new Error(`ledger path escaped store root: ${recordsPath}`);
  }

  return {
    rootDir,
    targetRepo,
    recordsPath,
    async append(record: LedgerRecord): Promise<void> {
      const parsed = parseLedgerRecord(record);
      if (parsed.componentPath) assertSafeLedgerPath(parsed.componentPath, 'componentPath');
      for (const f of parsed.patch?.files ?? []) {
        assertSafeLedgerPath(f.path, 'patch.files.path');
      }
      // Reject absolute / URL-shaped fingerprints and provenance by scanning
      // string fields that must stay portable across checkouts.
      rejectAbsOrUrl(parsed.fingerprint, 'fingerprint');
      if (parsed.specHash) rejectAbsOrUrl(parsed.specHash, 'specHash');

      await mkdir(tenantDir, { recursive: true });
      // Append-only: one JSON object per line, trailing newline.
      await appendFile(recordsPath, `${JSON.stringify(parsed)}\n`, 'utf8');
    },
    async readAll(): Promise<readonly LedgerRecord[]> {
      let text: string;
      try {
        text = await readFile(recordsPath, 'utf8');
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
        throw err;
      }
      const out: LedgerRecord[] = [];
      for (const line of text.split('\n')) {
        const trimmed = line.trim();
        if (!trimmed) continue;
        out.push(parseLedgerRecord(JSON.parse(trimmed) as unknown));
      }
      return out;
    },
  };
}

export async function listLedgerTenants(rootDir: string): Promise<readonly string[]> {
  const root = resolve(rootDir);
  let entries;
  try {
    entries = await readdir(root, { withFileTypes: true });
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
    throw err;
  }
  const tenants: string[] = [];
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    try {
      await stat(join(root, e.name, 'records.jsonl'));
      tenants.push(e.name);
    } catch {
      // empty namespace dir; fine
    }
  }
  return tenants.sort();
}

function rejectAbsOrUrl(value: string, field: string): void {
  if (value.startsWith('/') || /^[A-Za-z]:[\\/]/.test(value)) {
    throw new Error(`${field} must not contain an absolute path`);
  }
  if (/\bharnessUrl\b/i.test(value)) {
    throw new Error(`${field} must not mention harnessUrl`);
  }
  // file:// and http(s):// are the shapes that move with a checkout.
  if (/(?:file|https?):\/\//i.test(value)) {
    throw new Error(`${field} must not contain a URL`);
  }
}
