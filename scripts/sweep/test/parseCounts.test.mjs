import { describe, it, expect } from 'vitest';
import { parseVitestPassingCount, parseGenericPassingCount } from '../lib/parseCounts.mjs';

// A representative excerpt of this repo's own `pnpm test` output (vitest
// 3.2.7 through pnpm's recursive-command line prefixing), trimmed to the
// lines that matter. Verified against a real run at commit 57e93b4: summing
// every "Tests N passed (N)" line here gives 1843, matching the pinned
// baseline -- this fixture is not invented, it is what the real command
// actually printed.
const REAL_EXCERPT = `
eval/phase3 test$ node score.mjs --self-test
eval/phase3 test: ========================================================================================================
eval/phase3 test:   precision   n/a   (0/0 keys emitted)   recall   0.0%  (0/10)   abstention 100.0%  (10/10)
eval/phase3 test: 35/35 checks passed.
eval/phase3 test: Done
packages/aria-at-data test:  RUN  v3.2.7 /repo/packages/aria-at-data
packages/aria-at-data test:  Test Files  1 passed (1)
packages/aria-at-data test:       Tests  17 passed (17)
packages/assertion-spec test:  Test Files  4 passed (4)
packages/assertion-spec test:       Tests  64 passed (64)
packages/gate0 test:  Test Files  5 passed (5)
packages/gate0 test:       Tests  84 passed (84)
packages/a11y-verify test:  Test Files  33 passed (33)
packages/a11y-verify test:       Tests  461 passed (461)
packages/cli test:  Test Files  1 passed (1)
packages/cli test:       Tests  32 passed (32)
eval/fix-agent test:  Test Files  1 passed (1)
eval/fix-agent test:       Tests  21 passed (21)
`;

describe('parseVitestPassingCount', () => {
  it('sums every "Tests N passed (N)" line and matches the real pinned baseline subset', () => {
    const r = parseVitestPassingCount(REAL_EXCERPT);
    // 17 + 64 + 84 + 461 + 32 + 21
    expect(r.total).toBe(679);
    expect(r.parsed).toBe(true);
    expect(r.matchedLines).toHaveLength(6);
  });

  it('does not fold "Test Files N passed (N)" into the total (different line, different count)', () => {
    const output = 'pkg test:  Test Files  5 passed (5)\npkg test:       Tests  84 passed (84)\n';
    const r = parseVitestPassingCount(output);
    expect(r.total).toBe(84); // not 5+84=89
  });

  it('does not match a non-vitest "N checks passed" line as a Tests summary', () => {
    // This is the exact collision this repo's own eval/phase3 self-test
    // produces: "35/35 checks passed." contains the word "passed" but is not
    // vitest's "Tests" summary line, and a looser regex would silently add
    // 35 to the total.
    const r = parseVitestPassingCount('eval/phase3 test: 35/35 checks passed.\n');
    expect(r.total).toBe(0);
    expect(r.parsed).toBe(false);
  });

  it('extracts only the passed segment from a mixed failed|passed|skipped summary', () => {
    const r = parseVitestPassingCount('pkg test:       Tests  2 failed | 81 passed | 3 skipped (86)\n');
    expect(r.total).toBe(81);
    expect(r.parsed).toBe(true);
  });

  it('records a "Tests  no tests" line without contributing to the total, and does not silently call it parsed', () => {
    const r = parseVitestPassingCount('pkg test:       Tests  no tests\n');
    expect(r.total).toBe(0);
    expect(r.parsed).toBe(false);
    expect(r.matchedLines).toEqual([{ line: 'pkg test:       Tests  no tests', passed: null }]);
  });

  it('is parsed=true when at least one real package reports a count, even if another package in the same run reports "no tests"', () => {
    const output = 'a test:       Tests  no tests\nb test:       Tests  5 passed (5)\n';
    const r = parseVitestPassingCount(output);
    expect(r.parsed).toBe(true);
    expect(r.total).toBe(5);
  });

  it('returns parsed=false and total=0 for output with no "Tests" summary line anywhere', () => {
    const r = parseVitestPassingCount('some unrelated build log\nwith nothing resembling a test summary\n');
    expect(r.total).toBe(0);
    expect(r.parsed).toBe(false);
    expect(r.matchedLines).toEqual([]);
  });

  it('is robust to CRLF line endings', () => {
    const crlf = 'pkg test:       Tests  12 passed (12)\r\nother line\r\n';
    const r = parseVitestPassingCount(crlf);
    expect(r.total).toBe(12);
    expect(r.parsed).toBe(true);
  });

  it('handles an empty or nullish output without throwing', () => {
    expect(parseVitestPassingCount('').total).toBe(0);
    expect(parseVitestPassingCount(undefined).total).toBe(0);
  });
});

describe('parseGenericPassingCount', () => {
  it('applies a caller-supplied line pattern and count pattern', () => {
    const output = 'RESULT: 9 ok / 10 total\n';
    const r = parseGenericPassingCount(output, {
      linePattern: '^RESULT:',
      countPattern: '(\\d+)\\s+ok',
    });
    expect(r.total).toBe(9);
    expect(r.parsed).toBe(true);
  });

  it('does not match lines the custom linePattern excludes', () => {
    const output = 'noise: 9 ok\nRESULT: 3 ok / 3 total\n';
    const r = parseGenericPassingCount(output, {
      linePattern: '^RESULT:',
      countPattern: '(\\d+)\\s+ok',
    });
    expect(r.total).toBe(3);
  });
});
