import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { describe, expect, it } from 'vitest';
import {
  createFileJournalStore,
  decisionIdOf,
  emptyJournal,
  interruptedEntry,
  JOURNAL_SCHEMA_VERSION,
  openPark,
  parseJournal,
  seenDigests,
  seenIds,
  type JournalEntry,
} from '../src/journal.js';
import { MalformedJournalError, UnknownJournalVersionError } from '../src/errors.js';

function entry(partial: Partial<JournalEntry> & Pick<JournalEntry, 'decisionId'>): JournalEntry {
  return {
    kind: 'rework',
    status: 'applied',
    at: '2026-08-21T12:00:00.000Z',
    reason: 'because',
    observationIds: [],
    digests: {},
    parkResolution: null,
    ...partial,
  };
}

describe('parseJournal', () => {
  it('refuses an unknown schema version before reading any field', () => {
    // Same argument as `parseCheckpoint`: a journal from a schema this build
    // does not know says nothing reliable about which rounds were spent, and
    // reading its absent fields as zero hands exactly the wrong tickets a fresh
    // allowance.
    expect(() => parseJournal({ schemaVersion: 99, ticketKey: 'MOS-1850', entries: [] })).toThrow(UnknownJournalVersionError);
    // The version is checked first: this object is malformed in three other
    // ways, and the version is still what it reports.
    expect(() => parseJournal({ schemaVersion: 0 })).toThrow(UnknownJournalVersionError);
  });

  it('refuses a resolution that does not name who resolved it', () => {
    expect(() =>
      parseJournal({
        schemaVersion: JOURNAL_SCHEMA_VERSION,
        ticketKey: 'MOS-1850',
        entries: [{ decisionId: 'a', kind: 'park', status: 'applied', observationIds: [], digests: {}, parkResolution: { by: '  ' } }],
      }),
    ).toThrow(MalformedJournalError);
  });

  it('refuses observationIds that are not strings', () => {
    expect(() =>
      parseJournal({
        schemaVersion: JOURNAL_SCHEMA_VERSION,
        ticketKey: 'MOS-1850',
        entries: [{ decisionId: 'a', kind: 'idle', status: 'applied', observationIds: [7], digests: {} }],
      }),
    ).toThrow(MalformedJournalError);
  });

  it('round-trips a journal it accepts', () => {
    const journal = { ...emptyJournal('MOS-1850'), entries: [entry({ decisionId: 'a', observationIds: ['pr:1'], digests: { 'pr:1': 'x' } })] };
    expect(parseJournal(JSON.parse(JSON.stringify(journal)))).toEqual(journal);
  });
});

describe('the seen index', () => {
  it('counts in-flight entries as seen', () => {
    // The poll refuses on an in-flight entry before this is consulted. Counting
    // it anyway means that if the refusal is ever relaxed, the relaxation cannot
    // silently re-count a rework round.
    const journal = { ...emptyJournal('MOS-1850'), entries: [entry({ decisionId: 'a', status: 'in-flight', observationIds: ['pr:1'] })] };
    expect(seenIds(journal).has('pr:1')).toBe(true);
  });

  it('keeps the digest recorded at the FIRST decision that saw an observation', () => {
    // Later entries must not overwrite it, or an edit made between two polls
    // would compare against the edited text and look unchanged.
    const journal = {
      ...emptyJournal('MOS-1850'),
      entries: [
        entry({ decisionId: 'a', observationIds: ['pr:1'], digests: { 'pr:1': 'first' } }),
        entry({ decisionId: 'b', observationIds: ['pr:1'], digests: { 'pr:1': 'second' } }),
      ],
    };
    expect(seenDigests(journal).get('pr:1')).toBe('first');
  });

  it('finds the first interrupted entry and the first open park', () => {
    const journal = {
      ...emptyJournal('MOS-1850'),
      entries: [
        entry({ decisionId: 'p1', kind: 'park', parkResolution: { by: 'shri', note: '', at: '' } }),
        entry({ decisionId: 'p2', kind: 'park' }),
        entry({ decisionId: 'i1', status: 'in-flight' }),
      ],
    };
    expect(openPark(journal)?.decisionId).toBe('p2');
    expect(interruptedEntry(journal)?.decisionId).toBe('i1');
  });
});

describe('decisionIdOf', () => {
  it('is content-addressed and order-independent', () => {
    // Content-addressing is what makes a crashed poll's in-flight entry
    // recognisable as the SAME decision the next poll would take.
    const a = decisionIdOf({ kind: 'rework', reason: 'x', observationIds: ['b', 'a'], label: null, evidence: [] });
    const b = decisionIdOf({ kind: 'rework', reason: 'different prose', observationIds: ['a', 'b'], label: null, evidence: [] });
    expect(a).toBe(b);
  });

  it('separates decisions of different kinds over the same observations', () => {
    const rework = decisionIdOf({ kind: 'rework', reason: '', observationIds: ['a'], label: null, evidence: [] });
    const park = decisionIdOf({ kind: 'park', reason: '', observationIds: ['a'], label: null, evidence: [] });
    expect(rework).not.toBe(park);
  });
});

describe('createFileJournalStore', () => {
  it('returns null for a ticket it has never written, and round-trips one it has', async () => {
    const dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wcag-watch-journal-'));
    try {
      const store = createFileJournalStore(dir);
      expect(await store.read('MOS-1850')).toBeNull();

      const journal = { ...emptyJournal('MOS-1850'), entries: [entry({ decisionId: 'a' })] };
      await store.write('MOS-1850', journal);
      expect(parseJournal(await store.read('MOS-1850'))).toEqual(journal);

      // Written through a temp file and renamed, so a reader never sees a
      // truncated journal — which `parseJournal` would refuse, blocking a ticket
      // over a crash that had nothing wrong with it.
      expect(await fs.readdir(dir)).toEqual(['MOS-1850.watch.json']);
    } finally {
      await fs.rm(dir, { recursive: true, force: true });
    }
  });
});
