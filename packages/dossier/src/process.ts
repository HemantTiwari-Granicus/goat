/**
 * The one seam that touches the outside world: spawning a subprocess.
 *
 * This is a deliberate, near-verbatim copy of `@wcag-bot/scm-adapter`'s
 * `src/process.ts` idiom (injectable `RunProcess`, `shell: false`, an argv
 * array so a path containing a space or a shell metacharacter is never
 * reinterpreted) rather than a workspace dependency on `@wcag-bot/scm-adapter`
 * itself. That package's `index.ts` re-exports `git.ts`, which imports
 * `@wcag-bot/assertion-spec` — so depending on `@wcag-bot/scm-adapter` at all
 * would make `@wcag-bot/dossier` transitively import `@wcag-bot/assertion-spec`,
 * which is exactly what `test/authoring-only-guard.test.ts` exists to prove
 * never happens (LEARNING.md §0). Re-implementing this one small, stable seam
 * locally keeps that guarantee true by construction instead of by discipline.
 */
import { spawn } from 'node:child_process';

export interface ProcessResult {
  readonly code: number | null;
  readonly stdout: string;
  readonly stderr: string;
}

export type RunProcess = (
  cmd: string,
  args: readonly string[],
  opts: { readonly cwd: string; readonly env?: Readonly<Record<string, string | undefined>> },
) => Promise<ProcessResult>;

export const realRunProcess: RunProcess = (cmd, args, opts) =>
  new Promise<ProcessResult>((resolve) => {
    let child;
    try {
      child = spawn(cmd, args as string[], {
        cwd: opts.cwd,
        env: opts.env as NodeJS.ProcessEnv | undefined,
        shell: false,
        windowsHide: true,
      });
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
