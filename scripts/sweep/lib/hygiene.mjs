// Hygiene sweep: worktrees, processes, listening ports.
//
// This module NEVER kills a process, removes a worktree, or closes a port
// belonging to someone else. It enumerates, diffs against a manifest-declared
// allowlist, and reports. That is the entire contract -- the brief is explicit
// that killing is out of scope, and that other jobs legitimately run
// concurrently on this machine, so "found something extra" must be reported
// as a finding, not acted on.
//
// Each sub-check can end in one of three states:
//   - "checked"       enumeration succeeded; actual vs allow was compared
//   - "indeterminate" enumeration itself failed (tool missing, unsupported
//                      platform, parse failure) -- reported as a FAIL with a
//                      clear reason, never silently reported as clean. A
//                      platform this file cannot enumerate is not evidence
//                      of a clean machine.
//   - "skipped"        the manifest did not declare this sub-check at all

import { spawnSync } from 'node:child_process';
import { createServer } from 'node:net';
import os from 'node:os';
import { listWorktrees } from './git.mjs';

function normalizePath(p) {
  return String(p).replace(/\\/g, '/').replace(/\/+$/, '');
}

function resolveAllowToken(pattern, tokens) {
  let out = pattern;
  for (const [token, value] of Object.entries(tokens)) {
    out = out.split(token).join(value);
  }
  return out;
}

function matchesAllowlist(actual, allowResolved) {
  const norm = normalizePath(actual);
  return allowResolved.some((pat) => {
    const p = normalizePath(pat);
    if (p.endsWith('/*')) {
      const prefix = p.slice(0, -2);
      return norm === prefix || norm.startsWith(`${prefix}/`);
    }
    return norm === p;
  });
}

// ---------------------------------------------------------------------------
// worktrees
// ---------------------------------------------------------------------------

/**
 * @param {{ allow: string[] }} declared
 * @param {{ repoRoot: string, mainCheckoutRoot: string }} ctx
 */
export function checkWorktrees(declared, ctx) {
  const listing = listWorktrees(ctx.repoRoot);
  if (!listing.ok) {
    return {
      status: 'indeterminate',
      pass: false,
      reason: `could not enumerate worktrees: ${listing.error}`,
      declaredAllow: declared.allow,
      actual: [],
      unexpected: [],
    };
  }
  const tokens = { '<repoRoot>': ctx.mainCheckoutRoot };
  const allowResolved = declared.allow.map((p) => resolveAllowToken(p, tokens));
  const actual = listing.worktrees.map((w) => w.path);
  const unexpected = actual.filter((p) => !matchesAllowlist(p, allowResolved));

  return {
    status: 'checked',
    pass: unexpected.length === 0,
    reason: unexpected.length === 0
      ? `all ${actual.length} worktree(s) are within the allowlist`
      : `${unexpected.length} worktree(s) not in the allowlist: ${unexpected.join(', ')}`,
    declaredAllow: declared.allow,
    allowResolved,
    actual,
    unexpected,
  };
}

// ---------------------------------------------------------------------------
// processes
// ---------------------------------------------------------------------------

function listProcessesPosix() {
  const r = spawnSync('ps', ['-A', '-o', 'pid=', '-o', 'command='], { encoding: 'utf8', windowsHide: true });
  if (r.error || r.status !== 0) {
    return { ok: false, error: r.error ? String(r.error.message) : `ps exited ${r.status}: ${r.stderr}` };
  }
  const processes = [];
  for (const line of r.stdout.split('\n')) {
    const trimmed = line.trim();
    if (!trimmed) continue;
    const m = /^(\d+)\s+(.*)$/.exec(trimmed);
    if (!m) continue;
    processes.push({ pid: Number(m[1]), command: m[2] });
  }
  return { ok: true, processes };
}

function listProcessesWindows() {
  // Get-CimInstance gives a real command line (tasklist's CSV output does
  // not), and ConvertTo-Json makes parsing exact instead of regex-over-CSV.
  const r = spawnSync(
    'powershell',
    ['-NoProfile', '-NonInteractive', '-Command',
      'Get-CimInstance Win32_Process | Select-Object ProcessId,CommandLine | ConvertTo-Json -Compress'],
    { encoding: 'utf8', windowsHide: true },
  );
  if (r.error || r.status !== 0) {
    return { ok: false, error: r.error ? String(r.error.message) : `powershell exited ${r.status}: ${r.stderr}` };
  }
  try {
    const parsed = JSON.parse(r.stdout);
    const rows = Array.isArray(parsed) ? parsed : [parsed];
    const processes = rows
      .filter((row) => row && row.CommandLine)
      .map((row) => ({ pid: row.ProcessId, command: row.CommandLine }));
    return { ok: true, processes };
  } catch (e) {
    return { ok: false, error: `could not parse powershell output as JSON: ${e.message}` };
  }
}

/**
 * @param {{ watchPatterns: string[], allow: string[] }} declared
 */
export function checkProcesses(declared) {
  if (declared.watchPatterns.length === 0) {
    return {
      status: 'skipped',
      pass: true,
      reason: 'no watchPatterns declared -- nothing to check',
      matched: [],
      unexpected: [],
    };
  }

  const platform = os.platform();
  const listing = platform === 'win32'
    ? listProcessesWindows()
    : (platform === 'darwin' || platform === 'linux')
      ? listProcessesPosix()
      : { ok: false, error: `unsupported platform ${platform}` };

  if (!listing.ok) {
    return {
      status: 'indeterminate',
      pass: false,
      reason: `could not enumerate processes on ${platform}: ${listing.error}`,
      matched: [],
      unexpected: [],
    };
  }

  const patterns = declared.watchPatterns.map((p) => new RegExp(p));
  const matched = listing.processes.filter((proc) => patterns.some((re) => re.test(proc.command)));
  const allowPatterns = declared.allow.map((p) => new RegExp(p));
  const unexpected = matched.filter((proc) => !allowPatterns.some((re) => re.test(proc.command)));

  return {
    status: 'checked',
    pass: unexpected.length === 0,
    reason: unexpected.length === 0
      ? `${matched.length} matching process(es) found, all within the allowlist`
      : `${unexpected.length} process(es) matched a watch pattern and are not in the allowlist: ` +
        unexpected.map((p) => `pid ${p.pid} "${p.command}"`).join('; '),
    matched: matched.map((p) => ({ pid: p.pid, command: p.command })),
    unexpected: unexpected.map((p) => ({ pid: p.pid, command: p.command })),
  };
}

// ---------------------------------------------------------------------------
// ports
// ---------------------------------------------------------------------------

/**
 * Binds to `host:port` to find out whether something is already listening,
 * without shelling out to lsof/netstat (which is exactly the tool the brief
 * warns differs across platforms). EADDRINUSE means occupied; a clean
 * listen+close means free; any other bind error is indeterminate for that
 * port specifically rather than assumed either way.
 */
function probePort(port, host = '127.0.0.1', timeoutMs = 2000) {
  return new Promise((resolvePromise) => {
    const server = createServer();
    const timer = setTimeout(() => {
      server.removeAllListeners();
      try { server.close(); } catch { /* already gone */ }
      resolvePromise({ port, state: 'indeterminate', error: 'probe timed out' });
    }, timeoutMs);

    server.once('error', (err) => {
      clearTimeout(timer);
      if (err && err.code === 'EADDRINUSE') {
        resolvePromise({ port, state: 'listening', error: null });
      } else {
        resolvePromise({ port, state: 'indeterminate', error: String((err && err.code) || err) });
      }
    });
    server.once('listening', () => {
      clearTimeout(timer);
      server.close(() => resolvePromise({ port, state: 'free', error: null }));
    });
    try {
      server.listen(port, host);
    } catch (e) {
      clearTimeout(timer);
      resolvePromise({ port, state: 'indeterminate', error: String(e.message || e) });
    }
  });
}

/**
 * @param {{ watch: number[], allow: number[] }} declared
 */
export async function checkPorts(declared) {
  if (declared.watch.length === 0) {
    return { status: 'skipped', pass: true, reason: 'no ports declared to watch', results: [], unexpected: [] };
  }
  const results = [];
  for (const port of declared.watch) {
    // eslint-disable-next-line no-await-in-loop -- ports are probed one at a
    // time deliberately; parallel binds on loopback are unnecessary here.
    results.push(await probePort(port));
  }
  const indeterminate = results.filter((r) => r.state === 'indeterminate');
  if (indeterminate.length > 0) {
    return {
      status: 'indeterminate',
      pass: false,
      reason: `could not determine state of port(s): ${indeterminate.map((r) => `${r.port} (${r.error})`).join(', ')}`,
      results,
      unexpected: [],
    };
  }
  const listening = results.filter((r) => r.state === 'listening').map((r) => r.port);
  const unexpected = listening.filter((p) => !declared.allow.includes(p));
  return {
    status: 'checked',
    pass: unexpected.length === 0,
    reason: unexpected.length === 0
      ? `checked ${declared.watch.length} port(s); any listening are within the allowlist`
      : `port(s) listening and not in the allowlist: ${unexpected.join(', ')}`,
    results,
    unexpected,
  };
}

/**
 * Runs whichever hygiene sub-checks the manifest declares. Returns null if
 * the manifest has no `hygiene` section at all (nothing to report).
 */
export async function runHygiene(hygiene, ctx) {
  if (!hygiene) return null;
  const worktrees = hygiene.worktrees ? checkWorktrees(hygiene.worktrees, ctx) : { status: 'skipped', pass: true, reason: 'not declared' };
  const processes = hygiene.processes ? checkProcesses(hygiene.processes) : { status: 'skipped', pass: true, reason: 'not declared' };
  const ports = hygiene.ports ? await checkPorts(hygiene.ports) : { status: 'skipped', pass: true, reason: 'not declared' };
  return {
    worktrees,
    processes,
    ports,
    pass: worktrees.pass && processes.pass && ports.pass,
  };
}
