import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it, expect } from 'vitest';
import { FileJiraTransport } from '../src/file-transport.js';
import { JiraConfigError, JiraJournalCorruptError, JiraMappingError, JiraNotFoundError } from '../src/errors.js';

const ISSUE_4569 = {
  id: '1476350',
  self: 'https://jira.granicus.com/rest/api/2/issue/1476350',
  key: 'DMSMVR-4569',
  fields: {
    summary: 'No label',
    description: 'text',
    labels: ['Apex-Accessibility', 'WCAG'],
    status: { id: '6', name: 'Closed' },
  },
};

const ISSUE_4913 = {
  id: '2',
  self: 'https://jira.granicus.com/rest/api/2/issue/2',
  key: 'DMSMVR-4913',
  fields: {
    summary: 'Toolbar labels',
    description: null,
    labels: ['Apex-TechDebt-2026'],
    status: { id: '1', name: 'Open' },
  },
};

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'jira-adapter-test-'));
  await mkdir(join(dir, 'issues'), { recursive: true });
  await writeFile(join(dir, 'issues', 'DMSMVR-4569.json'), JSON.stringify(ISSUE_4569), 'utf8');
  await writeFile(join(dir, 'issues', 'DMSMVR-4913.json'), JSON.stringify(ISSUE_4913), 'utf8');
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('FileJiraTransport — construction', () => {
  it('requires an explicit issuesDir', () => {
    // @ts-expect-error — exercising the runtime guard for a non-TS caller
    expect(() => new FileJiraTransport({})).toThrow(JiraConfigError);
  });

  it('does NOT require journalPath at construction — read-only use needs no journal', () => {
    expect(() => new FileJiraTransport({ issuesDir: join(dir, 'issues') })).not.toThrow();
  });
});

describe('FileJiraTransport — getIssue', () => {
  it('reads and validates a fixture by key', async () => {
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues') });
    const issue = await transport.getIssue('DMSMVR-4569');
    expect(issue.key).toBe('DMSMVR-4569');
    expect(issue.fields.summary).toBe('No label');
  });

  it('refuses with JiraNotFoundError for a key with no fixture file', async () => {
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues') });
    await expect(transport.getIssue('NOPE-1')).rejects.toThrow(JiraNotFoundError);
  });

  it('refuses with JiraMappingError for a fixture that is not valid JSON', async () => {
    await writeFile(join(dir, 'issues', 'BAD-1.json'), '{ not json', 'utf8');
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues') });
    await expect(transport.getIssue('BAD-1')).rejects.toThrow(JiraMappingError);
  });

  it('refuses with JiraMappingError for well-formed JSON missing required fields', async () => {
    await writeFile(join(dir, 'issues', 'BAD-2.json'), JSON.stringify({ key: 'BAD-2' }), 'utf8');
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues') });
    await expect(transport.getIssue('BAD-2')).rejects.toThrow(JiraMappingError);
  });
});

describe('FileJiraTransport — searchIssues (mini-JQL)', () => {
  it('returns matching issues sorted by filename, not directory-listing order', async () => {
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues') });
    const issues = await transport.searchIssues('key in ("DMSMVR-4913", "DMSMVR-4569")');
    expect(issues.map((i) => i.key)).toEqual(['DMSMVR-4569', 'DMSMVR-4913']);
  });

  it('filters by label and status together', async () => {
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues') });
    const issues = await transport.searchIssues('labels = "Apex-Accessibility" AND status = "Closed"');
    expect(issues.map((i) => i.key)).toEqual(['DMSMVR-4569']);
  });

  it('returns an empty array, not a throw, when nothing matches', async () => {
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues') });
    const issues = await transport.searchIssues('status = "Nonexistent Status"');
    expect(issues).toEqual([]);
  });

  it('refuses with JiraNotFoundError when issuesDir does not exist', async () => {
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'does-not-exist') });
    await expect(transport.searchIssues('status = "Closed"')).rejects.toThrow(JiraNotFoundError);
  });

  it('propagates the mini-JQL parser\'s refusal for an unsupported clause', async () => {
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues') });
    await expect(transport.searchIssues('assignee = "bob"')).rejects.toThrow(JiraConfigError);
  });
});

describe('FileJiraTransport — writes require journalPath, and never write against a nonexistent issue', () => {
  it('refuses transitionIssue when constructed without journalPath', async () => {
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues') });
    await expect(transport.transitionIssue('DMSMVR-4569', 'Refused')).rejects.toThrow(JiraConfigError);
  });

  it('refuses addComment when constructed without journalPath', async () => {
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues') });
    await expect(transport.addComment('DMSMVR-4569', 'hello')).rejects.toThrow(JiraConfigError);
  });

  it('refuses to journal a transition against a key with no fixture, and writes nothing', async () => {
    const journalPath = join(dir, 'journal.json');
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues'), journalPath });
    await expect(transport.transitionIssue('NOPE-1', 'Refused')).rejects.toThrow(JiraNotFoundError);
    await expect(readFile(journalPath, 'utf8')).rejects.toThrow();
  });
});

describe('FileJiraTransport — journal: content and determinism', () => {
  it('records exactly what was transitioned and commented, in call order', async () => {
    const journalPath = join(dir, 'journal.json');
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues'), journalPath });
    await transport.transitionIssue('DMSMVR-4569', 'Needs Human Review');
    await transport.addComment('DMSMVR-4569', 'h3. Escalated\n* reason');

    const journal = JSON.parse(await readFile(journalPath, 'utf8'));
    expect(journal).toEqual([
      { op: 'transition', key: 'DMSMVR-4569', transition: 'Needs Human Review' },
      { op: 'comment', key: 'DMSMVR-4569', body: 'h3. Escalated\n* reason' },
    ]);
  });

  it('creates parent directories for a nested journal path', async () => {
    const journalPath = join(dir, 'nested', 'deep', 'journal.json');
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues'), journalPath });
    await transport.addComment('DMSMVR-4569', 'x');
    expect(JSON.parse(await readFile(journalPath, 'utf8'))).toHaveLength(1);
  });

  it('contains no ISO-timestamp-shaped or wall-clock-shaped values anywhere', async () => {
    const journalPath = join(dir, 'journal.json');
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues'), journalPath });
    await transport.transitionIssue('DMSMVR-4569', 'Refused');
    await transport.addComment('DMSMVR-4913', 'note');
    const text = await readFile(journalPath, 'utf8');
    expect(text).not.toMatch(/\d{4}-\d{2}-\d{2}T\d{2}:\d{2}/); // no ISO datetime
    expect(text).not.toMatch(/"id"\s*:/); // no generated ids either
  });

  it('two identical runs, from a fresh journal, produce byte-identical files', async () => {
    async function runOnce(label: string): Promise<string> {
      const runDir = join(dir, label);
      await mkdir(runDir, { recursive: true });
      const journalPath = join(runDir, 'journal.json');
      const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues'), journalPath });
      await transport.transitionIssue('DMSMVR-4569', 'Needs Human Review');
      await transport.addComment('DMSMVR-4569', 'h3. Escalated — FIX-REFUSED\n* step 7\n* reason: x');
      await transport.addComment('DMSMVR-4913', 'unrelated note');
      return readFile(journalPath, 'utf8');
    }

    const runA = await runOnce('run-a');
    const runB = await runOnce('run-b');
    expect(runA).toBe(runB);
    expect(runA.length).toBeGreaterThan(0);
  });

  it('same set of writes in a DIFFERENT call order produces a different journal — order is content, not noise', async () => {
    async function runOnce(label: string, order: 'a-then-b' | 'b-then-a'): Promise<string> {
      const runDir = join(dir, label);
      await mkdir(runDir, { recursive: true });
      const journalPath = join(runDir, 'journal.json');
      const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues'), journalPath });
      if (order === 'a-then-b') {
        await transport.addComment('DMSMVR-4569', 'first');
        await transport.addComment('DMSMVR-4913', 'second');
      } else {
        await transport.addComment('DMSMVR-4913', 'second');
        await transport.addComment('DMSMVR-4569', 'first');
      }
      return readFile(journalPath, 'utf8');
    }
    const forward = await runOnce('order-a', 'a-then-b');
    const backward = await runOnce('order-b', 'b-then-a');
    expect(forward).not.toBe(backward);
  });
});

/**
 * Round 15 hardening A2: `readJournal` used to do `JSON.parse(raw) as
 * JournalEntry[]` with no shape check — a journal that was hand-edited or
 * corrupted into anything other than an array of objects made the NEXT
 * write's `existing.push(entry)` throw a generic `existing.push is not a
 * function`, naming neither the file nor the real problem.
 */
describe('FileJiraTransport — round 15 hardening A2: a corrupt journal is a typed error naming the path', () => {
  it('refuses with JiraJournalCorruptError when the journal is valid JSON but not an array (an object)', async () => {
    const journalPath = join(dir, 'journal.json');
    await writeFile(journalPath, JSON.stringify({ not: 'an array' }), 'utf8');
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues'), journalPath });

    const err: JiraJournalCorruptError = await transport.transitionIssue('DMSMVR-4569', 'Refused').catch((e) => e);
    expect(err).toBeInstanceOf(JiraJournalCorruptError);
    expect(err.code).toBe('JIRA_JOURNAL_CORRUPT');
    expect(err.journalPath).toBe(journalPath);
    expect(err.message).toContain(journalPath);
  });

  it.each(['"just a string"', '42', 'null', 'true'])(
    'refuses with JiraJournalCorruptError when the journal top level is %s',
    async (bad) => {
      const journalPath = join(dir, `journal-${Buffer.from(bad).toString('hex')}.json`);
      await writeFile(journalPath, bad, 'utf8');
      const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues'), journalPath });
      await expect(transport.addComment('DMSMVR-4569', 'x')).rejects.toBeInstanceOf(JiraJournalCorruptError);
    },
  );

  it('refuses with JiraJournalCorruptError when an array entry is not an object (string, number, null, nested array)', async () => {
    const journalPath = join(dir, 'journal.json');
    await writeFile(journalPath, JSON.stringify(['not an object']), 'utf8');
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues'), journalPath });

    const err: JiraJournalCorruptError = await transport.addComment('DMSMVR-4569', 'x').catch((e) => e);
    expect(err).toBeInstanceOf(JiraJournalCorruptError);
    expect(err.message).toContain('index 0');
    expect(err.journalPath).toBe(journalPath);
  });

  it('refuses with JiraJournalCorruptError, not a raw SyntaxError, when the journal is malformed JSON', async () => {
    const journalPath = join(dir, 'journal.json');
    await writeFile(journalPath, '{ not json', 'utf8');
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues'), journalPath });
    const err: JiraJournalCorruptError = await transport.addComment('DMSMVR-4569', 'x').catch((e) => e);
    expect(err).toBeInstanceOf(JiraJournalCorruptError);
    expect(err).not.toBeInstanceOf(SyntaxError);
  });

  it('never writes over the corrupt file — the read is refused before appendJournal can push onto it', async () => {
    const journalPath = join(dir, 'journal.json');
    const original = JSON.stringify({ not: 'an array' });
    await writeFile(journalPath, original, 'utf8');
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues'), journalPath });

    await expect(transport.addComment('DMSMVR-4569', 'x')).rejects.toBeInstanceOf(JiraJournalCorruptError);
    expect(await readFile(journalPath, 'utf8')).toBe(original);
  });

  it('a well-formed journal (including an empty array) is completely unaffected by the new validation', async () => {
    const journalPath = join(dir, 'journal.json');
    await writeFile(journalPath, '[]', 'utf8');
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues'), journalPath });

    await transport.addComment('DMSMVR-4569', 'x');
    const journal = JSON.parse(await readFile(journalPath, 'utf8'));
    expect(journal).toEqual([{ op: 'comment', key: 'DMSMVR-4569', body: 'x' }]);
  });
});
