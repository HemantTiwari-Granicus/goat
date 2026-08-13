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
 * Generalised in one direction only: the section tag may now carry other
 * attributes (`<section id="x" class="y">`), because a real component tree does.
 * The id match itself stays exact.
 */

import { idAttrSource } from './attrs.js';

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
  const OPEN = new RegExp(`<section\\b[^>]*${idAttrSource(sectionId)}[^>]*>`, 'g');
  const opens: number[] = [];
  for (let m = OPEN.exec(html); m; m = OPEN.exec(html)) opens.push(m.index);

  if (opens.length === 0) {
    return { ok: false, kind: 'target-not-found', reason: `no <section id="${sectionId}"> in this source` };
  }
  if (opens.length > 1) {
    return {
      ok: false,
      kind: 'ambiguous-target',
      reason:
        `<section id="${sectionId}"> appears ${opens.length} times, so the rewrite window is ambiguous. ` +
        `Rewriting the first one reports a complete fix and leaves the rest defective.`,
    };
  }

  const open = opens[0] as number;
  const TAG = /<section\b[^>]*>|<\/section>/g;
  TAG.lastIndex = open;
  let depth = 0;
  let close = -1;
  for (let m = TAG.exec(html); m; m = TAG.exec(html)) {
    if (m[0].startsWith('</')) {
      depth--;
      if (depth === 0) {
        close = m.index;
        break;
      }
    } else {
      depth++;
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

  return { ok: true, head: html.slice(0, open), body: html.slice(open, close), tail: html.slice(close), start: open };
}
