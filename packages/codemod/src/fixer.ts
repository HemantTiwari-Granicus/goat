/**
 * The injected fixer — step 7 of PHASE5 §0.
 *
 * The runner owns the pipeline and injects this; it must not know whether a
 * transform is a regex pass, a ts-morph rewrite or a template. What it gets back
 * is a `Patch` (data) or a typed `Refusal` (evidence), and **never a written
 * file**. Applying is `applyPatch`, a separate call the runner makes only after
 * `checkScope` says yes.
 *
 * Order matters here and is not arbitrary:
 *
 *   1. verify the spec's own hash        — the fixer must not act on a spec that
 *                                          has been edited to make a patch pass
 *   2. read the candidate files
 *   3. measure house style               — BEFORE the transform, so every
 *                                          transform sees one answer, and so the
 *                                          emitted form is a decision rather
 *                                          than a default
 *   4. run the transform                 — refuses, or returns replacement text
 *   5. build the patch                   — which re-checks every claim against
 *                                          the actual diff
 *   6. scan the test suite               — detect, report, never fix
 */

import { verifySpecId } from '@wcag-bot/assertion-spec';
import { buildPatch } from './patch.js';
import { measureHouseStyle } from './house-style.js';
import { detectTestHooks, discoverTestFiles } from './test-hooks.js';
import { isInside, toRepoRelative } from './paths.js';
import { CODEMOD_NAMES, TRANSFORMS } from './transforms/index.js';
import { refuse, type FixOutcome, type FixRequest, type Fixer, type SourceFile } from './types.js';

export interface CodemodFixerOptions {
  /**
   * Scan the repo for test files when the request does not list them.
   * On by default: COMPLETENESS §4 makes silence here a measured cost, and a
   * default of "do not look" reports "no test hooks" from a scan that never ran.
   */
  readonly discoverTestFiles?: boolean;
}

export function createCodemodFixer(options: CodemodFixerOptions = {}): Fixer {
  const shouldDiscover = options.discoverTestFiles !== false;

  return {
    name: '@wcag-bot/codemod',
    codemods: CODEMOD_NAMES,

    async fix(request: FixRequest): Promise<FixOutcome> {
      const transform = TRANSFORMS[request.codemod];
      if (!transform) {
        return refuse(
          'unknown-codemod',
          `no codemod named ${request.codemod}. Silently doing nothing here is indistinguishable from ` +
            `deciding the code was already correct.`,
          [`known: ${CODEMOD_NAMES.join(', ')}`],
        );
      }

      if (!verifySpecId(request.spec)) {
        return refuse(
          'spec-tampered',
          `the spec's content hash does not match its contents, so it has been modified since Gate 0 compiled ` +
            `it. The spec defines what counts as success; a fixer that acts on an edited one is grading its own ` +
            `homework.`,
          [`specId: ${request.spec.specId}`],
        );
      }

      const read = await readFiles(request.repoRoot, request.files);
      if (!read.ok) return read;
      if (read.files.length === 0) {
        return refuse('io-error', `no candidate files were supplied for ${request.codemod} to read`);
      }

      const styleSource = request.styleFiles
        ? await readFiles(request.repoRoot, request.styleFiles)
        : { ok: true as const, files: read.files };
      if (!styleSource.ok) return styleSource;
      const houseStyle = measureHouseStyle(styleSource.files);

      const result = transform({ files: read.files, params: request.params, houseStyle });
      if (!result.ok) return result;

      let testFiles: SourceFile[] = [];
      let truncated = false;
      if (request.testFiles) {
        const t = await readFiles(request.repoRoot, request.testFiles);
        if (!t.ok) return t;
        testFiles = t.files;
      } else if (shouldDiscover) {
        const discovered = await discoverTestFiles(request.repoRoot);
        truncated = discovered.truncated;
        const t = await readFiles(request.repoRoot, discovered.paths);
        if (!t.ok) return t;
        testFiles = t.files;
      }
      const hooks = detectTestHooks(testFiles, result.attributeChanges, { truncated });

      return buildPatch({
        codemod: request.codemod,
        specId: request.spec.specId,
        edits: result.edits,
        changes: result.changes,
        attributeChanges: result.attributeChanges,
        houseStyle,
        testHookUsages: hooks.usages,
        notes: [...result.notes, houseStyle.note, hooks.note],
      });
    },
  };
}

async function readFiles(
  repoRoot: string,
  paths: readonly string[],
): Promise<{ ok: true; files: SourceFile[] } | ReturnType<typeof refuse>> {
  const { readFile } = await import('node:fs/promises');
  const { resolve } = await import('node:path');
  const root = resolve(repoRoot);
  const files: SourceFile[] = [];

  for (const path of [...paths].sort()) {
    const rel = toRepoRelative(path);
    if (!rel.ok) return refuse('io-error', rel.reason, [path]);
    const absolute = resolve(root, rel.path);
    if (!isInside(root, absolute)) {
      return refuse('io-error', `${path} resolves outside ${root}`, [absolute]);
    }
    try {
      files.push({ path: rel.path, text: await readFile(absolute, 'utf8') });
    } catch (error) {
      return refuse('io-error', `could not read ${rel.path}: ${(error as Error).message}`, [absolute]);
    }
  }
  return { ok: true, files };
}
