/**
 * Provider identity: binary path + version, so a behaviour change can be
 * attributed to a provider upgrade rather than to the bot.
 *
 * Captured without a model call — `binary --version` only. A missing binary or
 * a version that will not print is still an identity: the fields that could not
 * be read are `null`, never invented.
 */
import { spawn } from 'node:child_process';
import { realpathSync } from 'node:fs';
import { delimiter, isAbsolute, join } from 'node:path';
import { resolveCursorBinary } from './cursor.js';
import { CURSOR_BIN_ENV, DEFAULT_CURSOR_BIN } from './types.js';

/** How long `binary --version` may take before we give up. */
export const PROVIDER_VERSION_TIMEOUT_MS = 5_000;

export interface ProviderIdentity {
  /** Name or path as resolved for spawn (`WCAG_BOT_CURSOR_BIN` / default). */
  readonly binary: string;
  /** Absolute real path when resolvable; `null` when not on PATH / not a file. */
  readonly absolutePath: string | null;
  /** Trimmed `--version` stdout when the binary answered; otherwise `null`. */
  readonly version: string | null;
  /** ISO timestamp of this capture. */
  readonly capturedAt: string;
}

export interface CaptureIdentityOptions {
  readonly binary?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly versionTimeoutMs?: number;
}

/**
 * One-line identity for logs, probe reports and refusal evidence.
 *
 * Examples:
 *   `cursor-agent@2026.08.11-e8db854 (/…/versions/2026.08.11-e8db854/cursor-agent)`
 *   `cursor-agent@version-unknown (not-on-PATH)`
 */
export function formatProviderIdentity(id: ProviderIdentity): string {
  const ver = id.version && id.version.trim() !== '' ? id.version.trim() : 'version-unknown';
  const where = id.absolutePath ?? 'not-on-PATH';
  return `${id.binary}@${ver} (${where})`;
}

export async function captureProviderIdentity(
  options: CaptureIdentityOptions = {},
): Promise<ProviderIdentity> {
  const env = options.env ?? process.env;
  const binary = resolveCursorBinary(options.binary, env);
  const absolutePath = resolveAbsoluteBinary(binary, env);
  const version = await readBinaryVersion(
    binary,
    env,
    options.versionTimeoutMs ?? PROVIDER_VERSION_TIMEOUT_MS,
  );
  return {
    binary,
    absolutePath,
    version,
    capturedAt: new Date().toISOString(),
  };
}

function resolveAbsoluteBinary(binary: string, env: NodeJS.ProcessEnv): string | null {
  try {
    if (isAbsolute(binary) || binary.includes('/') || binary.includes('\\')) {
      return realpathSync(binary);
    }
    const pathEnv = env.PATH ?? env.Path ?? '';
    for (const dir of pathEnv.split(delimiter)) {
      if (!dir) continue;
      try {
        return realpathSync(join(dir, binary));
      } catch {
        // try next
      }
    }
  } catch {
    // fall through
  }
  return null;
}

function readBinaryVersion(
  binary: string,
  env: NodeJS.ProcessEnv,
  timeoutMs: number,
): Promise<string | null> {
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: string | null): void => {
      if (settled) return;
      settled = true;
      clearTimeout(timer);
      resolve(value);
    };

    const child = spawn(binary, ['--version'], {
      shell: false,
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
      env,
    });

    let stdout = '';
    child.stdout?.setEncoding('utf8');
    child.stdout?.on('data', (chunk: string) => {
      stdout += chunk;
    });

    const timer = setTimeout(() => {
      child.kill('SIGTERM');
      finish(null);
    }, timeoutMs);
    timer.unref?.();

    child.on('error', () => finish(null));
    child.on('close', (code) => {
      if (code !== 0) {
        finish(null);
        return;
      }
      const line = stdout.trim().split(/\r?\n/)[0]?.trim() ?? '';
      finish(line === '' ? null : line);
    });
  });
}

export { CURSOR_BIN_ENV, DEFAULT_CURSOR_BIN };
