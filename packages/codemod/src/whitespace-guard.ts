/**
 * Whitespace-hunk guard.
 *
 * Model-authored patches have been measured carrying reproducible whitespace
 * corruption: semantically inert hunks that inflate `linesChanged`, hide the
 * real edit in review, and are invisible to every verification gate. A property
 * applied at call sites is not a property of the system, so the scrub lives
 * here and is invoked from `buildPatch` — the same choke point as the re-parse
 * guard — where no caller can opt out.
 *
 * Policy (drop vs refuse):
 *   - a file whose diff is **entirely** whitespace-only is dropped (and if
 *     every file is, `buildPatch` refuses with `whitespace-only`)
 *   - a file with mixed hunks keeps the semantic ones and reconstructs `after`
 *     without the inert ones, so what lands on disk is the real fix only
 *
 * Refusing a mixed patch would escalate tickets that already have a valid fix
 * merely because the model also mangled whitespace. Dropping the inert hunks
 * is the smaller intervention that still makes `linesChanged` honest.
 */

import { diffLines } from './diff.js';
import { detectEol, splitLines } from './text.js';
import type { Hunk } from './types.js';

/** True when the two line sequences differ only in whitespace. */
export function isWhitespaceOnlyHunk(hunk: {
  readonly beforeLines: readonly string[];
  readonly afterLines: readonly string[];
}): boolean {
  return sameIgnoringWhitespace(hunk.beforeLines, hunk.afterLines);
}

function sameIgnoringWhitespace(a: readonly string[], b: readonly string[]): boolean {
  // Collapse runs of whitespace, trim, and drop blank lines. Indent-only edits,
  // trailing spaces, and blank-line insertion/deletion all become equal; a real
  // token change does not. Deliberately not a full formatter: `a+b` vs `a + b`
  // stays distinct, so we never drop a change that might matter to a human.
  const norm = (lines: readonly string[]) =>
    lines.map((l) => l.replace(/\s+/g, ' ').trim()).filter((l) => l.length > 0);
  const na = norm(a);
  const nb = norm(b);
  if (na.length !== nb.length) return false;
  for (let i = 0; i < na.length; i++) {
    if (na[i] !== nb[i]) return false;
  }
  return true;
}

export interface ScrubbedEdit {
  readonly before: string;
  readonly after: string;
  readonly linesAdded: number;
  readonly linesRemoved: number;
  /** Semantic lines only: added + removed after whitespace hunks are gone. */
  readonly linesChanged: number;
  readonly hunks: readonly Hunk[];
  readonly droppedWhitespaceHunks: number;
}

/**
 * Drop whitespace-only changes from an edit.
 *
 * Returns `null` when nothing semantic remains (byte-identical, or every change
 * was whitespace-only). The caller refuses or notes that as a dropped no-op.
 *
 * Classification is **line-granular inside each hunk**, not whole-hunk only.
 * LCS routinely merges an indent tweak with a neighbouring real edit into one
 * hunk; treating that hunk as wholly semantic would leave the inert lines in
 * `after` and in `linesChanged` — the defect this guard exists to stop.
 */
export function scrubWhitespaceOnlyEdit(before: string, after: string): ScrubbedEdit | null {
  if (before === after) return null;

  const d = diffLines(before, after);
  if (d.hunks.length === 0) return null;

  let dropped = 0;
  let hadSemantic = false;
  const resolved: { beforeStart: number; beforeLines: readonly string[]; afterLines: readonly string[] }[] = [];

  for (const h of d.hunks) {
    const part = resolveHunk(h);
    dropped += part.dropped;
    if (part.semantic) hadSemantic = true;
    resolved.push({ beforeStart: h.beforeStart, beforeLines: h.beforeLines, afterLines: part.lines });
  }

  if (!hadSemantic) return null;
  if (dropped === 0) {
    return {
      before,
      after,
      linesAdded: d.linesAdded,
      linesRemoved: d.linesRemoved,
      linesChanged: d.linesAdded + d.linesRemoved,
      hunks: d.hunks.map((h) => ({ ...h })),
      droppedWhitespaceHunks: 0,
    };
  }

  const reconstructed = applyResolvedHunks(before, resolved);
  if (reconstructed === before) return null;

  const redone = diffLines(before, reconstructed);
  return {
    before,
    after: reconstructed,
    linesAdded: redone.linesAdded,
    linesRemoved: redone.linesRemoved,
    linesChanged: redone.linesAdded + redone.linesRemoved,
    hunks: redone.hunks.map((h) => ({ ...h })),
    droppedWhitespaceHunks: dropped,
  };
}

interface ResolvedHunk {
  readonly lines: readonly string[];
  readonly dropped: number;
  readonly semantic: boolean;
}

/**
 * Decide which lines of a hunk survive.
 *
 * - Whole hunk whitespace-only → keep before lines.
 * - Equal-length replace → keep before on whitespace-only pairs, after otherwise.
 * - Unequal length with any semantic difference → keep after (conservative:
 *   do not invent a partial apply for a reshape we cannot pair safely).
 */
function resolveHunk(hunk: {
  readonly beforeLines: readonly string[];
  readonly afterLines: readonly string[];
}): ResolvedHunk {
  if (isWhitespaceOnlyHunk(hunk)) {
    return { lines: [...hunk.beforeLines], dropped: 1, semantic: false };
  }

  const { beforeLines, afterLines } = hunk;
  if (beforeLines.length === afterLines.length) {
    let dropped = 0;
    let semantic = false;
    const lines = beforeLines.map((bl, i) => {
      const al = afterLines[i] as string;
      if (bl === al) return bl;
      if (sameIgnoringWhitespace([bl], [al])) {
        dropped++;
        return bl;
      }
      semantic = true;
      return al;
    });
    return { lines, dropped, semantic };
  }

  return { lines: [...afterLines], dropped: 0, semantic: true };
}

function applyResolvedHunks(
  before: string,
  hunks: readonly {
    readonly beforeStart: number;
    readonly beforeLines: readonly string[];
    readonly afterLines: readonly string[];
  }[],
): string {
  const eol = detectEol(before);
  const lines = splitLines(before);
  const out: string[] = [];
  let cursor = 0;
  for (const h of hunks) {
    const start = h.beforeStart - 1;
    out.push(...lines.slice(cursor, start));
    out.push(...h.afterLines);
    cursor = start + h.beforeLines.length;
  }
  out.push(...lines.slice(cursor));
  return out.join(eol);
}
