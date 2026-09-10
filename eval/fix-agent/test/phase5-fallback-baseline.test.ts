/**
 * Baseline discipline for phase5-fallback — the regression the script used to
 * launder away by overwriting its own artifact on every run.
 */
import { spawn } from 'node:child_process';
import { chmodSync, existsSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import {
  diffPhase5Summaries,
  findDuplicateTicketKey,
  formatSummaryDiffLines,
  parseUpdateBaselineFlag,
  resolveBaselinePath,
  syncPhase5Baseline,
  validateComparableSummaries,
} from '../baseline-compare.mjs';

const HERE = dirname(fileURLToPath(import.meta.url));
const FIX_AGENT = join(HERE, '..');
const SCRIPT = join(FIX_AGENT, 'phase5-fallback.mjs');
const CANONICAL_BASELINE = join(FIX_AGENT, 'phase5-fallback-results.json');
const REPO_ROOT = join(FIX_AGENT, '..', '..');

const SAMPLE = [
  {
    key: 'DMSMVR-4569',
    compileKey: 'act:97a4e1',
    outcome: 'PR-READY',
    step: 12,
    author: 'codemod:name-card-icon-buttons',
    steps: ['1:classify:ok', '7:fix:ok', '12:outcome:ok'],
  },
  {
    key: 'DMSMVR-5192',
    compileKey: 'pattern:composite-arrow-boundary',
    outcome: 'FIX-REFUSED',
    step: 7,
    author: null,
    steps: ['1:classify:ok', '7:fix:refused'],
  },
];

const dirs: string[] = [];
function tmpDir(): string {
  const d = mkdtempSync(join(tmpdir(), 'phase5-fallback-baseline-'));
  dirs.push(d);
  return d;
}
afterEach(() => {
  while (dirs.length) {
    rmSync(dirs.pop()!, { recursive: true, force: true });
  }
});

function runPhase5Fallback(
  args: string[] = [],
  env: Record<string, string> = {},
): Promise<{ code: number; stdout: string; stderr: string }> {
  return new Promise((resolve) => {
    const child = spawn(process.execPath, [SCRIPT, ...args], {
      cwd: REPO_ROOT,
      env: { ...process.env, ...env },
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk: string) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk: string) => {
      stderr += chunk;
    });
    child.on('close', (code) => {
      resolve({ code: code ?? 1, stdout, stderr });
    });
  });
}

function poisonCursorExecutable(dir: string): { executable: string; marker: string } {
  const executable = join(dir, 'cursor-agent-poison');
  const marker = join(dir, 'cursor-agent-was-invoked');
  writeFileSync(executable, `#!/bin/sh\n: > '${marker}'\nexit 91\n`, 'utf8');
  chmodSync(executable, 0o755);
  return { executable, marker };
}

describe('resolveBaselinePath', () => {
  it('rejects an empty GATE_PARITY_OUT value', () => {
    const resolved = resolveBaselinePath('', '/default/path.json');
    expect(resolved.ok).toBe(false);
    if (!resolved.ok) {
      expect(resolved.message).toContain('GATE_PARITY_OUT');
      expect(resolved.message).toContain('empty');
    }
  });

  it('uses the default path when GATE_PARITY_OUT is unset', () => {
    const resolved = resolveBaselinePath(undefined, '/default/path.json');
    expect(resolved).toEqual({ ok: true, path: '/default/path.json' });
  });
});

describe('validateComparableSummaries', () => {
  it('refuses a zero-row computed summary', () => {
    const result = validateComparableSummaries(SAMPLE, [], '/tmp/baseline.json');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.exitCode).toBe(2);
      expect(result.message).toContain('zero ticket rows');
    }
  });

  it('refuses duplicate keys in the recorded baseline', () => {
    const recorded = [
      { key: 'A', outcome: 'PR-READY' },
      { key: 'A', outcome: 'FIX-REFUSED' },
    ];
    const result = validateComparableSummaries(recorded, [{ key: 'A', outcome: 'FIX-REFUSED' }], '/tmp/b.json');
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.exitCode).toBe(1);
      expect(result.message).toContain('duplicate ticket key A');
    }
  });
});

describe('syncPhase5Baseline', () => {
  it('compares clean when the summary is unchanged', () => {
    const dir = tmpDir();
    const path = join(dir, 'baseline.json');
    writeFileSync(path, `${JSON.stringify(SAMPLE, null, 2)}\n`, 'utf8');

    const result = syncPhase5Baseline({
      baselinePath: path,
      summary: structuredClone(SAMPLE),
      updateBaseline: false,
    });

    expect(result.exitCode).toBe(0);
    expect(result.lines.join('\n')).toContain('baseline matches');
    expect(readFileSync(path, 'utf8')).toBe(`${JSON.stringify(SAMPLE, null, 2)}\n`);
  });

  it('refuses compare when the computed summary is empty', () => {
    const dir = tmpDir();
    const path = join(dir, 'baseline.json');
    writeFileSync(path, `${JSON.stringify(SAMPLE, null, 2)}\n`, 'utf8');

    const result = syncPhase5Baseline({
      baselinePath: path,
      summary: [],
      updateBaseline: false,
    });

    expect(result.exitCode).toBe(2);
    expect(result.lines.join('\n')).toContain('zero ticket rows');
    expect(readFileSync(path, 'utf8')).toBe(`${JSON.stringify(SAMPLE, null, 2)}\n`);
  });

  it('refuses when the recorded baseline contains duplicate ticket keys', () => {
    const dir = tmpDir();
    const path = join(dir, 'baseline.json');
    const duplicated = [
      { key: 'A', compileKey: 'act:x', outcome: 'PR-READY', step: 12, author: null, steps: [] },
      { key: 'A', compileKey: 'act:x', outcome: 'FIX-REFUSED', step: 7, author: null, steps: [] },
    ];
    writeFileSync(path, `${JSON.stringify(duplicated, null, 2)}\n`, 'utf8');

    const result = syncPhase5Baseline({
      baselinePath: path,
      summary: [{ key: 'A', compileKey: 'act:x', outcome: 'FIX-REFUSED', step: 7, author: null, steps: [] }],
      updateBaseline: false,
    });

    expect(result.exitCode).toBe(1);
    expect(result.lines.join('\n')).toContain('duplicate ticket key A');
    expect(readFileSync(path, 'utf8')).toBe(`${JSON.stringify(duplicated, null, 2)}\n`);
  });

  it('names ticket, field, and old→new when outcome kind moves', () => {
    const dir = tmpDir();
    const path = join(dir, 'baseline.json');
    writeFileSync(path, `${JSON.stringify(SAMPLE, null, 2)}\n`, 'utf8');

    const moved = structuredClone(SAMPLE);
    moved[1] = { ...moved[1]!, outcome: 'PR-READY', step: 12, author: 'model:cursor-agent' };

    const result = syncPhase5Baseline({
      baselinePath: path,
      summary: moved,
      updateBaseline: false,
    });

    expect(result.exitCode).toBe(1);
    const text = result.lines.join('\n');
    expect(text).toContain('baseline drift detected');
    expect(text).toContain('DMSMVR-5192');
    expect(text).toContain('outcome');
    expect(text).toContain('"FIX-REFUSED"');
    expect(text).toContain('"PR-READY"');
    expect(text).toContain('baseline file on disk is not modified on drift');
    expect(readFileSync(path, 'utf8')).toBe(`${JSON.stringify(SAMPLE, null, 2)}\n`);
  });

  it('writes and announces when no baseline is present', () => {
    const dir = tmpDir();
    const path = join(dir, 'missing-baseline.json');

    const result = syncPhase5Baseline({
      baselinePath: path,
      summary: SAMPLE,
      updateBaseline: false,
    });

    expect(result.exitCode).toBe(0);
    expect(result.lines.join('\n')).toContain('establishing baseline');
    expect(JSON.parse(readFileSync(path, 'utf8'))).toEqual(SAMPLE);
  });

  it('refuses establishing an empty computed summary', () => {
    const dir = tmpDir();
    const path = join(dir, 'missing-baseline.json');

    const result = syncPhase5Baseline({
      baselinePath: path,
      summary: [],
      updateBaseline: false,
    });

    expect(result.exitCode).toBe(2);
    expect(result.lines.join('\n')).toContain('cannot establish baseline');
    expect(() => readFileSync(path, 'utf8')).toThrow();
  });

  it('rewrites and prints the diff with --update-baseline semantics', () => {
    const dir = tmpDir();
    const path = join(dir, 'baseline.json');
    writeFileSync(path, `${JSON.stringify(SAMPLE, null, 2)}\n`, 'utf8');

    const moved = structuredClone(SAMPLE);
    moved[1] = { ...moved[1]!, outcome: 'PR-READY', step: 12 };

    const result = syncPhase5Baseline({
      baselinePath: path,
      summary: moved,
      updateBaseline: true,
    });

    expect(result.exitCode).toBe(0);
    const text = result.lines.join('\n');
    expect(text).toContain('updated baseline');
    expect(text).toContain('DMSMVR-5192');
    expect(text).toContain('outcome');
    expect(JSON.parse(readFileSync(path, 'utf8'))[1].outcome).toBe('PR-READY');
  });
});

describe('parseUpdateBaselineFlag', () => {
  it('treats --update-baseline=false as not an update', () => {
    const parsed = parseUpdateBaselineFlag(['node', 'script', '--update-baseline=false']);
    expect(parsed).toEqual({ ok: true, updateBaseline: false });
  });

  it('treats bare --update-baseline as enable', () => {
    const parsed = parseUpdateBaselineFlag(['node', 'script', '--update-baseline']);
    expect(parsed).toEqual({ ok: true, updateBaseline: true });
  });

  it('rejects --update-baseline= with an empty value', () => {
    const parsed = parseUpdateBaselineFlag(['node', 'script', '--update-baseline=']);
    expect(parsed.ok).toBe(false);
  });

  it('rejects --update-baseline=0 as a usage error', () => {
    const parsed = parseUpdateBaselineFlag(['node', 'script', '--update-baseline=0']);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.message).toContain('usage error');
      expect(parsed.message).toContain('0');
    }
  });

  it('rejects --update-baseline=no as a usage error', () => {
    const parsed = parseUpdateBaselineFlag(['node', 'script', '--update-baseline=no']);
    expect(parsed.ok).toBe(false);
    if (!parsed.ok) {
      expect(parsed.message).toContain('usage error');
      expect(parsed.message).toContain('no');
    }
  });
});

describe('diffPhase5Summaries', () => {
  it('does not report a phantom diff when only JSON key order differs', () => {
    const recorded = [{ key: 'A', compileKey: 'act:x', outcome: 'PR-READY', step: 12, author: null, steps: [] }];
    const computed = [{ step: 12, key: 'A', outcome: 'PR-READY', author: null, compileKey: 'act:x', steps: [] }];
    expect(diffPhase5Summaries(recorded, computed)).toEqual([]);
  });

  it('formats moved values as old → new', () => {
    const diffs = diffPhase5Summaries(
      [{ key: 'DMSMVR-5192', outcome: 'FIX-REFUSED' }],
      [{ key: 'DMSMVR-5192', outcome: 'PR-READY' }],
    );
    expect(formatSummaryDiffLines(diffs).join('\n')).toContain('DMSMVR-5192  outcome: "FIX-REFUSED" → "PR-READY"');
  });
});

describe('findDuplicateTicketKey', () => {
  it('returns the duplicated key when present', () => {
    expect(
      findDuplicateTicketKey([
        { key: 'A', outcome: 'PR-READY' },
        { key: 'A', outcome: 'FIX-REFUSED' },
      ]),
    ).toBe('A');
  });
});

describe('phase5-fallback.mjs entrypoint', () => {
  it('rejects unrecognised --update-baseline values before running tickets', async () => {
    const result = await runPhase5Fallback(['--update-baseline=0']);
    expect(result.code).toBe(2);
    expect(result.stderr).toContain('usage error');
    expect(result.stderr).toContain('0');
  });

  it('refuses live provider execution without explicit integration opt-in', async () => {
    const dir = tmpDir();
    const poison = poisonCursorExecutable(dir);
    const result = await runPhase5Fallback([], {
      RUN_CURSOR_INTEGRATION: '',
      WCAG_BOT_CURSOR_BIN: poison.executable,
    });

    expect(result.code).toBe(2);
    expect(result.stderr).toContain('RUN_CURSOR_INTEGRATION=1');
    expect(existsSync(poison.marker)).toBe(false);
  });

  it.each(['--offline=true', '--offline=0'])('rejects malformed %s without invoking a live provider', async (flag) => {
    const dir = tmpDir();
    const poison = poisonCursorExecutable(dir);
    const result = await runPhase5Fallback([flag], {
      RUN_CURSOR_INTEGRATION: '1',
      WCAG_BOT_PROVIDER: 'cursor-agent',
      WCAG_BOT_CURSOR_BIN: poison.executable,
    });

    expect(result.code).toBe(2);
    expect(result.stderr).toContain('usage error');
    expect(result.stderr).toContain(flag);
    expect(existsSync(poison.marker)).toBe(false);
  });

  it('exits 1 on drift without rewriting the baseline file', async () => {
    const dir = tmpDir();
    const baselinePath = join(dir, 'baseline.json');
    const baseline = JSON.parse(readFileSync(CANONICAL_BASELINE, 'utf8')) as Array<Record<string, unknown>>;
    baseline[0] = { ...baseline[0]!, outcome: 'FIX-REFUSED' };
    const serialized = `${JSON.stringify(baseline, null, 2)}\n`;
    writeFileSync(baselinePath, serialized, 'utf8');
    const beforeBytes = readFileSync(baselinePath);
    const canonicalBefore = readFileSync(CANONICAL_BASELINE, 'utf8');

    const poison = poisonCursorExecutable(dir);
    const result = await runPhase5Fallback(['--offline'], {
      GATE_PARITY_OUT: baselinePath,
      RUN_CURSOR_INTEGRATION: '1',
      WCAG_BOT_PROVIDER: 'cursor-agent',
      WCAG_BOT_CURSOR_BIN: poison.executable,
    });

    expect(result.code).toBe(1);
    expect(readFileSync(baselinePath)).toEqual(beforeBytes);
    expect(result.stdout).toContain('baseline drift detected');
    expect(result.stdout).toContain('baseline file on disk is not modified on drift');
    expect(result.stdout).toContain('deterministic offline refusal; no model provider invoked');
    expect(readFileSync(CANONICAL_BASELINE, 'utf8')).toBe(canonicalBefore);
    expect(result.stdout).toContain('[offline-provider-disabled]');
    expect(existsSync(poison.marker)).toBe(false);
  }, 600_000);
});
