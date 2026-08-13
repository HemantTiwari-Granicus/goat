/**
 * Finding the file to change.
 *
 * This is the whole difference between a fixture transform and a codemod. A
 * transform is handed one HTML string and has no addressing problem. A codemod
 * is handed a candidate set and must decide *which* file holds the thing the
 * ticket names — and PHASE5 §2 is explicit about what happens when more than one
 * does: **ambiguity is an escalation, not a ranking problem.** A wrong pick
 * produces a confident fix to the wrong element, which is the fatal output.
 *
 * So `locateUnique` refuses on zero and refuses on two. There is no tie-break,
 * deliberately; any rule that picked a winner (first, shortest path, most
 * matches) would be exactly the guess this layer exists not to make.
 */

import { splitLines } from './text.js';
import { refuse, type Refusal, type SourceFile } from './types.js';

export interface Match {
  readonly path: string;
  readonly line: number;
  readonly text: string;
}

/**
 * All matches of `pattern` across the file set, in `files` order.
 *
 * Split is EOL-agnostic (`splitLines`) — ANALYSIS only, matching a pattern per
 * line. A CRLF target file must locate exactly as its LF twin would; the line
 * *number* is identical either way (one line ending is one array boundary
 * regardless of whether it carries a `\r`), so only the comparison changes.
 */
export function findAll(files: readonly SourceFile[], pattern: RegExp): Match[] {
  const out: Match[] = [];
  for (const file of files) {
    const lines = splitLines(file.text);
    for (let i = 0; i < lines.length; i++) {
      const text = lines[i] as string;
      if (fresh(pattern).test(text)) out.push({ path: file.path, line: i + 1, text: text.trim() });
    }
  }
  return out;
}

export function filesMatching(files: readonly SourceFile[], pattern: RegExp): SourceFile[] {
  return files.filter((f) => fresh(pattern).test(f.text));
}

/**
 * The one file containing `pattern`, or a refusal naming what went wrong.
 *
 * `what` is prose for the escalation — "the composite #t5110-nav", "a
 * <script> block to inject into" — because a triager reading `target-not-found`
 * needs to know what was looked for, not which regex missed.
 */
export function locateUnique(
  files: readonly SourceFile[],
  pattern: RegExp,
  what: string,
): { ok: true; file: SourceFile } | Refusal {
  const hits = filesMatching(files, pattern);
  if (hits.length === 0) {
    return refuse(
      'target-not-found',
      `could not find ${what} in any of the ${files.length} candidate file(s).`,
      files.map((f) => `searched: ${f.path}`),
    );
  }
  if (hits.length > 1) {
    return refuse(
      'ambiguous-target',
      `${what} appears in ${hits.length} files. Picking one would be a guess, and a fix applied to the ` +
        `wrong instance passes every gate while the reported defect survives.`,
      hits.map((f) => `candidate: ${f.path}`),
    );
  }
  return { ok: true, file: hits[0] as SourceFile };
}

/**
 * A fresh regex per test.
 *
 * A `/g` regex carries `lastIndex` between calls, so reusing one across files
 * skips matches non-deterministically depending on where the previous file
 * happened to stop. That is the sort of defect that shows up as "the codemod
 * works when run alone".
 */
function fresh(pattern: RegExp): RegExp {
  return new RegExp(pattern.source, pattern.flags.replace(/[gy]/g, ''));
}
