import { mkdtemp, mkdir, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it, expect } from 'vitest';
import { FileJiraTransport } from '../src/file-transport.js';
import { pullActionable } from '../src/pull.js';
import { JiraConfigError } from '../src/errors.js';

const ISSUE_OPEN_LABELLED = {
  id: '1',
  self: 'https://jira.granicus.com/rest/api/2/issue/1',
  key: 'DMSMVR-1001',
  fields: {
    summary: 'Needs a bot fix',
    description: 'text',
    labels: ['Apex-Accessibility'],
    status: { id: '10', name: 'Ready for Bot' },
  },
};

const ISSUE_IN_PROGRESS = {
  id: '2',
  self: 'https://jira.granicus.com/rest/api/2/issue/2',
  key: 'DMSMVR-1002',
  fields: {
    summary: 'A human already started this',
    description: null,
    labels: ['Apex-Accessibility'],
    status: { id: '3', name: 'In Progress' },
  },
};

const ISSUE_UNLABELLED = {
  id: '3',
  self: 'https://jira.granicus.com/rest/api/2/issue/3',
  key: 'DMSMVR-1003',
  fields: {
    summary: 'Unrelated ticket',
    description: null,
    status: { id: '10', name: 'Ready for Bot' },
  },
};

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'jira-adapter-pull-test-'));
  await mkdir(join(dir, 'issues'), { recursive: true });
  for (const issue of [ISSUE_OPEN_LABELLED, ISSUE_IN_PROGRESS, ISSUE_UNLABELLED]) {
    await writeFile(join(dir, 'issues', `${issue.key}.json`), JSON.stringify(issue), 'utf8');
  }
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('pullActionable — config requires an explicit shape, no default JQL', () => {
  it('refuses config missing both jql and label/status', async () => {
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues') });
    // @ts-expect-error — exercising the runtime guard for a non-TS/JSON-driven caller
    await expect(pullActionable(transport, { baseUrl: 'https://jira.granicus.com' })).rejects.toThrow(
      JiraConfigError,
    );
  });

  it('refuses config missing baseUrl even when jql is present', async () => {
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues') });
    // @ts-expect-error — exercising the runtime guard for a non-TS/JSON-driven caller
    await expect(pullActionable(transport, { jql: 'status = "Ready for Bot"' })).rejects.toThrow(JiraConfigError);
  });

  it('refuses an empty label or status string', async () => {
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues') });
    await expect(
      pullActionable(transport, { label: '', status: 'Ready for Bot', baseUrl: 'https://jira.granicus.com' }),
    ).rejects.toThrow(JiraConfigError);
  });
});

describe('pullActionable — {label, status} shorthand builds JQL and excludes collisions', () => {
  it('pulls only the labelled, bot-ready ticket — not the human-owned "In Progress" one', async () => {
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues') });
    const result = await pullActionable(transport, {
      label: 'Apex-Accessibility',
      status: 'Ready for Bot',
      baseUrl: 'https://jira.granicus.com',
    });
    expect(result.tickets.map((t) => t.ticket.key)).toEqual(['DMSMVR-1001']);
    expect(result.jql).toBe('labels = "Apex-Accessibility" AND status = "Ready for Bot"');
  });

  it('returns a mapped ticket AND a raw ref, not the full raw issue, per pulled item', async () => {
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues') });
    const result = await pullActionable(transport, {
      label: 'Apex-Accessibility',
      status: 'Ready for Bot',
      baseUrl: 'https://jira.granicus.com',
    });
    expect(result.tickets).toHaveLength(1);
    const [pulled] = result.tickets;
    expect(pulled!.ticket).toMatchObject({
      key: 'DMSMVR-1001',
      url: 'https://jira.granicus.com/browse/DMSMVR-1001',
      title: 'Needs a bot fix',
    });
    expect(pulled!.rawRef).toEqual({ key: 'DMSMVR-1001', id: '1', self: ISSUE_OPEN_LABELLED.self });
  });
});

describe('pullActionable — an explicit jql always wins and is used verbatim', () => {
  it('uses the caller\'s jql string exactly, ignoring the {label,status} shorthand entirely', async () => {
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues') });
    const result = await pullActionable(transport, {
      jql: 'key in ("DMSMVR-1002", "DMSMVR-1003")',
      baseUrl: 'https://jira.granicus.com',
    });
    expect(result.jql).toBe('key in ("DMSMVR-1002", "DMSMVR-1003")');
    expect(result.tickets.map((t) => t.ticket.key).sort()).toEqual(['DMSMVR-1002', 'DMSMVR-1003']);
  });

  it('an unresolvable jql (outside FileJiraTransport\'s subset) refuses rather than guessing', async () => {
    const transport = new FileJiraTransport({ issuesDir: join(dir, 'issues') });
    await expect(
      pullActionable(transport, { jql: 'text ~ "focus trap"', baseUrl: 'https://jira.granicus.com' }),
    ).rejects.toThrow(JiraConfigError);
  });
});
