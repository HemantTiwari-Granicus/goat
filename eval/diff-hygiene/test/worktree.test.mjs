import { execFileSync } from 'node:child_process';
import { mkdtempSync, mkdirSync, writeFileSync } from 'node:fs';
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

afterEach(() => {
  vi.restoreAllMocks();
});

describe('--worktree', () => {
  it('parses as a flag and rejects an explicit head', () => {
    expect(parseArgs(['--repo', '/tmp/repo', '--base', 'main', '--worktree'])).toMatchObject({
      repo: '/tmp/repo',
      base: 'main',
      worktree: true,
    });
    expect(() => parseArgs(['--repo', '/tmp/repo', '--base', 'main', '--head', 'topic', '--worktree']))
      .toThrow('--worktree cannot be combined with --head');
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
});
