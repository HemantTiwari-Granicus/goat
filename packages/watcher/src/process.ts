import { spawn } from 'node:child_process';

/**
 * The one seam in this package that touches the outside world.
 *
 * Deliberately a near-verbatim copy of the `@wcag-bot/scm-adapter` /
 * `@wcag-bot/dossier` idiom (injectable `RunProcess`, `shell: false`, an argv
 * array) rather than a workspace dependency on either. `scm-adapter`'s
 * `index.ts` re-exports `git.ts`, which imports `@wcag-bot/assertion-spec`, so
 * depending on it would pull the whole verifier IR into a package whose only
 * legitimate dependency is the driver's state vocabulary. Re-implementing one
 * small, stable seam is cheaper than the edge.
 *
 * `shell: false` and an argv array throughout, so a branch name or a ticket key
 * containing a space, a quote or a `$(...)` cannot be reinterpreted by a shell
 * that was never invoked.
 *
 * **No credential passes through here.** NORTH-STAR §9: the bot holds none. The
 * GitHub source starts `gh`, which finds its own authentication in the
 * operator's environment; this package never reads a token, never writes one and
 * has no field to put one in.
 */

export interface ProcessResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export type RunProcess = (
  cmd: string,
  args: readonly string[],
  opts: { readonly cwd: string },
) => Promise<ProcessResult>;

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
