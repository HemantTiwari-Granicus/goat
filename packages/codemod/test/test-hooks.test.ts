import { describe, it, expect } from 'vitest';
import { mkdtemp, mkdir, writeFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { detectTestHooks, discoverTestFiles, looksLikeTestFile } from '../src/test-hooks.js';
import type { AttributeChange, SourceFile } from '../src/types.js';

/**
 * COMPLETENESS §4: **5 of 10 real fixes had to update Playwright selectors in
 * lockstep.** A bot that changes an `aria-label` a test selects by turns CI red,
 * and the PR is rejected regardless of the oracle's verdict. No gate can see it:
 * the page is more accessible, every assertion passes, and the build fails.
 */

const change = (over: Partial<AttributeChange> = {}): AttributeChange => ({
  path: 'containers/react/src/X.tsx',
  op: 'remove',
  name: 'aria-label',
  value: 'record-title',
  element: '<div aria-label="record-title">',
  ...over,
});

const spec = (text: string): SourceFile[] => [{ path: 'containers/test-ui/src/pages/Nutshell.ts', text }];

describe('detectTestHooks', () => {
  it('finds the DMSMVR-4209 case: an attribute selector on the value being removed', () => {
    const scan = detectTestHooks(spec(`const t = page.locator('[aria-label="record-title"]');`), [change()]);
    expect(scan.usages).toHaveLength(1);
    expect(scan.usages[0]!.shape).toBe('[aria-label=…]');
    expect(scan.usages[0]!.impact).toBe('breaks-selector');
    expect(scan.note).toContain('MUST be updated in the same commit');
  });

  it('finds the name-based idioms too', () => {
    const scan = detectTestHooks(spec(`page.getByLabel('record-title').click();`), [change()]);
    expect(scan.usages[0]!.shape).toBe('getByLabel');
  });

  it('does not match prose that merely contains the word', () => {
    const scan = detectTestHooks(spec(`await expect(page).toHaveTitle('the record-title of the page is fine');`), [
      change({ value: 'record' }),
    ]);
    expect(scan.usages).toHaveLength(0);
  });

  it('does not report a comment — a comment cannot break a build', () => {
    const scan = detectTestHooks(spec(`// the hook is '[aria-label="record-title"]', do not remove\nconst x = 1;`), [
      change(),
    ]);
    expect(scan.usages).toHaveLength(0);
  });

  it('distinguishes "nothing found" from "nothing looked at"', () => {
    // The oracle's own rule, one layer up: "I could not look" is never a pass.
    // A report that renders an empty scan and a clean scan alike claims safety
    // it never established.
    expect(detectTestHooks([], [change()]).note).toContain('UNKNOWN, not clear');
    expect(detectTestHooks(spec('const x = 1;'), [change()]).note).toContain('no test selector');
  });

  it('flags an ADDED name a test already selects by, as ambiguity rather than breakage', () => {
    const scan = detectTestHooks(spec(`page.getByRole('button', { name: 'Restore' });`), [
      change({ op: 'add', value: 'Restore', name: 'aria-label' }),
    ]);
    expect(scan.usages[0]!.impact).toBe('may-add-match');
    expect(scan.note).toContain('ambiguous');
  });

  it('does not flag an added value that is only a plain string, not a name-based selector', () => {
    const scan = detectTestHooks(spec(`const label = 'Restore';`), [change({ op: 'add', value: 'Restore' })]);
    expect(scan.usages).toHaveLength(0);
  });
});

describe('discoverTestFiles', () => {
  it('recognises both spec-suffixed files and files under a test directory', () => {
    expect(looksLikeTestFile('containers/react/src/a.spec.ts')).toBe(true);
    expect(looksLikeTestFile('containers/test-ui/src/pages/Nutshell.ts')).toBe(true);
    expect(looksLikeTestFile('containers/react/src/Nutshell.tsx')).toBe(false);
    expect(looksLikeTestFile('containers/test-ui/README.md')).toBe(false);
  });

  it('walks a repo deterministically and skips node_modules', async () => {
    const repo = await mkdtemp(join(tmpdir(), 'codemod-walk-'));
    try {
      await mkdir(join(repo, 'containers/test-ui/src'), { recursive: true });
      await mkdir(join(repo, 'node_modules/pkg/test'), { recursive: true });
      await writeFile(join(repo, 'containers/test-ui/src/b.ts'), 'x', 'utf8');
      await writeFile(join(repo, 'containers/a.spec.ts'), 'x', 'utf8');
      await writeFile(join(repo, 'node_modules/pkg/test/c.ts'), 'x', 'utf8');

      const found = await discoverTestFiles(repo);
      expect(found.paths).toEqual(['containers/a.spec.ts', 'containers/test-ui/src/b.ts']);
      expect(found.truncated).toBe(false);
    } finally {
      await rm(repo, { recursive: true, force: true });
    }
  });
});
