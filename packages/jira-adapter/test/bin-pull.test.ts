import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, beforeEach, describe, it, expect } from 'vitest';
import { runPullCli } from '../src/bin/pull-cli.js';
import type { FetchLike } from '../src/http-transport.js';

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

/**
 * Same pattern as `http-transport.test.ts`'s `fakeFetch`: the real global
 * `fetch` is never referenced by this file, so `--live` can be exercised end
 * to end here without a network call ever being possible, not just unlikely.
 */
interface RecordedCall {
  readonly url: string;
  readonly method: string;
}

function fakeFetch(status: number, json: unknown): { fetchImpl: FetchLike; calls: RecordedCall[] } {
  const calls: RecordedCall[] = [];
  const fetchImpl = (async (input: unknown, init?: RequestInit) => {
    const url = input instanceof URL ? input.toString() : String(input);
    calls.push({ url, method: init?.method ?? 'GET' });
    return {
      ok: status >= 200 && status < 300,
      status,
      statusText: '',
      text: async () => JSON.stringify(json),
    } as unknown as Response;
  }) as FetchLike;
  return { fetchImpl, calls };
}

let dir: string;
const ORIGINAL_ENV = { ...process.env };

beforeEach(async () => {
  dir = await mkdtemp(join(tmpdir(), 'jira-adapter-bin-test-'));
  await mkdir(join(dir, 'issues'), { recursive: true });
  await writeFile(join(dir, 'issues', 'DMSMVR-4569.json'), JSON.stringify(ISSUE), 'utf8');
  delete process.env['JIRA_TOKEN'];
  delete process.env['JIRA_EMAIL'];
});

afterEach(async () => {
  await rm(dir, { recursive: true, force: true });
  process.env = { ...ORIGINAL_ENV };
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

  it('exits 2 when neither --fixtures nor --live is given', async () => {
    const { io, err } = fakeIo();
    const code = await runPullCli(['--key', 'DMSMVR-4569', '--base-url', 'https://jira.granicus.com'], io);
    expect(code).toBe(2);
    expect(err.join('')).toContain('wcag-jira-pull');
  });

  it('exits 2 when both --live and --fixtures are given — never picks one silently', async () => {
    const { fetchImpl, calls } = fakeFetch(200, ISSUE);
    process.env['JIRA_TOKEN'] = 'pat-test-value';
    const { io, err } = fakeIo();
    const code = await runPullCli(
      [
        '--live',
        '--fixtures',
        join(dir, 'issues'),
        '--key',
        'DMSMVR-4569',
        '--base-url',
        'https://jira.granicus.com',
      ],
      io,
      { fetch: fetchImpl },
    );
    expect(code).toBe(2);
    expect(err.join('')).toContain('wcag-jira-pull');
    // The most dangerous failure mode named in the ticket: a conflicting flag
    // combination must not silently fall back to one transport and run it.
    expect(calls).toHaveLength(0);
  });

  it('exits 2 when --live and --fixtures= are both present — empty fixtures is not absence', async () => {
    const { fetchImpl, calls } = fakeFetch(200, ISSUE);
    process.env['JIRA_TOKEN'] = 'pat-test-value';
    const { io, err } = fakeIo();
    const code = await runPullCli(
      [
        '--live',
        '--fixtures=',
        '--key',
        'DMSMVR-4569',
        '--base-url',
        'https://jira.granicus.com',
      ],
      io,
      { fetch: fetchImpl },
    );
    expect(code).toBe(2);
    expect(err.join('')).toContain('wcag-jira-pull');
    expect(calls).toHaveLength(0);
  });

  it('exits 2 when --live=false is given — bare --live only, never =-assigned', async () => {
    const { fetchImpl, calls } = fakeFetch(200, ISSUE);
    process.env['JIRA_TOKEN'] = 'pat-test-value';
    const { io, err } = fakeIo();
    const code = await runPullCli(
      [
        '--live=false',
        '--key',
        'DMSMVR-4569',
        '--base-url',
        'https://jira.granicus.com',
      ],
      io,
      { fetch: fetchImpl },
    );
    expect(code).toBe(2);
    expect(err.join('')).toContain('wcag-jira-pull');
    expect(calls).toHaveLength(0);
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

  it('--live with no credential in the environment refuses (exit 1) and never calls fetch', async () => {
    // beforeEach already cleared JIRA_TOKEN/JIRA_EMAIL — this is the failure
    // mode the ticket calls out by name: a vacuous pass here would also pass
    // if the code silently returned undefined instead of refusing, so the
    // assertion pins the exit code, the REFUSED text, AND zero fetch calls.
    const { fetchImpl, calls } = fakeFetch(200, ISSUE);
    const { io, err } = fakeIo();
    const code = await runPullCli(
      ['--live', '--key', 'DMSMVR-4569', '--base-url', 'https://jira.granicus.com'],
      io,
      { fetch: fetchImpl },
    );
    expect(code).toBe(1);
    expect(err.join('')).toContain('REFUSED');
    expect(err.join('')).toMatch(/JIRA_TOKEN/);
    expect(calls).toHaveLength(0);
  });
});

describe('runPullCli — --live selects HttpJiraTransport, not a fixtures fallback', () => {
  beforeEach(() => {
    process.env['JIRA_TOKEN'] = 'pat-test-value';
  });

  it('calls the injected fetch at the expected URL — proves the HTTP transport ran, not the shape alone', async () => {
    const { fetchImpl, calls } = fakeFetch(200, ISSUE);
    const { io, out } = fakeIo();
    const code = await runPullCli(
      ['--live', '--key', 'DMSMVR-4569', '--base-url', 'https://jira.granicus.com'],
      io,
      { fetch: fetchImpl },
    );
    expect(code).toBe(0);
    // The load-bearing assertion: a fixtures fallback would produce the same
    // stdout shape (both transports emit {ticket, rawRef} by design) but
    // would never touch this injected fetch at all.
    expect(calls).toHaveLength(1);
    expect(calls[0]!.method).toBe('GET');
    expect(calls[0]!.url).toBe('https://jira.granicus.com/rest/api/2/issue/DMSMVR-4569');
    expect(JSON.parse(out.join('')).ticket.key).toBe('DMSMVR-4569');
  });

  it('emits a {ticket, rawRef} fragment identical in shape to the --fixtures path for the same issue payload', async () => {
    const { fetchImpl } = fakeFetch(200, ISSUE);
    const { io: liveIo, out: liveOut } = fakeIo();
    const liveCode = await runPullCli(
      ['--live', '--key', 'DMSMVR-4569', '--base-url', 'https://jira.granicus.com'],
      liveIo,
      { fetch: fetchImpl },
    );
    expect(liveCode).toBe(0);

    const { io: fileIo, out: fileOut } = fakeIo();
    const fileCode = await runPullCli(
      ['--fixtures', join(dir, 'issues'), '--key', 'DMSMVR-4569', '--base-url', 'https://jira.granicus.com'],
      fileIo,
    );
    expect(fileCode).toBe(0);

    expect(JSON.parse(liveOut.join(''))).toEqual(JSON.parse(fileOut.join('')));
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
