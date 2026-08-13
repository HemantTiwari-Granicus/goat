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
import { detectEol, splitLines, type Eol } from '@wcag-bot/codemod';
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
 * change is invisible inside the noise. So the provider re-applies the original
 * ending rather than trusting either side.
 *
 * `applyEol` has no counterpart to import: `@wcag-bot/codemod`'s own
 * RECONSTRUCTION sites insert one new line into an existing file and never
 * need to re-punctuate a whole returned string the way a model-authored
 * whole-file replacement does here. Rebuilt on `splitLines` — the other half
 * of codemod's EOL-agnostic pair — rather than keeping a second private copy
 * of the same `/\r?\n/` split.
 */
export { detectEol };

export function applyEol(text: string, eol: Eol): string {
  return splitLines(text).join(eol);
}
