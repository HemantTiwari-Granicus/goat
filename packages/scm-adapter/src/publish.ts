/**
 * `publishDraft` — the only function in this package that touches a network.
 * Opt-in only (`opts.publish === true`), and refuses politely, without
 * throwing, when its two preconditions are not met: DECISIONS (this session)
 * says publishing to a real remote is a decision nobody has made for this
 * repo, so failing to publish here is an everyday, expected outcome, not a
 * caller-contract violation — which is why this returns a discriminated
 * union (mirroring `@wcag-bot/runner`'s own `ApplyOutcome`/`RevertOutcome`)
 * instead of throwing the way `preparePullRequest`/`createFixBranch` do.
 *
 * An injected `RunProcess` double handles testing the push and PR operations,
 * bypassing the need for a real remote — covered by assertions on exact argv
 * asserts exact argv (`test/publish.test.ts`), plus a probe test for each of
 * the two refusal paths.
 *
 * **No merge capability anywhere in this file.** The only network-mutating
 * calls are `git push` of the fix branch itself and `gh pr create --draft` —
 * never a push to any other ref, never `gh pr merge`, never a non-draft PR.
 * `--draft` is passed unconditionally, not behind a condition that could be
 * accidentally false: DECISIONS says a model-authored patch is always draft
 * when publishing, and this package does not attempt to distinguish a
 * codemod-authored patch from that rule for the purpose of relaxing it — see
 * the README for why.
 */
import { git } from './git-exec.js';
import { realRunProcess } from './process.js';
import type { PreparedPullRequest, PublishOptions, PublishResult } from './types.js';

const DEFAULT_REMOTE = 'origin';

export async function publishDraft(
  repoDir: string,
  prepared: PreparedPullRequest,
  opts: PublishOptions,
): Promise<PublishResult> {
  // Re-checked here rather than trusted from the caller's control flow — "a
  // boundary that trusts its caller is a comment" applies to this package's
  // own opt-in gate as much as to anyone else's.
  if (opts.publish !== true) {
    return {
      ok: false,
      kind: 'not-requested',
      reason:
        'publishDraft was called without opts.publish === true. Nothing was probed and nothing was ' +
        'attempted — publishing to a real remote is opt-in, never the default.',
    };
  }

  const run = opts.runProcess ?? realRunProcess;
  const remote = opts.remote ?? DEFAULT_REMOTE;

  // Probe 1: gh presence.
  const ghVersion = await run('gh', ['--version'], { cwd: repoDir });
  if (ghVersion.code !== 0) {
    return {
      ok: false,
      kind: 'gh-not-found',
      reason:
        `the GitHub CLI ('gh') could not be run in ${repoDir} ` +
        `(${firstLine(ghVersion.stderr) || firstLine(ghVersion.stdout) || 'no output'}). Install it from ` +
        `https://cli.github.com and make sure it is on PATH, or omit --publish to keep using the local artifact.`,
      detail: { probe: 'gh --version', code: ghVersion.code },
    };
  }

  // Probe 2: a configured remote.
  const remoteUrl = await git(run, repoDir, ['remote', 'get-url', remote]);
  if (remoteUrl.code !== 0) {
    return {
      ok: false,
      kind: 'no-remote',
      reason:
        `${repoDir} has no remote named '${remote}' (${firstLine(remoteUrl.stderr) || 'git remote get-url failed'}). ` +
        `Publishing was left unwired here on purpose when no remote exists — configure one, or omit --publish.`,
      detail: { probe: `git remote get-url ${remote}`, code: remoteUrl.code },
    };
  }

  // The branch createFixBranch left checked out must be the one being
  // published — refuse rather than push and label whatever HEAD happens to
  // be under the prepared branch's name.
  const current = await git(run, repoDir, ['symbolic-ref', '--short', '-q', 'HEAD']);
  const currentBranch = current.stdout.split(/\r?\n/)[0]?.trim();
  if (current.code !== 0 || currentBranch !== prepared.branchName) {
    return {
      ok: false,
      kind: 'branch-mismatch',
      reason:
        `expected ${repoDir} to have ${prepared.branchName} checked out (what createFixBranch should have left ` +
        `in place), but HEAD is ${currentBranch ? `on ${currentBranch}` : 'detached or unreadable'}. Refusing to ` +
        `push and open a PR under a name that might not match what is actually checked out.`,
    };
  }

  // Push the fix branch — and only the fix branch. The explicit refspec keeps
  // this from ever being able to push anything else.
  const pushed = await git(run, repoDir, ['push', '--', remote, `${prepared.branchName}:${prepared.branchName}`]);
  if (pushed.code !== 0) {
    return {
      ok: false,
      kind: 'push-failed',
      reason: `git push ${remote} ${prepared.branchName} failed: ${firstLine(pushed.stderr) || '(no stderr)'}`,
      detail: { stderr: pushed.stderr },
    };
  }

  const args = [
    'pr',
    'create',
    '--draft',
    '--title',
    prepared.title,
    '--body',
    prepared.body,
    '--head',
    // `owner:branch` when the branch lives on a fork. See `PublishOptions.headOwner`.
    opts.headOwner === undefined || opts.headOwner.trim() === ''
      ? prepared.branchName
      : `${opts.headOwner.trim()}:${prepared.branchName}`,
    ...(opts.base ? ['--base', opts.base] : []),
  ];
  const created = await run('gh', args, { cwd: repoDir });
  if (created.code !== 0) {
    return {
      ok: false,
      kind: 'gh-pr-create-failed',
      reason: `gh pr create --draft failed: ${firstLine(created.stderr) || firstLine(created.stdout) || '(no output)'}`,
      detail: { stderr: created.stderr },
    };
  }

  // `gh pr create` prints the PR URL as the last line of stdout on success.
  const prUrl = lastNonEmptyLine(created.stdout);
  if (!prUrl) {
    return {
      ok: false,
      kind: 'gh-pr-create-failed',
      reason: 'gh pr create --draft exited 0 but printed no URL on stdout — cannot report where the PR was opened.',
      detail: { stdout: created.stdout },
    };
  }

  return { ok: true, prUrl, remote, branch: prepared.branchName, draft: true };
}

function firstLine(s: string): string {
  return (s.split(/\r?\n/)[0] ?? '').trim();
}

function lastNonEmptyLine(s: string): string | undefined {
  const lines = s
    .split(/\r?\n/)
    .map((l) => l.trim())
    .filter((l) => l !== '');
  return lines[lines.length - 1];
}
