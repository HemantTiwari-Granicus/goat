/**
 * Range edits over a source string.
 *
 * The fixture transforms rewrote with chained `String.replace` calls, which is
 * fine for one edit and quietly wrong for several: the second `replace` searches
 * text the first one has already moved, so an offset computed against the
 * original no longer points where it did. `insert-skip-link` gets away with it
 * only because its two patterns cannot overlap.
 *
 * Collect ranges against the original, apply them right to left, and refuse if
 * two overlap — an overlap means two claims about the same characters, and
 * whichever loses is a change reported but not made.
 */

export interface RangeEdit {
  readonly start: number;
  readonly end: number;
  readonly replacement: string;
}

export function applyEdits(text: string, edits: readonly RangeEdit[]): { ok: true; text: string } | { ok: false; reason: string } {
  const sorted = [...edits].sort((a, b) => a.start - b.start || a.end - b.end);
  for (let i = 1; i < sorted.length; i++) {
    const prev = sorted[i - 1] as RangeEdit;
    const here = sorted[i] as RangeEdit;
    if (here.start < prev.end) {
      return {
        ok: false,
        reason: `two edits overlap at ${here.start}..${prev.end}; one of them would be silently discarded`,
      };
    }
  }
  let out = text;
  for (let i = sorted.length - 1; i >= 0; i--) {
    const edit = sorted[i] as RangeEdit;
    if (edit.start < 0 || edit.end > out.length || edit.start > edit.end) {
      return { ok: false, reason: `edit range ${edit.start}..${edit.end} is outside the source` };
    }
    out = out.slice(0, edit.start) + edit.replacement + out.slice(edit.end);
  }
  return { ok: true, text: out };
}

/**
 * The extent of an element, from its open tag to its matching close.
 *
 * Depth-counted for the same reason `sectionWindow` counts: the first close tag
 * is not the matching one when the element nests, and a window that ends early
 * hides content from every check downstream of it.
 */
export function elementExtent(text: string, tag: string, openStart: number, openEnd: number): { inner: string; end: number } | null {
  const TAG = new RegExp(`<${tag}\\b[^>]*>|</${tag}\\s*>`, 'g');
  TAG.lastIndex = openEnd;
  let depth = 1;
  for (let m = TAG.exec(text); m; m = TAG.exec(text)) {
    if (m[0].startsWith('</')) {
      depth--;
      if (depth === 0) return { inner: text.slice(openEnd, m.index), end: m.index + m[0].length };
    } else if (!m[0].endsWith('/>')) {
      depth++;
    }
  }
  void openStart;
  return null;
}

/**
 * The text a screen reader would read from this element's content.
 *
 * Strips tags — including the `<svg>` that makes an icon button icon-only — and
 * entities that render as whitespace. Used to decide whether a control already
 * has a name, because adding `aria-label` to a control that has visible text
 * *overrides* that text: the exact defect DMSMVR-4209 reports, arriving from
 * the other direction.
 */
export function visibleText(inner: string): string {
  return inner
    .replace(/<svg[\s\S]*?<\/svg>/gi, ' ')
    .replace(/<[^>]*>/g, ' ')
    .replace(/&nbsp;|&#160;|&#xa0;/gi, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}
