/**
 * Append-only JSONL writer, namespaced per target repo.
 *
 * Store layout (LEARNING.md §8 decision 2):
 *   <root>/<targetRepo>/records.jsonl
 *
 * Patches must not leak across tenants; the namespace is the isolation boundary.
 */
import { appendFile, mkdir, readFile, readdir, stat } from 'node:fs/promises';
import { isAbsolute, join, relative, resolve } from 'node:path';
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

/** One line that failed to parse, named so it can be pointed at. */
export interface MalformedLedgerLine {
  /** 1-indexed, matching what an editor / `git blame` would show. */
  readonly lineNumber: number;
  readonly reason: string;
}

export interface ReadAllDetailed {
  readonly records: readonly LedgerRecord[];
  readonly malformed: readonly MalformedLedgerLine[];
}

export interface LedgerWriter {
  readonly rootDir: string;
  readonly targetRepo: string;
  /** Absolute path of this tenant's JSONL file. */
  readonly recordsPath: string;
  append(record: LedgerRecord): Promise<void>;
  /** Valid records only. Never throws on a malformed line (F5) — see `readAllDetailed`. */
  readAll(): Promise<readonly LedgerRecord[]>;
  /** Same, plus the lines that did not parse, named by line number. */
  readAllDetailed(): Promise<ReadAllDetailed>;
}

/**
 * Case-fold (and Unicode-normalise) a tenant slug so `apex` / `Apex` / `APEX`
 * are the SAME tenant on every platform (F4) — never only on the ones whose
 * filesystem happens to fold case for you. `.normalize('NFC')` first because
 * macOS/APFS can hand back a decomposed form for the identical string a
 * caller typed in precomposed form.
 *
 * `.toLowerCase()`, not `.toLocaleLowerCase()`: this is an on-disk identity
 * key, not display text, and a locale-dependent fold (Turkish `I`/`ı`) would
 * make the same slug map to two different tenants depending on the host's
 * locale — the same class of trap as hashing a machine-specific path.
 */
export function foldTenantSlug(raw: string): string {
  return raw.normalize('NFC').toLowerCase();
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
  return foldTenantSlug(trimmed);
}

/**
 * Real check, unlike the guard this replaced (F9): the old inline condition's
 * second conjunct compared `recordsPath` against the textually identical
 * expression that built it two lines above, so it was constant-false by
 * construction and could never fire. `path.relative` is the actual test for
 * "is B inside A" — an escaping candidate's relative path starts with `..`
 * (checked on both `/`- and `\`-separated forms so a value built with the
 * wrong platform's separator is still caught).
 */
export function assertInsideRoot(rootDir: string, candidate: string): void {
  const rel = relative(resolve(rootDir), resolve(candidate));
  const segments = rel.split(/[\\/]+/);
  if (isAbsolute(rel) || segments[0] === '..') {
    throw new Error(`ledger path escaped store root: ${candidate}`);
  }
}

export function createLedgerWriter(opts: LedgerWriterOptions): LedgerWriter {
  const targetRepo = sanitiseTargetRepo(opts.targetRepo);
  const rootDir = resolve(opts.rootDir);
  const tenantDir = join(rootDir, targetRepo);
  const recordsPath = join(tenantDir, 'records.jsonl');

  assertInsideRoot(rootDir, recordsPath);

  const readAllDetailed = async (): Promise<ReadAllDetailed> => {
    let text: string;
    try {
      text = await readFile(recordsPath, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return { records: [], malformed: [] };
      throw err;
    }
    const records: LedgerRecord[] = [];
    const malformed: MalformedLedgerLine[] = [];
    // `\r\n` is handled by `trim()` below, which strips a trailing `\r` along
    // with the rest of the line's whitespace — CRLF must never read as N
    // malformed lines just because this store was written or checked out on
    // a CRLF-normalising platform.
    const lines = text.split('\n');
    for (let i = 0; i < lines.length; i++) {
      const trimmed = lines[i]!.trim();
      if (!trimmed) continue;
      // One bad line (a git conflict marker is the case that reliably
      // happens: §8 decision 1's one-append-only-file-per-tenant design
      // guarantees it eventually) must never take the other rows with it —
      // skip and report, never throw the whole file away (F5).
      try {
        records.push(parseLedgerRecord(JSON.parse(trimmed) as unknown));
      } catch (err) {
        malformed.push({
          lineNumber: i + 1,
          reason: err instanceof Error ? err.message : String(err),
        });
      }
    }
    return { records, malformed };
  };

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
    readAllDetailed,
    async readAll(): Promise<readonly LedgerRecord[]> {
      return (await readAllDetailed()).records;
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
  // Folded and de-duplicated (F4): a legacy mixed-case directory from before
  // this fix, or one made by hand, must not make stats double-count a tenant
  // that is really one tenant under the case fold.
  const tenants = new Set<string>();
  for (const e of entries) {
    if (!e.isDirectory()) continue;
    try {
      await stat(join(root, e.name, 'records.jsonl'));
      tenants.add(foldTenantSlug(e.name));
    } catch {
      // empty namespace dir; fine
    }
  }
  return [...tenants].sort();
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
