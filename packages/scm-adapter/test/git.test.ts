import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import {
  BranchAlreadyExistsError,
  DirtyTreeOutOfScopeError,
  EmptyPatchError,
  NotAGitWorkTreeError,
  PatchFilesMissingError,
  PostCheckoutStepFailedError,
  ScopeRefusedError,
} from '../src/errors.js';
import { createFixBranch } from '../src/git.js';
import { realRunProcess } from '../src/process.js';
import { DEFAULT_COMMIT_IDENTITY, type RunProcess, type Scope } from '../src/types.js';
import {
  branchExists,
  currentBranch,
  execGit,
  headCommit,
  initRepo,
  installFailingHook,
  showBlob,
  writeRepoFile,
} from './git-fixture.js';

const SCOPE: Scope = { allowedWritePaths: ['containers/**'], maxFilesChanged: 15, maxLinesChanged: 400 };

const cleanupDirs: string[] = [];
afterEach(() => {
  while (cleanupDirs.length) rmSync(cleanupDirs.pop() as string, { recursive: true, force: true });
});

describe('createFixBranch — happy path, real repo', () => {
  it('creates the branch, stages exactly the patch files, and commits under the default bot identity', async () => {
    const repo = initRepo();
    writeRepoFile(repo, 'containers/react/src/fixtures/tickets.html', '<button aria-label="Add Note">+</button>\n');

    const result = await createFixBranch(repo, {
      baseRef: 'HEAD',
      branchName: 'wcag/DMSMVR-4569-97a4e1',
      files: [{ path: 'containers/react/src/fixtures/tickets.html', linesChanged: 1 }],
      commitMessage: 'fix(a11y): DMSMVR-4569 (97a4e1)\n\nadd a label\n',
      scope: SCOPE,
    });

    expect(result.branch).toBe('wcag/DMSMVR-4569-97a4e1');
    expect(result.filesCommitted).toEqual(['containers/react/src/fixtures/tickets.html']);
    expect(result.commit).toMatch(/^[0-9a-f]{40}$/);
    expect(result.commitAuthor).toEqual(DEFAULT_COMMIT_IDENTITY);
    expect(currentBranch(repo)).toBe('wcag/DMSMVR-4569-97a4e1');
    expect(headCommit(repo)).toBe(result.commit);

    const committed = showBlob(repo, result.commit, 'containers/react/src/fixtures/tickets.html').toString('utf8');
    expect(committed).toContain('aria-label="Add Note"');

    const authorLine = execGit(repo, ['log', '-1', '--format=%an <%ae>']).trim();
    expect(authorLine).toBe(`${DEFAULT_COMMIT_IDENTITY.name} <${DEFAULT_COMMIT_IDENTITY.email}>`);
  });

  it("records previousRef as the branch HEAD was on before switching — never silently lost", async () => {
    const repo = initRepo();
    const before = currentBranch(repo);
    writeRepoFile(repo, 'containers/react/src/a.tsx', 'x');
    const result = await createFixBranch(repo, {
      baseRef: 'HEAD',
      branchName: 'wcag/T-1-x',
      files: [{ path: 'containers/react/src/a.tsx', linesChanged: 1 }],
      commitMessage: 'msg',
      scope: SCOPE,
    });
    expect(result.previousRef).toEqual({ kind: 'branch', name: before });
  });

  it('records previousRef as detached when HEAD was detached', async () => {
    const repo = initRepo();
    const sha = headCommit(repo);
    execGit(repo, ['checkout', '-q', '--detach', sha]);
    writeRepoFile(repo, 'containers/react/src/a.tsx', 'x');
    const result = await createFixBranch(repo, {
      baseRef: 'HEAD',
      branchName: 'wcag/T-2-x',
      files: [{ path: 'containers/react/src/a.tsx', linesChanged: 1 }],
      commitMessage: 'msg',
      scope: SCOPE,
    });
    expect(result.previousRef).toEqual({ kind: 'detached', commit: sha });
  });

  it('honours a supplied commit identity instead of the default', async () => {
    const repo = initRepo();
    writeRepoFile(repo, 'containers/react/src/a.tsx', 'x');
    const identity = { name: 'Someone Else', email: 'someone@example.com' };
    const result = await createFixBranch(repo, {
      baseRef: 'HEAD',
      branchName: 'wcag/T-3-x',
      files: [{ path: 'containers/react/src/a.tsx', linesChanged: 1 }],
      commitMessage: 'msg',
      scope: SCOPE,
      commitAuthor: identity,
    });
    expect(result.commitAuthor).toEqual(identity);
    expect(execGit(repo, ['log', '-1', '--format=%an <%ae>']).trim()).toBe('Someone Else <someone@example.com>');
  });

  it('commits a NEW (untracked) file exactly as an existing-file change, via git add of an explicit path', async () => {
    const repo = initRepo();
    writeRepoFile(repo, 'containers/react/src/brand-new-file.tsx', 'export const x = 1;\n');
    const result = await createFixBranch(repo, {
      baseRef: 'HEAD',
      branchName: 'wcag/T-3b-new',
      files: [{ path: 'containers/react/src/brand-new-file.tsx', linesChanged: 1 }],
      commitMessage: 'msg',
      scope: SCOPE,
    });
    expect(result.filesCommitted).toEqual(['containers/react/src/brand-new-file.tsx']);
  });
});

describe('createFixBranch — CRLF preservation', () => {
  it('commits a CRLF file byte-for-byte, unmangled by host git config', async () => {
    const repo = initRepo();
    const crlf = Buffer.from('line one\r\nline two\r\nline three\r\n', 'utf8');
    writeRepoFile(repo, 'containers/react/src/crlf.tsx', crlf);

    const result = await createFixBranch(repo, {
      baseRef: 'HEAD',
      branchName: 'wcag/T-4-crlf',
      files: [{ path: 'containers/react/src/crlf.tsx', linesChanged: 3 }],
      commitMessage: 'msg',
      scope: SCOPE,
    });

    const blob = showBlob(repo, result.commit, 'containers/react/src/crlf.tsx');
    expect(blob.equals(crlf)).toBe(true);
  });
});

describe('createFixBranch — typed refusals', () => {
  it('refuses when repoDir is not a git work tree at all', async () => {
    const dir = mkdtempSync(join(tmpdir(), 'wcag-scm-notgit-'));
    cleanupDirs.push(dir);
    await expect(
      createFixBranch(dir, {
        baseRef: 'HEAD',
        branchName: 'wcag/T-5-x',
        files: [{ path: 'a.tsx', linesChanged: 1 }],
        commitMessage: 'msg',
        scope: SCOPE,
      }),
    ).rejects.toBeInstanceOf(NotAGitWorkTreeError);
  });

  it('refuses an empty patch before running any git command', async () => {
    const repo = initRepo();
    await expect(
      createFixBranch(repo, { baseRef: 'HEAD', branchName: 'wcag/T-6-x', files: [], commitMessage: 'msg', scope: SCOPE }),
    ).rejects.toBeInstanceOf(EmptyPatchError);
    expect(branchExists(repo, 'wcag/T-6-x')).toBe(false);
  });

  it('refuses when a claimed patch file has no recorded change on disk', async () => {
    const repo = initRepo();
    await expect(
      createFixBranch(repo, {
        baseRef: 'HEAD',
        branchName: 'wcag/T-7-x',
        files: [{ path: 'containers/react/src/never-written.tsx', linesChanged: 1 }],
        commitMessage: 'msg',
        scope: SCOPE,
      }),
    ).rejects.toBeInstanceOf(PatchFilesMissingError);
    expect(branchExists(repo, 'wcag/T-7-x')).toBe(false);
  });

  it('refuses out-of-scope dirty files and creates no branch (out-of-scope dirty-tree detection)', async () => {
    const repo = initRepo();
    writeRepoFile(repo, 'containers/react/src/intended.tsx', 'x');
    writeRepoFile(repo, 'containers/react/src/unrelated.tsx', 'y'); // not named in patch.files

    const before = currentBranch(repo);
    let caught: unknown;
    try {
      await createFixBranch(repo, {
        baseRef: 'HEAD',
        branchName: 'wcag/T-8-x',
        files: [{ path: 'containers/react/src/intended.tsx', linesChanged: 1 }],
        commitMessage: 'msg',
        scope: SCOPE,
      });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(DirtyTreeOutOfScopeError);
    expect((caught as DirtyTreeOutOfScopeError).extraFiles).toEqual(['containers/react/src/unrelated.tsx']);
    expect(branchExists(repo, 'wcag/T-8-x')).toBe(false);
    expect(currentBranch(repo)).toBe(before);
  });

  it('refuses a scope violation via the real checkScope (imported, not reimplemented), and creates no branch', async () => {
    const repo = initRepo();
    writeRepoFile(repo, 'packages/a11y-verify/src/verdict.ts', 'x'); // outside allowedWritePaths

    let caught: unknown;
    try {
      await createFixBranch(repo, {
        baseRef: 'HEAD',
        branchName: 'wcag/T-9-x',
        files: [{ path: 'packages/a11y-verify/src/verdict.ts', linesChanged: 1 }],
        commitMessage: 'msg',
        scope: SCOPE,
      });
    } catch (err) {
      caught = err;
    }
    expect(caught).toBeInstanceOf(ScopeRefusedError);
    expect((caught as ScopeRefusedError).violations.length).toBeGreaterThan(0);
    expect(branchExists(repo, 'wcag/T-9-x')).toBe(false);
  });

  it('refuses when the branch already exists — deterministic naming means a re-run collides on purpose', async () => {
    const repo = initRepo();
    const original = currentBranch(repo);
    writeRepoFile(repo, 'containers/react/src/a.tsx', 'x');
    await createFixBranch(repo, {
      baseRef: 'HEAD',
      branchName: 'wcag/T-10-x',
      files: [{ path: 'containers/react/src/a.tsx', linesChanged: 1 }],
      commitMessage: 'msg',
      scope: SCOPE,
    });

    execGit(repo, ['checkout', '-q', original]);
    writeRepoFile(repo, 'containers/react/src/b.tsx', 'y');
    await expect(
      createFixBranch(repo, {
        baseRef: 'HEAD',
        branchName: 'wcag/T-10-x',
        files: [{ path: 'containers/react/src/b.tsx', linesChanged: 1 }],
        commitMessage: 'msg',
        scope: SCOPE,
      }),
    ).rejects.toBeInstanceOf(BranchAlreadyExistsError);
  });

  it('rejects a Windows/git-hostile branch name before running any git command', async () => {
    const repo = initRepo();
    writeRepoFile(repo, 'containers/react/src/a.tsx', 'x');
    await expect(
      createFixBranch(repo, {
        baseRef: 'HEAD',
        branchName: 'wcag/has space',
        files: [{ path: 'containers/react/src/a.tsx', linesChanged: 1 }],
        commitMessage: 'msg',
        scope: SCOPE,
      }),
    ).rejects.toThrow(/branch name/i);
    // Never even got to git: no such ref, work tree untouched.
    expect(branchExists(repo, 'wcag/has space')).toBe(false);
  });
});

describe('createFixBranch — never touches the stash', () => {
  it('leaves an unrelated stash entry alone entirely', async () => {
    const repo = initRepo();
    // Something the "user" stashed earlier, unrelated to this patch.
    writeRepoFile(repo, 'containers/react/src/existing.tsx', 'v1');
    execGit(repo, ['add', '--', 'containers/react/src/existing.tsx']);
    execGit(repo, ['commit', '-q', '-m', 'seed'], { 'user.name': 'seed', 'user.email': 'seed@example.com' });
    writeRepoFile(repo, 'containers/react/src/existing.tsx', 'v2-being-stashed');
    execGit(repo, ['stash', 'push', '-q', '-m', 'unrelated work']);
    const stashListBefore = execGit(repo, ['stash', 'list']);

    writeRepoFile(repo, 'containers/react/src/patched.tsx', 'x');
    await createFixBranch(repo, {
      baseRef: 'HEAD',
      branchName: 'wcag/T-11-x',
      files: [{ path: 'containers/react/src/patched.tsx', linesChanged: 1 }],
      commitMessage: 'msg',
      scope: SCOPE,
    });

    expect(execGit(repo, ['stash', 'list'])).toBe(stashListBefore);
  });
});

describe('createFixBranch — round 15 finding 3: a step after checkout -b must not strand the caller', () => {
  it('a failing pre-commit hook (husky/lint-staged) restores the original branch, leaves the created branch in place, and the error names both refs plus the restore outcome', async () => {
    const repo = initRepo();
    const before = currentBranch(repo);
    installFailingHook(repo, 'pre-commit');
    writeRepoFile(repo, 'containers/react/src/a.tsx', 'x');

    let caught: unknown;
    try {
      await createFixBranch(repo, {
        baseRef: 'HEAD',
        branchName: 'wcag/T-12-hook',
        files: [{ path: 'containers/react/src/a.tsx', linesChanged: 1 }],
        commitMessage: 'msg',
        scope: SCOPE,
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(PostCheckoutStepFailedError);
    const err = caught as PostCheckoutStepFailedError;
    expect(err.code).toBe('POST_CHECKOUT_STEP_FAILED');
    expect(err.branch).toBe('wcag/T-12-hook');
    expect(err.previousRef).toEqual({ kind: 'branch', name: before });
    expect(err.restored).toBe(true);
    expect(err.restoreError).toBeUndefined();
    // Both refs, named explicitly — never left for the reader to infer.
    expect(err.message).toContain('wcag/T-12-hook');
    expect(err.message).toContain(before);
    // States plainly that the restore worked, not just that something failed.
    expect(err.message).toMatch(/switched back/i);

    // The user is not stranded on the bot's branch...
    expect(currentBranch(repo)).toBe(before);
    // ...but the created branch is NOT deleted — it may hold staged evidence.
    expect(branchExists(repo, 'wcag/T-12-hook')).toBe(true);
  });

  it('when the restore ALSO fails, the error carries both failures verbatim (simulated via an injected runProcess)', async () => {
    const repo = initRepo();
    const before = currentBranch(repo);
    writeRepoFile(repo, 'containers/react/src/a.tsx', 'x');

    // Real git for everything except: (1) the commit, made to fail exactly
    // like a rejecting pre-commit hook would, and (2) the restore checkout
    // that follows it, made to fail too — the "restore also fails" branch
    // the real world produces via a dirty tree or a second concurrent
    // process, reproduced here by injection rather than by racing a real one.
    const run: RunProcess = async (cmd, args, opts) => {
      if (cmd === 'git' && args.includes('commit')) {
        return { code: 1, stdout: '', stderr: 'simulated pre-commit hook rejection' };
      }
      if (cmd === 'git' && args.includes('checkout') && !args.includes('-b')) {
        return { code: 1, stdout: '', stderr: 'simulated: local changes would be overwritten by checkout' };
      }
      return realRunProcess(cmd, args, opts);
    };

    let caught: unknown;
    try {
      await createFixBranch(repo, {
        baseRef: 'HEAD',
        branchName: 'wcag/T-13-hook-and-restore',
        files: [{ path: 'containers/react/src/a.tsx', linesChanged: 1 }],
        commitMessage: 'msg',
        scope: SCOPE,
        runProcess: run,
      });
    } catch (err) {
      caught = err;
    }

    expect(caught).toBeInstanceOf(PostCheckoutStepFailedError);
    const err = caught as PostCheckoutStepFailedError;
    expect(err.branch).toBe('wcag/T-13-hook-and-restore');
    expect(err.previousRef).toEqual({ kind: 'branch', name: before });
    expect(err.restored).toBe(false);
    expect(err.restoreError).toContain('local changes would be overwritten');
    // Both failures verbatim, not just the first one swallowing the second.
    expect(err.message).toContain('simulated pre-commit hook rejection');
    expect(err.message).toContain('local changes would be overwritten');
    expect(err.message).toContain('wcag/T-13-hook-and-restore');
    expect(err.message).toMatch(/ALSO failed/);

    // The restore really did fail — the work tree is still on the bot branch,
    // exactly what the error says, never a claim that outruns reality.
    expect(currentBranch(repo)).toBe('wcag/T-13-hook-and-restore');
    expect(branchExists(repo, 'wcag/T-13-hook-and-restore')).toBe(true);
  });

  it('the ordinary happy path is unaffected: previousRef is still returned, and no restore is attempted', async () => {
    const repo = initRepo();
    const before = currentBranch(repo);
    writeRepoFile(repo, 'containers/react/src/a.tsx', 'x');
    const result = await createFixBranch(repo, {
      baseRef: 'HEAD',
      branchName: 'wcag/T-14-happy',
      files: [{ path: 'containers/react/src/a.tsx', linesChanged: 1 }],
      commitMessage: 'msg',
      scope: SCOPE,
    });
    expect(result.previousRef).toEqual({ kind: 'branch', name: before });
    expect(currentBranch(repo)).toBe('wcag/T-14-happy');
  });
});

describe('createFixBranch — round 15 hardening A1: scope is checked against the SAME normalised paths that get staged', () => {
  it('a `..`-bearing path is refused by scope using its normalised form, never admitted on the raw string then staged', async () => {
    const repo = initRepo();
    // The raw path traverses out of containers/** entirely; on disk (and to
    // git) the file that actually changed is the normalised "evil.html" at
    // the repo root — writeRepoFile's own path.join collapses it exactly the
    // way the real filesystem would, so this is what a fixer reporting a
    // traversal-shaped path would really produce.
    writeRepoFile(repo, 'containers/x/../../evil.html', 'x');

    let caught: unknown;
    try {
      await createFixBranch(repo, {
        baseRef: 'HEAD',
        branchName: 'wcag/T-15-traversal',
        files: [{ path: 'containers/x/../../evil.html', linesChanged: 1 }],
        commitMessage: 'msg',
        scope: SCOPE, // allowedWritePaths: ['containers/**'] — "evil.html" at the root is not in it.
      });
    } catch (err) {
      caught = err;
    }

    // Refused — either by scope (normalised to "evil.html", outside
    // containers/**) or by PatchFilesMissingError, never silently admitted
    // and staged past both.
    const refusedAsExpected = caught instanceof ScopeRefusedError || caught instanceof PatchFilesMissingError;
    expect(refusedAsExpected).toBe(true);
    if (caught instanceof ScopeRefusedError) {
      // checkScope is called on the same normalised list `git add` would
      // stage, so the violation names the real, normalised location — never
      // the raw traversal string, and never silently admitted because the
      // raw string happened to start with 'containers/'.
      expect(caught.violations.some((v) => 'path' in v && v.path === 'evil.html')).toBe(true);
      expect(caught.reasons.join(' ')).not.toContain('..');
    }
    expect(branchExists(repo, 'wcag/T-15-traversal')).toBe(false);
  });
});
