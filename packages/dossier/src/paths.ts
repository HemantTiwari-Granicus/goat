/**
 * POSIX-normalise a repo-relative path for use as a `git` pathspec.
 *
 * `git` itself accepts forward slashes as pathspecs on every platform
 * (including Windows), so a `componentPath` that arrived spelled with `\`
 * (authored or copy-pasted on Windows) is converted before being handed to a
 * `git` invocation. This only affects what is passed to the `git` subprocess —
 * it never rewrites the `componentPath` string stored on a `ComponentDossier`
 * itself, so `parseDossier`'s round-trip is never silently mutating input.
 */
export function toPosixGitPath(path: string): string {
  return path.replace(/\\/g, '/');
}
