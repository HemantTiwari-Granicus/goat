/**
 * Spawning Cursor's CLI — the only code here that leaves the process.
 *
 * **No LLM SDK and no credential.** The bot holds no API key and never will:
 * PHASE3 §6 is a product decision, *"the bot runs inside Claude Code and Cursor,
 * and must not require credentials of its own"*, and it holds for the fix step
 * exactly as it does for classification. Cursor owns the credential; this file
 * starts a process. Nothing in this repository reads, writes, prompts for or
 * stores one.
 *
 * PHASE3 §6 also decides the *direction* of the call. Over MCP, Cursor calls the
 * bot — that is the interactive path and it works today — but the server cannot
 * pull an answer back **out** of a host, because MCP sampling is unimplemented in
 * both hosts and deprecated in the current spec. So an unattended pipeline has to
 * invert control and drive the CLI, which is what this is.
 *
 * Every spawn detail below is load-bearing on some platform:
 *
 * - **args array, `shell: false`** — a prompt contains quotes, backticks, `$`
 *   and newlines. Through a shell that is an injection surface and a portability
 *   trap in one; there is no shell here to quote for.
 * - **resolved by name through `PATH`**, overridable with `WCAG_BOT_CURSOR_BIN`,
 *   never an absolute path baked in — the binary lives somewhere different on
 *   macOS, on Linux and inside WSL2.
 * - **SIGTERM, then SIGKILL after a grace period.** A timeout that only asks is
 *   a timeout that leaks a process per ticket.
 * - **stdout and stderr are captured whole**, because on failure they are the
 *   evidence attached to the refusal, and an escalation without evidence sends a
 *   human to reproduce it by hand.
 */
import { spawn } from 'node:child_process';
import {
  CURSOR_BIN_ENV,
  DEFAULT_CURSOR_BIN,
  KILL_GRACE_MS,
  type ModelInvocation,
  type ModelInvokeResult,
  type ModelInvoker,
} from './types.js';

/**
 * The flags, each measured rather than assumed.
 *
 * - `--output-format text` — the reply on stdout, nothing else to unwrap.
 * - `--trust` — **required, and it is the narrow one.** A fresh `mkdtemp`
 *   directory has never been seen before, so the CLI stops with *"Workspace
 *   Trust Required"* and exits 1 without calling the model at all (measured:
 *   441 ms, exit 1, the prompt on stderr). Of the three flags it offers,
 *   `--trust` says only *"this workspace is trusted"*; `-f/--force` and
 *   `--yolo` mean *"force allow commands unless explicitly denied"*, which is a
 *   much larger grant for no benefit here. What is being trusted is an empty
 *   directory this process created a moment ago and deletes afterwards.
 * - `--mode ask` — read-only. `-p` otherwise *"has access to all tools,
 *   including write and shell"*, and this provider produces DATA. The scratch
 *   directory makes a write visible; this makes it unavailable. Both, because a
 *   guarantee that depends on a flag is worth having a check behind.
 */
export const CURSOR_ARGS = ['--output-format', 'text', '--trust', '--mode', 'ask'] as const;

export interface SpawnOptions {
  /** Defaults to `$WCAG_BOT_CURSOR_BIN`, then `cursor-agent`. */
  readonly binary?: string;
  readonly env?: NodeJS.ProcessEnv;
  /** SIGTERM → grace → SIGKILL. Exposed so a test does not wait 5 s. */
  readonly killGraceMs?: number;
}

export function resolveCursorBinary(
  configured: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const fromEnv = env[CURSOR_BIN_ENV]?.trim();
  return configured?.trim() || (fromEnv && fromEnv !== '' ? fromEnv : DEFAULT_CURSOR_BIN);
}

export function createCursorInvoker(options: SpawnOptions = {}): ModelInvoker {
  const env = options.env ?? process.env;
  const binary = resolveCursorBinary(options.binary, env);
  const graceMs = options.killGraceMs ?? KILL_GRACE_MS;

  return (invocation: ModelInvocation): Promise<ModelInvokeResult> =>
    new Promise<ModelInvokeResult>((resolve) => {
      let settled = false;
      const finish = (result: ModelInvokeResult): void => {
        if (settled) return;
        settled = true;
        clearTimeout(timer);
        if (killTimer !== undefined) clearTimeout(killTimer);
        resolve(result);
      };

      const child = spawn(binary, ['-p', invocation.prompt, ...CURSOR_ARGS], {
        cwd: invocation.cwd,
        shell: false,
        windowsHide: true,
        // stdin is closed: nothing here answers a prompt, and a CLI that decides
        // to ask an interactive question must hit EOF rather than hang until the
        // timeout and report as "the model is slow".
        stdio: ['ignore', 'pipe', 'pipe'],
        env,
      });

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

      let killedWith: 'SIGTERM' | 'SIGKILL' = 'SIGTERM';
      let timedOut = false;
      let killTimer: NodeJS.Timeout | undefined;

      const timer = setTimeout(() => {
        timedOut = true;
        child.kill('SIGTERM');
        killTimer = setTimeout(() => {
          killedWith = 'SIGKILL';
          child.kill('SIGKILL');
        }, graceMs);
        killTimer.unref?.();
      }, invocation.timeoutMs);
      timer.unref?.();

      child.on('error', (error: NodeJS.ErrnoException) => {
        finish({
          ok: false,
          kind: 'spawn-failed',
          detail:
            error.code === 'ENOENT'
              ? `${binary} is not on PATH. Install Cursor's CLI, or set ${CURSOR_BIN_ENV} to the ` +
                `name this host uses. (${error.message})`
              : `${binary} could not be started: ${error.message}`,
        });
      });

      child.on('close', (code, signal) => {
        if (timedOut) {
          finish({
            ok: false,
            kind: 'timeout',
            timeoutMs: invocation.timeoutMs,
            stdout,
            stderr,
            killedWith,
          });
          return;
        }
        if (code === 0) {
          finish({ ok: true, stdout, stderr });
          return;
        }
        finish({ ok: false, kind: 'nonzero-exit', code, signal, stdout, stderr });
      });
    });
}
