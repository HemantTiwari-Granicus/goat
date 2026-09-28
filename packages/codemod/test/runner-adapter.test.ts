import { describe, it, expect, beforeEach, afterEach } from 'vitest';
import { mkdtemp, mkdir, writeFile, readFile, rm } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { pathToFileURL } from 'node:url';
import {
  createRunnerFixer,
  createRunnerPatchApplier,
  createRunnerPatchReverter,
  createRunnerTestHookScanner,
  isCodemodPatch,
  selectorsToIds,
  type CodemodFixHint,
} from '../src/runner-adapter.js';
import { checkPatchScope } from '../src/patch.js';
import { makeSpec } from './spec-fixture.js';

/**
 * The seam with Track A's frozen contract.
 *
 * The conformance itself is checked by the compiler — `runner-adapter.ts`
 * imports the runner's own `Fixer`, `PatchApplier` and `TestHookScanner` types
 * and the package would not build if it drifted. What is left to test here is
 * the behaviour those types cannot express: what happens with no hint, what a
 * refusal looks like once it has been squeezed through a single `reason` string,
 * and that the applier still refuses to write out of scope.
 */

const SRC = 'containers/react/src/Nutshell.html';
const MARKUP = `<section id="t"><div class="nutshell">
  <div aria-label="record-title">Quarterly Review</div>
</div></section>`;

const request = (over: { params?: Record<string, unknown>; hint?: unknown; spec?: unknown } = {}) =>
  ({
    ticket: { key: 'DMSMVR-0000', title: 't', body: '', url: 'https://jira.example.test/browse/DMSMVR-0000' },
    spec: over.spec ?? makeSpec(),
    compileKey: 'pattern:generic-wrapper-has-no-aria-label',
    params: over.params ?? {},
    baseline: { verdict: 'FAIL', assertions: [] },
    hint: over.hint,
    // eslint-disable-next-line @typescript-eslint/no-explicit-any
  }) as any;

describe('the runner adapter', () => {
  let repo: string;

  beforeEach(async () => {
    repo = await mkdtemp(join(tmpdir(), 'codemod-adapter-'));
    await mkdir(join(repo, 'containers/react/src'), { recursive: true });
    await mkdir(join(repo, 'containers/test-ui/src'), { recursive: true });
    await writeFile(join(repo, SRC), MARKUP, 'utf8');
    await writeFile(join(repo, 'containers/test-ui/src/a.ts'), `page.getByLabel('record-title');`, 'utf8');
  });
  afterEach(async () => {
    await rm(repo, { recursive: true, force: true });
  });

  const hint = (over: Partial<CodemodFixHint> = {}): CodemodFixHint => ({
    codemod: 'strip-generic-aria-label',
    repoRoot: repo,
    files: [SRC],
    params: { section: 't' },
    ...over,
  });

  it('produces a patch the runner\'s own Patch shape can carry, and writes nothing', async () => {
    const fix = createRunnerFixer();
    const out = await fix(request({ hint: hint() }));
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    // The three fields Track A's contract declares.
    expect(out.patch.files[0]).toMatchObject({ path: SRC, linesChanged: expect.any(Number) });
    expect(out.patch.changes.length).toBeGreaterThan(0);
    // …and the rest is still there for the applier and the scanner.
    expect(isCodemodPatch(out.patch)).toBe(true);
    expect(await readFile(join(repo, SRC), 'utf8')).toBe(MARKUP);
  });

  it('stamps provenance itself — a DIRECT createRunnerFixer run, not composed through fix-agent\'s stampCodemodProvenance', async () => {
    // @wcag-bot/fix-agent's stampCodemodProvenance only runs when something
    // composes through it (createFallbackFixer). Pointing --fixer straight at
    // this package's own createFixer/createRunnerFixer — which its own doc
    // comment invites — used to leave the patch unstamped, which
    // PatchProvenance's own contract reads as "unknown author, model-authored,
    // human PR only": the safe reading, but the wrong one for a patch that
    // unambiguously came from a named transform.
    const fix = createRunnerFixer();
    const out = await fix(request({ hint: hint() }));
    expect(out.ok).toBe(true);
    if (!out.ok) return;
    expect(out.patch.provenance).toBe('codemod:strip-generic-aria-label');
  });

  it('folds the refusal kind and evidence into the single reason string the contract allows, AND carries it structurally', async () => {
    const fix = createRunnerFixer();
    const out = await fix(request({ hint: hint({ params: { section: 'nope' } }) }));
    expect(out.ok).toBe(false);
    if (out.ok) return;
    expect(out.reason).toContain('[target-not-found]');
    expect(out.reason).toContain('searched:');
    // Bug 1: the runner's `refusalDispositionFromOutcome` prefers this field
    // over parsing the bracket back out of `reason`.
    expect(out.cause).toBe('target-not-found');
  });

  it('refuses when no hint names a codemod, rather than picking one', async () => {
    const fix = createRunnerFixer();
    const out = await fix(request({ hint: undefined }));
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toContain('no codemod named');
  });

  it('refuses when no candidate files are named — the caller names the surface', async () => {
    const fix = createRunnerFixer({ repoRoot: repo });
    const out = await fix(request({ hint: { codemod: 'strip-generic-aria-label' } }));
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toContain('no candidate files');
  });

  it('takes defaults from the fixer and the transform name per ticket', async () => {
    const fix = createRunnerFixer({ repoRoot: repo, files: [SRC] });
    const out = await fix(request({ hint: { codemod: 'strip-generic-aria-label', params: { section: 't' } } }));
    expect(out.ok).toBe(true);
  });

  it('applies only in scope, and reports where the patched substrate now lives', async () => {
    const fix = createRunnerFixer();
    const apply = createRunnerPatchApplier();
    const req = request({ hint: hint({ substratePath: SRC }) });
    const out = await fix(req);
    if (!out.ok) throw new Error(out.reason);
    if (!isCodemodPatch(out.patch)) throw new Error('runner patch was not a codemod patch');

    expect(checkPatchScope(req.spec.scope, out.patch).ok).toBe(true);
    const applied = await apply(out.patch, req);
    expect(applied.ok).toBe(true);
    if (!applied.ok) return;
    expect(applied.patchedSubstrateUrl).toBe(pathToFileURL(join(repo, SRC)).href);
    expect(await readFile(join(repo, SRC), 'utf8')).toContain('<div>Quarterly Review</div>');
  });

  it('the reverter takes the fix back off disk, in the runner\'s shape (D9)', async () => {
    // Step 10 on a single-instance substrate: apply, then take it away so the
    // guard can re-read the defect it was supposed to have fixed.
    const fix = createRunnerFixer();
    const apply = createRunnerPatchApplier();
    const revert = createRunnerPatchReverter();
    const req = request({ hint: hint({ substratePath: SRC }) });
    const out = await fix(req);
    if (!out.ok) throw new Error(out.reason);

    await apply(out.patch, req);
    expect(await readFile(join(repo, SRC), 'utf8')).toContain('<div>Quarterly Review</div>');

    const reverted = await revert(out.patch, req);
    expect(reverted.ok).toBe(true);
    if (!reverted.ok) return;
    expect(reverted.restored).toEqual([SRC]);
    // The defect is back, which is exactly what the guard needs to see.
    expect(await readFile(join(repo, SRC), 'utf8')).toContain('aria-label="record-title"');
  });

  it('the reverter refuses a foreign patch — there is nothing to put back', async () => {
    // Sharper than the applier's version of this refusal: reverting IS writing
    // `before`, and a patch from anywhere else carries no record of it.
    const revert = createRunnerPatchReverter();
    const out = await revert(
      { files: [{ path: SRC, linesChanged: 1 }], changes: ['someone else\'s patch'] },
      request({ hint: hint() }),
    );
    expect(out.ok).toBe(false);
    if (!out.ok) expect(out.reason).toContain('@wcag-bot/codemod');
  });

  it('the applier re-checks the boundary and lands nothing when it fails', async () => {
    const narrow = makeSpec({ scope: { allowedWritePaths: ['packages/**'], maxFilesChanged: 5, maxLinesChanged: 50 } });
    const fix = createRunnerFixer();
    const apply = createRunnerPatchApplier();
    const req = request({ hint: hint(), spec: narrow });
    const out = await fix(req);
    if (!out.ok) throw new Error(out.reason);
    const applied = await apply(out.patch, req);
    expect(applied.ok).toBe(false);
    if (!applied.ok) expect(applied.kind).toBe('out-of-scope');
    expect(await readFile(join(repo, SRC), 'utf8')).toBe(MARKUP);
  });

  it('the scanner projects the fixer\'s own scan into the runner\'s reference shape', async () => {
    const fix = createRunnerFixer();
    const scan = createRunnerTestHookScanner();
    const req = request({ hint: hint() });
    const out = await fix(req);
    if (!out.ok) throw new Error(out.reason);
    const refs = scan(out.patch, req);
    expect(refs).toEqual([
      expect.objectContaining({ file: 'containers/test-ui/src/a.ts', hook: 'aria-label="record-title"' }),
    ]);
  });

  it('the scanner THROWS on a foreign patch rather than reporting an empty scan', async () => {
    // The runner "never records 'no references found', because nobody looked".
    // An empty array here would be exactly that lie, laundered through a
    // scanner that reported success.
    const scan = createRunnerTestHookScanner();
    expect(() => scan({ files: [], changes: [] }, request())).toThrow(/did not produce/);
  });

  it('converts a bare id selector and passes anything richer through untouched', () => {
    expect(
      selectorsToIds({
        composite: { slot: 'composite', kind: 'selector', value: '#t5110-nav', source: 'caller' },
        target: { slot: 'target', kind: 'selector', value: '#t4569 button.add', source: 'caller' },
        count: { slot: 'count', kind: 'count', value: 2, source: 'caller' },
        // eslint-disable-next-line @typescript-eslint/no-explicit-any
      } as any),
    ).toEqual({ composite: 't5110-nav', target: '#t4569 button.add', count: '2' });
  });
});
