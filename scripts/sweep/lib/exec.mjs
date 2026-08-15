// Thin wrapper around node:child_process.spawnSync.
//
// Every check in the sweep ultimately reduces to "run a command, look at what
// came back." This is the one place that happens, so every check pays the
// same cost for correctness: a generous maxBuffer (verbose suites truncate
// silently otherwise, which would corrupt the count parser), an explicit
// timeout (a hung command must not hang the sweep forever), and a command
// that never spawned at all (bad shell, missing binary as the executable
// itself rather than as a shell built-in) is reported as its own condition
// instead of being coerced into some exit code.
//
// `shell: true` is deliberate: manifest commands are authored as plain
// strings ("pnpm test", "git diff --check", "node eval/phase2/run.mjs") and
// are handed to the platform's default shell (/bin/sh on POSIX, cmd.exe on
// Windows), the same way a human would type them. Cross-platform safety of
// the command *string itself* is the manifest author's responsibility --
// this file's own job is only to never misreport what happened.

import { spawnSync } from 'node:child_process';

export const DEFAULT_MAX_BUFFER = 256 * 1024 * 1024; // 256MB
export const DEFAULT_TIMEOUT_MS = 15 * 60 * 1000; // 15 minutes

/**
 * @param {string} command
 * @param {{ cwd: string, timeoutMs?: number, maxBuffer?: number, env?: NodeJS.ProcessEnv }} opts
 * @returns {{
 *   command: string, cwd: string,
 *   exitCode: number|null, signal: string|null,
 *   stdout: string, stderr: string,
 *   spawnError: string|null, spawnErrorCode: string|null,
 *   timedOut: boolean, durationMs: number,
 * }}
 */
export function runCommand(command, opts) {
  const { cwd, timeoutMs = DEFAULT_TIMEOUT_MS, maxBuffer = DEFAULT_MAX_BUFFER, env } = opts;
  const startedAt = Date.now();
  const result = spawnSync(command, {
    cwd,
    shell: true,
    encoding: 'utf8',
    timeout: timeoutMs,
    maxBuffer,
    env: env ?? process.env,
    windowsHide: true,
  });
  const durationMs = Date.now() - startedAt;

  // spawnSync sets `.error` when the process never validly completed:
  // ENOENT (shell itself missing -- essentially never happens), ETIMEDOUT
  // (the timeout above fired), ENOBUFS (maxBuffer exceeded, i.e. output was
  // truncated -- treating this as a clean run would let a count parser read
  // a chopped-off stream and silently under/over count). None of these are
  // a "the command ran and returned a code" outcome, so they are reported as
  // a distinct failure shape rather than smuggled through `exitCode`.
  const spawnErrorCode = result.error && 'code' in result.error ? String(result.error.code) : null;

  return {
    command,
    cwd,
    exitCode: typeof result.status === 'number' ? result.status : null,
    signal: result.signal ?? null,
    stdout: result.stdout ?? '',
    stderr: result.stderr ?? '',
    spawnError: result.error ? String(result.error.message || result.error) : null,
    spawnErrorCode,
    timedOut: spawnErrorCode === 'ETIMEDOUT',
    durationMs,
  };
}
