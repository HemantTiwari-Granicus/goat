/**
 * Post-transform re-parse guard.
 *
 * The JSX tag-truncation class (`/<button\b[^>]*>/` stopping at the first `>`
 * inside `onClick={() => go()}`) produced patches whose `after` text was not
 * valid TypeScript. Every gate downstream stayed green because the ACT corpus
 * is static HTML and nothing in this package re-parsed the result.
 *
 * After a transform (or any `buildPatch` caller) produces edited source:
 *   - `.ts`/`.tsx`/`.js`/`.jsx`/`.mjs`/`.cjs`: re-parse with the TypeScript
 *     compiler; refuse on parse errors
 *   - `.html`/`.htm`/`.css`: deliberately skipped (ACT corpus + CSS transforms;
 *     no TS parser applies). Keep this behaviour unchanged.
 *   - anything else (`.vue`, `.svelte`, `.astro`, `.scss`, …): **refuse**.
 *     Skipping silently was fail-open: a truncated edit on a non-React repo
 *     returned as a plausible patch with no verification at all.
 *
 * Do not add Vue/Svelte parsers here. Loud refusal is the contract; parsing
 * those formats is a separate ticket.
 *
 * Enforced in two places so a transform cannot opt out:
 *   1. every entry in `TRANSFORMS` is wrapped
 *   2. `buildPatch` re-checks before returning a patch
 */

import * as ts from 'typescript';
import { refuse, type Refusal } from './types.js';
import type { TransformOk, TransformResult } from './transforms/kit.js';

/** How the guard treats a path's extension. */
export type ParseGuardDisposition = 'parse' | 'skip' | 'refuse';

export function scriptKindForPath(path: string): ts.ScriptKind | null {
  if (/\.tsx$/i.test(path)) return ts.ScriptKind.TSX;
  if (/\.jsx$/i.test(path)) return ts.ScriptKind.JSX;
  if (/\.ts$/i.test(path)) return ts.ScriptKind.TS;
  if (/\.mjs$/i.test(path) || /\.cjs$/i.test(path) || /\.js$/i.test(path)) return ts.ScriptKind.JS;
  return null;
}

/**
 * Classify a path for the re-parse guard.
 *
 * `skip` is only for extensions the ACT / CSS paths deliberately leave
 * unverified. Every other non-parseable extension is `refuse`.
 */
export function dispositionForPath(path: string): ParseGuardDisposition {
  if (scriptKindForPath(path) !== null) return 'parse';
  // `.htm` rides with `.html`: same deliberate ACT-corpus exemption.
  if (/\.(html?|css)$/i.test(path)) return 'skip';
  return 'refuse';
}

function parseDiagnostics(path: string, text: string, kind: ts.ScriptKind): readonly ts.Diagnostic[] {
  const sourceFile = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, /*setParentNodes*/ true, kind);
  // `parseDiagnostics` is populated by createSourceFile but not on the public
  // SourceFile type: reading it is the supported parse-only check.
  const diags = (sourceFile as ts.SourceFile & { parseDiagnostics?: readonly ts.Diagnostic[] }).parseDiagnostics;
  return diags ?? [];
}

export function checkScriptParses(
  path: string,
  text: string,
): { ok: true } | { ok: false; diagnostics: readonly string[] } {
  const disposition = dispositionForPath(path);
  if (disposition === 'skip') return { ok: true };
  if (disposition === 'refuse') {
    return {
      ok: false,
      diagnostics: [
        `${path}: extension is not verifiable by the re-parse guard ` +
          `(only .ts/.tsx/.js/.jsx/.mjs/.cjs are parsed; .html/.htm/.css are deliberately skipped). ` +
          `Refusing rather than emitting an unverified edit.`,
      ],
    };
  }
  const kind = scriptKindForPath(path);
  // disposition === 'parse' implies kind is non-null; narrow for the typechecker.
  if (kind === null) {
    return {
      ok: false,
      diagnostics: [`${path}: internal guard error: disposition 'parse' with no ScriptKind`],
    };
  }
  const diags = parseDiagnostics(path, text, kind).filter((d) => d.category === ts.DiagnosticCategory.Error);
  if (diags.length === 0) return { ok: true };
  return {
    ok: false,
    diagnostics: diags.map((d) => {
      const msg = ts.flattenDiagnosticMessageText(d.messageText, '\n');
      const pos = d.start !== undefined ? sourcePosition(text, d.start) : undefined;
      return pos ? `${path}:${pos.line}:${pos.col}: ${msg}` : `${path}: ${msg}`;
    }),
  };
}

function sourcePosition(text: string, start: number): { line: number; col: number } {
  let line = 1;
  let lastNl = -1;
  for (let i = 0; i < start && i < text.length; i++) {
    if (text[i] === '\n') {
      line++;
      lastNl = i;
    }
  }
  return { line, col: start - lastNl };
}

/**
 * Refuse when any edited file's `after` text cannot be verified as parseable.
 *
 * Covers both: JS/TS that fails to parse, and extensions the guard cannot
 * verify at all (fail closed). `.html`/`.css` remain exempt.
 *
 * Used by the transform registry wrapper and by `buildPatch`.
 */
export function refuseIfUnparseable(
  edits: readonly { readonly path: string; readonly after: string }[],
  who: string,
): Refusal | null {
  const evidence: string[] = [];
  let sawUnverifiable = false;
  let sawParseError = false;
  for (const edit of edits) {
    const disposition = dispositionForPath(edit.path);
    if (disposition === 'refuse') sawUnverifiable = true;
    const check = checkScriptParses(edit.path, edit.after);
    if (!check.ok) {
      if (disposition === 'parse') sawParseError = true;
      evidence.push(...check.diagnostics);
    }
  }
  if (evidence.length === 0) return null;

  if (sawUnverifiable && !sawParseError) {
    return refuse(
      'unparseable-output',
      `${who} edited a file whose extension the re-parse guard cannot verify. ` +
        `Emitting it would ship an unverified edit (the tag-truncation class returns invisibly on ` +
        `non-JS/TS sources). Refusing instead. Add a parser for that format, or keep edits inside ` +
        `.ts/.tsx/.js/.jsx/.mjs/.cjs (parsed) or .html/.htm/.css (deliberately skipped for the ACT corpus).`,
      evidence,
    );
  }

  return refuse(
    'unparseable-output',
    `${who} produced source that does not parse. Emitting it would ship a syntax error; refusing instead. ` +
      `Usually this means a markup edit truncated a JSX tag on a \`>\` inside an expression : the tag scanner ` +
      `must be quote-/brace-/generic-aware, and this guard is the backstop when it is not.`,
    evidence,
  );
}

/** Registry wrapper: every transform's successful result passes through here. */
export function guardTransformOutput(result: TransformOk): TransformResult {
  const refusal = refuseIfUnparseable(result.edits, 'the transform');
  return refusal ?? result;
}
