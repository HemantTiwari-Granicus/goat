import { promises as fs } from 'node:fs';
import path from 'node:path';
import { createHash } from 'node:crypto';
import { MalformedJournalError, UnknownJournalVersionError } from './errors.js';
import type { Decision, DecisionKind } from './decide.js';

/**
 * The watch journal: what this ticket's watcher has already decided, and which
 * observations each decision consumed.
 *
 * It exists for one property. **A poll that runs twice must not count twice.**
 * The thing being counted is a rework round against the §3a/§3b caps, and the
 * driver's own note on `#countReworkRound` explains which direction hurts: a cap
 * that miscounts strictly "escalates tickets that were owed another round". A
 * timer-driven component with no memory would re-read the same review comment on
 * every tick and spend the ticket's whole allowance inside a minute.
 *
 * **Two-phase, deliberately.** An entry is written `in-flight` *before* the
 * driver is called and rewritten `applied` after. Neither single-phase order is
 * safe: writing after the call loses the record if the process dies mid-call, and
 * writing before-and-forgetting marks a decision applied that may never have
 * landed. The crash window is therefore not resolved by guessing — it is
 * detected, and `InterruptedDecisionError` hands it to a human with both of the
 * wrong recoveries named.
 */

export const JOURNAL_SCHEMA_VERSION = 1;

export type EntryStatus =
  /** Written before the driver call. Seen on a later poll, it means a crash. */
  | 'in-flight'
  /** The driver call returned. This entry's observations are now seen. */
  | 'applied'
  /** The driver refused the call. The observations are seen; the ticket did not move. */
  | 'refused';

export interface JournalEntry {
  readonly decisionId: string;
  readonly kind: DecisionKind;
  readonly status: EntryStatus;
  readonly at: string;
  readonly reason: string;
  readonly observationIds: readonly string[];
  /** Observation id -> content digest at the moment of the decision. */
  readonly digests: Readonly<Record<string, string>>;
  /**
   * How a parked decision was settled, and by whom. Null while it is still open,
   * which is what makes the ticket blocked.
   */
  readonly parkResolution: { readonly by: string; readonly note: string; readonly at: string } | null;
}

export interface WatchJournal {
  readonly schemaVersion: number;
  readonly ticketKey: string;
  readonly entries: readonly JournalEntry[];
}

export function emptyJournal(ticketKey: string): WatchJournal {
  return { schemaVersion: JOURNAL_SCHEMA_VERSION, ticketKey, entries: [] };
}

/**
 * A decision's identity: its kind plus the exact set of observations it
 * consumes, order-independent.
 *
 * Content-addressed rather than sequential so that re-deriving the same decision
 * from the same evidence produces the same id — which is what makes a crashed
 * poll's `in-flight` entry recognisable as the *same* decision the next poll
 * would take, instead of a different one that happens to look similar.
 */
export function decisionIdOf(decision: Decision): string {
  const key = `${decision.kind}\n${[...decision.observationIds].sort().join('\n')}`;
  return createHash('sha256').update(key, 'utf8').digest('hex').slice(0, 16);
}

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

const STATUSES: ReadonlySet<string> = new Set<EntryStatus>(['in-flight', 'applied', 'refused']);

/**
 * Parse a journal. The version is checked first, before any field is read, for
 * the reason `parseCheckpoint` gives in the driver: a journal from a schema this
 * build does not know says nothing reliable about which rounds were spent, and
 * reading its absent fields as zero hands exactly the wrong tickets a fresh
 * allowance.
 */
export function parseJournal(raw: unknown): WatchJournal {
  if (!isRecord(raw)) throw new MalformedJournalError('not a JSON object');
  const version = raw['schemaVersion'];
  if (version !== JOURNAL_SCHEMA_VERSION) throw new UnknownJournalVersionError(version, JOURNAL_SCHEMA_VERSION);

  const ticketKey = raw['ticketKey'];
  if (typeof ticketKey !== 'string' || ticketKey.length === 0) {
    throw new MalformedJournalError('ticketKey must be a non-empty string');
  }

  const entriesRaw = raw['entries'];
  if (!Array.isArray(entriesRaw)) throw new MalformedJournalError('entries must be an array');

  const entries: JournalEntry[] = entriesRaw.map((e, i) => {
    if (!isRecord(e)) throw new MalformedJournalError(`entries[${i}] is not an object`);
    const decisionId = e['decisionId'];
    if (typeof decisionId !== 'string' || decisionId.length === 0) {
      throw new MalformedJournalError(`entries[${i}].decisionId must be a non-empty string`);
    }
    const status = e['status'];
    if (typeof status !== 'string' || !STATUSES.has(status)) {
      throw new MalformedJournalError(`entries[${i}].status ${JSON.stringify(status)} is not a known status`);
    }
    const idsRaw = e['observationIds'];
    if (!Array.isArray(idsRaw) || idsRaw.some((x) => typeof x !== 'string')) {
      throw new MalformedJournalError(`entries[${i}].observationIds must be an array of strings`);
    }
    const digestsRaw = e['digests'];
    if (!isRecord(digestsRaw) || Object.values(digestsRaw).some((x) => typeof x !== 'string')) {
      throw new MalformedJournalError(`entries[${i}].digests must be an object of strings`);
    }
    const resolutionRaw = e['parkResolution'];
    let parkResolution: JournalEntry['parkResolution'] = null;
    if (resolutionRaw !== null && resolutionRaw !== undefined) {
      if (!isRecord(resolutionRaw)) throw new MalformedJournalError(`entries[${i}].parkResolution is not an object`);
      const by = resolutionRaw['by'];
      const note = resolutionRaw['note'];
      const at = resolutionRaw['at'];
      if (typeof by !== 'string' || by.trim().length === 0) {
        throw new MalformedJournalError(`entries[${i}].parkResolution.by must name who resolved it`);
      }
      parkResolution = { by, note: typeof note === 'string' ? note : '', at: typeof at === 'string' ? at : '' };
    }
    return {
      decisionId,
      kind: String(e['kind'] ?? 'idle') as DecisionKind,
      status: status as EntryStatus,
      at: typeof e['at'] === 'string' ? e['at'] : '',
      reason: typeof e['reason'] === 'string' ? e['reason'] : '',
      observationIds: idsRaw as string[],
      digests: digestsRaw as Record<string, string>,
      parkResolution,
    };
  });

  return { schemaVersion: JOURNAL_SCHEMA_VERSION, ticketKey, entries };
}

/**
 * Observation ids the watcher has already folded into a decision.
 *
 * **`in-flight` entries count as seen.** They are the crash case, and the poll
 * refuses on them before this is consulted; counting them anyway means that if
 * that refusal is ever relaxed, the relaxation cannot silently re-count a round.
 */
export function seenIds(journal: WatchJournal): ReadonlySet<string> {
  const out = new Set<string>();
  for (const entry of journal.entries) for (const id of entry.observationIds) out.add(id);
  return out;
}

/** Observation id -> the digest recorded when it was first decided on. */
export function seenDigests(journal: WatchJournal): ReadonlyMap<string, string> {
  const out = new Map<string, string>();
  for (const entry of journal.entries) {
    for (const [id, digest] of Object.entries(entry.digests)) {
      if (!out.has(id)) out.set(id, digest);
    }
  }
  return out;
}

/** The first entry left `in-flight`, if any. */
export function interruptedEntry(journal: WatchJournal): JournalEntry | null {
  return journal.entries.find((e) => e.status === 'in-flight') ?? null;
}

/** The first parked entry nobody has resolved, if any. */
export function openPark(journal: WatchJournal): JournalEntry | null {
  return journal.entries.find((e) => e.kind === 'park' && e.parkResolution === null) ?? null;
}

/** Where a ticket's journal lives. */
export interface JournalStore {
  read(ticketKey: string): Promise<unknown | null>;
  write(ticketKey: string, journal: WatchJournal): Promise<void>;
}

/**
 * One JSON file per ticket under `dir`.
 *
 * Written to a temp file and renamed, because `rename` is atomic on the local
 * filesystems this runs on. A journal truncated mid-write is a journal that
 * `parseJournal` refuses, which would block the ticket on a crash that had
 * nothing wrong with it.
 */
export function createFileJournalStore(dir: string): JournalStore {
  const fileFor = (ticketKey: string): string => path.join(dir, `${ticketKey}.watch.json`);
  return {
    async read(ticketKey) {
      try {
        return JSON.parse(await fs.readFile(fileFor(ticketKey), 'utf8')) as unknown;
      } catch (err) {
        if ((err as NodeJS.ErrnoException).code === 'ENOENT') return null;
        throw err;
      }
    },
    async write(ticketKey, journal) {
      await fs.mkdir(dir, { recursive: true });
      const target = fileFor(ticketKey);
      const temp = `${target}.tmp`;
      await fs.writeFile(temp, `${JSON.stringify(journal, null, 2)}\n`, 'utf8');
      await fs.rename(temp, target);
    },
  };
}
