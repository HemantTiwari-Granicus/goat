/**
 * Post-transform re-parse guard.
 *
 * The JSX tag-truncation class (`/<button\b[^>]*>/` stopping at the first `>`
 * inside `onClick={() => go()}`) produced patches whose `after` text was not
 * valid TypeScript. Every gate downstream stayed green because the ACT corpus
 * is static HTML and nothing in this package re-parsed the result.
 *
 * After a transform (or any `buildPatch` caller) produces edited source, a
 * path maps to a **parser** (see `PARSERS` / `parserForPath`):
 *   - parser exists → re-parse; refuse on diagnostics
 *   - anything else: **refuse**. Skipping silently was fail-open.
 *
 * A parser must be **synchronous** (`buildPatch` is sync) and must verify
 * embedded script blocks when the host format stores them as raw text (Vue
 * SFCs: `@vue/compiler-sfc` accepts a broken `<script setup>`). If neither
 * holds, the extension stays refused. A fake parse that always returns ok is
 * the fail-open class this guard exists to kill.
 *
 * `.html`/`.htm`: parse5 (WHATWG) is error-tolerant and always returns a
 * document, so "parse succeeded" is not a check. The guard refuses only on
 * `FATAL_HTML_PARSE_CODES`: codes measured on tag-truncation corruption that
 * never appear in the 1,134 ACT corpus fixtures. Corpus codes are tolerated
 * (`TOLERATED_HTML_PARSE_CODES`). See docs/history/sessions/2026-08-14-html-parser.md.
 *
 * `.astro`: `@astrojs/compiler/sync` is synchronous, but `parse()` emits no
 * diagnostics on truncated expressions or broken frontmatter (frontmatter is
 * raw text; markup expressions are stored without JS validation). Wiring it
 * as `parse` would be fail-open. Stays `refuse` until a verifying sync path
 * exists.
 *
 * Enforced in two places so a transform cannot opt out:
 *   1. every entry in `TRANSFORMS` is wrapped
 *   2. `buildPatch` re-checks before returning a patch
 */

import postcss from 'postcss';
import postcssScss from 'postcss-scss';
import { parse as parseHtml } from 'parse5';
import { parse as parseSvelte } from 'svelte/compiler';
import * as ts from 'typescript';
import { parse as parseVueSfc } from '@vue/compiler-sfc';
import { refuse, type Refusal } from './types.js';
import type { TransformOk, TransformResult } from './transforms/kit.js';

/** How the guard treats a path's extension. */
export type ParseGuardDisposition = 'parse' | 'skip' | 'refuse';

export type ParseCheck = { ok: true } | { ok: false; diagnostics: readonly string[] };

export interface SourceParser {
  readonly id: string;
  parse(path: string, text: string): ParseCheck;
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

function parseTsDiagnostics(path: string, text: string, kind: ts.ScriptKind): readonly ts.Diagnostic[] {
  const sourceFile = ts.createSourceFile(path, text, ts.ScriptTarget.Latest, /*setParentNodes*/ true, kind);
  // `parseDiagnostics` is populated by createSourceFile but not on the public
  // SourceFile type: reading it is the supported parse-only check.
  const diags = (sourceFile as ts.SourceFile & { parseDiagnostics?: readonly ts.Diagnostic[] }).parseDiagnostics;
  return diags ?? [];
}

/** Format TS parse errors for a whole file (no line offset). */
function formatTsDiags(path: string, text: string, diags: readonly ts.Diagnostic[]): string[] {
  return diags
    .filter((d) => d.category === ts.DiagnosticCategory.Error)
    .map((d) => {
      const msg = ts.flattenDiagnosticMessageText(d.messageText, '\n');
      const pos = d.start !== undefined ? sourcePosition(text, d.start) : undefined;
      return pos ? `${path}:${pos.line}:${pos.col}: ${msg}` : `${path}: ${msg}`;
    });
}

/**
 * Re-parse a script block that a host format stored as raw text.
 * `blockStartLine` is 1-based (Vue `loc.start.line`); TS positions are offset
 * into the `.vue` file so diagnostics point at the real line.
 */
function checkEmbeddedScript(
  path: string,
  content: string,
  kind: ts.ScriptKind,
  blockStartLine: number,
  blockStartColumn: number,
): string[] {
  const sourceFile = ts.createSourceFile(
    `${path}#script`,
    content,
    ts.ScriptTarget.Latest,
    /*setParentNodes*/ true,
    kind,
  );
  const diags =
    (sourceFile as ts.SourceFile & { parseDiagnostics?: readonly ts.Diagnostic[] }).parseDiagnostics ?? [];
  return diags
    .filter((d) => d.category === ts.DiagnosticCategory.Error)
    .map((d) => {
      const msg = ts.flattenDiagnosticMessageText(d.messageText, '\n');
      if (d.start === undefined) return `${path}: ${msg}`;
      const { line, character } = sourceFile.getLineAndCharacterOfPosition(d.start);
      // Vue loc.start is 1-based; getLineAndCharacter is 0-based within content.
      const fileLine = blockStartLine + line;
      const fileCol = line === 0 ? blockStartColumn + character : character + 1;
      return `${path}:${fileLine}:${fileCol}: ${msg}`;
    });
}

function scriptKindFromLang(lang: string | undefined): ts.ScriptKind {
  const l = (lang ?? '').toLowerCase();
  if (l === 'tsx') return ts.ScriptKind.TSX;
  if (l === 'ts') return ts.ScriptKind.TS;
  if (l === 'jsx') return ts.ScriptKind.JSX;
  return ts.ScriptKind.JS;
}

export function scriptKindForPath(path: string): ts.ScriptKind | null {
  if (/\.tsx$/i.test(path)) return ts.ScriptKind.TSX;
  if (/\.jsx$/i.test(path)) return ts.ScriptKind.JSX;
  if (/\.ts$/i.test(path)) return ts.ScriptKind.TS;
  if (/\.mjs$/i.test(path) || /\.cjs$/i.test(path) || /\.js$/i.test(path)) return ts.ScriptKind.JS;
  return null;
}

const typescriptParser: SourceParser = {
  id: 'typescript',
  parse(path, text) {
    const kind = scriptKindForPath(path);
    if (kind === null) {
      return { ok: false, diagnostics: [`${path}: internal guard error: typescript parser with no ScriptKind`] };
    }
    const formatted = formatTsDiags(path, text, parseTsDiagnostics(path, text, kind));
    return formatted.length === 0 ? { ok: true } : { ok: false, diagnostics: formatted };
  },
};

/**
 * Vue SFC: compiler-sfc reports template/structure errors, but `<script>` /
 * `<script setup>` bodies are raw text. Re-parse each with the TypeScript path
 * (lang ts/tsx → TS/TSX, else JS) or a truncated expression inside setup is
 * invisible — the fail-open class this guard exists to prevent.
 */
const vueSfcParser: SourceParser = {
  id: 'vue-sfc',
  parse(path, text) {
    const { descriptor, errors } = parseVueSfc(text, { filename: path });
    const diagnostics: string[] = [];
    for (const err of errors) {
      const loc = 'loc' in err && err.loc ? err.loc : undefined;
      const start = loc && 'start' in loc ? loc.start : undefined;
      const msg = err.message;
      if (start && typeof start.line === 'number') {
        diagnostics.push(`${path}:${start.line}:${start.column ?? 1}: ${msg}`);
      } else {
        diagnostics.push(`${path}: ${msg}`);
      }
    }
    for (const block of [descriptor.script, descriptor.scriptSetup]) {
      if (!block) continue;
      diagnostics.push(
        ...checkEmbeddedScript(
          path,
          block.content,
          scriptKindFromLang(block.lang),
          block.loc.start.line,
          block.loc.start.column,
        ),
      );
    }
    return diagnostics.length === 0 ? { ok: true } : { ok: false, diagnostics };
  },
};

/**
 * Svelte: `svelte/compiler` `parse({ modern: true })` throws on script and
 * template expression syntax errors (verified: a truncated `on:click={() =>`
 * and a broken `<script>` both throw). Script is not left as unverified raw
 * text the way Vue's SFC script blocks are — no second TS pass required.
 */
const svelteParser: SourceParser = {
  id: 'svelte',
  parse(path, text) {
    try {
      parseSvelte(text, { modern: true, filename: path });
      return { ok: true };
    } catch (error) {
      const err = error as {
        message?: string;
        start?: { line: number; column: number };
        position?: readonly [number, number];
      };
      const msg = (err.message ?? String(error)).split('\n')[0] ?? 'parse error';
      if (err.start && typeof err.start.line === 'number') {
        return {
          ok: false,
          diagnostics: [`${path}:${err.start.line}:${err.start.column + 1}: ${msg}`],
        };
      }
      if (err.position && typeof err.position[0] === 'number') {
        const pos = sourcePosition(text, err.position[0]);
        return { ok: false, diagnostics: [`${path}:${pos.line}:${pos.col}: ${msg}`] };
      }
      return { ok: false, diagnostics: [`${path}: ${msg}`] };
    }
  },
};

function cssSyntaxDiagnostic(path: string, error: unknown): string {
  const err = error as { reason?: string; message?: string; line?: number; column?: number };
  const msg = err.reason ?? err.message ?? String(error);
  if (typeof err.line === 'number' && typeof err.column === 'number') {
    return `${path}:${err.line}:${err.column}: ${msg}`;
  }
  return `${path}: ${msg}`;
}

const postcssCssParser: SourceParser = {
  id: 'postcss',
  parse(path, text) {
    try {
      postcss.parse(text, { from: path });
      return { ok: true };
    } catch (error) {
      return { ok: false, diagnostics: [cssSyntaxDiagnostic(path, error)] };
    }
  },
};

const postcssScssParser: SourceParser = {
  id: 'postcss-scss',
  parse(path, text) {
    try {
      postcssScss.parse(text, { from: path });
      return { ok: true };
    } catch (error) {
      return { ok: false, diagnostics: [cssSyntaxDiagnostic(path, error)] };
    }
  },
};

/**
 * WHATWG parse-error codes that appear in the ACT corpus (1,134 fixtures) and
 * must be tolerated or phase4 goes red. Named so a future tightening is a
 * visible diff, not a silent behavioural change.
 *
 * Measured against parse5@8.0.1 with `onParseError` (see session report).
 */
export const TOLERATED_HTML_PARSE_CODES = Object.freeze([
  'missing-doctype',
  'duplicate-attribute',
  'non-void-html-element-start-tag-with-trailing-solidus',
  'non-conforming-doctype',
  'unexpected-question-mark-instead-of-tag-name',
  'eof-in-element-that-can-contain-only-text',
] as const);

/**
 * Codes measured on the tag-truncation corruption class that never appear in
 * the ACT corpus. `eof-in-tag` is the primary signal: every synthetic truncation
 * fixture produced it. The others appear when truncating mid-attribute leaves
 * the tokenizer in a bad attribute/tag state.
 *
 * Round-trip (parse → serialize → re-parse, compare trees) changed 0/1134
 * corpus files and 0/7 synthetic corruptions: kept out of the guard.
 */
export const FATAL_HTML_PARSE_CODES: ReadonlySet<string> = new Set([
  'eof-in-tag',
  'unexpected-solidus-in-tag',
  'unexpected-character-in-attribute-name',
  'missing-whitespace-between-attributes',
  'unexpected-character-in-unquoted-attribute-value',
  'end-tag-without-matching-open-element',
]);

/**
 * A tag name the HTML grammar cannot produce.
 *
 * Allows ASCII alphanumerics plus `-`, `_`, `.` (custom elements) and `:`
 * (XML namespace prefixes — the corpus carries an EARL/RDF fixture whose
 * elements are `rdf:RDF` and `earl:TestResult`, and Angular templates spell
 * foreign content `svg:g`). Case is kept because parse5 preserves camelCase for
 * foreign content — `clipPath`, `linearGradient`, `foreignObject`.
 *
 * What is deliberately excluded is the corruption signature and nothing else:
 * `<`, quotes, `=`, `/` and whitespace inside a tag name.
 */
const VALID_TAG_NAME = /^[A-Za-z][A-Za-z0-9._:-]*$/;

/** Every `tagName` in the tree, depth-first. */
function tagNames(node: unknown, out: string[] = []): string[] {
  const n = node as { tagName?: string; childNodes?: readonly unknown[] };
  if (typeof n.tagName === 'string') out.push(n.tagName);
  for (const child of n.childNodes ?? []) tagNames(child, out);
  return out;
}

/**
 * HTML via parse5: the parser never fails, so success is defined as "no fatal
 * `onParseError` codes". Tolerating every code would be the Astro fail-open.
 *
 * The code policy alone is not sufficient, and the gap is structural rather
 * than a matter of tuning. Deleting the `>` of a tag that has NO attributes —
 * `<label>` → `<label` — makes the tokenizer swallow what follows into the tag
 * name (`labelusername<input`) while emitting only
 * `non-void-html-element-start-tag-with-trailing-solidus`, which 3 clean corpus
 * files also produce and therefore cannot be fatal. Measured: 20 of 1134 corpus
 * cases have a bare first tag and all 20 shipped as `ok` under codes alone.
 *
 * So the tag names themselves are checked. A name containing `<`, `"`, `=` or a
 * space is not a tolerance judgement — the HTML grammar cannot produce it, so it
 * is corruption by construction. Verified: 0 of 1134 clean corpus files trip it.
 */
const htmlParser: SourceParser = {
  id: 'parse5-html',
  parse(path, text) {
    const diagnostics: string[] = [];
    const doc = parseHtml(text, {
      sourceCodeLocationInfo: true,
      onParseError(err) {
        if (!FATAL_HTML_PARSE_CODES.has(err.code)) return;
        diagnostics.push(`${path}:${err.startLine}:${err.startCol}: ${err.code}`);
      },
    });
    for (const name of tagNames(doc)) {
      if (VALID_TAG_NAME.test(name)) continue;
      diagnostics.push(
        `${path}: parsed an element named ${JSON.stringify(name)}, which the HTML grammar cannot ` +
          `produce — the edit truncated a tag and the tokenizer swallowed what followed into its name`,
      );
    }
    return diagnostics.length === 0 ? { ok: true } : { ok: false, diagnostics };
  },
};

const PARSER_BY_EXT: Readonly<Record<string, SourceParser>> = {
  '.ts': typescriptParser,
  '.tsx': typescriptParser,
  '.js': typescriptParser,
  '.jsx': typescriptParser,
  '.mjs': typescriptParser,
  '.cjs': typescriptParser,
  '.vue': vueSfcParser,
  '.svelte': svelteParser,
  '.scss': postcssScssParser,
  // `.css` → parse: decided by running `node eval/phase4/verify-transforms.mjs`
  // after wiring postcss. If that gate broke, revert to skip (see session report).
  '.css': postcssCssParser,
  // `.html`/`.htm` → parse with fatal-code policy (docs/history/sessions/2026-08-14-html-parser.md).
  '.html': htmlParser,
  '.htm': htmlParser,
};

export function parserForPath(path: string): SourceParser | null {
  const base = path.includes('/') || path.includes('\\') ? path.replace(/^.*[/\\]/, '') : path;
  const dot = base.lastIndexOf('.');
  if (dot < 0) return null;
  const ext = base.slice(dot).toLowerCase();
  return PARSER_BY_EXT[ext] ?? null;
}

/**
 * Classify a path for the re-parse guard.
 *
 * Parser in the registry → `parse`. Everything else → `refuse`. No `skip`
 * extensions remain (`.html`/`.htm` are parsed under the fatal-code policy).
 */
export function dispositionForPath(path: string): ParseGuardDisposition {
  if (parserForPath(path) !== null) return 'parse';
  return 'refuse';
}

export function checkScriptParses(path: string, text: string): ParseCheck {
  const disposition = dispositionForPath(path);
  if (disposition === 'refuse') {
    return {
      ok: false,
      diagnostics: [
        `${path}: extension is not verifiable by the re-parse guard ` +
          `(parsed: .ts/.tsx/.js/.jsx/.mjs/.cjs/.vue/.svelte/.scss/.css/.html/.htm). ` +
          `Refusing rather than emitting an unverified edit.`,
      ],
    };
  }
  const parser = parserForPath(path);
  if (parser === null) {
    return {
      ok: false,
      diagnostics: [`${path}: internal guard error: disposition 'parse' with no parser`],
    };
  }
  return parser.parse(path, text);
}

/**
 * Refuse when any edited file's `after` text cannot be verified as parseable.
 *
 * Covers both: sources that fail their parser, and extensions the guard cannot
 * verify at all (fail closed).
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
        `formats without a synchronous verifying parser). Refusing instead. Add a synchronous ` +
        `parser that verifies script blocks, or keep edits inside a parsed extension ` +
        `(.ts/.tsx/.js/.jsx/.mjs/.cjs/.vue/.svelte/.scss/.css/.html/.htm).`,
      evidence,
    );
  }

  return refuse(
    'unparseable-output',
    `${who} produced source that does not parse. Emitting it would ship a syntax error; refusing instead. ` +
      `Usually this means a markup edit truncated a tag on a \`>\` inside an expression : the tag scanner ` +
      `must be quote-/brace-/generic-aware, and this guard is the backstop when it is not.`,
    evidence,
  );
}

/** Registry wrapper: every transform's successful result passes through here. */
export function guardTransformOutput(result: TransformOk): TransformResult {
  const refusal = refuseIfUnparseable(result.edits, 'the transform');
  return refusal ?? result;
}
