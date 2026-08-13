/**
 * The fixer the Phase-5 run injects: a thin adapter over `@wcag-bot/codemod`.
 *
 * The runner depends on an **interface**, never on a codemod. This file is the
 * whole of what the two tracks have to agree on, and it is 80 lines:
 *
 *   runner `Fixer`         → `codemod.fix(request)`      (produces a patch, writes nothing)
 *   runner `PatchApplier`  → `codemod.applyPatch(...)`   (the only call that touches disk)
 *   runner `TestHookScanner` → the patch's own `testHookUsages`
 *
 * The ordering is the point. `fix` returns data, the runner runs `checkScope` on
 * it, and only then is anything written — so an out-of-scope patch is refused
 * before it reaches the filesystem rather than reported after.
 *
 * Originally this adapted `eval/phase2/fix.mjs`, which took an HTML string and
 * returned one. Track B replaced those six transforms with file-based codemods
 * during this same session and deleted the string version; the interface did not
 * move, which is what the interface was for.
 */
import { copyFileSync, mkdirSync, rmSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { pathToFileURL } from 'node:url';
import { applyPatch, createCodemodFixer, CODEMOD_NAMES } from '@wcag-bot/codemod';

/**
 * Compile keys a bounded codemod covers, and what it applies.
 *
 * The three keys absent from this table are the three `eval/phase2/RESULTS.md`
 * refuses, and each absence is recorded rather than implied: **a codemod applies
 * a known pattern; it does not author logic.** Of the ten tickets, three were
 * repairs of existing logic and all three refuse — one here, one inside the
 * transform.
 */
export const COVERAGE = {
  'act:97a4e1': 'adding an accessible name to an icon-only control',
  'pattern:generic-wrapper-has-no-aria-label': 'deleting an aria-label from a generic wrapper',
  'pattern:bypass-block-skip-link': 'inserting a skip link and making the target focusable',
  'pattern:focus-moves-into-region-on-open': 'the "focus the region it opens" recipe',
  'pattern:composite-arrow-traversal': 'the APG roving-tabindex recipe',
  'pattern:composite-arrow-boundary': 'the APG roving-tabindex recipe, which holds the boundary',
};

/** Why no bounded codemod covers a key. Quoted verbatim into the escalation. */
export const NOT_COVERED = {
  'pattern:pointer-activation-reaches-target':
    'the fix is app-specific overlay state management — deciding *when* the overlay may tear ' +
    'down relative to the pointer sequence. No bounded pattern covers it, and a transform that ' +
    'guessed would be authoring logic, not applying a recipe.',
  'pattern:dialog-focus-management':
    'a browser-supplied confirm() is not an element in the page, so there is nothing to ' +
    'focus-manage. The human fix replaces window.confirm with a new ConfirmDialog component ' +
    'across 14 files — that is a component being written, not a pattern being applied.',
};

/**
 * @param {object} opts
 * @param {string} opts.workDir      where each ticket's repository is staged
 * @param {Array<{from: string, to: string}>} opts.files  the repository to stage
 * @param {string} opts.sourceRel    the repo-relative file the codemods may edit
 */
export function createStagedCodemodFixer({ workDir, files, sourceRel }) {
  const fixer = createCodemodFixer();
  /** Ticket key → the staged root and the codemod's own patch object. */
  const staged = new Map();

  const stageRepo = (key) => {
    const root = join(workDir, `repo-${key}`);
    rmSync(root, { recursive: true, force: true });
    for (const file of files) {
      mkdirSync(join(root, dirname(file.to)), { recursive: true });
      copyFileSync(file.from, join(root, file.to));
    }
    return root;
  };

  return {
    fixerName: fixer.name,
    codemods: fixer.codemods,

    /** Step 7. Produces a patch; writes nothing. */
    async fix(req) {
      const covered = COVERAGE[req.compileKey];
      if (!covered) {
        return {
          ok: false,
          reason:
            NOT_COVERED[req.compileKey] ??
            `no bounded codemod covers ${req.compileKey} — this layer offers ${CODEMOD_NAMES.join(', ')}`,
        };
      }
      const codemod = req.hint?.codemod;
      if (typeof codemod !== 'string') {
        return {
          ok: false,
          reason:
            `${req.compileKey} is covered by ${covered}, but nothing selected which recipe this ` +
            `source needs. Two sources under one rule need different recipes — a card grid and a ` +
            `toolbar are both act:97a4e1 — and choosing without reading the source is a guess.`,
        };
      }

      const repoRoot = stageRepo(req.ticket.key);
      const outcome = await fixer.fix({
        spec: req.spec,
        codemod,
        params: req.hint.params ?? {},
        repoRoot,
        files: [sourceRel],
      });
      if (!outcome.ok) {
        return {
          ok: false,
          reason:
            `${outcome.kind}: ${outcome.reason}` +
            (outcome.evidence?.length ? ` [${outcome.evidence.join('; ')}]` : ''),
        };
      }

      staged.set(req.ticket.key, { repoRoot, patch: outcome.patch });
      return {
        ok: true,
        patch: {
          // Exactly what `checkScope` reads, taken from the codemod's own
          // account of the diff rather than re-derived by the runner.
          files: outcome.patch.files.map((f) => ({ path: f.path, linesChanged: f.linesChanged })),
          changes: [...outcome.patch.changes, ...outcome.patch.notes.map((n) => `note: ${n}`)],
        },
      };
    },

    /** Between steps 8 and 9. The only call here that touches disk. */
    async applyPatch(_patch, req) {
      const entry = staged.get(req.ticket.key);
      if (!entry) return { ok: false, reason: 'no staged patch for this ticket', kind: 'io-error' };
      const result = await applyPatch(entry.patch, {
        repoRoot: entry.repoRoot,
        scope: req.spec.scope,
      });
      if (!result.ok) return { ok: false, reason: result.reason, kind: result.kind };
      return {
        ok: true,
        written: result.written,
        patchedSubstrateUrl: pathToFileURL(join(entry.repoRoot, sourceRel)).href,
      };
    },

    /**
     * Step 12. The codemod already scanned the staged repo's test files while
     * building the patch, so this reports what it found rather than scanning
     * again — two scanners would be two answers to one question.
     */
    findTestReferences(_patch, req) {
      const entry = staged.get(req.ticket.key);
      return (entry?.patch.testHookUsages ?? []).map((u) => ({
        file: u.path,
        line: u.line,
        hook: `${u.attribute}="${u.value}"`,
        detail: `${u.impact} via ${u.shape}: ${u.text.trim()}`,
      }));
    },
  };
}
