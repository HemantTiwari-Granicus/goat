import { createHash } from 'node:crypto';
import { readFileSync, readdirSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';

/**
 * Files that never change what the oracle decides: type-only declarations,
 * source maps, and TypeScript's own incremental-build bookkeeping. Everything
 * else is included on purpose — see `hashModuleTree`'s doc comment on why
 * over-inclusion, not under-inclusion, is the safe failure mode here.
 */
const EXCLUDED_SUFFIXES = ['.d.ts', '.map', '.tsbuildinfo'] as const;

function isExcluded(fileName: string): boolean {
  return EXCLUDED_SUFFIXES.some((suffix) => fileName.endsWith(suffix));
}

/**
 * Every emitted module file under `dir`, as paths relative to `dir` with `/`
 * separators (so the listing is stable across platforms).
 *
 * This WALKS the directory. It does not hand-list files — an explicit list is
 * the "safe-looking default" one level up from what this function exists to
 * fix (CLAUDE.md, "the defect shape that keeps recurring"): a new gate whose
 * author forgets to register it would stay silently uncovered by the version
 * hash, which is exactly the illegibility B14 is about.
 */
export function walkModuleFiles(dir: string, base: string = dir): string[] {
  const out: string[] = [];
  for (const name of readdirSync(dir)) {
    const full = join(dir, name);
    const st = statSync(full);
    if (st.isDirectory()) {
      out.push(...walkModuleFiles(full, base));
    } else if (!isExcluded(name)) {
      out.push(relative(base, full).split(sep).join('/'));
    }
  }
  return out;
}

/**
 * A single content hash over every emitted module file under `dir`.
 *
 * Each file contributes `relativePath + ':' + sha256(contents)`; the lines
 * are sorted (so hashing is independent of directory-read order) and folded
 * into one digest.
 *
 * **Fails closed on an empty walk.** Falling back to a composition-only hash
 * when zero files are found would silently stop covering behavior at all —
 * that failure mode is B14 itself, one level down: a version that quietly
 * means less than it claims to. `dir` is wrong (wrong package, un-built
 * `dist/`, an exclusion list that ate everything) is a bug to surface loudly,
 * never to paper over.
 *
 * **Deliberately over-inclusive.** This hashes every emitted file under
 * `dir` — `feedback.ts`, `substrate/*.ts`, everything — not just the files
 * judged to "decide" a verdict. Excluding files on that judgment is exactly
 * the kind of undocumented narrowing that turned into a determinism claim
 * nobody could audit; over-inclusion only ever produces a version bump that
 * didn't strictly need to happen, never a version that hides a real change.
 */
export function hashModuleTree(dir: string): string {
  const files = walkModuleFiles(dir).sort();
  if (files.length === 0) {
    throw new Error(
      `hashModuleTree(${dir}): walk found zero files. Refusing to fall back to a ` +
        'composition-only hash — that is the exact failure mode this function exists to close ' +
        '(a version that silently stops covering behavior). Check that the package is built ' +
        "(dist/ exists) or that the caller is pointed at src/ under vitest, and that the " +
        `exclusion list (${EXCLUDED_SUFFIXES.join(', ')}) has not swallowed everything.`,
    );
  }
  const digest = createHash('sha256');
  for (const file of files) {
    const contents = readFileSync(join(dir, file));
    const fileHash = createHash('sha256').update(contents).digest('hex');
    digest.update(`${file}:${fileHash}\n`);
  }
  return digest.digest('hex');
}

export function verifierVersionFromInputs(input: {
  readonly composition: unknown;
  readonly atVocabVersion: string;
  readonly moduleHash: string;
  readonly axeEngine: { readonly name: string; readonly version: string; readonly sourceSha256: string };
}): string {
  const hash = createHash('sha256').update(JSON.stringify(input)).digest('hex').slice(0, 12);
  return `oracle-${hash}`;
}
