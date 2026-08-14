/**
 * Build a patch, check it, apply it — three separate steps, in that order.
 *
 * PHASE5 §0 puts `checkScope` at step 8 and the write after it, which only means
 * anything if producing a patch and applying one are different calls. They are.
 * `buildPatch` never touches disk; `applyPatch` refuses to write without a
 * scope, re-runs `checkScope` itself, and verifies that what is on disk is still
 * what the transform read.
 */

import { checkScope, type Scope, type PatchFile as ScopeFile, type ScopeCheck } from '@wcag-bot/assertion-spec';
import { refuseIfUnparseable } from './parse-guard.js';
import { toRepoRelative, isInside } from './paths.js';
import { refuse, type Patch, type PatchedFile, type Refusal } from './types.js';
import { scrubWhitespaceOnlyEdit } from './whitespace-guard.js';

export interface BuildPatchInput {
  readonly codemod: string;
  readonly specId: string;
  readonly edits: readonly { readonly path: string; readonly before: string; readonly after: string }[];
  readonly changes: readonly string[];
  readonly attributeChanges?: Patch['attributeChanges'];
  readonly houseStyle: Patch['houseStyle'];
  readonly testHookUsages?: Patch['testHookUsages'];
  readonly notes?: readonly string[];
}

/**
 * Turn edits into a patch, or refuse.
 *
 * **This is where "did not report a change it did not make" is enforced
 * structurally.** Round 6 recorded the shape: a transform appended `tabindex` to
 * an element that already had one, the parser silently discarded the duplicate,
 * and the change log said it had been made. Each transform guards its own
 * version of that, and they are all fallible; this is the backstop underneath
 * them. An edit whose text is byte-identical to the source is dropped, and a
 * build that claims changes while every edit is a no-op refuses instead of
 * emitting an empty patch that a caller would read as success.
 *
 * **Whitespace-only hunks are scrubbed here too.** A hunk that differs only in
 * whitespace is dropped from the emitted patch (and from `linesChanged`); a
 * build whose every difference was whitespace refuses with `whitespace-only`
 * rather than collapsing into `no-change`, so an escalation names the real cause.
 */
export function buildPatch(input: BuildPatchInput): { ok: true; patch: Patch } | Refusal {
  const files: PatchedFile[] = [];
  const dropped: string[] = [];
  const whitespaceOnlyFiles: string[] = [];
  const whitespaceNotes: string[] = [];

  for (const edit of input.edits) {
    const rel = toRepoRelative(edit.path);
    if (!rel.ok) return refuse('io-error', rel.reason, [edit.path]);
    if (edit.before === edit.after) {
      dropped.push(rel.path);
      continue;
    }
    const scrubbed = scrubWhitespaceOnlyEdit(edit.before, edit.after);
    if (!scrubbed) {
      // Textual difference existed, but every hunk was whitespace-only.
      whitespaceOnlyFiles.push(rel.path);
      dropped.push(rel.path);
      continue;
    }
    if (scrubbed.droppedWhitespaceHunks > 0) {
      whitespaceNotes.push(
        `${rel.path}: dropped ${scrubbed.droppedWhitespaceHunks} whitespace-only hunk(s); ` +
          `linesChanged counts the semantic edit only`,
      );
    }
    files.push({
      path: rel.path,
      before: scrubbed.before,
      after: scrubbed.after,
      linesAdded: scrubbed.linesAdded,
      linesRemoved: scrubbed.linesRemoved,
      linesChanged: scrubbed.linesChanged,
      hunks: scrubbed.hunks,
    });
  }

  if (files.length === 0) {
    if (whitespaceOnlyFiles.length > 0) {
      return refuse(
        'whitespace-only',
        `${input.codemod} claimed ${input.changes.length} change(s) but every textual difference ` +
          `was whitespace-only. Whitespace corruption is not a fix: it inflates linesChanged, ` +
          `hides real edits in review, and is invisible to every verification gate. Refusing ` +
          `rather than emitting a patch that cannot reach PR-READY honestly.`,
        [
          ...whitespaceOnlyFiles.map((p) => `whitespace-only: ${p}`),
          ...(input.changes.length ? input.changes.map((c) => `claimed: ${c}`) : [`no edits produced`]),
        ],
      );
    }
    return refuse(
      'no-change',
      `${input.codemod} claimed ${input.changes.length} change(s) but produced no textual difference. ` +
        `A transform reporting a change it did not make is the DMSMVR-4196 shape that shipped a ` +
        `false-PASS: the parser discards a duplicate attribute and the change log says otherwise.`,
      input.changes.length ? input.changes.map((c) => `claimed: ${c}`) : [`no edits produced`],
    );
  }

  // Structural backstop: a transform cannot opt out of re-parse. `.html`/`.css`
  // (ACT corpus / CSS transforms) skip deliberately; JS/TS must parse; every
  // other editable extension refuses rather than shipping unverified.
  const unparseable = refuseIfUnparseable(files, input.codemod);
  if (unparseable) return unparseable;

  const seen = new Set<string>();
  for (const f of files) {
    if (seen.has(f.path)) {
      return refuse('io-error', `${input.codemod} produced two edits for ${f.path}; they must be merged first`, [
        f.path,
      ]);
    }
    seen.add(f.path);
  }

  const notes = [...(input.notes ?? [])];
  if (dropped.length) {
    const noop = dropped.filter((p) => !whitespaceOnlyFiles.includes(p));
    if (noop.length) notes.push(`no-op edits dropped from the patch: ${noop.join(', ')}`);
  }
  if (whitespaceOnlyFiles.length) {
    notes.push(`whitespace-only files dropped from the patch: ${whitespaceOnlyFiles.join(', ')}`);
  }
  notes.push(...whitespaceNotes);

  return {
    ok: true,
    patch: {
      codemod: input.codemod,
      specId: input.specId,
      files,
      changes: input.changes,
      attributeChanges: input.attributeChanges ?? [],
      houseStyle: input.houseStyle,
      testHookUsages: input.testHookUsages ?? [],
      notes,
    },
  };
}

/**
 * The spec's write boundary, on the patch.
 *
 * Deliberately a two-line wrapper around `checkScope` rather than a
 * reimplementation — CLAUDE.md: *"wire any future runner's diff through it
 * rather than reimplementing"*. Deny beats allow and paths are normalised there;
 * duplicating either would be duplicating the thing most likely to drift.
 */
export function checkPatchScope(scope: Scope, patch: Patch): ScopeCheck {
  const files: ScopeFile[] = patch.files.map((f) => ({ path: f.path, linesChanged: f.linesChanged }));
  return checkScope(scope, files);
}

export interface ApplyOptions {
  readonly repoRoot: string;
  /**
   * Required, not optional. An `applyPatch` that writes when handed no scope is
   * a boundary that anyone can skip by forgetting an argument, which is how the
   * scope fields spent the whole project declared and unread.
   */
  readonly scope: Scope;
}

export type ApplyResult =
  | { readonly ok: true; readonly written: readonly string[] }
  | { readonly ok: false; readonly kind: 'out-of-scope'; readonly reason: string; readonly reasons: readonly string[] }
  | { readonly ok: false; readonly kind: 'stale-patch'; readonly reason: string; readonly path: string }
  | { readonly ok: false; readonly kind: 'escapes-repo'; readonly reason: string; readonly path: string }
  | { readonly ok: false; readonly kind: 'io-error'; readonly reason: string; readonly path: string };

/**
 * Write the patch. The only function in this package that touches disk.
 *
 * Three refusals before any write, and all of them before the *first* write, so
 * a rejected patch never lands half of itself:
 *
 *  - the scope, re-checked here even though the runner is expected to have
 *    checked it; this is a boundary, and a boundary that trusts its caller is a
 *    comment
 *  - containment, resolved against the real root — see `paths.ts` for why the
 *    glob check does not cover this
 *  - staleness: every file must still hold exactly the bytes the transform read.
 *    Otherwise the patch is being applied to a file someone else has moved on
 *    from, and `after` silently reverts their edit.
 */
export async function applyPatch(patch: Patch, options: ApplyOptions): Promise<ApplyResult> {
  const { readFile, writeFile } = await import('node:fs/promises');
  const { resolve } = await import('node:path');

  const scopeCheck = checkPatchScope(options.scope, patch);
  if (!scopeCheck.ok) {
    return {
      ok: false,
      kind: 'out-of-scope',
      reason: `the patch is outside this spec's write boundary: ${scopeCheck.reasons.join('; ')}`,
      reasons: scopeCheck.reasons,
    };
  }

  const root = resolve(options.repoRoot);
  const planned: { absolute: string; text: string; path: string }[] = [];

  for (const file of patch.files) {
    const absolute = resolve(root, file.path);
    if (!isInside(root, absolute)) {
      return {
        ok: false,
        kind: 'escapes-repo',
        reason: `${file.path} resolves to ${absolute}, which is outside ${root}`,
        path: file.path,
      };
    }
    let current: string;
    try {
      current = await readFile(absolute, 'utf8');
    } catch (error) {
      return {
        ok: false,
        kind: 'io-error',
        reason: `could not read ${file.path}: ${(error as Error).message}`,
        path: file.path,
      };
    }
    if (current !== file.before) {
      return {
        ok: false,
        kind: 'stale-patch',
        reason:
          `${file.path} has changed since the codemod read it, so applying this patch would ` +
          `silently discard that change. Re-run the codemod against the current file.`,
        path: file.path,
      };
    }
    planned.push({ absolute, text: file.after, path: file.path });
  }

  const written: string[] = [];
  for (const p of planned) {
    try {
      await writeFile(p.absolute, p.text, 'utf8');
    } catch (error) {
      return {
        ok: false,
        kind: 'io-error',
        reason: `could not write ${p.path}: ${(error as Error).message}`,
        path: p.path,
      };
    }
    written.push(p.path);
  }
  return { ok: true, written };
}

export type RevertResult =
  | { readonly ok: true; readonly restored: readonly string[] }
  | { readonly ok: false; readonly kind: 'out-of-scope'; readonly reason: string; readonly reasons: readonly string[] }
  | { readonly ok: false; readonly kind: 'not-applied'; readonly reason: string; readonly path: string }
  | { readonly ok: false; readonly kind: 'escapes-repo'; readonly reason: string; readonly path: string }
  | { readonly ok: false; readonly kind: 'io-error'; readonly reason: string; readonly path: string };

/**
 * Put the patch back — `applyPatch` mirrored, and the mirror is the point (D9).
 *
 * The runner's vacuity guard re-reads the *unpatched* substrate and requires it
 * to still FAIL. On a live app with one instance — Apex's source is
 * hostPath-mounted and hot-reloads — writing the patch destroyed that baseline,
 * so the guard can only run if something takes the fix back off disk first.
 * `PatchFile` already carries both sides, so this needs no new state: `before` is
 * the bytes the transform read, and putting them back is the same write in the
 * other direction.
 *
 * Every guard `applyPatch` runs, this runs too, and for the same reasons — scope
 * re-checked, containment resolved against the real root, nothing written until
 * all of them pass. **The staleness check inverts**: applying requires each file
 * to still hold `before`, so reverting requires it to still hold `after`. That is
 * not symmetry for its own sake. It is the check that catches somebody editing
 * the file between the apply and the revert, where blindly writing `before` would
 * silently discard their work — the same defect `applyPatch`'s own staleness
 * check exists to prevent, one step later in the pipeline.
 *
 * A file that already holds `before` is **refused, not treated as success.** The
 * end state would be right, but this call did not produce it, and `restored` is
 * required to say what this call actually wrote (D14). It also cannot tell "the
 * applier never really wrote" from "somebody else reverted it", and both deserve
 * a human rather than a shrug.
 */
export async function revertPatch(patch: Patch, options: ApplyOptions): Promise<RevertResult> {
  const { readFile, writeFile } = await import('node:fs/promises');
  const { resolve } = await import('node:path');

  const scopeCheck = checkPatchScope(options.scope, patch);
  if (!scopeCheck.ok) {
    return {
      ok: false,
      kind: 'out-of-scope',
      reason: `the patch is outside this spec's write boundary: ${scopeCheck.reasons.join('; ')}`,
      reasons: scopeCheck.reasons,
    };
  }

  const root = resolve(options.repoRoot);
  const planned: { absolute: string; text: string; path: string }[] = [];

  for (const file of patch.files) {
    const absolute = resolve(root, file.path);
    if (!isInside(root, absolute)) {
      return {
        ok: false,
        kind: 'escapes-repo',
        reason: `${file.path} resolves to ${absolute}, which is outside ${root}`,
        path: file.path,
      };
    }
    let current: string;
    try {
      current = await readFile(absolute, 'utf8');
    } catch (error) {
      return {
        ok: false,
        kind: 'io-error',
        reason: `could not read ${file.path}: ${(error as Error).message}`,
        path: file.path,
      };
    }
    if (current !== file.after) {
      return {
        ok: false,
        kind: 'not-applied',
        reason:
          `${file.path} does not hold the bytes this patch wrote, so there is nothing here to ` +
          `revert and writing \`before\` over it would discard whatever is there now. ` +
          (current === file.before
            ? 'It holds the ORIGINAL text: either the patch was never applied, or something ' +
              'else already reverted it. The substrate may well be in the right state — but this ' +
              'call did not put it there, and it cannot tell those two apart.'
            : 'It holds neither the original nor the patched text, so a third party has edited it ' +
              'since the transform ran.'),
        path: file.path,
      };
    }
    planned.push({ absolute, text: file.before, path: file.path });
  }

  const restored: string[] = [];
  for (const p of planned) {
    try {
      await writeFile(p.absolute, p.text, 'utf8');
    } catch (error) {
      return {
        ok: false,
        kind: 'io-error',
        reason: `could not restore ${p.path}: ${(error as Error).message}`,
        path: p.path,
      };
    }
    restored.push(p.path);
  }
  return { ok: true, restored };
}

/** A unified-ish rendering of the patch, for a PR body or a console report. */
export function describePatch(patch: Patch): string {
  const lines: string[] = [];
  lines.push(`codemod: ${patch.codemod}  (spec ${patch.specId})`);
  for (const change of patch.changes) lines.push(`  - ${change}`);
  for (const file of patch.files) {
    lines.push(`  ${file.path}  +${file.linesAdded} -${file.linesRemoved}`);
    for (const hunk of file.hunks) {
      lines.push(`    @@ -${hunk.beforeStart} +${hunk.afterStart} @@`);
      for (const l of hunk.beforeLines) lines.push(`    - ${l.trim()}`);
      for (const l of hunk.afterLines) lines.push(`    + ${l.trim()}`);
    }
  }
  for (const note of patch.notes) lines.push(`  note: ${note}`);
  return lines.join('\n');
}
