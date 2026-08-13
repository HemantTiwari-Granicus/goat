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
  ScopeRefusedError,
} from '../src/errors.js';
import { createFixBranch } from '../src/git.js';
import { DEFAULT_COMMIT_IDENTITY, type Scope } from '../src/types.js';
import { branchExists, currentBranch, execGit, headCommit, initRepo, showBlob, writeRepoFile } from './git-fixture.js';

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
