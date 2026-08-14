/**
 * Baseline discipline for phase5-fallback — the regression the script used to
 * launder away by overwriting its own artifact on every run.
 */
import { mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  diffPhase5Summaries,
  formatSummaryDiffLines,
  parseUpdateBaselineFlag,
  resolveBaselinePath,
  syncPhase5Baseline,
} from '../baseline-compare.mjs';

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

  it('rejects --update-baseline= with an empty value', () => {
    const parsed = parseUpdateBaselineFlag(['node', 'script', '--update-baseline=']);
    expect(parsed.ok).toBe(false);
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
