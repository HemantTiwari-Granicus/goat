/**
 * Provider / binary identity for a variance run.
 *
 * A variance number without the provider it was measured against is not
 * reproducible. Capture path, version string, and content hash of the resolved
 * binary (follows one symlink hop so a versioned install names itself).
 */
import { createHash } from 'node:crypto';
import { readFileSync, realpathSync, existsSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { resolveCursorBinary } from '@wcag-bot/fix-agent';

/**
 * @param {{ binary?: string, env?: NodeJS.ProcessEnv }} [opts]
 */
export function captureProviderIdentity(opts = {}) {
  const binaryName = resolveCursorBinary(opts.binary, opts.env ?? process.env);
  const which = spawnSync('which', [binaryName], { encoding: 'utf8', shell: false });
  const resolvedPath =
    which.status === 0 && which.stdout.trim() !== '' ? which.stdout.trim().split('\n')[0] : null;

  let realPath = null;
  let sha256 = null;
  let bytes = null;
  if (resolvedPath && existsSync(resolvedPath)) {
    try {
      realPath = realpathSync(resolvedPath);
      const buf = readFileSync(realPath);
      bytes = buf.length;
      sha256 = createHash('sha256').update(buf).digest('hex');
    } catch (err) {
      // Symlink to a script that reads another file: hash what we can read.
      realPath = resolvedPath;
      sha256 = `unreadable:${err instanceof Error ? err.message : String(err)}`;
    }
  }

  const ver = spawnSync(binaryName, ['--version'], {
    encoding: 'utf8',
    shell: false,
    timeout: 15_000,
  });
  const versionStdout = (ver.stdout ?? '').trim();
  const versionStderr = (ver.stderr ?? '').trim();
  const version =
    ver.status === 0
      ? versionStdout || versionStderr || '(empty --version stdout)'
      : `version-failed:status=${ver.status}:${versionStderr || versionStdout || ver.error?.message || ''}`;

  return {
    capturedAt: new Date().toISOString(),
    binaryName,
    resolvedPath,
    realPath,
    version,
    sha256,
    bytes,
    platform: process.platform,
    arch: process.arch,
    node: process.version,
  };
}
