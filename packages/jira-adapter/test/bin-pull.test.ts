import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it, expect } from 'vitest';
import { runPullCli } from '../src/bin/pull-cli.js';

const ISSUE = {
  id: '1476350',
  self: 'https://jira.granicus.com/rest/api/2/issue/1476350',
  key: 'DMSMVR-4569',
  fields: {
    summary: 'No label',
    description: 'text with *bold*',
    labels: ['WCAG'],
    status: { id: '6', name: 'Closed' },
  },
};

function fakeIo() {
  const out: string[] = [];
  const err: string[] = [];
  return { out, err, io: { out: (t: string) => out.push(t), err: (t: string) => err.push(t) } };
}

let dir: string;

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'jira-adapter-bin-test-'));
  await mkdir(join(dir, 'issues'), { recursive: true });
  await writeFile(join(dir, 'issues', 'DMSMVR-4569.json'), JSON.stringify(ISSUE), 'utf8');
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
});

describe('runPullCli — usage (exit 2)', () => {
  it('exits 2 with no arguments', async () => {
    const { io, err } = fakeIo();
    const code = await runPullCli([], io);
    expect(code).toBe(2);
    expect(err.join('')).toContain('wcag-jira-pull');
  });

  it('exits 2 when --base-url is missing', async () => {
    const { io } = fakeIo();
    const code = await runPullCli(['--fixtures', join(dir, 'issues'), '--key', 'DMSMVR-4569'], io);
    expect(code).toBe(2);
  });
});

describe('runPullCli — refusal (exit 1)', () => {
  it('exits 1 when the key has no fixture', async () => {
    const { io, err } = fakeIo();
    const code = await runPullCli(
      ['--fixtures', join(dir, 'issues'), '--key', 'NOPE-1', '--base-url', 'https://jira.granicus.com'],
      io,
    );
    expect(code).toBe(1);
    expect(err.join('')).toContain('REFUSED');
  });
});

describe('runPullCli — success (exit 0)', () => {
  it('writes { ticket, rawRef } to stdout by default', async () => {
    const { io, out } = fakeIo();
    const code = await runPullCli(
      ['--fixtures', join(dir, 'issues'), '--key', 'DMSMVR-4569', '--base-url', 'https://jira.granicus.com'],
      io,
    );
    expect(code).toBe(0);
    const fragment = JSON.parse(out.join(''));
    expect(fragment.ticket).toMatchObject({
      key: 'DMSMVR-4569',
      url: 'https://jira.granicus.com/browse/DMSMVR-4569',
      title: 'No label',
    });
    expect(fragment.rawRef).toEqual({ key: 'DMSMVR-4569', id: '1476350', self: ISSUE.self });
  });

  it('writes to --out when given, and prints nothing to stdout', async () => {
    const { io, out } = fakeIo();
    const outFile = join(dir, 'fragment.json');
    const code = await runPullCli(
      [
        '--fixtures',
        join(dir, 'issues'),
        '--key',
        'DMSMVR-4569',
        '--base-url',
        'https://jira.granicus.com',
        '--out',
        outFile,
      ],
      io,
    );
    expect(code).toBe(0);
    expect(out).toEqual([]);
    const fragment = JSON.parse(await readFile(outFile, 'utf8'));
    expect(fragment.ticket.key).toBe('DMSMVR-4569');
  });

  it('supports --flag=value syntax as well as --flag value', async () => {
    const { io, out } = fakeIo();
    const code = await runPullCli(
      [
        `--fixtures=${join(dir, 'issues')}`,
        '--key=DMSMVR-4569',
        '--base-url=https://jira.granicus.com',
      ],
      io,
    );
    expect(code).toBe(0);
    expect(JSON.parse(out.join('')).ticket.key).toBe('DMSMVR-4569');
  });
});
