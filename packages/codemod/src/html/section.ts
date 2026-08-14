/**
 * Restrict a rewrite to one `<section id="…">`.
 *
 * Carried over from `eval/phase2/fix.mjs` with its two hard-won properties
 * intact, because both were measured defects:
 *
 *  - **A duplicate id makes the window ambiguous, and ambiguity is a refusal.**
 *    The first version took the first match, rewrote it, reported success, and
 *    left the second instance defective — a partial fix presented as a complete
 *    one.
 *  - **The matching close tag is found by counting depth**, not by
 *    `indexOf('</section>')`. A nested `<section>` terminates the naive search
 *    early; everything after it was never scanned, so cards went unseen, never
 *    reached the `unresolved` list, and the transform's *own escalation guard*
 *    was silently disabled. Nested sections are legal HTML5 and routine in card
 *    markup.
 *
 * Open tags are found via `eachOpenTag` (quote-/brace-/generic-aware). The old
 * `/<section\b[^>]*>/` form truncated on a `>` inside a JSX attribute and then
 * either missed the section or handed a truncated tag to an insertion edit.
 */

import { getAttribute } from './attrs.js';
import { eachOpenTag } from './tags.js';

export type SectionWindow =
  | {
      readonly ok: true;
      readonly head: string;
      readonly body: string;
      readonly tail: string;
      /** Offset of `body` within the original text — for reporting positions. */
      readonly start: number;
    }
  | { readonly ok: false; readonly kind: 'target-not-found' | 'ambiguous-target'; readonly reason: string };

export function sectionWindow(html: string, sectionId: string): SectionWindow {
  const sectionOpens = eachOpenTag(html).filter((t) => {
    if (t.name !== 'section') return false;
    return getAttribute(t.tag, 'id')?.value === sectionId;
  });

  if (sectionOpens.length === 0) {
    return { ok: false, kind: 'target-not-found', reason: `no <section id="${sectionId}"> in this source` };
  }
  if (sectionOpens.length > 1) {
    return {
      ok: false,
      kind: 'ambiguous-target',
      reason:
        `<section id="${sectionId}"> appears ${sectionOpens.length} times, so the rewrite window is ambiguous. ` +
        `Rewriting the first one reports a complete fix and leaves the rest defective.`,
    };
  }

  const open = sectionOpens[0]!;
  const openEnd = open.index + open.tag.length;

  // Depth-count nested `<section>` opens (brace-aware) against `</section>` closes.
  const nestedOpens = eachOpenTag(html)
    .filter((t) => t.name === 'section' && t.index > open.index)
    .map((t) => t.index);
  const CLOSE = /<\/section\s*>/gi;
  CLOSE.lastIndex = openEnd;
  let depth = 1;
  let close = -1;
  let nextNested = 0;
  for (let m = CLOSE.exec(html); m; m = CLOSE.exec(html)) {
    while (nextNested < nestedOpens.length && (nestedOpens[nextNested] as number) < m.index) {
      depth++;
      nextNested++;
    }
    depth--;
    if (depth === 0) {
      close = m.index;
      break;
    }
  }
  if (close < 0) {
    return {
      ok: false,
      kind: 'target-not-found',
      reason:
        `<section id="${sectionId}"> is never closed, so its extent cannot be determined. ` +
        `An unbounded window runs on into the next sibling and rewrites the neighbour.`,
    };
  }

  return { ok: true, head: html.slice(0, open.index), body: html.slice(open.index, close), tail: html.slice(close), start: open.index };
}
