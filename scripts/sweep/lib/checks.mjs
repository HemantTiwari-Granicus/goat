// The three per-branch check runners: suite (exact-count), exec (arbitrary
// command / oracle-arm / revert-proof), git-diff-check. Each returns the same
// envelope shape -- command as executed, exit code, expected vs actual,
// pass/fail, plus enough raw detail (parsed lines, stdout/stderr tails) that
// a human reading the JSON can see *why* without re-running anything.
//
// Nothing in this file makes a judgment call. Every branch is a direct
// comparison against a value the manifest declared.

import { join, resolve } from 'node:path';
import { runCommand } from './exec.mjs';
import { parseVitestPassingCount, parseGenericPassingCount } from './parseCounts.mjs';
import { gitDiffCheck } from './git.mjs';

const STDOUT_TAIL_CHARS = 4000;

function tail(s, n = STDOUT_TAIL_CHARS) {
  if (s.length <= n) return s;
  return `…[truncated ${s.length - n} chars]…` + s.slice(s.length - n);
}

function resolveCwd(repoRoot, relCwd) {
  return resolve(join(repoRoot, relCwd ?? '.'));
}

/**
 * Exact-count suite check. Requires exit 0 *and* a parsed passing count that
 * matches `expectedPassing` exactly. A command that exits 0 while the parser
 * finds no numeric "Tests ... passed" line at all is reported with
 * `actual.parsed: false` and fails regardless of what `expectedPassing` was
 * -- an unparsed run is never treated as a silent 0.
 */
export function runSuiteCheck(check, { repoRoot }) {
  const cwd = resolveCwd(repoRoot, check.cwd);
  const startedAt = new Date().toISOString();
  const r = runCommand(check.command, { cwd, timeoutMs: check.timeoutMs });
  const finishedAt = new Date().toISOString();
  const combined = `${r.stdout}\n${r.stderr}`;

  const parsed = check.countPattern
    ? parseGenericPassingCount(combined, check.countPattern)
    : parseVitestPassingCount(combined);

  const exitOk = r.exitCode === 0;
  const countOk = parsed.parsed && parsed.total === check.expectedPassing;
  const pass = exitOk && countOk;

  const reasons = [];
  if (r.spawnError) reasons.push(`spawn error: ${r.spawnError} (${r.spawnErrorCode ?? 'no code'})`);
  if (!exitOk) reasons.push(`exit code ${r.exitCode} !== expected 0`);
  if (!parsed.parsed) reasons.push('no numeric "Tests ... passed" line found in output -- count is unverified, not zero');
  else if (!countOk) reasons.push(`passing count ${parsed.total} !== expected ${check.expectedPassing}`);

  return {
    id: check.id,
    type: 'suite',
    label: check.label ?? null,
    command: check.command,
    cwd,
    startedAt,
    finishedAt,
    durationMs: r.durationMs,
    expected: { passing: check.expectedPassing, exitCode: 0 },
    actual: {
      passing: parsed.total,
      parsed: parsed.parsed,
      exitCode: r.exitCode,
      matchedLines: parsed.matchedLines,
      stdoutTail: tail(r.stdout),
      stderrTail: tail(r.stderr),
    },
    pass,
    reason: pass ? 'exit 0 and passing count matched exactly' : reasons.join('; '),
  };
}

/**
 * Arbitrary command check with an expected exit code, optionally also
 * requiring stdout+stderr to match a pattern (the shape an oracle-arm or
 * revert-proof reproduction needs: not just "it exited 0" but "it said
 * PASS"). Used for gates, oracle arms, and revert-proofs alike -- the
 * `label`/`kind` field is purely cosmetic, for a human scanning the report.
 */
export function runExecCheck(check, { repoRoot }) {
  const cwd = resolveCwd(repoRoot, check.cwd);
  const startedAt = new Date().toISOString();
  const r = runCommand(check.command, { cwd, timeoutMs: check.timeoutMs });
  const finishedAt = new Date().toISOString();
  const combined = `${r.stdout}\n${r.stderr}`;

  const exitOk = r.exitCode === check.expectedExitCode;
  let patternOk = true;
  if (check.expectedStdoutPattern) {
    patternOk = new RegExp(check.expectedStdoutPattern).test(combined);
  }
  const pass = exitOk && patternOk;

  const reasons = [];
  if (r.spawnError) reasons.push(`spawn error: ${r.spawnError} (${r.spawnErrorCode ?? 'no code'})`);
  if (!exitOk) reasons.push(`exit code ${r.exitCode} !== expected ${check.expectedExitCode}`);
  if (!patternOk) reasons.push(`output did not match expectedStdoutPattern ${JSON.stringify(check.expectedStdoutPattern)}`);

  return {
    id: check.id,
    type: 'exec',
    label: check.label ?? null,
    kind: check.kind ?? null,
    command: check.command,
    cwd,
    startedAt,
    finishedAt,
    durationMs: r.durationMs,
    expected: { exitCode: check.expectedExitCode, stdoutPattern: check.expectedStdoutPattern ?? null },
    actual: { exitCode: r.exitCode, stdoutTail: tail(r.stdout), stderrTail: tail(r.stderr) },
    pass,
    reason: pass ? 'exit code matched' + (check.expectedStdoutPattern ? ' and output pattern matched' : '') : reasons.join('; '),
  };
}

/** `git diff [--cached] [ref] --check` -- trailing whitespace / conflict markers. */
export function runGitDiffCheck(check, { repoRoot }) {
  const cwd = resolveCwd(repoRoot, check.cwd);
  const startedAt = new Date().toISOString();
  const r = gitDiffCheck({ cwd, ref: check.ref, staged: check.staged ?? false });
  const finishedAt = new Date().toISOString();

  const pass = r.exitCode === check.expectedExitCode;
  const reasons = [];
  if (r.spawnError) reasons.push(`spawn error: ${r.spawnError}`);
  if (!pass) reasons.push(`exit code ${r.exitCode} !== expected ${check.expectedExitCode}; output: ${tail(r.stdout || r.stderr, 1000)}`);

  return {
    id: check.id,
    type: 'git-diff-check',
    label: check.label ?? null,
    command: r.command,
    cwd,
    startedAt,
    finishedAt,
    durationMs: 0,
    expected: { exitCode: check.expectedExitCode },
    actual: { exitCode: r.exitCode, stdoutTail: tail(r.stdout), stderrTail: tail(r.stderr) },
    pass,
    reason: pass ? 'clean (no whitespace/conflict-marker issues)' : reasons.join('; '),
  };
}

/** Dispatches a single check by its `type`. */
export function runCheck(check, ctx) {
  switch (check.type) {
    case 'suite': return runSuiteCheck(check, ctx);
    case 'exec': return runExecCheck(check, ctx);
    case 'git-diff-check': return runGitDiffCheck(check, ctx);
    default:
      // Unreachable if the manifest passed validateManifest(), but a check
      // runner must never silently no-op an unknown type into a "pass."
      return {
        id: check.id, type: check.type, pass: false,
        reason: `unknown check type ${JSON.stringify(check.type)}`,
      };
  }
}
