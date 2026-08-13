/**
 * Path normalisation, done once at patch-build time.
 *
 * `checkScope` already normalises before matching — `a/../b` becomes `b` and
 * backslashes become slashes — so a traversal segment cannot satisfy an allow
 * glob by its literal prefix. That protects the *decision*. It does not protect
 * the *write*: a patch whose `path` is `../../etc/hosts` normalises to
 * `etc/hosts` for matching, and a writer that then joins the original string
 * lands outside the repo having been told the path was in scope.
 *
 * So the patch carries only normalised paths, and `applyPatch` re-resolves and
 * re-checks containment before touching disk. Two independent checks on two
 * different axes: the glob decides *whether*, this decides *where*.
 */

/**
 * Normalise a repo-relative path, or explain why it is not one.
 *
 * Deliberately refuses rather than silently rewriting: `../x` collapsing to `x`
 * would turn "outside the repo" into a different file *inside* it, which is a
 * worse outcome than an escalation.
 */
export function toRepoRelative(path: string): { ok: true; path: string } | { ok: false; reason: string } {
  const slashed = path.replace(/\\/g, '/');
  if (slashed.startsWith('/')) return { ok: false, reason: `${path} is absolute; patch paths must be repo-relative` };
  if (/^[A-Za-z]:/.test(slashed)) {
    return { ok: false, reason: `${path} is a drive-absolute path; patch paths must be repo-relative` };
  }
  const out: string[] = [];
  for (const part of slashed.split('/')) {
    if (part === '' || part === '.') continue;
    if (part === '..') {
      if (out.length === 0) return { ok: false, reason: `${path} escapes the repository root` };
      out.pop();
      continue;
    }
    out.push(part);
  }
  if (out.length === 0) return { ok: false, reason: `${path} does not name a file` };
  return { ok: true, path: out.join('/') };
}

/** True when `resolved` is `root` itself or below it. Both must be absolute. */
export function isInside(root: string, resolved: string): boolean {
  const r = root.endsWith('/') ? root : `${root}/`;
  return resolved === root || resolved.startsWith(r);
}
