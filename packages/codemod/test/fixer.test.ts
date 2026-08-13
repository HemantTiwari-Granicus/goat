import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createCodemodFixer } from '../src/fixer.js';
import { applyPatch, checkPatchScope } from '../src/patch.js';
import { makeSpec, SCOPE } from './spec-fixture.js';
import type { FixOutcome } from '../src/types.js';

/**
 * The injected fixer, end to end on a real tree.
 *
 * This is the interface Track A consumes: spec + resolved params in, a `Patch`
 * or a typed `Refusal` out, **and nothing written**. The write is `applyPatch`,
 * which the runner calls only after `checkScope` says yes.
 */

const SRC = 'containers/react/src/Nutshell.html';
const TEST = 'containers/test-ui/src/pages/Nutshell.ts';

const MARKUP = `<section id="t"><div class="nutshell">
  <div aria-label="record-title">Quarterly Review</div>
</div></section>`;

const SPEC_FILE = `import { Page } from '@playwright/test';
export const title = (page: Page) => page.locator('[aria-label="record-title"]');`;

const patched = (r: FixOutcome) => {
  if (!r.ok) throw new Error(`expected a patch, got ${r.kind}: ${r.reason}`);
  return r.patch;
};

describe('createCodemodFixer', () => {
  let repo: string;
  const fixer = createCodemodFixer();

  beforeEach(async () => {
    repo = await mkdtemp(join(tmpdir(), 'codemod-fixer-'));
    await mkdir(join(repo, 'containers/react/src'), { recursive: true });
    await mkdir(join(repo, 'containers/test-ui/src/pages'), { recursive: true });
    await writeFile(join(repo, SRC), MARKUP, 'utf8');
    await writeFile(join(repo, TEST), SPEC_FILE, 'utf8');
  });
  afterEach(async () => {
    await rm(repo, { recursive: true, force: true });
  });

  it('reads files, transforms, and reports a patch WITHOUT writing anything', async () => {
    const out = await fixer.fix({
      spec: makeSpec(),
      codemod: 'strip-generic-aria-label',
      params: { section: 't' },
      repoRoot: repo,
      files: [SRC],
    });
    const patch = patched(out);
    expect(patch.files.map((f) => f.path)).toEqual([SRC]);
    expect(patch.files[0]!.after).toContain('<div>Quarterly Review</div>');
    // The source on disk is untouched until applyPatch is called.
    expect(await readFile(join(repo, SRC), 'utf8')).toBe(MARKUP);
  });

  it('detects the test-selector co-change the same fix breaks — COMPLETENESS §4', async () => {
    const out = await fixer.fix({
      spec: makeSpec(),
      codemod: 'strip-generic-aria-label',
      params: { section: 't' },
      repoRoot: repo,
      files: [SRC],
    });
    const patch = patched(out);
    expect(patch.testHookUsages).toHaveLength(1);
    expect(patch.testHookUsages[0]!.path).toBe(TEST);
    expect(patch.testHookUsages[0]!.impact).toBe('breaks-selector');
    expect(patch.notes.join(' ')).toContain('MUST be updated in the same commit');
  });

  it('carries the house-style decision into the patch notes even when it is the fallback', async () => {
    const out = await fixer.fix({
      spec: makeSpec(),
      codemod: 'strip-generic-aria-label',
      params: { section: 't' },
      repoRoot: repo,
      files: [SRC],
    });
    expect(patched(out).notes.some((n) => n.startsWith('house style'))).toBe(true);
  });

  it('scope-check then apply: the two steps that must stay separate', async () => {
    const spec = makeSpec();
    const patch = patched(
      await fixer.fix({ spec, codemod: 'strip-generic-aria-label', params: { section: 't' }, repoRoot: repo, files: [SRC] }),
    );
    expect(checkPatchScope(spec.scope, patch).ok).toBe(true);
    const applied = await applyPatch(patch, { repoRoot: repo, scope: spec.scope });
    expect(applied.ok).toBe(true);
    expect(await readFile(join(repo, SRC), 'utf8')).toContain('<div>Quarterly Review</div>');
  });

  it('a patch outside the spec\'s boundary is refused at apply, and nothing lands', async () => {
    const narrow = makeSpec({
      scope: { allowedWritePaths: ['packages/**'], maxFilesChanged: 5, maxLinesChanged: 50 },
    });
    const patch = patched(
      await fixer.fix({ spec: narrow, codemod: 'strip-generic-aria-label', params: { section: 't' }, repoRoot: repo, files: [SRC] }),
    );
    expect(checkPatchScope(narrow.scope, patch).ok).toBe(false);
    const applied = await applyPatch(patch, { repoRoot: repo, scope: narrow.scope });
    expect(applied.ok).toBe(false);
    expect(await readFile(join(repo, SRC), 'utf8')).toBe(MARKUP);
  });

  it('refuses an unknown codemod rather than reporting nothing to do', async () => {
    const out = await fixer.fix({
      spec: makeSpec(),
      codemod: 'make-it-accessible',
      params: {},
      repoRoot: repo,
      files: [SRC],
    });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.kind).toBe('unknown-codemod');
  });

  it('refuses a spec whose content hash no longer matches — the fixer must not grade its own homework', async () => {
    const tampered = { ...makeSpec(), target: { selector: '#somewhere-else' } };
    const out = await fixer.fix({
      spec: tampered,
      codemod: 'strip-generic-aria-label',
      params: { section: 't' },
      repoRoot: repo,
      files: [SRC],
    });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.kind).toBe('spec-tampered');
  });

  it('refuses a candidate path that points outside the repo', async () => {
    const out = await fixer.fix({
      spec: makeSpec(),
      codemod: 'strip-generic-aria-label',
      params: { section: 't' },
      repoRoot: repo,
      files: ['../../etc/hosts'],
    });
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.kind).toBe('io-error');
  });

  it('advertises exactly the seventeen transforms', () => {
    // Pinned deliberately. `codemods` is what the MCP host and the CLI read to
    // decide what the bot can be asked for, so a transform added without a
    // decision to expose it should break a test rather than quietly widen the
    // surface. Eleven of these are Phase 4, each proven against the W3C ACT
    // corpus by eval/phase4/verify-transforms.mjs.
    expect(fixer.codemods).toEqual([
      'allow-viewport-zoom',
      'apply-roving-tabindex',
      'drop-broken-headers-attr',
      'focus-region-on-open',
      'hide-focusable-from-aria-hidden',
      'insert-skip-link',
      'name-card-icon-buttons',
      'name-toolbar-actions',
      'remove-meta-refresh',
      'restore-focus-indicator',
      'set-html-lang',
      'strengthen-text-contrast',
      'strip-aria-not-permitted',
      'strip-generic-aria-label',
      'strip-invalid-role',
      'strip-undefined-aria-attrs',
      'wire-existing-label',
    ]);
  });

  it('a second run over the applied patch refuses instead of claiming the same change twice', async () => {
    const spec = makeSpec();
    const first = patched(
      await fixer.fix({ spec, codemod: 'strip-generic-aria-label', params: { section: 't' }, repoRoot: repo, files: [SRC] }),
    );
    await applyPatch(first, { repoRoot: repo, scope: spec.scope });
    const second = await fixer.fix({
      spec,
      codemod: 'strip-generic-aria-label',
      params: { section: 't' },
      repoRoot: repo,
      files: [SRC],
    });
    expect(second.ok).toBe(false);
    if (!second.ok) expect(second.kind).toBe('target-not-found');
  });
});
