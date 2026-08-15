// Parses a passing-test count out of a test runner's combined stdout+stderr.
//
// The failure mode this file exists to prevent (see the ticket brief): "exit
// 0" is not proof the right number of tests ran -- a suite that fails to
// collect a single test can still exit 0, and a count parser whose regex
// misses the runner's real output format degrades into comparing `undefined`
// to `undefined`. So this module never returns a bare number: it returns a
// result that distinguishes "found N, summed from these lines" from "found
// nothing that looked like a summary line at all," and the caller (checks.mjs)
// is required to treat the second case as unverifiable, not as zero.
//
// Tuned against this repo's own `pnpm test` output (vitest 3.2.7, run through
// pnpm's recursive-command line prefixing). vitest's per-package summary line
// looks like:
//
//   packages/gate0 test:       Tests  84 passed (84)
//   packages/a11y-verify test:       Tests  3 failed | 81 passed (84)
//   packages/gate0 test:       Tests  no tests
//
// The parser is deliberately line-anchored on the literal word "Tests" (not
// "Test Files", a different vitest summary line one row above it with an
// unrelated count) rather than a loose "(\d+)\s+passed" scan over the whole
// blob -- this repo's own eval/phase3 self-test prints an unrelated line
// ("35/35 checks passed.") that a looser regex would silently fold into the
// total. Matching only lines containing the whole word "Tests" and then
// requiring a trailing "(<n>)" tally on the same line is what keeps those
// apart: "35/35 checks passed." has neither "Tests" nor a parenthesised
// total, so it can never match.
//
// A manifest may override `countPattern` for a runner with a different
// summary shape; the override still goes through the same two-stage
// (line-match, then extract) discipline via `parseGenericPassingCount`.

const TESTS_LINE_RE = /\bTests\b\s+(.*)$/;
const PASSED_RE = /(\d+)\s+passed\b/;

/**
 * @param {string} output combined stdout+stderr from the suite command
 * @returns {{
 *   total: number,
 *   matchedLines: Array<{ line: string, passed: number|null }>,
 *   parsed: boolean,
 * }}
 */
export function parseVitestPassingCount(output) {
  const lines = normalizeLines(output);
  const matchedLines = [];
  let total = 0;
  let anyNumericMatch = false;

  for (const line of lines) {
    const m = TESTS_LINE_RE.exec(line);
    if (!m) continue;
    const remainder = m[1];
    const p = PASSED_RE.exec(remainder);
    if (p) {
      const n = Number(p[1]);
      matchedLines.push({ line: line.trim(), passed: n });
      total += n;
      anyNumericMatch = true;
    } else {
      // A genuine "Tests" summary line (e.g. "Tests  no tests") that carries
      // no numeric passed count. Recorded, not silently dropped -- this is
      // exactly the zero-collected-tests shape the brief calls out, and it
      // must be visible in the result even though it contributes 0.
      matchedLines.push({ line: line.trim(), passed: null });
    }
  }

  return {
    total,
    matchedLines,
    // `parsed` is true only if at least one "Tests" line yielded a real
    // number. If every matched line was a "no tests" shape, or nothing
    // matched the line pattern at all, the caller must not trust `total`
    // (which would otherwise be a silent 0).
    parsed: anyNumericMatch,
  };
}

/**
 * Same two-stage discipline (line match, then extract), but with a
 * caller-supplied line pattern and extraction pattern for suites that are
 * not vitest. `linePattern` selects candidate summary lines; `countPattern`
 * pulls the passing number out of the matched remainder. Both are required
 * -- there is no default loose single-regex mode, because a single regex
 * applied to the whole blob is exactly the vacuous shape the brief warns
 * about.
 *
 * @param {string} output
 * @param {{ linePattern: string, countPattern: string }} patterns
 */
export function parseGenericPassingCount(output, patterns) {
  const lineRe = new RegExp(patterns.linePattern);
  const countRe = new RegExp(patterns.countPattern);
  const lines = normalizeLines(output);
  const matchedLines = [];
  let total = 0;
  let anyNumericMatch = false;

  for (const line of lines) {
    const lm = lineRe.exec(line);
    if (!lm) continue;
    const cm = countRe.exec(line);
    if (cm && cm[1] !== undefined) {
      const n = Number(cm[1]);
      if (Number.isFinite(n)) {
        matchedLines.push({ line: line.trim(), passed: n });
        total += n;
        anyNumericMatch = true;
        continue;
      }
    }
    matchedLines.push({ line: line.trim(), passed: null });
  }

  return { total, matchedLines, parsed: anyNumericMatch };
}

function normalizeLines(output) {
  return String(output ?? '')
    .replace(/\r\n/g, '\n')
    .replace(/\r/g, '\n')
    .split('\n');
}
