/**
 * Line-ending policy, in one place.
 *
 * The repo this bot fixes is not this repo. A target file can carry CRLF
 * (Windows-authored, or a `.gitattributes` that forces it) regardless of which
 * OS the bot itself runs on — so every site that touches line boundaries has to
 * pick one of two roles and be correct for it:
 *
 *  - **ANALYSIS** — counting lines, matching a pattern per line, comparing two
 *    versions of a file. The line terminator is not content; a file that is
 *    CRLF throughout must diff, locate and scan exactly as its LF twin would.
 *    `splitLines` is EOL-agnostic for this reason and must never be used to
 *    reconstruct file bytes — it throws the terminators away.
 *  - **RECONSTRUCTION** — emitting a NEW line break into text that will be
 *    written back to disk. Hard-coding `\n` there is how a codemod aimed at a
 *    CRLF file inserts one foreign LF line into an otherwise-CRLF document: not
 *    a wholesale conversion (which would at least show up as a page-wide diff,
 *    G5/scope churn, and get caught), but a quiet single-line inconsistency
 *    that byte-for-byte review would flag anyway. `detectEol` answers "what
 *    does this file already use", so an inserted separator matches it.
 *
 * Deliberately `\r?\n` only, matching `remove-meta-refresh.ts`'s existing
 * `/^[ \t]*\r?\n/` — old Mac CR-only endings are not a real target and adding a
 * third case here would be scope no caller needs.
 */

export type Eol = '\n' | '\r\n';

/**
 * Split text into logical lines for ANALYSIS. CRLF and LF produce identical
 * line content — a change in line-ending style alone is never, by itself, a
 * reported line change. The terminators are discarded, so the result must
 * never be joined back into file bytes; see `detectEol` for reconstruction.
 */
export function splitLines(text: string): string[] {
  return text.split(/\r?\n/);
}

/**
 * The file's own line-ending convention, by majority vote over the terminators
 * it already contains. A file with none (single line, or already bare-LF)
 * defaults to `'\n'` — the more common convention in this codebase's own
 * fixtures, rather than guessing Windows for an empty vote.
 */
export function detectEol(text: string): Eol {
  const crlf = (text.match(/\r\n/g) ?? []).length;
  const totalLf = (text.match(/\n/g) ?? []).length;
  const lfOnly = totalLf - crlf;
  return crlf > lfOnly ? '\r\n' : '\n';
}
