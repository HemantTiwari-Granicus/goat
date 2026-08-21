import { promises as fs } from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { afterAll, beforeAll, describe, expect, it } from 'vitest';
import { createGitHubSource } from '../src/sources/github.js';
import { createJiraSource, type JiraIssueView } from '../src/sources/jira.js';
import { createNotesSource } from '../src/sources/notes.js';
import { SourceUnavailableError } from '../src/errors.js';
import type { RunProcess } from '../src/process.js';

function ghReturning(json: unknown): { run: RunProcess; argv: string[][] } {
  const argv: string[][] = [];
  const run: RunProcess = async (cmd, args) => {
    argv.push([cmd, ...args]);
    return { code: 0, stdout: JSON.stringify(json), stderr: '' };
  };
  return { run, argv };
}

describe('the GitHub source', () => {
  it('maps review states and the merge fact, and leaves plain comments unsignalled', async () => {
    const { run, argv } = ghReturning({
      number: 7,
      state: 'MERGED',
      mergedAt: '2026-08-21T09:00:00Z',
      reviews: [
        { id: 'r1', state: 'CHANGES_REQUESTED', body: 'focus order', author: { login: 'eng' } },
        { id: 'r2', state: 'APPROVED', body: '', author: { login: 'eng' } },
        { id: 'r3', state: 'COMMENTED', body: 'thinking out loud', author: { login: 'eng' } },
      ],
      comments: [{ id: 'c1', body: 'hello', author: { login: 'qe' } }],
    });
    const source = createGitHubSource({ repo: 'org/sv-mosaic', prNumber: 7, cwd: '/tmp', runProcess: run });
    const snapshot = await source.snapshot('MOS-1850');

    const byId = new Map(snapshot.observations.map((o) => [o.id, o] as const));
    expect(byId.get('pr:7#merged')?.signal).toBe('pr-merged');
    expect(byId.get('pr:review/r1')?.signal).toBe('pr-changes-requested');
    expect(byId.get('pr:review/r2')?.signal).toBe('pr-approved');
    // COMMENTED is a review with an opinion and no verdict. Mapping it either
    // way would invent a verdict the reviewer declined to give.
    expect(byId.get('pr:review/r3')?.signal).toBeNull();
    expect(byId.get('pr:comment/c1')?.signal).toBeNull();
    // An empty-bodied review still carries text, or its journal row reads as a
    // comment nobody wrote.
    expect(byId.get('pr:review/r2')?.body).toContain('APPROVED');
  });

  it('only ever emits `pr view`, so it cannot be turned into a writer', async () => {
    const { run, argv } = ghReturning({ number: 7, state: 'OPEN' });
    await createGitHubSource({ repo: 'org/sv-mosaic', prNumber: 7, cwd: '/tmp', runProcess: run }).snapshot('MOS-1850');
    expect(argv).toHaveLength(1);
    expect(argv[0]?.slice(0, 3)).toEqual(['gh', 'pr', 'view']);
    // NORTH-STAR §9 — no credential anywhere in the argv.
    expect(argv[0]?.join(' ')).not.toMatch(/token|--?auth|ghp_/i);
  });

  it('reports a closed-unmerged PR as a rejection signal', async () => {
    const { run } = ghReturning({ number: 7, state: 'CLOSED', mergedAt: null });
    const snapshot = await createGitHubSource({ repo: 'o/r', prNumber: 7, cwd: '/tmp', runProcess: run }).snapshot('MOS-1850');
    expect(snapshot.observations.map((o) => o.signal)).toEqual(['pr-closed-unmerged']);
  });

  it('refuses rather than returning an empty snapshot when gh fails', async () => {
    const run: RunProcess = async () => ({ code: 1, stdout: '', stderr: 'gh: not authenticated' });
    const source = createGitHubSource({ repo: 'o/r', prNumber: 7, cwd: '/tmp', runProcess: run });
    await expect(source.snapshot('MOS-1850')).rejects.toBeInstanceOf(SourceUnavailableError);
    await expect(source.snapshot('MOS-1850')).rejects.toThrow(/not authenticated/);
  });

  it('refuses on output that is not JSON', async () => {
    const run: RunProcess = async () => ({ code: 0, stdout: 'not json', stderr: '' });
    await expect(createGitHubSource({ repo: 'o/r', prNumber: 7, cwd: '/tmp', runProcess: run }).snapshot('X')).rejects.toBeInstanceOf(
      SourceUnavailableError,
    );
  });
});

describe('the Jira source', () => {
  const issue = (status: string, comments: JiraIssueView['comments'] = []): JiraIssueView => ({
    key: 'MOS-1850',
    status,
    comments,
  });

  const source = (view: JiraIssueView) =>
    createJiraSource({
      reader: { async issue() { return view; } },
      statusMap: { rework: ['Rework', 'Reopened'], passed: ['Closed', 'Done'] },
    });

  it('emits a status observation whose id changes when the status changes', async () => {
    // An id keyed only on the issue would make a re-entry after a rework round
    // invisible; an id keyed on the poll would make every tick a transition.
    const inRework = await source(issue('Rework')).snapshot('MOS-1850');
    const closed = await source(issue('Closed')).snapshot('MOS-1850');
    expect(inRework.observations[0]?.id).toBe('ticket:MOS-1850#status/rework');
    expect(inRework.observations[0]?.signal).toBe('ticket-moved-to-rework');
    expect(closed.observations[0]?.id).toBe('ticket:MOS-1850#status/closed');
    expect(closed.observations[0]?.signal).toBe('ticket-closed-passed');
  });

  it('emits nothing for a status in neither list', async () => {
    const snapshot = await source(issue('In Progress')).snapshot('MOS-1850');
    expect(snapshot.observations).toHaveLength(0);
  });

  it('refuses a status map that lists one status as both rework and passed', () => {
    // The first symptom in the field would be a QE fail read as a QE pass.
    expect(() =>
      createJiraSource({
        reader: { async issue() { return issue('Done'); } },
        statusMap: { rework: ['Done'], passed: ['done'] },
      }),
    ).toThrow(SourceUnavailableError);
  });

  it('folds the tracker edit time into the digest', async () => {
    const a = await source(issue('Open', [{ id: 'c1', author: 'qe', body: 'same', createdAt: '', updatedAt: '1' }])).snapshot('MOS-1850');
    const b = await source(issue('Open', [{ id: 'c1', author: 'qe', body: 'same', createdAt: '', updatedAt: '2' }])).snapshot('MOS-1850');
    expect(a.observations[0]?.digest).not.toBe(b.observations[0]?.digest);
  });

  it('refuses when the reader throws', async () => {
    const failing = createJiraSource({
      reader: { async issue(): Promise<JiraIssueView> { throw new Error('503'); } },
      statusMap: { rework: [], passed: [] },
    });
    await expect(failing.snapshot('MOS-1850')).rejects.toBeInstanceOf(SourceUnavailableError);
  });
});

describe('the Phase-A notes source', () => {
  let dir: string;
  beforeAll(async () => {
    dir = await fs.mkdtemp(path.join(os.tmpdir(), 'wcag-watch-notes-'));
    await fs.writeFile(path.join(dir, 'MOS-1850-rework.md'), 'wcag-bot: rework\nplease tighten the focus order', 'utf8');
    await fs.writeFile(path.join(dir, 'MOS-1913-other.md'), 'wcag-bot: rework', 'utf8');
    await fs.writeFile(path.join(dir, 'notes.md'), 'a note about nothing in particular', 'utf8');
    await fs.writeFile(path.join(dir, 'MOS-1850-ignored.png'), 'binary', 'utf8');
  });
  afterAll(async () => {
    await fs.rm(dir, { recursive: true, force: true });
  });

  it('reads only the notes belonging to the ticket', async () => {
    const snapshot = await createNotesSource({ dir, author: 'shri' }).snapshot('MOS-1850');
    expect(snapshot.observations.map((o) => o.id)).toEqual(['notes:MOS-1850-rework.md']);
    expect(snapshot.observations[0]?.author).toBe('shri');
  });

  it('keys a note on its filename, so an edit registers as a change and not as a second note', async () => {
    const before = await createNotesSource({ dir, author: 'shri' }).snapshot('MOS-1850');
    await fs.writeFile(path.join(dir, 'MOS-1850-rework.md'), 'wcag-bot: rework\ncorrected wording', 'utf8');
    const after = await createNotesSource({ dir, author: 'shri' }).snapshot('MOS-1850');
    expect(after.observations[0]?.id).toBe(before.observations[0]?.id);
    expect(after.observations[0]?.digest).not.toBe(before.observations[0]?.digest);
  });

  it('refuses a missing directory rather than reporting a quiet ticket', async () => {
    // In Phase A this is the only surface, so an empty snapshot from a mistyped
    // path would make the whole watcher report quiet while seeing nothing.
    const source = createNotesSource({ dir: path.join(dir, 'does-not-exist'), author: 'shri' });
    await expect(source.snapshot('MOS-1850')).rejects.toBeInstanceOf(SourceUnavailableError);
  });
});
