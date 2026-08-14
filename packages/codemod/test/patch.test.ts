import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { DEFAULT_DENIED_WRITE_PATHS, type Scope } from '@wcag-bot/assertion-spec';
import { applyPatch, buildPatch, checkPatchScope, describePatch, revertPatch } from '../src/patch.js';
import { diffLines } from '../src/diff.js';
import { toRepoRelative } from '../src/paths.js';
import { measureHouseStyle } from '../src/house-style.js';
import type { Patch } from '../src/types.js';

/**
 * A patch is data, and applying it is a separate decision.
 *
 * PHASE5 §0 puts `checkScope` at step 8 and the write at step 7→9, which only
 * means something if producing a patch and landing one are different calls.
 * These tests are what keeps them different.
 */

const style = measureHouseStyle([]);
const SCOPE: Scope = { allowedWritePaths: ['containers/**'], maxFilesChanged: 5, maxLinesChanged: 50 };

const patchOf = (edits: { path: string; before: string; after: string }[], changes = ['did a thing']): Patch => {
  const r = buildPatch({ codemod: 't', specId: 'spec-1', edits, changes, houseStyle: style });
  if (!r.ok) throw new Error(`expected a patch: ${r.reason}`);
  return r.patch;
};

describe('buildPatch — the structural backstop under every transform', () => {
  it('reports paths, before/after, hunks and line counts as inspectable data', () => {
    const patch = patchOf([{ path: 'containers/a.html', before: 'one\ntwo\nthree\n', after: 'one\nTWO\nthree\n' }]);
    const file = patch.files[0]!;
    expect(file.path).toBe('containers/a.html');
    expect(file.linesAdded).toBe(1);
    expect(file.linesRemoved).toBe(1);
    expect(file.linesChanged).toBe(2);
    expect(file.hunks).toEqual([
      { beforeStart: 2, beforeLines: ['two'], afterStart: 2, afterLines: ['TWO'] },
    ]);
    expect(describePatch(patch)).toContain('+1 -1');
  });

  it('REFUSES a patch that claims a change and produces no diff', () => {
    // Round 6, the DMSMVR-4196 shape: a transform appended `tabindex` to an
    // element that already had one, the parser silently discarded the
    // duplicate, and the change log said it had been made. Every transform
    // guards its own version of this; they are all fallible, so the patch
    // builder verifies the claim against the actual bytes.
    const r = buildPatch({
      codemod: 't',
      specId: 's',
      edits: [{ path: 'containers/a.html', before: 'same', after: 'same' }],
      changes: ['made #main focusable with role="main"'],
      houseStyle: style,
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.kind).toBe('no-change');
    expect(r.evidence.join(' ')).toContain('made #main focusable');
  });

  it('drops a no-op file from a multi-file patch rather than inflating the file count', () => {
    const patch = patchOf([
      { path: 'containers/a.html', before: 'x', after: 'y' },
      { path: 'containers/b.html', before: 'z', after: 'z' },
    ]);
    expect(patch.files.map((f) => f.path)).toEqual(['containers/a.html']);
    expect(patch.notes.join(' ')).toContain('containers/b.html');
  });

  it('drops a whitespace-only hunk beside a real edit; linesChanged counts the real edit only', () => {
    // Exit criterion: mixed patch. The inert hunk must not inflate linesChanged,
    // and the emitted after must not carry the whitespace corruption.
    const before = ['keep', '  indent-me', 'change-me', 'tail'].join('\n');
    const after = ['keep', '    indent-me', 'CHANGED', 'tail'].join('\n');
    const patch = patchOf([{ path: 'containers/a.html', before, after }], ['rename change-me']);
    const file = patch.files[0]!;
    expect(file.after).toBe(['keep', '  indent-me', 'CHANGED', 'tail'].join('\n'));
    expect(file.after).not.toContain('    indent-me');
    expect(file.linesChanged).toBe(2);
    expect(file.hunks).toHaveLength(1);
    expect(file.hunks[0]).toEqual({
      beforeStart: 3,
      beforeLines: ['change-me'],
      afterStart: 3,
      afterLines: ['CHANGED'],
    });
    expect(patch.notes.join(' ')).toMatch(/whitespace-only hunk/);
  });

  it('REFUSES a whitespace-only entire patch — it cannot reach PR-READY', () => {
    // Exit criterion: no semantic edit at all. Distinct from no-change so the
    // escalation names corruption rather than "produced nothing".
    const before = ['alpha', '  beta', 'gamma'].join('\n');
    const after = ['alpha', '    beta', 'gamma'].join('\n');
    const r = buildPatch({
      codemod: 't',
      specId: 's',
      edits: [{ path: 'containers/a.html', before, after }],
      changes: ['fixed the indent'],
      houseStyle: style,
    });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.kind).toBe('whitespace-only');
    expect(r.evidence.join(' ')).toContain('whitespace-only: containers/a.html');
    expect(r.evidence.join(' ')).toContain('claimed: fixed the indent');
    expect(r.reason).toMatch(/cannot reach PR-READY/i);
  });

  it('still distinguishes byte-identical no-change from whitespace-only', () => {
    const r = buildPatch({
      codemod: 't',
      specId: 's',
      edits: [{ path: 'containers/a.html', before: 'same', after: 'same' }],
      changes: ['claimed'],
      houseStyle: style,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.kind).toBe('no-change');
  });

  it('refuses a path that escapes the repository rather than silently rewriting it', () => {
    // `../../etc/hosts` normalises to `etc/hosts` for glob matching. Collapsing
    // it would turn "outside the repo" into a different file INSIDE it, which
    // is worse than an escalation.
    const r = buildPatch({
      codemod: 't',
      specId: 's',
      edits: [{ path: '../../etc/hosts', before: 'a', after: 'b' }],
      changes: ['x'],
      houseStyle: style,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain('escapes the repository root');
  });

  it('refuses two edits to the same file rather than letting one win', () => {
    const r = buildPatch({
      codemod: 't',
      specId: 's',
      edits: [
        { path: 'containers/a.html', before: 'x', after: 'y' },
        { path: './containers/a.html', before: 'x', after: 'z' },
      ],
      changes: ['x'],
      houseStyle: style,
    });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.reason).toContain('two edits');
  });
});

describe('checkPatchScope — the spec write boundary, not a reimplementation of it', () => {
  it('accepts a patch inside the allowed paths', () => {
    expect(checkPatchScope(SCOPE, patchOf([{ path: 'containers/a.html', before: 'x', after: 'y' }])).ok).toBe(true);
  });

  it('rejects a path outside them', () => {
    const check = checkPatchScope(SCOPE, patchOf([{ path: 'src/a.html', before: 'x', after: 'y' }]));
    expect(check.ok).toBe(false);
    expect(check.reasons.join(' ')).toContain('outside');
  });

  it('deny beats allow — the verifier\'s own source stays unwritable', () => {
    const wide: Scope = {
      allowedWritePaths: ['**/src/**'],
      deniedWritePaths: [...DEFAULT_DENIED_WRITE_PATHS],
      maxFilesChanged: 5,
      maxLinesChanged: 50,
    };
    const check = checkPatchScope(wide, patchOf([{ path: 'packages/a11y-verify/src/verdict.ts', before: 'x', after: 'y' }]));
    expect(check.ok).toBe(false);
    expect(check.violations[0]!.kind).toBe('path-denied');
  });

  it('counts the patch\'s own lines against maxLinesChanged', () => {
    const big = Array.from({ length: 60 }, (_, i) => `line ${i}`).join('\n');
    const check = checkPatchScope(SCOPE, patchOf([{ path: 'containers/a.html', before: '', after: big }]));
    expect(check.ok).toBe(false);
    expect(check.reasons.join(' ')).toContain('allows 50');
  });
});

describe('applyPatch — the only thing here that touches disk', () => {
  let repo: string;

  beforeEach(async () => {
    repo = await mkdtemp(join(tmpdir(), 'codemod-apply-'));
    await mkdir(join(repo, 'containers'), { recursive: true });
    await writeFile(join(repo, 'containers/a.html'), 'before\n', 'utf8');
  });
  afterEach(async () => {
    await rm(repo, { recursive: true, force: true });
  });

  it('writes only after the scope says yes', async () => {
    const patch = patchOf([{ path: 'containers/a.html', before: 'before\n', after: 'after\n' }]);
    const r = await applyPatch(patch, { repoRoot: repo, scope: SCOPE });
    expect(r.ok).toBe(true);
    expect(await readFile(join(repo, 'containers/a.html'), 'utf8')).toBe('after\n');
  });

  it('re-checks the scope itself — a boundary that trusts its caller is a comment', async () => {
    // The runner is expected to have checked. It is still checked here, because
    // the whole reason this exists is that `allowedWritePaths` spent the entire
    // project declared and unread.
    const patch = patchOf([{ path: 'containers/a.html', before: 'before\n', after: 'after\n' }]);
    const narrow: Scope = { allowedWritePaths: ['nothing/**'], maxFilesChanged: 5, maxLinesChanged: 50 };
    const r = await applyPatch(patch, { repoRoot: repo, scope: narrow });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.kind).toBe('out-of-scope');
    expect(await readFile(join(repo, 'containers/a.html'), 'utf8')).toBe('before\n');
  });

  it('refuses a stale patch rather than silently reverting someone else\'s edit', async () => {
    const patch = patchOf([{ path: 'containers/a.html', before: 'before\n', after: 'after\n' }]);
    await writeFile(join(repo, 'containers/a.html'), 'someone else got here first\n', 'utf8');
    const r = await applyPatch(patch, { repoRoot: repo, scope: SCOPE });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.kind).toBe('stale-patch');
    expect(await readFile(join(repo, 'containers/a.html'), 'utf8')).toBe('someone else got here first\n');
  });

  it('writes nothing at all when one file of several is bad — no half-landed patch', async () => {
    const patch = patchOf([
      { path: 'containers/a.html', before: 'before\n', after: 'after\n' },
      { path: 'containers/missing.html', before: 'x', after: 'y' },
    ]);
    const r = await applyPatch(patch, { repoRoot: repo, scope: SCOPE });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.kind).toBe('io-error');
    expect(await readFile(join(repo, 'containers/a.html'), 'utf8')).toBe('before\n');
  });
});

describe('paths and diff', () => {
  it('normalises separators and dot segments, and refuses to escape', () => {
    expect(toRepoRelative('.\\containers\\a\\..\\b.html')).toEqual({ ok: true, path: 'containers/b.html' });
    expect(toRepoRelative('/etc/hosts').ok).toBe(false);
    expect(toRepoRelative('C:/Windows').ok).toBe(false);
    expect(toRepoRelative('..').ok).toBe(false);
  });

  it('positions a change rather than only counting it', () => {
    const d = diffLines('a\nb\nc\nd\n', 'a\nc\nd\nE\n');
    expect(d.linesRemoved).toBe(1);
    expect(d.linesAdded).toBe(1);
    expect(d.hunks.map((h) => [h.beforeStart, h.afterStart])).toEqual([
      [2, 2],
      [5, 4],
    ]);
  });
});

describe('revertPatch — applyPatch mirrored, for D9', () => {
  let repo: string;

  beforeEach(async () => {
    repo = await mkdtemp(join(tmpdir(), 'codemod-revert-'));
    await mkdir(join(repo, 'containers'), { recursive: true });
    await writeFile(join(repo, 'containers/a.html'), 'before\n', 'utf8');
  });
  afterEach(async () => {
    await rm(repo, { recursive: true, force: true });
  });

  const p = () => patchOf([{ path: 'containers/a.html', before: 'before\n', after: 'after\n' }]);
  const read = () => readFile(join(repo, 'containers/a.html'), 'utf8');

  it('puts the original bytes back, and says which files it restored', async () => {
    const patch = p();
    await applyPatch(patch, { repoRoot: repo, scope: SCOPE });
    expect(await read()).toBe('after\n');

    const r = await revertPatch(patch, { repoRoot: repo, scope: SCOPE });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    // D14's rule applied to the writer that puts things back: `restored` is the
    // fact the runner's guard checks, and an empty list is a failed revert.
    expect(r.restored).toEqual(['containers/a.html']);
    expect(await read()).toBe('before\n');
  });

  it('round-trips: apply, revert, apply again', async () => {
    // The exact sequence step 10 runs on a single-instance substrate.
    const patch = p();
    await applyPatch(patch, { repoRoot: repo, scope: SCOPE });
    await revertPatch(patch, { repoRoot: repo, scope: SCOPE });
    const again = await applyPatch(patch, { repoRoot: repo, scope: SCOPE });
    expect(again.ok).toBe(true);
    expect(await read()).toBe('after\n');
  });

  it('re-checks the scope, exactly as the applier does', async () => {
    const patch = p();
    await applyPatch(patch, { repoRoot: repo, scope: SCOPE });
    const narrow: Scope = { allowedWritePaths: ['nothing/**'], maxFilesChanged: 5, maxLinesChanged: 50 };
    const r = await revertPatch(patch, { repoRoot: repo, scope: narrow });
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.kind).toBe('out-of-scope');
    expect(await read()).toBe('after\n');
  });

  it('refuses when a third party edited the file after the patch landed', async () => {
    // The staleness check, inverted. Writing `before` here would discard their
    // edit — the same defect applyPatch's own staleness check prevents, one step
    // later in the pipeline.
    const patch = p();
    await applyPatch(patch, { repoRoot: repo, scope: SCOPE });
    await writeFile(join(repo, 'containers/a.html'), 'someone else got here first\n', 'utf8');

    const r = await revertPatch(patch, { repoRoot: repo, scope: SCOPE });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.kind).toBe('not-applied');
      expect(r.reason).toContain('neither the original nor the patched text');
    }
    expect(await read()).toBe('someone else got here first\n');
  });

  it('refuses a file that already holds the original, rather than claiming success', async () => {
    // The end state is right and this call did not produce it. Reporting
    // `restored: ['a.html']` would be a success flag standing in for an action
    // nobody took — and it cannot tell "never applied" from "someone else
    // reverted it", which are different problems.
    const patch = p();
    const r = await revertPatch(patch, { repoRoot: repo, scope: SCOPE });
    expect(r.ok).toBe(false);
    if (!r.ok) {
      expect(r.kind).toBe('not-applied');
      expect(r.reason).toContain('ORIGINAL text');
    }
  });

  it('restores nothing at all when one file of several cannot be reverted', async () => {
    const patch = patchOf([
      { path: 'containers/a.html', before: 'before\n', after: 'after\n' },
      { path: 'containers/b.html', before: 'b before\n', after: 'b after\n' },
    ]);
    await writeFile(join(repo, 'containers/b.html'), 'b before\n', 'utf8');
    await applyPatch(patch, { repoRoot: repo, scope: SCOPE });
    // Now break the second one only.
    await writeFile(join(repo, 'containers/b.html'), 'moved on\n', 'utf8');

    const r = await revertPatch(patch, { repoRoot: repo, scope: SCOPE });
    expect(r.ok).toBe(false);
    // The first file must NOT have been rolled back: no half-landed revert.
    expect(await read()).toBe('after\n');
  });
});
