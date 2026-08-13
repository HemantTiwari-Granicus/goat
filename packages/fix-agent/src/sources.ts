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
 * The line ending this file already uses — **majority of the breaks it has**, not
 * "does it contain a `\r`".
 *
 * **CONSOLIDATE AT INTEGRATION.** `ws/portability` adds `detectEol` and
 * `splitLines` to `@wcag-bot/codemod` (`src/text.ts`, exported from its index)
 * for exactly this purpose; that branch is not in this one's history, so this is
 * a deliberately minimal private stand-in with one call site (`provider.ts`).
 * Replacing it is a one-line import — delete these two functions and re-export
 * the shared pair — **after checking the two definitions agree**: this one is a
 * strict majority of the file's own breaks, and a first-break-wins or
 * any-CRLF-wins rule differs on a mixed file, which is the file that matters.
 *
 * A target repo can hold CRLF files on any OS (a Windows contributor, a
 * `.gitattributes` that checks out CRLF), and a model asked to return a whole
 * file will return `\n`. Writing that back rewrites every line of the file: the
 * diff is 100% of it, `maxLinesChanged` refuses the patch, and the one real
 * change is invisible inside the noise. So the provider re-applies the original
 * ending rather than trusting either side.
 *
 * A file with no line break at all has no measurable ending and gets `\n`. That
 * is stated rather than inferred: there is nothing to preserve.
 */
export function detectEol(text: string): '\n' | '\r\n' {
  const parts = text.split('\n');
  const breaks = parts.length - 1;
  if (breaks === 0) return '\n';
  let crlf = 0;
  for (let i = 0; i < breaks; i++) if (parts[i]?.endsWith('\r')) crlf++;
  return crlf * 2 > breaks ? '\r\n' : '\n';
}

/**
 * Re-punctuate model output with the file's own line ending.
 *
 * Splitting on `/\r?\n/` and joining is deliberately total: whatever mixture the
 * model returned, the file that lands is consistent with itself and with what
 * was there before.
 */
export function applyEol(text: string, eol: '\n' | '\r\n'): string {
  return text.split(/\r?\n/).join(eol);
}
