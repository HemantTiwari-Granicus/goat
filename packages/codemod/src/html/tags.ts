/**
 * Iterate the open tags of a source window — quote- and brace-aware.
 *
 * **The first version used `/<([A-Za-z][-\w:.]*)\b[^>]*>/g` and its docstring
 * argued that truncating on a `>` inside an attribute was safe, because "a
 * truncated tag fails the attribute lookup rather than matching the wrong
 * element — a skipped fix". Adversarial review proved that reasoning applies
 * only to REMOVALS.** `setAttribute` inserts before the tag's last character,
 * and on a truncated tag that character is a `>` sitting inside an attribute
 * value, so appending corrupts the file:
 *
 *     <button onClick={() => go()}>   →   <button onClick={() = tabindex="-1"> go()}>
 *     <html data-nav="a > b">         →   <html data-nav="a lang="en"> b">
 *
 * The first is a syntax error in a `.tsx` file, and every JSX arrow handler on a
 * focusable element inside `aria-hidden` hits it. Apex is React, so this was not
 * a theoretical input.
 *
 * Scanning now tracks quotes and JSX brace depth, so a `>` only ends the tag
 * when it is genuinely outside both. A tag whose quotes never close runs to the
 * end of the file, which yields no usable attributes and therefore no edit —
 * the safe direction.
 */

export interface OpenTag {
  /** Lower-cased element name. */
  readonly name: string;
  /** The full open tag text, e.g. `<div aria-hidden="true">`. */
  readonly tag: string;
  /** Offset of the tag within the window it was found in. */
  readonly index: number;
  /** `<br />`, `<Foo />` — a self-closing tag has no children. */
  readonly selfClosing: boolean;
}

const TAG_START = /<([A-Za-z][-\w:.]*)/g;

/**
 * Regions a markup transform must not edit: comments, and the contents of
 * `<script>`/`<style>`.
 *
 * A transform that rewrites commented-out markup reports a change that alters
 * nothing a browser will ever read — `buildPatch` only checks that *some* diff
 * exists, so the false claim passes every check downstream. Review demonstrated
 * it on both `strip-invalid-role` and `hide-focusable-from-aria-hidden`.
 */
export function inertRegions(text: string): { start: number; end: number }[] {
  const out: { start: number; end: number }[] = [];
  const COMMENT = /<!--[\s\S]*?(?:-->|$)/g;
  for (let m = COMMENT.exec(text); m; m = COMMENT.exec(text)) {
    out.push({ start: m.index, end: m.index + m[0].length });
  }
  const RAW = /<(script|style)\b[^>]*>[\s\S]*?(?:<\/\1\s*>|$)/gi;
  for (let m = RAW.exec(text); m; m = RAW.exec(text)) {
    out.push({ start: m.index, end: m.index + m[0].length });
  }
  return out;
}

/**
 * Find the `>` that really ends this open tag.
 *
 * Returns `null` when the tag never closes — an unterminated quote, most often,
 * which means the source is not markup this transform can reason about.
 *
 * Tracks, outside of which a `>` is not the tag end:
 *   - quotes (`"`, `'`, `` ` ``)
 *   - JSX expression braces (`onClick={() => go()}` — the arrow's `>`)
 *   - TypeScript type arguments (`<Foo<Bar> prop={x}>` — the generic's `>`)
 */
export function endOfTag(text: string, from: number): number | null {
  let quote: string | null = null;
  let braces = 0;
  let angles = 0;
  for (let i = from; i < text.length; i++) {
    const c = text[i] as string;
    if (quote !== null) {
      if (c === '\\' && i + 1 < text.length) {
        i++;
        continue;
      }
      if (c === quote) quote = null;
      continue;
    }
    if (braces > 0) {
      // Template literals and strings inside `{…}` must not confuse brace depth
      // (`title={`a > b`}` keeps the `>` inside the expression).
      if (c === '"' || c === "'" || c === '`') {
        quote = c;
        continue;
      }
      if (c === '{') {
        braces++;
        continue;
      }
      if (c === '}') {
        braces--;
        continue;
      }
      continue;
    }
    if (angles > 0) {
      if (c === '"' || c === "'") {
        quote = c;
        continue;
      }
      if (c === '<') {
        angles++;
        continue;
      }
      if (c === '>') {
        angles--;
        continue;
      }
      continue;
    }
    if (c === '"' || c === "'" || c === '`') {
      quote = c;
      continue;
    }
    // JSX: `onClick={() => go()}` legitimately contains `>` and quotes.
    if (c === '{') {
      braces++;
      continue;
    }
    // TSX type args: `<Foo<Bar> …>` — a bare `<` here is a generic, not a child.
    if (c === '<') {
      angles++;
      continue;
    }
    if (c === '>') return i;
  }
  return null;
}

export function eachOpenTag(window: string, options?: { includeInert?: boolean }): OpenTag[] {
  const skip = options?.includeInert === true ? [] : inertRegions(window);
  const inInert = (i: number) => skip.some((r) => i >= r.start && i < r.end);

  const out: OpenTag[] = [];
  TAG_START.lastIndex = 0;
  for (let m = TAG_START.exec(window); m; m = TAG_START.exec(window)) {
    if (inInert(m.index)) continue;
    const end = endOfTag(window, m.index + m[0].length);
    if (end === null) continue;
    const tag = window.slice(m.index, end + 1);
    out.push({
      name: (m[1] as string).toLowerCase(),
      tag,
      index: m.index,
      selfClosing: /\/\s*>$/.test(tag),
    });
    // Resume after this tag so a `<` inside an attribute value cannot be read
    // as the start of another one.
    TAG_START.lastIndex = end + 1;
  }
  return out;
}
