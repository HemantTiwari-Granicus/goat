/**
 * Iterate the open tags of a source window.
 *
 * `[^>]*>` is the same approximation `strip-generic-aria-label` already uses,
 * and it is wrong in exactly one way: an attribute value containing a literal
 * `>` ends the match early. That is survivable here because every transform
 * built on this only ever *removes* a named attribute or appends one, and a
 * truncated tag fails the attribute lookup rather than matching the wrong
 * element — a skipped fix, which the oracle then reports as still-failing.
 *
 * The alternative is a real parser, which changes what a "patch" is: these
 * transforms return the author's own bytes with one attribute edited, and a
 * parse/serialise round trip would reformat untouched markup and bury the
 * change. `buildPatch` checks the claimed change against the actual diff, so
 * incidental rewrites are not free.
 */

const OPEN_TAG = /<([A-Za-z][-\w:.]*)\b[^>]*>/g;

export interface OpenTag {
  /** Lower-cased element name. */
  readonly name: string;
  /** The full open tag text, e.g. `<div aria-hidden="true">`. */
  readonly tag: string;
  /** Offset of the tag within the window it was found in. */
  readonly index: number;
}

export function eachOpenTag(window: string): OpenTag[] {
  const out: OpenTag[] = [];
  OPEN_TAG.lastIndex = 0;
  for (let m = OPEN_TAG.exec(window); m; m = OPEN_TAG.exec(window)) {
    out.push({ name: (m[1] as string).toLowerCase(), tag: m[0], index: m.index });
  }
  return out;
}
