/**
 * `checkFreshness` against REAL temporary git repos (never a mock) — the
 * point of this suite is that the actual `git log <sha>.. -- <componentPath>`
 * command, run by a real subprocess, produces the right verdict. A mocked
 * `run` would only prove this module reads its own mock correctly.
 *
 * The one exception is `git-not-found`: every other suite in this workspace
 * already requires a real `git` binary on PATH (this repo has no way to run
 * `pnpm test` otherwise), so "git is genuinely absent from the machine" is
 * not a reachable real-world state to construct here. That one case runs a
 * REAL subprocess spawn — `realRunProcess` itself, unmocked — with `PATH`
 * overridden so the OS cannot resolve `git`, which exercises the identical
 * launch-failure code path a truly git-less machine would hit. See "what I
 * could not verify" in the session report for the honest gap this leaves.
 */
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { afterEach, describe, expect, it } from 'vitest';
import { checkDossierFreshness, checkFreshness } from '../src/freshness.js';
import { realRunProcess, type RunProcess } from '../src/process.js';
import type { ComponentDossier } from '../src/types.js';
import { commitFile, initRepo, removeFile, writeRepoFile } from './git-fixture.js';
import { validDossierInput } from './dossier-fixture.js';
import { parseDossier } from '../src/parse.js';

const cleanupDirs: string[] = [];
afterEach(() => {
  while (cleanupDirs.length) rmSync(cleanupDirs.pop() as string, { recursive: true, force: true });
});

function trackedTempDir(prefix: string): string {
  const dir = mkdtempSync(join(tmpdir(), prefix));
  cleanupDirs.push(dir);
  return dir;
}

describe('checkFreshness — fresh', () => {
  it('reports fresh when nothing has touched componentPath since derivedAtSha', async () => {
    const repo = initRepo();
    cleanupDirs.push(repo);
    writeRepoFile(repo, 'src/Tooltip.tsx', 'export const Tooltip = () => null;\n');
    const sha = commitFile(repo, 'src/Tooltip.tsx');

    const result = await checkFreshness({ repoCheckoutPath: repo, componentPath: 'src/Tooltip.tsx', derivedAtSha: sha });
    expect(result).toEqual({ state: 'fresh' });
  });

  it('stays fresh across commits that do not touch componentPath', async () => {
    const repo = initRepo();
    cleanupDirs.push(repo);
    writeRepoFile(repo, 'src/Tooltip.tsx', 'export const Tooltip = () => null;\n');
    const sha = commitFile(repo, 'src/Tooltip.tsx');
    writeRepoFile(repo, 'src/Unrelated.tsx', 'export const Unrelated = () => null;\n');
    commitFile(repo, 'src/Unrelated.tsx');

    const result = await checkFreshness({ repoCheckoutPath: repo, componentPath: 'src/Tooltip.tsx', derivedAtSha: sha });
    expect(result).toEqual({ state: 'fresh' });
  });

  it('normalises a Windows-style backslash componentPath before shelling out', async () => {
    const repo = initRepo();
    cleanupDirs.push(repo);
    writeRepoFile(repo, 'src/components/Tooltip.tsx', 'export const Tooltip = () => null;\n');
    const sha = commitFile(repo, 'src/components/Tooltip.tsx');

    const result = await checkFreshness({
      repoCheckoutPath: repo,
      componentPath: 'src\\components\\Tooltip.tsx',
      derivedAtSha: sha,
    });
    expect(result).toEqual({ state: 'fresh' });
  });
});

describe('checkFreshness — stale', () => {
  it('reports stale when componentPath changed after derivedAtSha', async () => {
    const repo = initRepo();
    cleanupDirs.push(repo);
    writeRepoFile(repo, 'src/Tooltip.tsx', 'export const Tooltip = () => null;\n');
    const sha = commitFile(repo, 'src/Tooltip.tsx');
    writeRepoFile(repo, 'src/Tooltip.tsx', 'export const Tooltip = () => <div />;\n');
    commitFile(repo, 'src/Tooltip.tsx', 'edit tooltip');

    const result = await checkFreshness({ repoCheckoutPath: repo, componentPath: 'src/Tooltip.tsx', derivedAtSha: sha });
    expect(result).toEqual({ state: 'stale', changedCommits: 1 });
  });

  it('counts multiple commits touching componentPath', async () => {
    const repo = initRepo();
    cleanupDirs.push(repo);
    writeRepoFile(repo, 'src/Tooltip.tsx', 'v1');
    const sha = commitFile(repo, 'src/Tooltip.tsx');
    writeRepoFile(repo, 'src/Tooltip.tsx', 'v2');
    commitFile(repo, 'src/Tooltip.tsx', 'edit 1');
    writeRepoFile(repo, 'src/Tooltip.tsx', 'v3');
    commitFile(repo, 'src/Tooltip.tsx', 'edit 2');

    const result = await checkFreshness({ repoCheckoutPath: repo, componentPath: 'src/Tooltip.tsx', derivedAtSha: sha });
    expect(result).toEqual({ state: 'stale', changedCommits: 2 });
  });

  it('reports stale (never path-gone) when componentPath existed at derivedAtSha and was deleted afterwards', async () => {
    // This is the case that proves the git-log semantics were understood
    // correctly: a path that existed at derivedAtSha and was later removed is
    // a CHANGE (git log still shows the deleting commit), not the same
    // "undeterminable" bucket as a path that never existed at derivedAtSha at
    // all (the next test).
    const repo = initRepo();
    cleanupDirs.push(repo);
    writeRepoFile(repo, 'src/Tooltip.tsx', 'export const Tooltip = () => null;\n');
    const sha = commitFile(repo, 'src/Tooltip.tsx');
    removeFile(repo, 'src/Tooltip.tsx');

    const result = await checkFreshness({ repoCheckoutPath: repo, componentPath: 'src/Tooltip.tsx', derivedAtSha: sha });
    expect(result).toEqual({ state: 'stale', changedCommits: 1 });
  });
});

describe('checkFreshness — undeterminable, never silently "fresh"', () => {
  it('sha-unknown-to-repo: a SHA-shaped but non-existent commit', async () => {
    const repo = initRepo();
    cleanupDirs.push(repo);
    writeRepoFile(repo, 'src/Tooltip.tsx', 'x');
    commitFile(repo, 'src/Tooltip.tsx');

    const bogusSha = '0123456789abcdef0123456789abcdef01234567'.slice(0, 40);
    const result = await checkFreshness({
      repoCheckoutPath: repo,
      componentPath: 'src/Tooltip.tsx',
      derivedAtSha: bogusSha,
    });
    expect(result.state).toBe('undeterminable');
    expect(result).toMatchObject({ state: 'undeterminable', reason: 'sha-unknown-to-repo' });
  });

  it('sha-unknown-to-repo: a value that is not SHA-shaped at all (never reaches git)', async () => {
    const repo = initRepo();
    cleanupDirs.push(repo);
    writeRepoFile(repo, 'src/Tooltip.tsx', 'x');
    commitFile(repo, 'src/Tooltip.tsx');

    const result = await checkFreshness({
      repoCheckoutPath: repo,
      componentPath: 'src/Tooltip.tsx',
      derivedAtSha: 'HEAD~1',
    });
    expect(result).toMatchObject({ state: 'undeterminable', reason: 'sha-unknown-to-repo' });
  });

  it('path-gone: componentPath never existed at derivedAtSha', async () => {
    const repo = initRepo();
    cleanupDirs.push(repo);
    writeRepoFile(repo, 'src/Tooltip.tsx', 'x');
    const sha = commitFile(repo, 'src/Tooltip.tsx');

    const result = await checkFreshness({
      repoCheckoutPath: repo,
      componentPath: 'src/NeverExisted.tsx',
      derivedAtSha: sha,
    });
    expect(result).toMatchObject({ state: 'undeterminable', reason: 'path-gone' });
  });

  it('not-a-git-repo: a real directory that is not a git working tree', async () => {
    const plainDir = trackedTempDir('wcag-dossier-plain-');

    const result = await checkFreshness({
      repoCheckoutPath: plainDir,
      componentPath: 'src/Tooltip.tsx',
      derivedAtSha: 'a'.repeat(40),
    });
    expect(result).toMatchObject({ state: 'undeterminable', reason: 'not-a-git-repo' });
  });

  it('not-a-git-repo: repoCheckoutPath does not exist on disk', async () => {
    const result = await checkFreshness({
      repoCheckoutPath: join(tmpdir(), 'wcag-dossier-does-not-exist-xyz'),
      componentPath: 'src/Tooltip.tsx',
      derivedAtSha: 'a'.repeat(40),
    });
    expect(result).toMatchObject({ state: 'undeterminable', reason: 'not-a-git-repo' });
  });

  it('git-not-found: git cannot be launched (real spawn, PATH overridden so the OS cannot resolve it)', async () => {
    const repo = initRepo();
    cleanupDirs.push(repo);
    writeRepoFile(repo, 'src/Tooltip.tsx', 'x');
    const sha = commitFile(repo, 'src/Tooltip.tsx');

    const gitLessRun: RunProcess = (cmd, args, opts) =>
      realRunProcess(cmd, args, { ...opts, env: { PATH: '' } });

    const result = await checkFreshness({
      repoCheckoutPath: repo,
      componentPath: 'src/Tooltip.tsx',
      derivedAtSha: sha,
      run: gitLessRun,
    });
    expect(result).toMatchObject({ state: 'undeterminable', reason: 'git-not-found' });
  });

  it('never reports "fresh" from a `run` that always fails to launch', async () => {
    // A guard against the exact failure mode the ticket calls out: an errored
    // check must never collapse into "fresh".
    const alwaysFailRun: RunProcess = async () => ({ code: null, stdout: '', stderr: 'simulated launch failure' });
    const result = await checkFreshness({
      repoCheckoutPath: '/does/not/matter',
      componentPath: 'src/Tooltip.tsx',
      derivedAtSha: 'a'.repeat(40),
      run: alwaysFailRun,
    });
    expect(result.state).not.toBe('fresh');
    expect(result.state).toBe('undeterminable');
  });
});

describe('checkDossierFreshness', () => {
  it('reads componentPath/derivedAtSha off a parsed ComponentDossier', async () => {
    const repo = initRepo();
    cleanupDirs.push(repo);
    writeRepoFile(repo, 'src/components/Tooltip.tsx', 'x');
    const sha = commitFile(repo, 'src/components/Tooltip.tsx');

    const parsed = parseDossier({
      ...validDossierInput(),
      componentPath: 'src/components/Tooltip.tsx',
      derivedAtSha: sha,
    });
    expect(parsed.ok).toBe(true);
    const dossier = (parsed as { ok: true; dossier: ComponentDossier }).dossier;

    const result = await checkDossierFreshness(dossier, repo);
    expect(result).toEqual({ state: 'fresh' });
  });

  it('does not treat dossier.repoRoot as the local checkout path', async () => {
    // dossier.repoRoot is documented as an IDENTIFIER, not necessarily a real
    // local path (it is "sv-mosaic" in the fixture, which does not exist on
    // disk) — checkDossierFreshness must use the explicit second argument.
    const repo = initRepo();
    cleanupDirs.push(repo);
    writeRepoFile(repo, 'src/components/Tooltip.tsx', 'x');
    const sha = commitFile(repo, 'src/components/Tooltip.tsx');

    const parsed = parseDossier({ ...validDossierInput(), derivedAtSha: sha });
    expect(parsed.ok).toBe(true);
    const dossier = (parsed as { ok: true; dossier: ComponentDossier }).dossier;
    expect(dossier.repoRoot).toBe('sv-mosaic');

    const result = await checkDossierFreshness(dossier, repo);
    expect(result).toEqual({ state: 'fresh' });
  });
});
