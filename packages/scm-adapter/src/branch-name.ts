/**
 * Deterministic branch names: `wcag/<TICKET-KEY>-<rule-slug>`, e.g.
 * `wcag/DMSMVR-4569-97a4e1`. No specId, no timestamp, no random suffix — a
 * second run of the same ticket against the same rule lands on the same
 * branch name on purpose (`createFixBranch` then refuses with
 * `BranchAlreadyExistsError` rather than silently overwriting it).
 *
 * Sanitisation is cross-platform on purpose: git's own ref rules (no space,
 * no `~^:?*[\`, no `..`, no leading `-`/`.`, no trailing `.`/`.lock`) are
 * necessary but not sufficient on Windows, where a branch's `/`-separated
 * segments become real path components under `.git/refs/heads/` — so a
 * segment cannot be a reserved device name (`CON`, `NUL`, `COM1`, …) or end
 * in a space or dot either. Checked once here rather than left to whichever
 * platform's git happens to run this branch's checkout first.
 */
import { BranchNameError } from './errors.js';

export const BRANCH_PREFIX = 'wcag/';

const WINDOWS_RESERVED = /^(CON|PRN|AUX|NUL|COM[1-9]|LPT[1-9])$/i;

/**
 * One ref segment: alnum, `.`, `_`, `-` only; no run of `..`; no leading or
 * trailing `.`/`-`. Everything else (space, `/`, `:`, unicode, …) becomes
 * `-`, then runs of `-` collapse to one.
 */
function sanitizeSegment(input: string): string {
  return input
    .replace(/[^A-Za-z0-9._-]/g, '-')
    .replace(/-{2,}/g, '-')
    .replace(/\.{2,}/g, '.')
    .replace(/^[-.]+/, '')
    .replace(/[-.]+$/, '');
}

function guardReservedName(segment: string): string {
  return WINDOWS_RESERVED.test(segment) ? `${segment}-ref` : segment;
}

/** The rule id's own name, without the `act:`/`pattern:`/`abstain:` namespace prefix. */
export function ruleSlug(compileKey: string): string {
  const at = compileKey.lastIndexOf(':');
  return at >= 0 ? compileKey.slice(at + 1) : compileKey;
}

export function deriveBranchName(ticketKey: string, compileKey: string): string {
  const key = guardReservedName(sanitizeSegment(ticketKey));
  const rule = guardReservedName(sanitizeSegment(ruleSlug(compileKey)));
  if (key === '') {
    throw new BranchNameError(
      `ticket key ${JSON.stringify(ticketKey)} sanitizes to an empty string — cannot derive a branch name from it`,
    );
  }
  if (rule === '') {
    throw new BranchNameError(
      `rule key ${JSON.stringify(compileKey)} sanitizes to an empty string — cannot derive a branch name from it`,
    );
  }
  const name = `${BRANCH_PREFIX}${key}-${rule}`;
  assertBranchNameSafe(name);
  return name;
}

/**
 * Belt-and-suspenders over a whole branch name, including — when it came from
 * `deriveBranchName` — the fixed `wcag/` prefix: sanitising the two dynamic
 * halves independently cannot by itself prove the joined ref is safe, so this
 * re-checks the finished string rather than trusting the pieces.
 *
 * Exported and re-run by `createFixBranch` on whatever `branchName` it is
 * given, not just on names this module derived itself — a caller is free to
 * construct one another way, and `git checkout -b` should never be the first
 * thing to notice a Windows-hostile name.
 */
export function assertBranchNameSafe(name: string): void {
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(name)) {
    throw new BranchNameError(`branch name ${JSON.stringify(name)} contains a control character`);
  }
  if (/[\s~^:?*[\\]/.test(name)) {
    throw new BranchNameError(`branch name ${JSON.stringify(name)} contains a character git refs forbid`);
  }
  if (name.includes('..')) {
    throw new BranchNameError(`branch name ${JSON.stringify(name)} contains '..'`);
  }
  if (name.includes('@{')) {
    throw new BranchNameError(`branch name ${JSON.stringify(name)} contains '@{'`);
  }
  const segments = name.split('/');
  for (const seg of segments) {
    if (seg === '') {
      throw new BranchNameError(`branch name ${JSON.stringify(name)} has an empty path segment`);
    }
    if (seg.startsWith('.') || seg.startsWith('-')) {
      throw new BranchNameError(`branch name ${JSON.stringify(name)} has a segment starting with '.' or '-'`);
    }
    if (seg.endsWith('.') || seg.toLowerCase().endsWith('.lock')) {
      throw new BranchNameError(`branch name ${JSON.stringify(name)} has a segment ending with '.' or '.lock'`);
    }
  }
}
