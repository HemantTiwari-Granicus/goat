/**
 * **The spawn machinery, shared by every binary-backed provider.**
 *
 * This file holds no vendor knowledge. It was lifted verbatim out of
 * `cursor.ts` on 2026-08-20, when the second binary-backed provider
 * (`claude.ts`) arrived, and every paragraph of the reasoning that shaped it
 * still lives in `cursor.ts`'s header — settle on `exit` rather than `close`,
 * SIGTERM then SIGKILL to the process *group*, a bounded stdio drain, stdin
 * closed, `shell: false`, stdout and stderr captured whole as refusal evidence.
 * Read that header before changing anything here; each detail is load-bearing
 * on some platform and was paid for by a measured failure.
 *
 * **Why extract rather than copy.** A second provider needs the identical
 * lifecycle and none of the identical vendor flags. Copying it would have made
 * the timeout leak, the zombie-pair reparenting and the `close`-never hang into
 * bugs that must each be fixed twice — and the second copy is the one nobody
 * re-reads. What varies between vendors is exactly four things, so exactly
 * four things are parameters: the argument vector, where the prompt travels,
 * how stdout is unwrapped, and what a spawn failure should say.
 *
 * **What is deliberately NOT a parameter:** the decision to fail closed. A
 * provider supplies an `observe` that may report a `fault`; this file always
 * turns a fault into `output-unwrappable` and never lets it through as a
 * successful reply. A vendor adapter cannot opt out of that.
 *
 * **Stdin became the fourth parameter on 2026-09-01, and it is required.** The
 * original lifecycle closed stdin outright, which is right for a prompt that
 * travels in argv and wrong for one that cannot. `claude`'s `--add-dir` is
 * variadic — `--add-dir <directories...>` in its own help — so a bare prompt
 * placed after it is consumed as another directory. The CLI then exits 1 with
 * *"Input must be provided either through stdin or as a prompt argument"*: no
 * model call, no spend, and an empty envelope that every downstream reader has
 * to treat as "the run produced nothing". Moving the prompt to stdin removes
 * the ordering constraint instead of restating it in a comment, and the choice
 * is spelled per adapter rather than defaulted, because "closed" and "the
 * prompt goes here" are different claims about where the prompt is.
 */
import { spawn } from 'node:child_process';
import {
  type ModelInvocation,
  type ModelInvocationTelemetry,
  type ModelInvokeResult,
  type ModelInvoker,
} from './types.js';

/**
 * What a vendor adapter made of stdout.
 *
 * `fault` non-empty means the harness could not unwrap the output, so `reply`
 * is **not** the model's answer and the invocation must fail closed. It is
 * optional in the type and mandatory in meaning: absent means "unwrapped
 * cleanly", which is a claim, so an adapter that cannot tell must set it.
 */
export interface ObservedOutput {
  readonly reply: string;
  readonly telemetry: ModelInvocationTelemetry;
  readonly fault?: string;
}

/**
 * Where the prompt travels, stated by the adapter.
 *
 * `closed` keeps the original guarantee: the child's stdin is `ignore`, so a
 * binary that waits on input gets EOF immediately rather than hanging. The
 * prompt is then in `buildArgs` and its position is that adapter's problem.
 *
 * `prompt` writes `invocation.prompt` to the child's stdin and closes it. The
 * argument vector then carries no prompt at all, so no flag can eat it.
 */
export type SpawnStdin = { readonly mode: 'closed' } | { readonly mode: 'prompt' };

export interface SpawnInvokerSpec {
  /** Resolved by the adapter — this file never reads an env var to find it. */
  readonly binary: string;
  /**
   * The full argument vector. It carries the prompt only when `stdin.mode` is
   * `closed`; under `prompt` it is flags alone.
   */
  readonly buildArgs: (invocation: ModelInvocation) => readonly string[];
  /**
   * Required, and deliberately not defaulted. A default of `closed` would be
   * silently right for two adapters and silently wrong for the third, and the
   * third's failure is an empty envelope that reads as a finished run.
   */
  readonly stdin: SpawnStdin;
  /** Vendor-specific unwrapping of stdout. */
  readonly observe: (stdout: string) => ObservedOutput;
  /** One sentence a human can act on, for a binary that would not start. */
  readonly describeSpawnFailure: (error: NodeJS.ErrnoException) => string;
  /** Why usage is unavailable when the process never ran. */
  readonly describeSpawnTelemetryGap: (error: NodeJS.ErrnoException) => ModelInvocationTelemetry;
  readonly env: NodeJS.ProcessEnv;
  /**
   * Required, both of them. An optional grace period with a default here would
   * be another instance of this repository's most expensive defect shape —
   * optional, with a safe-looking default — and the reassuring answer would be
   * applied silently to a vendor whose process lifecycle nobody measured. The
   * adapter states them; `types.ts` still holds the constants to state.
   */
  readonly killGraceMs: number;
  readonly drainGraceMs: number;
}

export function createSpawnInvoker(spec: SpawnInvokerSpec): ModelInvoker {
  const graceMs = spec.killGraceMs;
  const drainMs = spec.drainGraceMs;

  return (invocation: ModelInvocation): Promise<ModelInvokeResult> =>
    new Promise<ModelInvokeResult>((resolve) => {
      let settled = false;
      const finish = (result: ModelInvokeResult): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (killTimer !== undefined) clearTimeout(killTimer);
        if (drainTimer !== undefined) clearTimeout(drainTimer);
        release();
        resolve(result);
      };

      const child = spawn(spec.binary, [...spec.buildArgs(invocation)], {
        cwd: invocation.cwd,
        shell: false,
        windowsHide: true,
        stdio: [spec.stdin.mode === 'prompt' ? 'pipe' : 'ignore', 'pipe', 'pipe'],
        env: spec.env,
        detached: process.platform !== 'win32',
      });

      if (spec.stdin.mode === 'prompt') {
        // EPIPE is the expected shape when the child exits before it reads —
        // a missing binary, or a flag it rejected. Swallowing it here is not
        // hiding the failure: the `error` and `exit` handlers below still
        // report that run, with its stdout and stderr as evidence. An
        // unhandled EPIPE would instead take the whole process down.
        child.stdin?.on('error', () => {});
        child.stdin?.end(invocation.prompt);
      }

      let stdout = '';
      let stderr = '';
      child.stdout?.setEncoding('utf8');
      child.stderr?.setEncoding('utf8');
      child.stdout?.on('data', (chunk: string) => {
        stdout += chunk;
      });
      child.stderr?.on('data', (chunk: string) => {
        stderr += chunk;
      });

      const release = (): void => {
        invocation.signal?.removeEventListener('abort', abort);
        for (const event of ['exit', 'close', 'error'] as const) child.removeAllListeners(event);
        child.on('error', () => {});
        child.stdin?.removeAllListeners('error');
        child.stdin?.on('error', () => {});
        for (const stream of [child.stdout, child.stderr]) {
          stream?.removeAllListeners('data');
          stream?.on('error', () => {});
          stream?.destroy();
        }
        child.unref?.();
      };

      const killGroup = (signal: 'SIGTERM' | 'SIGKILL'): void => {
        const pid = child.pid;
        if (pid !== undefined && process.platform !== 'win32') {
          try {
            process.kill(-pid, signal);
            return;
          } catch {
            // ESRCH: the group is already gone. Killing the child is then a no-op.
          }
        }
        child.kill(signal);
      };

      let killedWith: 'SIGTERM' | 'SIGKILL' = 'SIGTERM';
      let timedOut = false;
      let cancelled = false;
      let exited = false;
      let exitCode: number | null = null;
      let exitSignal: NodeJS.Signals | null = null;
      let killTimer: NodeJS.Timeout | undefined;
      let drainTimer: NodeJS.Timeout | undefined;

      const settleFromExit = (): void => {
        const observed = spec.observe(stdout);
        if (cancelled) {
          finish({
            ok: false,
            kind: 'cancelled',
            stdout,
            stderr,
            reply: observed.reply,
            telemetry: observed.telemetry,
            killedWith,
          });
          return;
        }
        if (timedOut) {
          finish({
            ok: false,
            kind: 'timeout',
            timeoutMs: invocation.timeoutMs,
            stdout,
            stderr,
            reply: observed.reply,
            telemetry: observed.telemetry,
            killedWith,
          });
          return;
        }
        if (exitCode === 0) {
          if (observed.fault !== undefined) {
            finish({
              ok: false,
              kind: 'output-unwrappable',
              detail: observed.fault,
              stdout,
              stderr,
              reply: observed.reply,
              telemetry: observed.telemetry,
            });
            return;
          }
          finish({ ok: true, stdout, stderr, reply: observed.reply, telemetry: observed.telemetry });
          return;
        }
        finish({
          ok: false,
          kind: 'nonzero-exit',
          code: exitCode,
          signal: exitSignal,
          stdout,
          stderr,
          reply: observed.reply,
          telemetry: observed.telemetry,
        });
      };

      const drainThenSettle = (): void => {
        if (drainTimer !== undefined) return;
        drainTimer = setTimeout(settleFromExit, drainMs);
        drainTimer.unref?.();
      };

      const timer = setTimeout(() => {
        timedOut = true;
        killGroup('SIGTERM');
        killTimer = setTimeout(() => {
          if (exited) return;
          killedWith = 'SIGKILL';
          killGroup('SIGKILL');
          drainThenSettle();
        }, graceMs);
        killTimer.unref?.();
      }, invocation.timeoutMs);
      timer.unref?.();

      const abort = (): void => {
        if (settled || cancelled) return;
        cancelled = true;
        killGroup('SIGTERM');
        killTimer = setTimeout(() => {
          if (exited) return;
          killedWith = 'SIGKILL';
          killGroup('SIGKILL');
          drainThenSettle();
        }, graceMs);
        killTimer.unref?.();
      };
      invocation.signal?.addEventListener('abort', abort, { once: true });
      if (invocation.signal?.aborted) abort();

      child.on('error', (error: NodeJS.ErrnoException) => {
        finish({
          ok: false,
          kind: 'spawn-failed',
          detail: spec.describeSpawnFailure(error),
          reply: '',
          telemetry: spec.describeSpawnTelemetryGap(error),
        });
      });

      child.on('exit', (code, signal) => {
        exited = true;
        exitCode = code;
        exitSignal = signal;
        drainThenSettle();
      });

      child.on('close', (code, signal) => {
        if (!exited) {
          exitCode = code;
          exitSignal = signal;
        }
        settleFromExit();
      });
    });
}
