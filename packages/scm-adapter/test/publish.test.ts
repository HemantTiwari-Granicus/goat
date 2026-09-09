import { describe, expect, it } from 'vitest';
import { publishDraft } from '../src/publish.js';
import { realRunProcess } from '../src/process.js';
import { preparePullRequest } from '../src/render.js';
import type { PreparedPullRequest, ProcessResult, RunProcess } from '../src/types.js';
import { makePrReady } from './fixtures.js';

const prepared: PreparedPullRequest = preparePullRequest(makePrReady(), {
  ticket: { key: 'DMSMVR-4569', title: 'Notes "+" button has no label' },
});

interface Call {
  readonly cmd: string;
  readonly args: readonly string[];
  readonly cwd: string;
}

/** Replies in call order; extra calls beyond the script get an ok:0/empty default. */
function scriptedRun(responses: readonly ProcessResult[]): { run: RunProcess; calls: Call[] } {
  const calls: Call[] = [];
  let i = 0;
  const run: RunProcess = (cmd, args, opts) => {
    calls.push({ cmd, args, cwd: opts.cwd });
    const r = responses[i] ?? { code: 0, stdout: '', stderr: '' };
    i += 1;
    return Promise.resolve(r);
  };
  return { run, calls };
}

const ok = (stdout = ''): ProcessResult => ({ code: 0, stdout, stderr: '' });
const fail = (stderr = 'boom'): ProcessResult => ({ code: 1, stderr, stdout: '' });

describe('publishDraft — opt-in gate, re-checked internally', () => {
  it('refuses immediately when opts.publish is not exactly true, and probes nothing', async () => {
    const { run, calls } = scriptedRun([]);
    const result = await publishDraft('/repo', prepared, { publish: false as unknown as true, runProcess: run });
    expect(result).toEqual({
      ok: false,
      kind: 'not-requested',
      reason: expect.stringContaining('opts.publish === true'),
    });
    expect(calls).toHaveLength(0);
  });
});

describe('publishDraft — probes, each a typed refusal, never a throw', () => {
  it('refuses with gh-not-found when gh cannot be run, and never probes the remote', async () => {
    const { run, calls } = scriptedRun([{ code: null, stdout: '', stderr: 'spawn gh ENOENT' }]);
    const result = await publishDraft('/repo', prepared, { publish: true, runProcess: run });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe('gh-not-found');
      expect(result.reason).toMatch(/gh/i);
    }
    expect(calls).toHaveLength(1);
    expect(calls[0]).toEqual({ cmd: 'gh', args: ['--version'], cwd: '/repo' });
  });

  it('refuses with no-remote when the remote is not configured, and never checks the branch', async () => {
    const { run, calls } = scriptedRun([ok('gh version 2.0.0'), fail("fatal: No such remote 'origin'")]);
    const result = await publishDraft('/repo', prepared, { publish: true, runProcess: run });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.kind).toBe('no-remote');
    expect(calls).toHaveLength(2);
    expect(calls[1]).toEqual({ cmd: 'git', args: ['-c', 'core.autocrlf=false', 'remote', 'get-url', 'origin'], cwd: '/repo' });
  });

  it('honours a custom remote name in the probe', async () => {
    const { run, calls } = scriptedRun([ok(), fail()]);
    await publishDraft('/repo', prepared, { publish: true, remote: 'upstream', runProcess: run });
    expect(calls[1]?.args).toEqual(['-c', 'core.autocrlf=false', 'remote', 'get-url', 'upstream']);
  });

  it('refuses with branch-mismatch when HEAD is not the prepared branch, and never pushes', async () => {
    const { run, calls } = scriptedRun([ok(), ok('git@github.com:x/y.git'), ok('some-other-branch\n')]);
    const result = await publishDraft('/repo', prepared, { publish: true, runProcess: run });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.kind).toBe('branch-mismatch');
    expect(calls).toHaveLength(3);
  });

  it('refuses with push-failed when git push fails, and never calls gh pr create', async () => {
    const { run, calls } = scriptedRun([
      ok(),
      ok('git@github.com:x/y.git'),
      ok(`${prepared.branchName}\n`),
      fail('! [remote rejected]'),
    ]);
    const result = await publishDraft('/repo', prepared, { publish: true, runProcess: run });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe('push-failed');
      expect(result.detail?.['stderr']).toContain('remote rejected');
    }
    expect(calls).toHaveLength(4);
  });

  it('refuses with gh-pr-create-failed when gh pr create exits non-zero', async () => {
    const { run } = scriptedRun([
      ok(),
      ok('git@github.com:x/y.git'),
      ok(`${prepared.branchName}\n`),
      ok(),
      fail('pull request create failed: GraphQL error'),
    ]);
    const result = await publishDraft('/repo', prepared, { publish: true, runProcess: run });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.kind).toBe('gh-pr-create-failed');
  });

  it('refuses with gh-pr-create-failed when gh exits 0 but prints no URL', async () => {
    const { run } = scriptedRun([ok(), ok('x'), ok(`${prepared.branchName}\n`), ok(), ok('   \n  \n')]);
    const result = await publishDraft('/repo', prepared, { publish: true, runProcess: run });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.kind).toBe('gh-pr-create-failed');
      expect(result.reason).toMatch(/no URL/);
    }
  });
});

describe('publishDraft — success path: exact argv, never a merge command, always --draft', () => {
  it('pushes the fix branch, opens a draft PR, and returns its URL', async () => {
    const { run, calls } = scriptedRun([
      ok('gh version 2.0.0'),
      ok('git@github.com:acme/widgets.git'),
      ok(`${prepared.branchName}\n`),
      ok(),
      ok('https://github.com/acme/widgets/pull/42\n'),
    ]);
    const result = await publishDraft('/repo', prepared, { publish: true, runProcess: run });

    expect(result).toEqual({
      ok: true,
      prUrl: 'https://github.com/acme/widgets/pull/42',
      remote: 'origin',
      branch: prepared.branchName,
      draft: true,
    });

    expect(calls).toHaveLength(5);
    expect(calls[0]).toEqual({ cmd: 'gh', args: ['--version'], cwd: '/repo' });
    expect(calls[1]).toEqual({ cmd: 'git', args: ['-c', 'core.autocrlf=false', 'remote', 'get-url', 'origin'], cwd: '/repo' });
    expect(calls[2]).toEqual({ cmd: 'git', args: ['-c', 'core.autocrlf=false', 'symbolic-ref', '--short', '-q', 'HEAD'], cwd: '/repo' });
    expect(calls[3]).toEqual({
      cmd: 'git',
      args: ['-c', 'core.autocrlf=false', 'push', '--', 'origin', `${prepared.branchName}:${prepared.branchName}`],
      cwd: '/repo',
    });
    expect(calls[4]).toEqual({
      cmd: 'gh',
      args: ['pr', 'create', '--draft', '--title', prepared.title, '--body', prepared.body, '--head', prepared.branchName],
      cwd: '/repo',
    });

    // The whole point: unconditionally draft, and nothing here is a merge command.
    expect(calls[4]?.args).toContain('--draft');
    for (const call of calls) {
      expect(call.args.join(' ')).not.toMatch(/\bmerge\b/i);
    }
  });

  it('appends --base only when opts.base is given, and honours a custom remote throughout', async () => {
    const { run, calls } = scriptedRun([
      ok(),
      ok('git@github.com:acme/widgets.git'),
      ok(`${prepared.branchName}\n`),
      ok(),
      ok('https://github.com/acme/widgets/pull/7\n'),
    ]);
    await publishDraft('/repo', prepared, { publish: true, remote: 'upstream', base: 'develop', runProcess: run });

    expect(calls[1]?.args).toContain('upstream');
    expect(calls[3]?.args).toEqual([
      '-c',
      'core.autocrlf=false',
      'push',
      '--',
      'upstream',
      `${prepared.branchName}:${prepared.branchName}`,
    ]);
    expect(calls[4]?.args.slice(-2)).toEqual(['--base', 'develop']);
  });

  it('omits --base entirely when not given, letting gh infer the default branch', async () => {
    const { run, calls } = scriptedRun([
      ok(),
      ok('x'),
      ok(`${prepared.branchName}\n`),
      ok(),
      ok('https://github.com/acme/widgets/pull/9\n'),
    ]);
    await publishDraft('/repo', prepared, { publish: true, runProcess: run });
    expect(calls[4]?.args).not.toContain('--base');
  });
});

describe('publishDraft — round 15 finding 5: a sanitised title reaches gh pr create as one argv element', () => {
  it('an embedded newline in ticket.title never reaches --title as raw multi-line text', async () => {
    // render.ts already collapsed this (test/render.test.ts covers that in
    // isolation) — this test's own job is to prove it stays collapsed all
    // the way through to the real spawn boundary, not just in the returned
    // string a caller might re-process before using it.
    const dirty = preparePullRequest(makePrReady(), {
      ticket: { key: 'DMSMVR-4569', title: 'line one\nline two\r\nline three' },
    });
    expect(dirty.title).not.toMatch(/[\r\n]/);

    const { run, calls } = scriptedRun([
      ok('gh version 2.0.0'),
      ok('git@github.com:acme/widgets.git'),
      ok(`${dirty.branchName}\n`),
      ok(),
      ok('https://github.com/acme/widgets/pull/1\n'),
    ]);
    const result = await publishDraft('/repo', dirty, { publish: true, runProcess: run });
    expect(result.ok).toBe(true);

    const ghCall = calls[4];
    expect(ghCall?.cmd).toBe('gh');
    const titleIndex = ghCall?.args.indexOf('--title') ?? -1;
    expect(titleIndex).toBeGreaterThanOrEqual(0);
    const titleArg = ghCall?.args[titleIndex + 1];
    expect(titleArg).toBeDefined();
    expect(titleArg as string).not.toMatch(/[\r\n]/);
    expect(titleArg as string).toContain('line one line two line three');
    // Exactly one argv element for --title — an embedded newline never
    // fools this into becoming two.
    expect(ghCall?.args.filter((a) => a === '--title')).toHaveLength(1);
  });
});

describe('publishDraft — probe test against the real environment (no injection)', () => {
  it('never throws, and always refuses politely for a real infrastructure reason', async () => {
    // This calls the REAL publishDraft against process.cwd() (this repo) with
    // no injected runProcess — whatever infrastructure this machine actually
    // has decides which typed refusal comes back. Tolerant of every refusal
    // kind that is a legitimate real-environment outcome here, not of any one
    // premise about this machine's setup:
    //   - 'gh-not-found' — the GitHub CLI is not on PATH.
    //   - 'no-remote'    — the checkout has no configured remote.
    //   - 'branch-mismatch' — the checkout has a remote and gh, but `prepared`
    //     is a fixture: its `branchName` is a synthetic ticket-derived name
    //     (see test/fixtures.ts / branch-name.ts) that will essentially never
    //     match whatever branch is actually checked out (main, a feature
    //     branch, whatever). That is expected here and on any other machine
    //     with a real remote configured — it is not evidence of a bug.
    // What this test must never reach is a push or a `gh pr create` against a
    // real remote, so 'push-failed' / 'gh-pr-create-failed' / a true 'ok'
    // result are deliberately NOT in this list.
    const result = await publishDraft(process.cwd(), prepared, { publish: true, runProcess: realRunProcess });
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(['gh-not-found', 'no-remote', 'branch-mismatch']).toContain(result.kind);
    }
  });
});

/**
 * **The fork flow — `gh pr create` needs `owner:branch` for a cross-fork head.**
 *
 * Found 2026-09-02 while publishing a bot-authored fix. The branch was pushed to
 * a fork; `--head <branch>` then asked `gh` for that branch on the upstream,
 * where it does not exist. A refusal rather than a wrong PR — but it made the
 * ordinary contributor flow (fork, branch, PR upstream) unreachable through this
 * function.
 *
 * The push refspec is asserted here too. Qualifying `--head` must not qualify
 * what gets pushed, or the guarantee at the top of `publish.ts` — this function
 * pushes the fix branch and nothing else — would quietly change meaning.
 */
describe('publishDraft — a branch pushed to a fork', () => {
  const script = () =>
    scriptedRun([
      ok('gh version 2.0.0'),
      ok('git@github.com:shrishah05/widgets.git'),
      ok(`${prepared.branchName}\n`),
      ok(),
      ok('https://github.com/acme/widgets/pull/43\n'),
    ]);

  it('qualifies --head with the owner and leaves the push refspec alone', async () => {
    const { run, calls } = script();
    const result = await publishDraft('/repo', prepared, {
      publish: true,
      remote: 'fork',
      base: 'develop',
      headOwner: 'shrishah05',
      runProcess: run,
    });

    expect(result.ok).toBe(true);
    const push = calls.find((c) => c.args.includes('push'));
    expect(push?.args).toEqual([
      '-c',
      'core.autocrlf=false',
      'push',
      '--',
      'fork',
      `${prepared.branchName}:${prepared.branchName}`,
    ]);
    const create = calls.find((c) => c.cmd === 'gh' && c.args.includes('create'));
    expect(create?.args[create.args.indexOf('--head') + 1]).toBe(`shrishah05:${prepared.branchName}`);
    expect(create?.args).toContain('--draft');
    expect(create?.args).not.toContain('merge');
  });

  it('leaves --head bare when no owner is given', async () => {
    const { run, calls } = script();
    await publishDraft('/repo', prepared, { publish: true, runProcess: run });
    const create = calls.find((c) => c.cmd === 'gh' && c.args.includes('create'));
    expect(create?.args[create.args.indexOf('--head') + 1]).toBe(prepared.branchName);
  });

  it('treats a blank owner as absent rather than emitting ":branch"', async () => {
    const { run, calls } = script();
    await publishDraft('/repo', prepared, { publish: true, headOwner: '   ', runProcess: run });
    const create = calls.find((c) => c.cmd === 'gh' && c.args.includes('create'));
    expect(create?.args[create.args.indexOf('--head') + 1]).toBe(prepared.branchName);
  });
});
