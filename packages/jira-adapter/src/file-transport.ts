/**
 * `FileJiraTransport` — issues are JSON files in a directory
 * (`<issuesDir>/<KEY>.json`, the same shape `eval/phase1/tickets/*.json`
 * uses), and every write (transition or comment) appends one entry to a
 * single deterministic journal file instead of mutating anything. This is
 * what tests and the demo drive: no network, and a run is checked by reading
 * the journal back rather than trusting a return value nothing else confirms.
 *
 * Determinism: the journal is the whole array, sorted-keys JSON, rewritten on
 * every append. No timestamp, no generated id, no wall-clock anything — two
 * runs that make the same calls in the same order produce byte-identical
 * files. Read-modify-write is not safe for concurrent writers; this transport
 * is for tests and a single-process demo, not a shared server.
 */
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join } from 'node:path';
import { JiraConfigError, JiraJournalCorruptError, JiraMappingError, JiraNotFoundError } from './errors.js';
import { parseJiraIssue, type JiraIssue } from './issue.js';
import { matchesMiniJql, parseMiniJql } from './mini-jql.js';
import { stableJson } from './stable-json.js';
import type { CommentResult, JiraTransport, TransitionResult } from './transport.js';

export interface FileJiraTransportOptions {
  /** Directory holding `<KEY>.json` issue fixtures. */
  readonly issuesDir: string;
  /**
   * Path to the journal file. Created (with parent directories) on first
   * write. Optional at construction — `getIssue`/`searchIssues` never touch
   * it — but required, and refused loudly, the moment `transitionIssue` or
   * `addComment` is actually called without one configured. A read-only
   * caller (the `pull` bin) should not have to invent a path it will never use.
   */
  readonly journalPath?: string;
}

interface JournalTransitionEntry {
  readonly op: 'transition';
  readonly key: string;
  readonly transition: string;
}

interface JournalCommentEntry {
  readonly op: 'comment';
  readonly key: string;
  readonly body: string;
}

export type JournalEntry = JournalTransitionEntry | JournalCommentEntry;

export class FileJiraTransport implements JiraTransport {
  private readonly issuesDir: string;
  private readonly journalPath: string | undefined;

  constructor(options: FileJiraTransportOptions) {
    if (!options?.issuesDir || options.issuesDir.trim() === '') {
      throw new JiraConfigError('FileJiraTransport requires an explicit { issuesDir }.');
    }
    if (options.journalPath !== undefined && options.journalPath.trim() === '') {
      throw new JiraConfigError('FileJiraTransport: { journalPath }, when supplied, must be non-empty.');
    }
    this.issuesDir = options.issuesDir;
    this.journalPath = options.journalPath;
  }

  async getIssue(key: string): Promise<JiraIssue> {
    const file = join(this.issuesDir, `${key}.json`);
    const raw = await this.readIssueFile(file, key);
    return parseJiraIssue(raw, file);
  }

  async searchIssues(jql: string): Promise<readonly JiraIssue[]> {
    const clauses = parseMiniJql(jql);
    let entries: string[];
    try {
      entries = await readdir(this.issuesDir);
    } catch {
      throw new JiraNotFoundError(`Fixtures directory does not exist: ${this.issuesDir}`, '(search)');
    }
    // Sorted, not directory order — directory listing order is not guaranteed
    // to be stable across platforms/filesystems, and "raw refs" order feeding
    // a triager's list must not depend on that.
    const files = entries.filter((f) => f.endsWith('.json')).sort();
    const issues: JiraIssue[] = [];
    for (const file of files) {
      const full = join(this.issuesDir, file);
      const raw = await this.readIssueFile(full, file);
      const issue = parseJiraIssue(raw, full);
      if (matchesMiniJql(issue, clauses)) issues.push(issue);
    }
    return issues;
  }

  async transitionIssue(key: string, transition: string): Promise<TransitionResult> {
    // Never journal a write against an issue this transport cannot show exists.
    await this.getIssue(key);
    await this.appendJournal({ op: 'transition', key, transition });
    return { key, transition };
  }

  async addComment(key: string, body: string): Promise<CommentResult> {
    await this.getIssue(key);
    await this.appendJournal({ op: 'comment', key, body });
    return { key, body };
  }

  private async readIssueFile(file: string, label: string): Promise<unknown> {
    let raw: string;
    try {
      raw = await readFile(file, 'utf8');
    } catch {
      throw new JiraNotFoundError(`No fixture issue file for "${label}" at ${file}`, label);
    }
    try {
      return JSON.parse(raw) as unknown;
    } catch (err) {
      throw new JiraMappingError(`Fixture file ${file} is not valid JSON: ${(err as Error).message}`);
    }
  }

  private async appendJournal(entry: JournalEntry): Promise<void> {
    if (!this.journalPath) {
      throw new JiraConfigError(
        'FileJiraTransport was constructed without { journalPath }, so it cannot record a write. ' +
          'Read-only use (getIssue/searchIssues) does not need one; transitionIssue/addComment do.',
      );
    }
    const existing = await this.readJournal(this.journalPath);
    existing.push(entry);
    await mkdir(dirname(this.journalPath), { recursive: true });
    await writeFile(this.journalPath, stableJson(existing), 'utf8');
  }

  /**
   * Round 15 hardening A2: this used to be `JSON.parse(raw) as
   * JournalEntry[]` with no shape check at all — a journal that was hand-
   * edited or corrupted into a non-array (or an array of non-objects) made
   * the NEXT `appendJournal` call throw a generic `existing.push is not a
   * function`, naming neither the file nor the actual problem. Validated the
   * same way `readIssueFile` already validates an issue fixture: malformed
   * JSON and a wrong top-level shape both become a typed error naming this
   * journal's own path, checked BEFORE the (structurally minimal) per-entry
   * shape — an object, not an array or `null` — so a caller always learns
   * about the outermost problem first.
   */
  private async readJournal(journalPath: string): Promise<JournalEntry[]> {
    let raw: string;
    try {
      raw = await readFile(journalPath, 'utf8');
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'ENOENT') return [];
      throw err;
    }
    if (raw.trim() === '') return [];

    let parsed: unknown;
    try {
      parsed = JSON.parse(raw);
    } catch (err) {
      throw new JiraJournalCorruptError(journalPath, `not valid JSON (${(err as Error).message})`);
    }
    if (!Array.isArray(parsed)) {
      throw new JiraJournalCorruptError(journalPath, `expected a JSON array of journal entries, got ${describeShape(parsed)}`);
    }
    for (let i = 0; i < parsed.length; i++) {
      const entry: unknown = parsed[i];
      if (typeof entry !== 'object' || entry === null || Array.isArray(entry)) {
        throw new JiraJournalCorruptError(journalPath, `entry at index ${i} is not an object (got ${describeShape(entry)})`);
      }
    }
    return parsed as JournalEntry[];
  }
}

/** `typeof null === 'object'` and `typeof [] === 'object'` both lie about the shape a caller actually needs named. */
function describeShape(value: unknown): string {
  if (value === null) return 'null';
  if (Array.isArray(value)) return 'an array';
  return typeof value;
}
