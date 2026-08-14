/**
 * Append-only JSONL store for review verdicts.
 *
 * No `--edit`, no `--amend`, no `--fix` — this module exposes exactly two
 * operations, `append` and `readAll`. A correction is a new record, never a
 * rewrite of an old one. `append` validates the whole candidate against the
 * schema before touching the file; a malformed candidate throws and nothing
 * is written (see `types.ts#parseReviewVerdict`).
 *
 * ponytail: no lock file — concurrent appends may reorder lines on disk; for
 * this workload (single human reviewer, append-only) that is acceptable
 * because chronology is recoverable from each record's `recordedAt`, not from
 * file order. A stale lock would be a worse failure mode than reordering.
 */
import { appendFile, mkdir, readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { InvalidReviewVerdictError, parseReviewVerdict, type ReviewVerdict } from './types.js';

export interface MalformedLedgerLine {
  readonly lineNumber: number;
  readonly reason: string;
}

export interface ReadLedgerResult {
  readonly records: readonly ReviewVerdict[];
  readonly malformed: readonly MalformedLedgerLine[];
}

export interface ReviewLedger {
  /** Absolute path to the JSONL file this ledger reads and appends to. */
  readonly path: string;
  /** Validate `candidate`; on success, append one line and return the stored record. Throws and writes nothing on failure. */
  append(candidate: unknown): Promise<ReviewVerdict>;
  /**
   * Every well-formed record in the ledger, in file order, plus a report of
   * lines that could not be parsed. Missing file → `{ records: [], malformed: [] }`.
   */
  readAll(): Promise<ReadLedgerResult>;
}

async function fileNeedsLeadingNewline(path: string): Promise<boolean> {
  let text: string;
  try {
    text = await readFile(path, 'utf8');
  } catch (err) {
    if ((err as NodeJS.ErrnoException).code === 'ENOENT') return false;
    throw err;
  }
  if (text.length === 0) return false;
  return !text.endsWith('\n');
}

function parseLedgerLine(
  line: string,
  lineNumber: number,
): { readonly ok: true; readonly record: ReviewVerdict } | { readonly ok: false; readonly malformed: MalformedLedgerLine } {
  let parsed: unknown;
  try {
    parsed = JSON.parse(line);
  } catch (err) {
    return {
      ok: false,
      malformed: {
        lineNumber,
        reason: `invalid JSON: ${err instanceof Error ? err.message : String(err)}`,
      },
    };
  }
  try {
    return { ok: true, record: parseReviewVerdict(parsed) };
  } catch (err) {
    if (err instanceof InvalidReviewVerdictError) {
      return { ok: false, malformed: { lineNumber, reason: err.message } };
    }
    return {
      ok: false,
      malformed: { lineNumber, reason: err instanceof Error ? err.message : String(err) },
    };
  }
}

export function createReviewLedger(path: string): ReviewLedger {
  const resolved = resolve(path);
  return {
    path: resolved,
    async append(candidate: unknown): Promise<ReviewVerdict> {
      // Validate BEFORE any filesystem write, so a refusal never has a
      // partial or malformed side effect.
      const parsed = parseReviewVerdict(candidate);
      await mkdir(dirname(resolved), { recursive: true });
      if (await fileNeedsLeadingNewline(resolved)) {
        await appendFile(resolved, '\n', 'utf8');
      }
      await appendFile(resolved, `${JSON.stringify(parsed)}\n`, 'utf8');
      return parsed;
    },
    async readAll(): Promise<ReadLedgerResult> {
      let text: string;
      try {
        text = await readFile(resolved, 'utf8');
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') {
          return { records: [], malformed: [] };
        }
        throw err;
      }
      const records: ReviewVerdict[] = [];
      const malformed: MalformedLedgerLine[] = [];
      // Split on \r?\n so a file written or edited on Windows (CRLF) reads
      // identically to one written on macOS/Linux (LF).
      const lines = text.split(/\r?\n/);
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i]!;
        const trimmed = line.trim();
        if (!trimmed) continue;
        const lineNumber = i + 1;
        const result = parseLedgerLine(trimmed, lineNumber);
        if (result.ok) {
          records.push(result.record);
        } else {
          malformed.push(result.malformed);
        }
      }
      return { records, malformed };
    },
  };
}
