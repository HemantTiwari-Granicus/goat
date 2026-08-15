import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { spawnSync, execFileSync } from 'node:child_process';
import { mkdtempSync, rmSync, writeFileSync, existsSync, readFileSync, mkdirSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { tmpdir } from 'node:os';
import { fileURLToPath } from 'node:url';
import { getWorktreeRoot } from '../lib/git.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const SWEEP_MJS = join(HERE, '..', '..', 'sweep.mjs');
const MALFORMED_FIXTURE = join(HERE, 'fixtures', 'malformed-manifest.json');

// sweep.mjs discovers its own repo root via `git rev-parse` against the cwd
// it is invoked from, so every spawn below runs with cwd set to this real
// repo (not an arbitrary temp dir, which has no .git at all).
const REPO_ROOT = getWorktreeRoot(process.cwd());

function runSweep(args) {
  return spawnSync('node', [SWEEP_MJS, ...args], { cwd: REPO_ROOT, encoding: 'utf8' });
}

let workDir;

beforeEach(() => {
  workDir = mkdtempSync(join(tmpdir(), 'sweep-cli-'));
});

afterEach(() => {
  rmSync(workDir, { recursive: true, force: true });
});

function writeManifest(obj, name = 'manifest.json') {
  const p = join(workDir, name);
  writeFileSync(p, JSON.stringify(obj, null, 2));
  return p;
}

describe('sweep.mjs --dry-run', () => {
  it('REQUIRED: executes nothing -- a command that would create a marker file must not run', () => {
    const marker = join(workDir, 'proof-it-ran.marker');
    const manifest = writeManifest({
      name: 'dry-run proof',
      branches: [
        {
          branch: 'n/a',
          cwd: workDir, // absolute -- used as-is regardless of repo root
          checks: [
            {
              id: 'would-create-file',
              type: 'exec',
              // If this ever actually executes, the marker file will exist.
              // Outer shell quoting is single-quoted deliberately: JSON.stringify
              // below produces a double-quoted JS string literal, and nesting
              // that inside a double-quoted -e argument would let the shell
              // treat the JSON string's own quotes as closing the argument early.
              command: `node -e 'require("node:fs").writeFileSync(${JSON.stringify(marker)}, "ran")'`,
              expectedExitCode: 0,
            },
          ],
        },
      ],
    });

    expect(existsSync(marker)).toBe(false);
    const result = runSweep(['--dry-run', manifest]);

    expect(result.status).toBe(0);
    expect(existsSync(marker)).toBe(false); // <-- the actual proof
    expect(result.stdout).toContain('dry run');
    expect(result.stdout).toContain('would-create-file');
  });

  it('prints the plan including expected values, without needing --out', () => {
    const manifest = writeManifest({
      name: 'plan print check',
      branches: [{ branch: 'b', cwd: '.', checks: [{ id: 'c1', type: 'suite', command: 'pnpm test', expectedPassing: 42 }] }],
    });
    const result = runSweep(['--dry-run', manifest]);
    expect(result.status).toBe(0);
    expect(result.stdout).toContain('expect passing=42');
  });

  it('still validates the manifest under --dry-run (an invalid manifest is rejected, not silently planned)', () => {
    const result = runSweep(['--dry-run', MALFORMED_FIXTURE]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('expectedPassing');
  });
});

describe('sweep.mjs argument / manifest errors', () => {
  it('exits 2 with no manifest path given', () => {
    const result = runSweep([]);
    expect(result.status).toBe(2);
  });

  it('exits 2 for a manifest file that does not exist', () => {
    const result = runSweep([join(workDir, 'does-not-exist.json')]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('not found');
  });

  it('exits 2 for a trailing --out with no value, rather than silently ignoring it', () => {
    const result = runSweep([MALFORMED_FIXTURE, '--out']);
    expect(result.status).toBe(2);
  });

  it('exits 2 for a schema-invalid manifest, with the missing field named in stderr', () => {
    const result = runSweep([MALFORMED_FIXTURE]);
    expect(result.status).toBe(2);
    expect(result.stderr).toContain('expectedPassing');
  });
});

describe('sweep.mjs real run', () => {
  it('exits 0 and writes a JSON result with pass:true when every check passes', () => {
    const outPath = join(workDir, 'out.json');
    const manifest = writeManifest({
      name: 'all green',
      branches: [
        {
          branch: 'n/a',
          cwd: workDir,
          checks: [
            { id: 'suite-ok', type: 'suite', command: `node -e "console.log('Tests  2 passed (2)')"`, expectedPassing: 2 },
            { id: 'exec-ok', type: 'exec', command: 'node -e "process.exit(0)"', expectedExitCode: 0 },
          ],
        },
      ],
    });

    const result = runSweep([manifest, '--out', outPath]);
    expect(result.status).toBe(0);
    expect(existsSync(outPath)).toBe(true);
    const json = JSON.parse(readFileSync(outPath, 'utf8'));
    expect(json.summary.pass).toBe(true);
    expect(json.summary.totalChecks).toBe(2);
    expect(json.summary.passed).toBe(2);
  });

  it('RED: exits 1 and writes pass:false when a check fails, without crashing or silently continuing', () => {
    const outPath = join(workDir, 'out.json');
    const manifest = writeManifest({
      name: 'one red check',
      branches: [
        {
          branch: 'n/a',
          cwd: workDir,
          checks: [
            { id: 'suite-ok', type: 'suite', command: `node -e "console.log('Tests  2 passed (2)')"`, expectedPassing: 2 },
            { id: 'exec-wrong', type: 'exec', command: 'node -e "process.exit(1)"', expectedExitCode: 0 },
          ],
        },
      ],
    });

    const result = runSweep([manifest, '--out', outPath]);
    expect(result.status).toBe(1);
    const json = JSON.parse(readFileSync(outPath, 'utf8'));
    expect(json.summary.pass).toBe(false);
    expect(json.summary.failed).toBe(1);
    expect(result.stdout).toContain('FAIL');
  });

  it('defaults the output path under scripts/sweep/results/<manifest-name>.result.json when --out is omitted', () => {
    const manifestPath = writeManifest(
      {
        name: 'default-out-name',
        branches: [{ branch: 'n/a', cwd: workDir, checks: [{ id: 'e', type: 'exec', command: 'node -e "process.exit(0)"', expectedExitCode: 0 }] }],
      },
      'default-out-name.json',
    );
    const expectedOut = join(REPO_ROOT, 'scripts', 'sweep', 'results', 'default-out-name.result.json');
    try {
      const result = runSweep([manifestPath]);
      expect(result.status).toBe(0);
      expect(existsSync(expectedOut)).toBe(true);
    } finally {
      rmSync(expectedOut, { force: true });
    }
  });

  it('fails the whole sweep when the build-identity hash moves between the before and after snapshot', () => {
    // buildIdentity.paths resolve against the sweep's *own* repo root (where
    // sweep.mjs is invoked from), not an individual branch's cwd -- so this
    // test makes workDir itself the invocation root (a minimal git repo is
    // enough for `git rev-parse --show-toplevel` to succeed; no commit
    // needed since this test never touches git-diff-check).
    execFileSync('git', ['init', '-q'], { cwd: workDir });

    const distDir = join(workDir, 'packages', 'foo', 'dist');
    mkdirSync(distDir, { recursive: true });
    writeFileSync(join(distDir, 'index.js'), 'original');
    const outPath = join(workDir, 'out.json');

    const manifest = writeManifest({
      name: 'build identity moves mid-sweep',
      branches: [
        {
          branch: 'n/a',
          cwd: '.',
          checks: [
            {
              id: 'mutator',
              type: 'exec',
              // Simulates a concurrent rebuild landing while the sweep runs.
              command: `node -e 'require("node:fs").writeFileSync(${JSON.stringify(join(distDir, 'index.js'))}, "rebuilt")'`,
              expectedExitCode: 0,
            },
          ],
        },
      ],
      buildIdentity: { paths: ['packages/*/dist'] },
    });

    const result = spawnSync('node', [SWEEP_MJS, manifest, '--out', outPath], { cwd: workDir, encoding: 'utf8' });
    expect(result.status).toBe(1);
    const json = JSON.parse(readFileSync(outPath, 'utf8'));
    expect(json.buildIdentity.pass).toBe(false);
    expect(json.summary.pass).toBe(false);
  });
});
