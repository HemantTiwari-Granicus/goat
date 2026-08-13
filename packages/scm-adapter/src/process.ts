/**
 * The one seam that touches the outside world: spawning a subprocess.
 *
 * `createFixBranch` and `publishDraft` both go through this rather than
 * calling `node:child_process` directly, so `publishDraft`'s tests can inject
 * a double that records exact argv without touching a real `git`/`gh` binary
 * or the network — this repo has no remote, so there is no real remote to
 * test `publishDraft` against even if a test wanted to.
 *
 * Never a shell: `shell: false` and an argv array throughout this package, so
 * a ticket title or a file path containing a space, a quote, or a `$(...)`
 * cannot be reinterpreted by a shell that was never invoked.
 */
import { spawn } from 'node:child_process';
import type { ProcessResult, RunProcess } from './types.js';

export const realRunProcess: RunProcess = (cmd, args, opts) =>
  new Promise<ProcessResult>((resolve) => {
    let child;
    try {
      child = spawn(cmd, args as string[], { cwd: opts.cwd, shell: false, windowsHide: true });
    } catch (err) {
      resolve({ code: null, stdout: '', stderr: err instanceof Error ? err.message : String(err) });
      return;
    }

    let stdout = '';
    let stderr = '';
    child.stdout?.on('data', (chunk: Buffer) => {
      stdout += chunk.toString('utf8');
    });
    child.stderr?.on('data', (chunk: Buffer) => {
      stderr += chunk.toString('utf8');
    });
    // `error` fires instead of `close` when the binary itself could not be
    // launched (ENOENT, EACCES, ...) — reported through the same
    // `ProcessResult` shape (`code: null`) rather than a rejected promise, so
    // every caller has exactly one thing to check.
    child.once('error', (err) => {
      resolve({ code: null, stdout, stderr: stderr || err.message });
    });
    child.once('close', (code) => {
      resolve({ code, stdout, stderr });
    });
  });
