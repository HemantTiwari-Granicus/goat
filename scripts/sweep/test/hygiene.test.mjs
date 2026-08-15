import { describe, it, expect, afterEach } from 'vitest';
import { createServer } from 'node:net';
import { checkWorktrees, checkProcesses, checkPorts, runHygiene } from '../lib/hygiene.mjs';
import { getWorktreeRoot, getMainCheckoutRoot } from '../lib/git.mjs';

const repoRoot = getWorktreeRoot(process.cwd());
const mainCheckoutRoot = getMainCheckoutRoot(process.cwd());

describe('checkWorktrees', () => {
  it('PASSES when the allowlist covers the main checkout and the .worktrees/* prefix', () => {
    const r = checkWorktrees({ allow: ['<repoRoot>', '<repoRoot>/.worktrees/*'] }, { repoRoot, mainCheckoutRoot });
    expect(r.status).toBe('checked');
    expect(r.pass).toBe(true);
    expect(r.actual.length).toBeGreaterThan(0);
  });

  it('RED: FAILS when the allowlist is empty but worktrees exist (proves the check can fail, not just always agree)', () => {
    const r = checkWorktrees({ allow: [] }, { repoRoot, mainCheckoutRoot });
    expect(r.pass).toBe(false);
    expect(r.unexpected.length).toBeGreaterThan(0);
  });

  it('RED: is indeterminate (not a false clean) when git itself cannot be asked', () => {
    const r = checkWorktrees({ allow: [] }, { repoRoot: '/definitely/not/a/git/repo/at/all', mainCheckoutRoot });
    expect(r.status).toBe('indeterminate');
    expect(r.pass).toBe(false);
  });
});

describe('checkProcesses', () => {
  it('is skipped (and passes) when no watchPatterns are declared', () => {
    const r = checkProcesses({ watchPatterns: [], allow: [] });
    expect(r.status).toBe('skipped');
    expect(r.pass).toBe(true);
  });

  it('PASSES when the watch pattern matches nothing on this machine', () => {
    const r = checkProcesses({ watchPatterns: ['a-process-name-that-will-never-exist-zzz-999'], allow: [] });
    expect(['checked', 'indeterminate']).toContain(r.status);
    if (r.status === 'checked') {
      expect(r.matched).toEqual([]);
      expect(r.pass).toBe(true);
    }
  });

  it('RED: FAILS when something matches the watch pattern and is not in the allowlist', () => {
    // "node" will match the very process running this test (vitest is a
    // node process) on darwin/linux -- proving the check can surface a real
    // match rather than only ever reporting "clean."
    const r = checkProcesses({ watchPatterns: ['node'], allow: [] });
    if (r.status === 'indeterminate') {
      // Platform could not be enumerated in this environment -- an honest
      // gap, not a false pass either way. Still assert it fails closed.
      expect(r.pass).toBe(false);
      return;
    }
    expect(r.matched.length).toBeGreaterThan(0);
    expect(r.pass).toBe(false);
    expect(r.unexpected.length).toBeGreaterThan(0);
  });

  it('PASSES when the same match is present in the allowlist', () => {
    const r = checkProcesses({ watchPatterns: ['node'], allow: ['node'] });
    if (r.status === 'indeterminate') return; // platform gap, covered above
    expect(r.pass).toBe(true);
    expect(r.unexpected).toEqual([]);
  });
});

describe('checkPorts', () => {
  let server;
  const PORT = 18923; // high, unlikely-to-collide port reserved for this test

  afterEach(async () => {
    if (server) {
      await new Promise((res) => server.close(res));
      server = null;
    }
  });

  it('is skipped (and passes) when no ports are declared', async () => {
    const r = await checkPorts({ watch: [], allow: [] });
    expect(r.status).toBe('skipped');
    expect(r.pass).toBe(true);
  });

  it('reports a free port as not listening, so an unused port never appears as "unexpected"', async () => {
    const r = await checkPorts({ watch: [PORT], allow: [] });
    expect(r.status).toBe('checked');
    expect(r.pass).toBe(true);
    expect(r.results[0].state).toBe('free');
  });

  it('RED: FAILS when a watched port is listening and not in the allowlist', async () => {
    await new Promise((res) => {
      server = createServer();
      server.listen(PORT, '127.0.0.1', res);
    });
    const r = await checkPorts({ watch: [PORT], allow: [] });
    expect(r.pass).toBe(false);
    expect(r.unexpected).toContain(PORT);
  });

  it('PASSES when a listening port is explicitly allowlisted', async () => {
    await new Promise((res) => {
      server = createServer();
      server.listen(PORT, '127.0.0.1', res);
    });
    const r = await checkPorts({ watch: [PORT], allow: [PORT] });
    expect(r.pass).toBe(true);
  });
});

describe('runHygiene', () => {
  it('returns null when the manifest has no hygiene section', async () => {
    expect(await runHygiene(undefined, { repoRoot, mainCheckoutRoot })).toBeNull();
  });

  it('combines all three sub-checks into one pass/fail', async () => {
    const r = await runHygiene(
      { worktrees: { allow: ['<repoRoot>', '<repoRoot>/.worktrees/*'] } },
      { repoRoot, mainCheckoutRoot },
    );
    expect(r.pass).toBe(true);
    expect(r.processes.status).toBe('skipped');
    expect(r.ports.status).toBe('skipped');
  });
});
