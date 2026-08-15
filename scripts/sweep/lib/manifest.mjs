// Manifest schema + validation.
//
// Rule (from the brief): "A check with no expected value is not a check --
// reject a manifest entry that omits one rather than defaulting to
// 'non-zero exit means fail'." This file is where that rule is enforced, in
// one place, before any command ever runs. Every field this module treats as
// required is required because a sensible default would silently turn a
// missing expectation into a check that always agrees with reality.
//
// Validation collects *all* problems it finds rather than throwing on the
// first one, and the thrown error carries the full list -- a manifest author
// fixing one field at a time against single-error messages is how a manifest
// ends up spot-fixed into something that merely stops throwing rather than
// something that is actually correct.

export class SweepManifestError extends Error {
  /** @param {string[]} issues */
  constructor(issues) {
    super(`Invalid sweep manifest (${issues.length} issue${issues.length === 1 ? '' : 's'}):\n` +
      issues.map((i) => `  - ${i}`).join('\n'));
    this.name = 'SweepManifestError';
    this.issues = issues;
  }
}

const CHECK_TYPES = new Set(['suite', 'exec', 'git-diff-check']);

/**
 * @param {unknown} raw parsed JSON
 * @returns {{ manifest: object, issues: string[] }} issues is empty iff valid
 */
export function validateManifest(raw) {
  const issues = [];
  const path = (p) => `manifest${p}`;

  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
    return { manifest: raw, issues: ['manifest root must be a JSON object'] };
  }
  const m = /** @type {Record<string, unknown>} */ (raw);

  if (typeof m.name !== 'string' || m.name.trim() === '') {
    issues.push(`${path('.name')} is required and must be a non-empty string`);
  }

  const seenIds = new Set();

  if (!Array.isArray(m.branches) || m.branches.length === 0) {
    issues.push(`${path('.branches')} is required and must be a non-empty array`);
  } else {
    m.branches.forEach((b, bi) => {
      const bp = `.branches[${bi}]`;
      if (typeof b !== 'object' || b === null) {
        issues.push(`${path(bp)} must be an object`);
        return;
      }
      const branch = /** @type {Record<string, unknown>} */ (b);
      if (typeof branch.branch !== 'string' || branch.branch.trim() === '') {
        issues.push(`${path(bp)}.branch is required and must be a non-empty string`);
      }
      if (typeof branch.cwd !== 'string' || branch.cwd.trim() === '') {
        issues.push(`${path(bp)}.cwd is required and must be a non-empty string (relative to repo root)`);
      }
      if (!Array.isArray(branch.checks) || branch.checks.length === 0) {
        issues.push(`${path(bp)}.checks is required and must be a non-empty array`);
        return;
      }
      branch.checks.forEach((c, ci) => {
        validateCheck(c, `${bp}.checks[${ci}]`, issues, seenIds, path);
      });
    });
  }

  if (m.hygiene !== undefined) {
    validateHygiene(m.hygiene, issues, path);
  }

  if (m.buildIdentity !== undefined) {
    validateBuildIdentity(m.buildIdentity, issues, path);
  }

  return { manifest: m, issues };
}

function validateCheck(c, cp, issues, seenIds, path) {
  if (typeof c !== 'object' || c === null) {
    issues.push(`${path(cp)} must be an object`);
    return;
  }
  const check = /** @type {Record<string, unknown>} */ (c);

  if (typeof check.id !== 'string' || check.id.trim() === '') {
    issues.push(`${path(cp)}.id is required and must be a non-empty string`);
  } else if (seenIds.has(check.id)) {
    issues.push(`${path(cp)}.id "${check.id}" is duplicated -- ids must be unique across the whole manifest`);
  } else {
    seenIds.add(check.id);
  }

  if (typeof check.type !== 'string' || !CHECK_TYPES.has(check.type)) {
    issues.push(`${path(cp)}.type must be one of: ${[...CHECK_TYPES].join(', ')} (got ${JSON.stringify(check.type)})`);
    return; // can't validate type-specific fields without a known type
  }

  if (check.cwd !== undefined && (typeof check.cwd !== 'string' || check.cwd.trim() === '')) {
    issues.push(`${path(cp)}.cwd, if present, must be a non-empty string`);
  }
  if (check.timeoutMs !== undefined && (!Number.isFinite(check.timeoutMs) || check.timeoutMs <= 0)) {
    issues.push(`${path(cp)}.timeoutMs, if present, must be a positive number`);
  }

  if (check.type === 'suite') {
    if (typeof check.command !== 'string' || check.command.trim() === '') {
      issues.push(`${path(cp)}.command is required and must be a non-empty string`);
    }
    if (!Number.isInteger(check.expectedPassing) || check.expectedPassing < 0) {
      issues.push(`${path(cp)}.expectedPassing is required and must be a non-negative integer -- ` +
        `"exit 0" alone is never accepted as proof the suite ran (a suite that collects zero tests can still exit 0)`);
    }
    if (check.countPattern !== undefined) {
      const cpat = check.countPattern;
      if (typeof cpat !== 'object' || cpat === null ||
        typeof cpat.linePattern !== 'string' || typeof cpat.countPattern !== 'string') {
        issues.push(`${path(cp)}.countPattern, if present, must be { linePattern: string, countPattern: string }`);
      } else {
        for (const [field, src] of [['linePattern', cpat.linePattern], ['countPattern', cpat.countPattern]]) {
          try { new RegExp(src); } catch (e) {
            issues.push(`${path(cp)}.countPattern.${field} is not a valid regular expression: ${e.message}`);
          }
        }
      }
    }
  }

  if (check.type === 'exec' || check.type === 'git-diff-check') {
    if (!Number.isInteger(check.expectedExitCode)) {
      issues.push(`${path(cp)}.expectedExitCode is required and must be an integer`);
    }
  }

  if (check.type === 'exec') {
    if (typeof check.command !== 'string' || check.command.trim() === '') {
      issues.push(`${path(cp)}.command is required and must be a non-empty string`);
    }
    if (check.expectedStdoutPattern !== undefined) {
      if (typeof check.expectedStdoutPattern !== 'string') {
        issues.push(`${path(cp)}.expectedStdoutPattern, if present, must be a string (regex source)`);
      } else {
        try { new RegExp(check.expectedStdoutPattern); } catch (e) {
          issues.push(`${path(cp)}.expectedStdoutPattern is not a valid regular expression: ${e.message}`);
        }
      }
    }
  }

  if (check.type === 'git-diff-check') {
    if (check.ref !== undefined && (typeof check.ref !== 'string' || check.ref.trim() === '')) {
      issues.push(`${path(cp)}.ref, if present, must be a non-empty string`);
    }
    if (check.staged !== undefined && typeof check.staged !== 'boolean') {
      issues.push(`${path(cp)}.staged, if present, must be a boolean`);
    }
  }
}

function validateHygiene(h, issues, path) {
  if (typeof h !== 'object' || h === null) {
    issues.push(`${path('.hygiene')} must be an object`);
    return;
  }
  const hyg = /** @type {Record<string, unknown>} */ (h);

  if (hyg.worktrees !== undefined) {
    if (typeof hyg.worktrees !== 'object' || hyg.worktrees === null || !Array.isArray(hyg.worktrees.allow)) {
      issues.push(`${path('.hygiene.worktrees.allow')} is required (may be []) and must be an array of strings when hygiene.worktrees is present`);
    } else if (!hyg.worktrees.allow.every((s) => typeof s === 'string')) {
      issues.push(`${path('.hygiene.worktrees.allow')} must contain only strings`);
    }
  }

  if (hyg.processes !== undefined) {
    const p = hyg.processes;
    if (typeof p !== 'object' || p === null || !Array.isArray(p.watchPatterns) || !Array.isArray(p.allow)) {
      issues.push(`${path('.hygiene.processes')} must be { watchPatterns: string[], allow: string[] } when present`);
    } else {
      for (const [field, arr] of [['watchPatterns', p.watchPatterns], ['allow', p.allow]]) {
        if (!arr.every((s) => typeof s === 'string')) {
          issues.push(`${path(`.hygiene.processes.${field}`)} must contain only strings`);
        }
      }
    }
  }

  if (hyg.ports !== undefined) {
    const p = hyg.ports;
    if (typeof p !== 'object' || p === null || !Array.isArray(p.watch) || !Array.isArray(p.allow)) {
      issues.push(`${path('.hygiene.ports')} must be { watch: number[], allow: number[] } when present`);
    } else {
      if (!p.watch.every((n) => Number.isInteger(n) && n > 0 && n < 65536)) {
        issues.push(`${path('.hygiene.ports.watch')} must contain only valid port numbers`);
      }
      if (!p.allow.every((n) => Number.isInteger(n) && n > 0 && n < 65536)) {
        issues.push(`${path('.hygiene.ports.allow')} must contain only valid port numbers`);
      }
    }
  }
}

function validateBuildIdentity(b, issues, path) {
  if (typeof b !== 'object' || b === null || !Array.isArray(b.paths) || b.paths.length === 0) {
    issues.push(`${path('.buildIdentity.paths')} is required and must be a non-empty array of strings when ` +
      `buildIdentity is present -- an empty path list would hash nothing and could never detect a rebuild, ` +
      `which is a check that cannot fail`);
    return;
  }
  if (!b.paths.every((s) => typeof s === 'string' && s.trim() !== '')) {
    issues.push(`${path('.buildIdentity.paths')} must contain only non-empty strings`);
  }
}

/**
 * Loads and validates a manifest file. Throws SweepManifestError on any
 * problem (JSON parse failure surfaces as a single-issue error too, so
 * callers have one error type to handle).
 * @param {string} raw
 */
export function parseManifestText(raw, sourcePath) {
  let json;
  try {
    json = JSON.parse(raw);
  } catch (e) {
    throw new SweepManifestError([`${sourcePath}: not valid JSON -- ${e.message}`]);
  }
  const { manifest, issues } = validateManifest(json);
  if (issues.length > 0) {
    throw new SweepManifestError(issues.map((i) => `${sourcePath}: ${i}`));
  }
  return manifest;
}
