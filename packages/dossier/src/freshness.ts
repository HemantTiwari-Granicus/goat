/**
 * Freshness: "has this component changed since the dossier was derived?"
 *
 * TICKET-CALIBRATION.md §9 lever 2's guardrail, verbatim: "a one-command
 * freshness check (`git log <sha>.. -- <componentPath>`) decides trust vs.
 * re-verify." This module runs exactly that check — same `git` subcommand,
 * same revision range, same pathspec — and pins `--format=%H` so the
 * fresh/stale decision (and the commit count) never depends on a caller's
 * global `git` config (`[format] pretty = ...` would otherwise make the
 * meaning of "empty output" ambiguous). That is the one addition beyond the
 * plan's literal spelling, and it changes nothing about WHICH commits are
 * being asked about.
 *
 * **The failure mode this module is built around:** a freshness check that
 * reports "fresh" when the check itself could not run is worse than no check
 * — it converts "I don't know" into a false reassurance. Every exit from
 * `checkFreshness` is one of exactly three states (`fresh` / `stale` /
 * `undeterminable`), and every code path that cannot positively establish
 * "no commit touched this path since this sha" returns `undeterminable` with
 * a typed reason and the raw evidence (REPO RULES standing rule 3: "fail
 * closed on anything unverifiable, with a typed refusal carrying evidence").
 * `undeterminable` is also the last line of a `try`/`catch` around the whole
 * function — nothing here is allowed to throw its way into looking unhandled,
 * and nothing here is allowed to default to `fresh`.
 */
import { stat } from 'node:fs/promises';
import type { FreshnessResult, UndeterminableReason } from './types.js';
import type { ComponentDossier } from './types.js';
import { git } from './git-exec.js';
import { realRunProcess, type RunProcess } from './process.js';
import { toPosixGitPath } from './paths.js';
import { isPlausibleSha } from './sha.js';

export interface CheckFreshnessOptions {
  /**
   * Where the target repo is checked out locally right now. Deliberately
   * separate from `ComponentDossier.repoRoot`, which is documented as only an
   * IDENTIFIER — a dossier travels to machines where the caller, not the
   * dossier, knows the real local checkout path (or whether one exists yet).
   */
  readonly repoCheckoutPath: string;
  readonly componentPath: string;
  readonly derivedAtSha: string;
  /** Defaults to `realRunProcess`. Injected by tests. */
  readonly run?: RunProcess;
}

function undeterminable(reason: UndeterminableReason, detail: string): FreshnessResult {
  return { state: 'undeterminable', reason, detail };
}

/** Count non-empty `%H` lines — one per commit `git log --format=%H` printed. */
function countCommitLines(stdout: string): number {
  return stdout.split(/\r?\n/).filter((line) => line.trim() !== '').length;
}

export async function checkFreshness(opts: CheckFreshnessOptions): Promise<FreshnessResult> {
  const run = opts.run ?? realRunProcess;
  const { repoCheckoutPath, componentPath, derivedAtSha } = opts;

  try {
    // 0. The SHA has to be a fixed point before it is safe to embed in any
    // git argv element (see sha.ts) — and a value that is not SHA-shaped can
    // never resolve to a commit, so this both fails closed early and avoids
    // ever passing an attacker- or typo-controlled string that starts with
    // `-` to git as a bare (non `--`-guarded) argument.
    if (!isPlausibleSha(derivedAtSha)) {
      return undeterminable(
        'sha-unknown-to-repo',
        `"${derivedAtSha}" is not shaped like a git SHA (expected 4-40 hex characters)`,
      );
    }

    // 1. Does the checkout even exist? Checked with `fs.stat` rather than
    // relying on git's own error text, so "the directory is missing" is
    // distinguished cleanly from "git could not be launched" below, on every
    // platform's differently-worded ENOENT-from-spawn message.
    try {
      const st = await stat(repoCheckoutPath);
      if (!st.isDirectory()) {
        return undeterminable('not-a-git-repo', `${repoCheckoutPath} exists but is not a directory`);
      }
    } catch (err) {
      return undeterminable(
        'not-a-git-repo',
        `${repoCheckoutPath} does not exist or is not accessible: ${err instanceof Error ? err.message : String(err)}`,
      );
    }

    // 2. Is it actually inside a git working tree?
    const inWorkTree = await git(run, repoCheckoutPath, ['rev-parse', '--is-inside-work-tree']);
    if (inWorkTree.code === null) {
      return undeterminable(
        'git-not-found',
        `could not launch git: ${inWorkTree.stderr.trim() || '(no further detail)'}`,
      );
    }
    if (inWorkTree.code !== 0 || inWorkTree.stdout.trim() !== 'true') {
      return undeterminable(
        'not-a-git-repo',
        `${repoCheckoutPath} is not inside a git working tree: ${inWorkTree.stderr.trim() || inWorkTree.stdout.trim() || `git exited ${inWorkTree.code}`}`,
      );
    }

    // 3. Does `derivedAtSha` resolve to a commit THIS repo actually has?
    const shaCheck = await git(run, repoCheckoutPath, ['cat-file', '-e', `${derivedAtSha}^{commit}`]);
    if (shaCheck.code === null) {
      return undeterminable('git-not-found', `could not launch git: ${shaCheck.stderr.trim() || '(no further detail)'}`);
    }
    if (shaCheck.code !== 0) {
      return undeterminable(
        'sha-unknown-to-repo',
        `${derivedAtSha} does not resolve to a commit in ${repoCheckoutPath}: ${shaCheck.stderr.trim() || `git exited ${shaCheck.code}`}`,
      );
    }

    // 4. Did `componentPath` exist AT that sha? Without this, a path that
    // never existed (a typo, or a dossier hand-authored against the wrong
    // repo) makes step 5's `git log` return empty output — indistinguishable
    // from "genuinely unchanged" by exit code or output alone. This is the
    // check that closes that hole.
    const posixPath = toPosixGitPath(componentPath);
    const pathCheck = await git(run, repoCheckoutPath, ['cat-file', '-e', `${derivedAtSha}:${posixPath}`]);
    if (pathCheck.code === null) {
      return undeterminable('git-not-found', `could not launch git: ${pathCheck.stderr.trim() || '(no further detail)'}`);
    }
    if (pathCheck.code !== 0) {
      return undeterminable(
        'path-gone',
        `${componentPath} did not exist at ${derivedAtSha} in ${repoCheckoutPath}: ${pathCheck.stderr.trim() || `git exited ${pathCheck.code}`}`,
      );
    }

    // 5. The plan's one-command check itself: `git log <sha>.. -- <path>`,
    // with `--format=%H` pinned per the module doc above.
    const log = await git(run, repoCheckoutPath, ['log', '--format=%H', `${derivedAtSha}..`, '--', posixPath]);
    if (log.code === null) {
      return undeterminable('git-not-found', `could not launch git: ${log.stderr.trim() || '(no further detail)'}`);
    }
    if (log.code !== 0) {
      return undeterminable(
        'git-command-failed',
        `git log ${derivedAtSha}.. -- ${posixPath} exited ${log.code}: ${log.stderr.trim() || '(no stderr)'}`,
      );
    }

    const changedCommits = countCommitLines(log.stdout);
    if (changedCommits === 0) return { state: 'fresh' };
    return { state: 'stale', changedCommits };
  } catch (err) {
    // Defensive catch-all: nothing above should throw (git()/run() only ever
    // resolve), but if something unforeseen does, that is exactly the
    // "unverifiable" case standing rule 3 requires to fail closed — never a
    // silent "fresh".
    return undeterminable('git-command-failed', `unexpected error: ${err instanceof Error ? err.message : String(err)}`);
  }
}

/**
 * Convenience wrapper over `checkFreshness` for a `ComponentDossier`.
 *
 * `repoCheckoutPath` is still required and separate from `dossier.repoRoot`
 * — see the field's doc comment on `ComponentDossier` and on
 * `CheckFreshnessOptions.repoCheckoutPath`.
 */
export async function checkDossierFreshness(
  dossier: ComponentDossier,
  repoCheckoutPath: string,
  run?: RunProcess,
): Promise<FreshnessResult> {
  return checkFreshness({
    repoCheckoutPath,
    componentPath: dossier.componentPath,
    derivedAtSha: dossier.derivedAtSha,
    ...(run !== undefined ? { run } : {}),
  });
}
