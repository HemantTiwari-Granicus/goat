import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, readFileSync, symlinkSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { tmpdir } from 'node:os';
import { afterEach, describe, expect, it, vi } from 'vitest';

import { main, parseArgs } from '../../../scripts/check-diff-hygiene.mjs';

function git(repo, ...args) {
  return execFileSync('git', ['-C', repo, ...args], { encoding: 'utf8' });
}

function repository() {
  const repo = mkdtempSync(join(tmpdir(), 'diff-hygiene-worktree-'));
  git(repo, 'init', '--quiet');
  git(repo, 'config', 'user.email', 'test@example.com');
  git(repo, 'config', 'user.name', 'Test');
  mkdirSync(join(repo, 'src'));
  writeFileSync(join(repo, 'src', 'component.tsx'), 'export const value = 1;\r\n');
  git(repo, 'add', '-A');
  git(repo, 'commit', '--quiet', '-m', 'baseline');
  return repo;
}

function report(repo, ...args) {
  const path = join(repo, '.git', 'hygiene-report.json');
  vi.spyOn(process.stdout, 'write').mockImplementation(() => true);
  const exit = main(['--repo', repo, '--base', 'HEAD', ...args, '--json', path]);
  return { exit, data: JSON.parse(readFileSync(path, 'utf8')) };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe('--worktree', () => {
  it('rejects an untracked editor artifact in the disk candidate', () => {
    const repo = repository();
    writeFileSync(join(repo, 'src/component.tsx-e'), 'backup\n');
    const { exit, data } = report(repo, '--worktree');
    expect(exit).toBe(1);
    expect(data.artifacts.examined).toBe(1);
  });

  it('does not classify a staged rename as a new artifact', () => {
    const repo = repository();
    git(repo, 'mv', 'src/component.tsx', 'src/component.tsx-e');
    const { exit, data } = report(repo, '--worktree');
    expect(exit).toBe(0);
    expect(data.artifacts.examined).toBe(0);
  });

  it('parses as a flag and rejects an explicit head', () => {
    expect(parseArgs(['--repo', '/tmp/repo', '--base', 'main', '--worktree'])).toMatchObject({
      repo: '/tmp/repo',
      base: 'main',
      worktree: true,
    });
    expect(() => parseArgs(['--repo', '/tmp/repo', '--base', 'main', '--head', 'topic', '--worktree']))
      .toThrow('--worktree cannot be combined with --head');
    expect(parseArgs(['--repo', '/tmp/repo', '--base', 'main', '--head', 'HEAD']).head).toBe('HEAD');
    for (const flags of [['--head', 'HEAD', '--worktree'], ['--worktree', '--head', 'HEAD']]) {
      expect(() => parseArgs(['--repo', '/tmp/repo', '--base', 'main', ...flags]))
        .toThrow('--worktree cannot be combined with --head');
    }
  });

  it('finds line-ending churn before the change is committed', () => {
    const repo = repository();
    writeFileSync(join(repo, 'src', 'component.tsx'), 'export const value = 2;\n');
    const output = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((text) => {
      output.push(String(text));
      return true;
    });

    expect(main(['--repo', repo, '--base', 'HEAD', '--worktree'])).toBe(1);
    expect(output.join('')).toContain('crlf -> lf   src/component.tsx');
    expect(output.join('')).toContain('HEAD -> worktree');
  });

  it('includes untracked source in the report', () => {
    const repo = repository();
    writeFileSync(join(repo, 'src', 'new.tsx'), '// added before commit\nexport const added = true;\n');
    const output = [];
    vi.spyOn(process.stdout, 'write').mockImplementation((text) => {
      output.push(String(text));
      return true;
    });

    expect(main(['--repo', repo, '--base', 'HEAD', '--worktree'])).toBe(0);
    expect(output.join('')).toContain('1 file(s) changed (1 source)');
    expect(output.join('')).toContain('comments — 1 added comment line(s)');
  });

  it('reads exact untracked and tracked names containing quotes, tabs, newlines, and Unicode', () => {
    const repo = repository();
    const tracked = 'src/tracked\n"tab\t.tsx';
    const names = ['src/line\nbreak.tsx', 'src/quote"tab\t.tsx', 'src/café.tsx'];
    writeFileSync(join(repo, tracked), 'export const before = true;\n');
    git(repo, 'add', '-A');
    git(repo, 'commit', '--quiet', '-m', 'tracked unusual name');
    writeFileSync(join(repo, tracked), '// tracked\nexport const after = true;\n');
    for (const name of names) writeFileSync(join(repo, name), '// new\n');

    const { exit, data } = report(repo, '--worktree');
    expect(exit).toBe(0);
    expect(data.files).toEqual(expect.arrayContaining([tracked, ...names]));
    expect(data.files).toHaveLength(4);
    expect(data.comments.commentLines).toHaveLength(4);
    expect(data.withWs).toEqual({ added: 5, removed: 1, total: 6 });
  });

  it('treats Git pathspec syntax in a filename literally', () => {
    const repo = repository();
    writeFileSync(join(repo, ':(glob)*.ts'), 'export const special = 1;\n');
    writeFileSync(join(repo, 'normal.ts'), 'export const normal = 1;\n');
    git(repo, 'add', '-A');
    git(repo, 'commit', '--quiet', '-m', 'pathspec baseline');
    writeFileSync(join(repo, ':(glob)*.ts'), '// special\nexport const special = 2;\n');
    writeFileSync(join(repo, 'normal.ts'), '// normal\nexport const normal = 2;\n');

    const { exit, data } = report(repo, '--worktree');
    expect(exit).toBe(0);
    expect(data.files).toEqual(expect.arrayContaining([':(glob)*.ts', 'normal.ts']));
    expect(data.comments.commentLines).toEqual(expect.arrayContaining([
      { path: ':(glob)*.ts', line: '// special' },
      { path: 'normal.ts', line: '// normal' },
    ]));
    expect(data.comments.commentLines).toHaveLength(2);
  });

  it('uses final disk content when staged and unstaged edits differ', () => {
    const repo = repository();
    writeFileSync(join(repo, 'src/component.tsx'), 'export const value = 2;\r\n');
    git(repo, 'add', 'src/component.tsx');
    writeFileSync(join(repo, 'src/component.tsx'), '// latest\r\nexport const value = 3;\r\n');

    const { exit, data } = report(repo, '--worktree');
    expect(exit).toBe(0);
    expect(data.files).toEqual(['src/component.tsx']);
    expect(data.comments.commentLines).toEqual([{ path: 'src/component.tsx', line: '// latest' }]);
    expect(data.withWs).toEqual({ added: 2, removed: 1, total: 3 });
  });

  it('treats an identical recreated staged deletion as no change', () => {
    const repo = repository();
    const original = readFileSync(join(repo, 'src/component.tsx'));
    git(repo, 'rm', '--quiet', 'src/component.tsx');
    mkdirSync(join(repo, 'src'));
    writeFileSync(join(repo, 'src/component.tsx'), original);

    const { exit, data } = report(repo, '--worktree');
    expect(exit).toBe(0);
    expect(data.files).toEqual([]);
    expect(data.withWs.total).toBe(0);
    expect(data.comments.commentLines).toEqual([]);
  });

  it('compares an edited recreated staged deletion with the base once', () => {
    const repo = repository();
    git(repo, 'rm', '--quiet', 'src/component.tsx');
    mkdirSync(join(repo, 'src'));
    writeFileSync(join(repo, 'src/component.tsx'), '// replacement\r\nexport const value = 2;\r\n');

    const { exit, data } = report(repo, '--worktree');
    expect(exit).toBe(0);
    expect(data.files).toEqual(['src/component.tsx']);
    expect(data.withWs).toEqual({ added: 2, removed: 1, total: 3 });
    expect(data.comments.commentLines).toEqual([{ path: 'src/component.tsx', line: '// replacement' }]);
  });

  it('reads a symlink target path rather than the target file outside the repo', () => {
    const repo = repository();
    const outside = join(mkdtempSync(join(tmpdir(), 'diff-hygiene-target-')), 'target.tsx');
    writeFileSync(outside, '// outside\n'.repeat(12));
    symlinkSync(outside, join(repo, 'src/link.tsx'));

    const { exit, data } = report(repo, '--worktree');
    expect(exit).toBe(0);
    expect(data.files).toEqual(['src/link.tsx']);
    expect(data.withWs.added).toBe(1);
    expect(data.comments.commentLines).toEqual([]);
  });

  it('does not follow a replaced parent directory symlink outside the repo', () => {
    const repo = repository();
    const outside = mkdtempSync(join(tmpdir(), 'diff-hygiene-target-dir-'));
    writeFileSync(join(outside, 'component.tsx'), '// outside\r\n');
    git(repo, 'rm', '--quiet', '-r', 'src');
    symlinkSync(outside, join(repo, 'src'));

    const { exit, data } = report(repo, '--worktree');
    expect(exit).toBe(0);
    expect(data.files).toEqual(expect.arrayContaining(['src', 'src/component.tsx']));
    expect(data.churn.findings).toEqual([]);
    expect(data.comments.commentLines).toEqual([]);
  });

  it('excludes ignored files and treats binary untracked files as binary', () => {
    const repo = repository();
    writeFileSync(join(repo, '.gitignore'), 'src/ignored.tsx\n');
    git(repo, 'add', '.gitignore');
    git(repo, 'commit', '--quiet', '-m', 'ignore fixture');
    writeFileSync(join(repo, 'src/ignored.tsx'), '// ignored\n');
    writeFileSync(join(repo, 'src/binary.tsx'), Buffer.from([0, 10, 255]));

    const { exit, data } = report(repo, '--worktree');
    expect(exit).toBe(0);
    expect(data.files).toEqual(['src/binary.tsx']);
    expect(data.withWs.total).toBe(0);
    expect(data.comments.commentLines).toEqual([]);
  });

  it('preserves a pure staged rename and a pure committed rename', () => {
    const repo = repository();
    git(repo, 'mv', 'src/component.tsx', 'src/renamed.tsx');
    const staged = report(repo, '--worktree');
    expect(staged.exit).toBe(0);
    expect(staged.data.files).toEqual(['src/renamed.tsx']);
    expect(staged.data.withWs.total).toBe(0);
    expect(staged.data.comments.commentLines).toEqual([]);

    git(repo, 'commit', '--quiet', '-m', 'rename');
    const committed = report(repo, '--base', 'HEAD~1', '--head', 'HEAD');
    expect(committed.exit).toBe(0);
    expect(committed.data.files).toEqual(['src/renamed.tsx']);
    expect(committed.data.withWs.total).toBe(0);
    expect(committed.data.comments.commentLines).toEqual([]);
  });

  it('treats a staged rename with a recreated source as a disk copy', () => {
    const repo = repository();
    writeFileSync(join(repo, 'src/component.tsx'), '// original\r\nexport const value = 1;\r\n');
    git(repo, 'add', '-A');
    git(repo, 'commit', '--quiet', '-m', 'source with comment');
    git(repo, 'mv', 'src/component.tsx', 'src/renamed.tsx');
    writeFileSync(join(repo, 'src/component.tsx'), '// original\r\nexport const value = 1;\r\n');

    const { exit, data } = report(repo, '--worktree');
    expect(exit).toBe(0);
    expect(data.files).toEqual(['src/renamed.tsx']);
    expect(data.withWs).toEqual({ added: 2, removed: 0, total: 2 });
    expect(data.comments.commentLines).toEqual([{ path: 'src/renamed.tsx', line: '// original' }]);

    writeFileSync(join(repo, 'src/component.tsx'), '// changed\r\nexport const value = 1;\r\n');
    const edited = report(repo, '--worktree');
    expect(edited.exit).toBe(0);
    expect(edited.data.files).toEqual(expect.arrayContaining(['src/component.tsx', 'src/renamed.tsx']));
    expect(edited.data.withWs).toEqual({ added: 3, removed: 1, total: 4 });
    expect(edited.data.comments.commentLines).toEqual(expect.arrayContaining([
      { path: 'src/component.tsx', line: '// changed' },
      { path: 'src/renamed.tsx', line: '// original' },
    ]));
  });

  it('compares line endings against the original path after a rename', () => {
    const repo = repository();
    git(repo, 'mv', 'src/component.tsx', 'src/renamed.tsx');
    writeFileSync(join(repo, 'src/renamed.tsx'), 'export const value = 1;\n');

    const { exit, data } = report(repo, '--worktree');
    expect(exit).toBe(1);
    expect(data.churn.findings).toEqual([{ path: 'src/renamed.tsx', from: 'crlf', to: 'lf' }]);
  });

  it('keeps ref comparisons accurate for quoted paths and CRLF comments', () => {
    const repo = repository();
    const path = 'src/ref\n"tab\t.tsx';
    writeFileSync(join(repo, path), 'export const value = 1;\r\n');
    git(repo, 'add', '-A');
    git(repo, 'commit', '--quiet', '-m', 'ref baseline');
    writeFileSync(join(repo, path), '// added\r\nexport const value = 2;\r\n');
    git(repo, 'add', '-A');
    git(repo, 'commit', '--quiet', '-m', 'ref candidate');

    const { exit, data } = report(repo, '--base', 'HEAD~1', '--head', 'HEAD');
    expect(exit).toBe(0);
    expect(data.files).toEqual([path]);
    expect(data.withWs).toEqual({ added: 2, removed: 1, total: 3 });
    expect(data.comments.commentLines).toEqual([{ path, line: '// added' }]);
  });
});
