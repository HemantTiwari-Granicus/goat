/**
 * Baseline discipline for phase5-fallback: compare structurally, never launder
 * a moved outcome into a silent rewrite.
 */
import { existsSync, readFileSync, renameSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { randomBytes } from 'node:crypto';

export const PINNED_FIELDS = ['compileKey', 'outcome', 'step', 'author', 'steps'];

/** Accepted `--update-baseline` values (bare flag is equivalent to `true`). */
export const UPDATE_BASELINE_ENABLE = 'true';
export const UPDATE_BASELINE_DISABLE = 'false';

/** @typedef {{ key: string, field: string, before: unknown, after: unknown }} SummaryDiff */

/**
 * @param {string | undefined} gateParityOut
 * @param {string} defaultPath
 * @returns {{ ok: true, path: string } | { ok: false, message: string }}
 */
export function resolveBaselinePath(gateParityOut, defaultPath) {
  if (gateParityOut === undefined) {
    return { ok: true, path: defaultPath };
  }
  if (gateParityOut === '') {
    return {
      ok: false,
      message: 'usage error: GATE_PARITY_OUT is set but empty — pass a path or unset the variable',
    };
  }
  return { ok: true, path: gateParityOut };
}

/**
 * @param {unknown} value
 * @returns {unknown}
 */
function stableValue(value) {
  if (Array.isArray(value)) {
    return value.map(stableValue);
  }
  if (value !== null && typeof value === 'object') {
    return Object.fromEntries(
      Object.keys(value)
        .sort()
        .map((k) => [k, stableValue(/** @type {Record<string, unknown>} */ (value)[k])]),
    );
  }
  return value;
}

/**
 * @param {unknown} a
 * @param {unknown} b
 */
function deepEqual(a, b) {
  return JSON.stringify(stableValue(a)) === JSON.stringify(stableValue(b));
}

/**
 * @param {Array<Record<string, unknown>>} rows
 * @returns {string | null}
 */
export function findDuplicateTicketKey(rows) {
  const seen = new Set();
  for (const row of rows) {
    const key = String(row.key);
    if (seen.has(key)) return key;
    seen.add(key);
  }
  return null;
}

/**
 * @param {Array<Record<string, unknown>>} recorded
 * @param {Array<Record<string, unknown>>} computed
 * @param {string} baselinePath
 * @returns {{ ok: true } | { ok: false, exitCode: number, message: string }}
 */
export function validateComparableSummaries(recorded, computed, baselinePath) {
  if (!Array.isArray(computed) || computed.length === 0) {
    return {
      ok: false,
      exitCode: 2,
      message:
        'usage error: computed summary has zero ticket rows — phase5-fallback always produces ten rows; upstream failure or miswired harness',
    };
  }

  const dupComputed = findDuplicateTicketKey(computed);
  if (dupComputed) {
    return {
      ok: false,
      exitCode: 1,
      message: `malformed artifact: duplicate ticket key ${dupComputed} in computed summary`,
    };
  }

  if (!Array.isArray(recorded)) {
    return {
      ok: false,
      exitCode: 1,
      message: `baseline read failed: ${baselinePath} — expected a JSON array`,
    };
  }

  const dupRecorded = findDuplicateTicketKey(recorded);
  if (dupRecorded) {
    return {
      ok: false,
      exitCode: 1,
      message: `malformed artifact: duplicate ticket key ${dupRecorded} in baseline ${baselinePath}`,
    };
  }

  return { ok: true };
}

/**
 * @param {string} targetPath
 * @param {string} content
 * @param {typeof writeFileSync} writeFile
 * @param {typeof renameSync} rename
 */
function atomicWrite(targetPath, content, writeFile, rename) {
  const dir = dirname(targetPath);
  const tmpPath = join(dir, `.${basename(targetPath)}.${randomBytes(8).toString('hex')}.tmp`);
  writeFile(tmpPath, content, 'utf8');
  rename(tmpPath, targetPath);
}

/**
 * @param {string} path
 */
function basename(path) {
  const slash = path.lastIndexOf('/');
  return slash >= 0 ? path.slice(slash + 1) : path;
}

/**
 * @param {Array<Record<string, unknown>>} recorded
 * @param {Array<Record<string, unknown>>} computed
 * @returns {SummaryDiff[]}
 */
export function diffPhase5Summaries(recorded, computed) {
  /** @type {SummaryDiff[]} */
  const diffs = [];
  const recordedByKey = new Map(recorded.map((row) => [String(row.key), row]));
  const computedByKey = new Map(computed.map((row) => [String(row.key), row]));

  for (const [key, beforeRow] of recordedByKey) {
    const afterRow = computedByKey.get(key);
    if (!afterRow) {
      diffs.push({ key, field: '(row)', before: 'present', after: 'missing' });
      continue;
    }
    for (const field of PINNED_FIELDS) {
      const before = beforeRow[field];
      const after = afterRow[field];
      if (!deepEqual(before, after)) {
        diffs.push({ key, field, before, after });
      }
    }
  }

  for (const [key] of computedByKey) {
    if (!recordedByKey.has(key)) {
      diffs.push({ key, field: '(row)', before: 'missing', after: 'present' });
    }
  }

  return diffs;
}

/**
 * @param {SummaryDiff[]} diffs
 * @returns {string[]}
 */
export function formatSummaryDiffLines(diffs) {
  return diffs.map(({ key, field, before, after }) => {
    const left = JSON.stringify(before);
    const right = JSON.stringify(after);
    return `  ${key}  ${field}: ${left} → ${right}`;
  });
}

/**
 * @param {{
 *   baselinePath: string,
 *   summary: Array<Record<string, unknown>>,
 *   updateBaseline: boolean,
 *   readFile?: typeof readFileSync,
 *   writeFile?: typeof writeFileSync,
 *   renameFile?: typeof renameSync,
 *   exists?: typeof existsSync,
 * }} opts
 * @returns {{ exitCode: number, lines: string[] }}
 */
export function syncPhase5Baseline({
  baselinePath,
  summary,
  updateBaseline,
  readFile = readFileSync,
  writeFile = writeFileSync,
  renameFile = renameSync,
  exists = existsSync,
}) {
  const lines = [];
  const hasBaseline = exists(baselinePath);

  if (!hasBaseline) {
    if (!Array.isArray(summary) || summary.length === 0) {
      lines.push(
        'usage error: cannot establish baseline — computed summary has zero ticket rows (expected ten from phase5-fallback)',
      );
      return { exitCode: 2, lines };
    }
    const dup = findDuplicateTicketKey(summary);
    if (dup) {
      lines.push(`malformed artifact: duplicate ticket key ${dup} in computed summary`);
      return { exitCode: 1, lines };
    }
    atomicWrite(baselinePath, `${JSON.stringify(summary, null, 2)}\n`, writeFile, renameFile);
    lines.push(`establishing baseline: wrote ${baselinePath}`);
    lines.push(`  pinned ${summary.length} ticket rows (outcome kind and related fields)`);
    return { exitCode: 0, lines };
  }

  /** @type {Array<Record<string, unknown>>} */
  let recorded;
  try {
    recorded = JSON.parse(readFile(baselinePath, 'utf8'));
  } catch (err) {
    const msg = err instanceof Error ? err.message : String(err);
    lines.push(`baseline read failed: ${baselinePath}`);
    lines.push(`  ${msg}`);
    return { exitCode: 1, lines };
  }

  const validation = validateComparableSummaries(recorded, summary, baselinePath);
  if (!validation.ok) {
    lines.push(validation.message);
    return { exitCode: validation.exitCode, lines };
  }

  const diffs = diffPhase5Summaries(recorded, summary);

  if (updateBaseline) {
    atomicWrite(baselinePath, `${JSON.stringify(summary, null, 2)}\n`, writeFile, renameFile);
    lines.push(`updated baseline: ${baselinePath}`);
    if (diffs.length === 0) {
      lines.push('  no field changes — rewrite is a no-op');
    } else {
      lines.push(`  ${diffs.length} field change(s):`);
      lines.push(...formatSummaryDiffLines(diffs));
    }
    return { exitCode: 0, lines };
  }

  if (diffs.length === 0) {
    lines.push(`baseline matches: ${baselinePath}`);
    return { exitCode: 0, lines };
  }

  lines.push(`baseline drift detected: ${baselinePath}`);
  lines.push(`  ${diffs.length} field change(s):`);
  lines.push(...formatSummaryDiffLines(diffs));
  lines.push('  re-run with --update-baseline to record intentionally');
  lines.push('  (baseline file on disk is not modified on drift)');
  return { exitCode: 1, lines };
}

/**
 * @param {string[]} argv
 * @returns {{ ok: true, updateBaseline: boolean } | { ok: false, message: string }}
 */
export function parseUpdateBaselineFlag(argv) {
  /** @type {Record<string, string>} */
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i] ?? '';
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq > 0) {
      flags[arg.slice(2, eq)] = arg.slice(eq + 1);
      continue;
    }
    const name = arg.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags[name] = next;
      continue;
    }
    flags[name] = UPDATE_BASELINE_ENABLE;
  }

  if (!('update-baseline' in flags)) {
    return { ok: true, updateBaseline: false };
  }

  const value = flags['update-baseline'];
  if (value === '') {
    return {
      ok: false,
      message: 'usage error: --update-baseline= requires a non-empty value or use --update-baseline alone',
    };
  }
  if (value === UPDATE_BASELINE_DISABLE) {
    return { ok: true, updateBaseline: false };
  }
  if (value === UPDATE_BASELINE_ENABLE) {
    return { ok: true, updateBaseline: true };
  }
  return {
    ok: false,
    message: `usage error: --update-baseline=${value} is not recognised — use --update-baseline or --update-baseline=true to enable, --update-baseline=false to disable`,
  };
}
