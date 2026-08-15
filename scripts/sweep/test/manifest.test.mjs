import { describe, it, expect } from 'vitest';
import { validateManifest, parseManifestText, SweepManifestError } from '../lib/manifest.mjs';

function minimalValidManifest() {
  return {
    name: 'test manifest',
    branches: [
      {
        branch: 'work/example',
        cwd: '.',
        checks: [
          { id: 'suite-1', type: 'suite', command: 'pnpm test', expectedPassing: 10 },
          { id: 'exec-1', type: 'exec', command: 'true', expectedExitCode: 0 },
          { id: 'diff-1', type: 'git-diff-check', expectedExitCode: 0 },
        ],
      },
    ],
  };
}

describe('validateManifest -- accepts a well-formed manifest', () => {
  it('has zero issues for the minimal valid shape', () => {
    const { issues } = validateManifest(minimalValidManifest());
    expect(issues).toEqual([]);
  });

  it('accepts an optional hygiene block with explicit (possibly empty) allowlists', () => {
    const m = minimalValidManifest();
    m.hygiene = {
      worktrees: { allow: [] },
      processes: { watchPatterns: [], allow: [] },
      ports: { watch: [], allow: [] },
    };
    const { issues } = validateManifest(m);
    expect(issues).toEqual([]);
  });

  it('accepts an optional buildIdentity block with a non-empty paths list', () => {
    const m = minimalValidManifest();
    m.buildIdentity = { paths: ['packages/*/dist'] };
    const { issues } = validateManifest(m);
    expect(issues).toEqual([]);
  });
});

describe('validateManifest -- rejects a check with no expected value (never defaults to non-zero-means-fail)', () => {
  it('rejects a suite check missing expectedPassing', () => {
    const m = minimalValidManifest();
    delete m.branches[0].checks[0].expectedPassing;
    const { issues } = validateManifest(m);
    expect(issues.some((i) => i.includes('expectedPassing'))).toBe(true);
  });

  it('rejects a suite check with a non-integer expectedPassing', () => {
    const m = minimalValidManifest();
    m.branches[0].checks[0].expectedPassing = '10'; // string, not a number
    const { issues } = validateManifest(m);
    expect(issues.some((i) => i.includes('expectedPassing'))).toBe(true);
  });

  it('rejects an exec check missing expectedExitCode', () => {
    const m = minimalValidManifest();
    delete m.branches[0].checks[1].expectedExitCode;
    const { issues } = validateManifest(m);
    expect(issues.some((i) => i.includes('expectedExitCode'))).toBe(true);
  });

  it('rejects a git-diff-check missing expectedExitCode', () => {
    const m = minimalValidManifest();
    delete m.branches[0].checks[2].expectedExitCode;
    const { issues } = validateManifest(m);
    expect(issues.some((i) => i.includes('expectedExitCode'))).toBe(true);
  });

  it('rejects hygiene.worktrees present without an allow array', () => {
    const m = minimalValidManifest();
    m.hygiene = { worktrees: {} };
    const { issues } = validateManifest(m);
    expect(issues.some((i) => i.includes('hygiene.worktrees.allow'))).toBe(true);
  });

  it('rejects a buildIdentity block with an empty paths array (a check that could never fail)', () => {
    const m = minimalValidManifest();
    m.buildIdentity = { paths: [] };
    const { issues } = validateManifest(m);
    expect(issues.some((i) => i.includes('buildIdentity.paths'))).toBe(true);
  });

  it('rejects a non-boolean git-diff-check.staged', () => {
    const m = minimalValidManifest();
    m.branches[0].checks[2].staged = 'yes';
    const { issues } = validateManifest(m);
    expect(issues.some((i) => i.includes('staged'))).toBe(true);
  });
});

describe('validateManifest -- structural rejections', () => {
  it('rejects a non-object root', () => {
    const { issues } = validateManifest('not an object');
    expect(issues.length).toBeGreaterThan(0);
  });

  it('rejects an unknown check type', () => {
    const m = minimalValidManifest();
    m.branches[0].checks.push({ id: 'mystery', type: 'telepathy', expectedExitCode: 0 });
    const { issues } = validateManifest(m);
    expect(issues.some((i) => i.includes('type must be one of'))).toBe(true);
  });

  it('rejects duplicate check ids across the manifest', () => {
    const m = minimalValidManifest();
    m.branches[0].checks.push({ id: 'suite-1', type: 'exec', command: 'true', expectedExitCode: 0 });
    const { issues } = validateManifest(m);
    expect(issues.some((i) => i.includes('duplicated'))).toBe(true);
  });

  it('rejects an empty branches array', () => {
    const m = minimalValidManifest();
    m.branches = [];
    const { issues } = validateManifest(m);
    expect(issues.some((i) => i.includes('branches'))).toBe(true);
  });

  it('rejects a branch with an empty checks array', () => {
    const m = minimalValidManifest();
    m.branches[0].checks = [];
    const { issues } = validateManifest(m);
    expect(issues.some((i) => i.includes('checks'))).toBe(true);
  });

  it('collects multiple issues in one pass rather than stopping at the first', () => {
    const m = minimalValidManifest();
    delete m.branches[0].checks[0].expectedPassing;
    delete m.branches[0].checks[1].expectedExitCode;
    const { issues } = validateManifest(m);
    expect(issues.length).toBeGreaterThanOrEqual(2);
  });
});

describe('parseManifestText', () => {
  it('throws SweepManifestError with the parse issue for invalid JSON', () => {
    expect(() => parseManifestText('{ not json', 'fixture.json')).toThrow(SweepManifestError);
  });

  it('throws SweepManifestError carrying the full issue list for a schema-invalid manifest', () => {
    const bad = JSON.stringify({ name: 'x', branches: [] });
    try {
      parseManifestText(bad, 'fixture.json');
      throw new Error('expected parseManifestText to throw');
    } catch (e) {
      expect(e).toBeInstanceOf(SweepManifestError);
      expect(e.issues.length).toBeGreaterThan(0);
      expect(e.issues[0]).toContain('fixture.json');
    }
  });

  it('returns the manifest object unchanged when valid', () => {
    const text = JSON.stringify(minimalValidManifest());
    const manifest = parseManifestText(text, 'fixture.json');
    expect(manifest.name).toBe('test manifest');
  });
});
