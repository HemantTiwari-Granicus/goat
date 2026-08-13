/**
 * Where the model's view of the repository comes from, and what an EOL is.
 *
 * The provider reads files **the same way the codemod side does** — out of
 * `FixRequest.hint`, which the runner passes through untouched and never reads.
 * Reaching around that seam (walking the repo, reading the substrate URL, using
 * `process.cwd()`) would be a second, unowned answer to "which checkout is
 * this", and the wrong answer produces a confident patch against another tree.
 */
import { readFile } from 'node:fs/promises';
import { resolve as resolvePath } from 'node:path';
import type { FixRequest } from '@wcag-bot/runner';
import { detectEol, diffLines, splitLines, type Eol } from '@wcag-bot/codemod';
import type { FixSources, SourceFile, SourceResolution } from './types.js';

/**
 * `fixHint.repoRoot` + `fixHint.files`, or a refusal that names what is missing.
 *
 * This mirrors `@wcag-bot/codemod`'s `mergeHint`, including its stance: an
 * absent hint is a **wiring** error and is refused with an instruction, not
 * guessed at. `mergeHint` also refuses an empty file list, and the reason
 * transfers exactly — *a fixer that searched the whole repo would be free to
 * change anything the write boundary happens to admit; the caller names the
 * surface.*
 */
export const sourcesFromHint = (req: FixRequest): SourceResolution => {
  const hint = (typeof req.hint === 'object' && req.hint !== null ? req.hint : {}) as Partial<FixSources>;
  if (typeof hint.repoRoot !== 'string' || hint.repoRoot === '') {
    return {
      ok: false,
      reason:
        'no repoRoot: the model path was asked to patch a repository nobody named. Set ' +
        '`fixHint.repoRoot` on the run input (the same field @wcag-bot/codemod reads), or ' +
        'construct the provider with an explicit `sources` resolver. This is a wiring error, not ' +
        'a property of the ticket — nothing about this defect has been attempted.',
    };
  }
  if (!Array.isArray(hint.files) || hint.files.length === 0) {
    return {
      ok: false,
      reason:
        `no candidate files for ${req.ticket.key}. A fixer that searched the whole repo would be ` +
        `free to change anything the write boundary happens to admit; the caller names the ` +
        `surface, in \`fixHint.files\`.`,
    };
  }
  return { ok: true, sources: { repoRoot: hint.repoRoot, files: [...hint.files] } };
};

/** A static answer, for a caller that knows the checkout up front. */
export const fixedSources = (sources: FixSources) => (): SourceResolution => ({ ok: true, sources });

export type ReadSourcesResult =
  | { readonly ok: true; readonly files: readonly SourceFile[] }
  | { readonly ok: false; readonly path: string; readonly detail: string };

/**
 * Read every file the caller named, in the order it named them.
 *
 * Order matters for one reason only, and it is the important one: the prompt is
 * rendered from this list, and a prompt that varies with directory-iteration
 * order is a prompt whose output cannot be compared between two runs.
 */
export async function readSources(sources: FixSources): Promise<ReadSourcesResult> {
  const files: SourceFile[] = [];
  for (const rel of sources.files) {
    const absolute = resolvePath(sources.repoRoot, rel);
    try {
      files.push({ path: rel, text: await readFile(absolute, 'utf8') });
    } catch (error) {
      return { ok: false, path: rel, detail: (error as Error).message };
    }
  }
  return { ok: true, files };
}

/**
 * The line ending this file already uses, and re-punctuating model output to
 * match it.
 *
 * **CONSOLIDATED AT INTEGRATION.** This block used to carry a private
 * `detectEol` — "majority of the breaks it has", not "does it contain a
 * `\r`" — because `ws/portability`'s `@wcag-bot/codemod` (`src/text.ts`,
 * exported from its index) was not in this branch's history yet. It is now:
 * `detectEol` below is that one, re-exported rather than kept as a second,
 * private copy that could drift from it.
 *
 * Checked before deleting the private one, as instructed rather than assumed:
 * the two are algebraically the same rule. This file's was `crlf * 2 >
 * totalBreaks`; `@wcag-bot/codemod`'s is `crlf > lfOnly` where `lfOnly =
 * totalBreaks - crlf` — substitute and they're identical, both default to
 * `\n` on a tie or on a file with no terminator at all. Verified concretely
 * too, against `packages/codemod/test/crlf.test.ts`'s own mixed-file cases:
 * `detectEol('a\r\nb\nc\r\n')` (2 CRLF vs 1 LF) and
 * `detectEol('a\nb\nc\r\n')` (2 LF vs 1 CRLF) land on `'\r\n'` / `'\n'` under
 * either definition. No reconciliation needed; this file's 2 EOL tests
 * (`provider.test.ts`, "line endings") and codemod's 14 pass unmodified.
 *
 * A target repo can hold CRLF files on any OS (a Windows contributor, a
 * `.gitattributes` that checks out CRLF), and a model asked to return a whole
 * file will return `\n`. Writing that back rewrites every line of the file: the
 * diff is 100% of it, `maxLinesChanged` refuses the patch, and the one real
 * change is invisible inside the noise. So the provider re-punctuates rather
 * than trusting either side.
 *
 * **But re-punctuating the WHOLE file was a defect of its own, and the worse
 * one.** `applyEol` used to split the reply and re-join it on the majority
 * ending — which rewrites every *minority*-ending line in a mixed-EOL file.
 * Those rewrites are real bytes on disk and `diffLines` cannot see them: it
 * splits on `/\r?\n/`, by design, so an EOL-only change is never a reported
 * line change. Round 15 reproduced the consequence end to end — a **2002-line**
 * git diff reported as `linesChanged = 2`, `checkScope` green against a
 * 400-line ceiling, and the PR body printing "2" beside "boundary satisfied".
 * A whole-file conversion is loud enough to be caught; a *partial* one is
 * structurally invisible to the instrument that is supposed to catch it.
 *
 * `reconcileEol` fixes the direction rather than the symptom: **a line whose
 * content did not change re-emits its original bytes, terminator included.**
 * Only a line the model actually changed takes the majority ending, because a
 * changed line has no original terminator to preserve (n lines can become m).
 * That restores the rule the portability branch states for every
 * RECONSTRUCTION site — an untouched line re-emits identical bytes — and it
 * makes `linesChanged` honest by construction: the only lines that can differ
 * byte-wise are the lines the diff counted.
 *
 * The alignment comes from `diffLines`, not from a second line-matcher written
 * here. That is deliberate and it is the load-bearing part: the alignment that
 * decides *which lines keep their bytes* is then the same alignment that
 * decides *how many lines changed*, so the two cannot drift into disagreeing
 * again. A private matcher would be a second source of truth about the same
 * question — the mistake CLAUDE.md records as "do not restate the oracle's
 * data", one layer down.
 */
export { detectEol };

/**
 * A model's whole-file reply, re-punctuated **only where it changed anything**.
 *
 * `original` supplies the bytes; `replacement` supplies the content; `eol` is
 * the file's majority ending, for lines that are genuinely new.
 */
export function reconcileEol(original: string, replacement: string, eol: Eol): string {
  const originalLines = splitWithTerminators(original);
  const replacementLines = splitLines(replacement);
  const unchanged = unchangedLineMap(original, replacement, originalLines.length, replacementLines.length);

  const last = replacementLines.length - 1;
  let out = '';
  for (let j = 0; j <= last; j++) {
    out += replacementLines[j];
    // The final line carries no terminator — `splitLines` yields n+1 parts for
    // n terminators, so the last part is whatever followed the last break,
    // including the empty string when the file ends with one.
    if (j === last) break;
    const i = unchanged.get(j);
    const original_ = i === undefined ? '' : (originalLines[i]?.eol ?? '');
    // `''` means that line was the original's last and had no terminator; it
    // needs one now, and the majority is the only defensible answer.
    out += original_ === '' ? eol : original_;
  }
  return out;
}

/**
 * Split for RECONSTRUCTION — content and the terminator that followed it.
 *
 * The counterpart `@wcag-bot/codemod` has no reason to own: its RECONSTRUCTION
 * sites insert one new break into an existing file and never take a whole
 * returned string apart. `content` matches `splitLines` element for element
 * (`/\r\n|\n/` and `/\r?\n/` accept exactly the same strings), which is what
 * lets the diff's indices address this array.
 */
function splitWithTerminators(text: string): readonly { readonly content: string; readonly eol: string }[] {
  const parts: { content: string; eol: string }[] = [];
  const breaks = /\r\n|\n/g;
  let index = 0;
  let match: RegExpExecArray | null;
  while ((match = breaks.exec(text)) !== null) {
    parts.push({ content: text.slice(index, match.index), eol: match[0] });
    index = breaks.lastIndex;
  }
  parts.push({ content: text.slice(index), eol: '' });
  return parts;
}

/**
 * `replacement` line index → `original` line index, for every pair the diff
 * calls unchanged.
 *
 * Derived from `diffLines`' hunks: what is *not* in a hunk is, by that
 * function's own construction, a run of identical lines aligned one to one.
 * Reading it back out this way keeps a single alignment in the system.
 *
 * Deliberately tolerant rather than assertive. If the two sides of a hunk ever
 * disagreed about where it starts, this maps fewer pairs and those lines fall
 * back to the majority ending — the old behaviour, for that file only. A throw
 * here would convert a cosmetic disagreement into a failed ticket.
 */
function unchangedLineMap(
  original: string,
  replacement: string,
  originalCount: number,
  replacementCount: number,
): ReadonlyMap<number, number> {
  const pairs = new Map<number, number>();
  let ai = 0;
  let bi = 0;
  for (const hunk of diffLines(original, replacement).hunks) {
    const same = Math.max(0, Math.min(hunk.beforeStart - 1 - ai, hunk.afterStart - 1 - bi));
    for (let k = 0; k < same; k++) pairs.set(bi + k, ai + k);
    ai += same + hunk.beforeLines.length;
    bi += same + hunk.afterLines.length;
  }
  for (let k = 0; ai + k < originalCount && bi + k < replacementCount; k++) pairs.set(bi + k, ai + k);
  return pairs;
}
