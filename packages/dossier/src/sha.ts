/**
 * Does `value` look like a git commit SHA (full or abbreviated)?
 *
 * Shared by `parse.ts` (shape validation of `derivedAtSha`) and
 * `freshness.ts` (the pre-check before a SHA-shaped string is ever embedded in
 * a `git` argv element), so there is exactly one definition of "SHA-shaped".
 * `packages/assertion-spec/src/schema.ts` documents, more than once, how two
 * independently hand-written copies of the same rule drift apart — this
 * predicate exists so that never happens here.
 *
 * 4-40 hex characters, case-insensitive: git's own minimum unambiguous
 * abbreviation length is 4 (`core.abbrev`); 40 is a full SHA-1 hex digest.
 * Deliberately does NOT accept a bare revision expression (`HEAD`, `main~1`,
 * `HEAD^`, a branch name) — `checkFreshness` needs a FIXED point, not a
 * moving one. A dossier "pinned" to a branch name would silently redefine
 * "the commit it was derived at" every time that branch moves, which is the
 * exact staleness this package exists to detect, not to launder.
 */
const SHA_PATTERN = /^[0-9a-f]{4,40}$/i;

export function isPlausibleSha(value: string): boolean {
  return SHA_PATTERN.test(value);
}
