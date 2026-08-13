/**
 * Attribute primitives, with the duplicate guard built in.
 *
 * CLAUDE.md, round 6: *"a duplicate attribute is silently discarded by the
 * parser, so a transform that appends `tabindex`/`role` to an element that
 * already has them reports a change it did not make — the DMSMVR-4196 shape that
 * shipped a false-PASS the first time."*
 *
 * `insert-skip-link` learned that lesson locally, with its own `/\brole=/` test
 * on its own captured attribute string. Two other transforms append attributes
 * and each guarded it differently — `name-card-icon-buttons` and
 * `name-toolbar-actions` relied on their match regex ending in `>`, so a button
 * that already carried `aria-label` simply failed to match and was skipped
 * silently. That is safe by accident: it depends on the exact shape of a regex
 * written for a different purpose, and it says nothing in the patch about the
 * element it passed over.
 *
 * So the guard lives here instead, once, and refuses explicitly.
 */

export interface Attribute {
  readonly name: string;
  /** Undefined for a bare attribute (`disabled`). */
  readonly value?: string;
  readonly raw: string;
  readonly index: number;
}

const ATTR =
  /([A-Za-z_:@][-\w:.$]*)(\s*=\s*(?:"([^"]*)"|'([^']*)'|([^\s"'=<>`]+)))?/g;

/** Attributes of a single open tag, e.g. `<button class="add" data-icon="Add">`. */
/**
 * A JSX expression value — `role={isLink ? 'link' : 'button'}`.
 *
 * `ATTR` splits these at the first space, so `role={isLink ? "link" : "button"}`
 * parsed as `role="{isLink"` and the strip transforms then deleted exactly that
 * much, leaving `<span ? "link" : "button">`. Measured on all three.
 *
 * The value is captured whole and flagged, because its runtime content is not
 * decidable from source: `<div role={props.role}>` carries a perfectly valid
 * role that no table can confirm. Transforms must SKIP these rather than judge
 * them.
 */
export const isExpressionValue = (value: string | undefined): boolean =>
  value !== undefined && value.startsWith('{');

/** Consume a `{ … }` value, balancing braces and ignoring braces in strings. */
function expressionAt(text: string, start: number): string | null {
  let depth = 0;
  let quote: string | null = null;
  for (let i = start; i < text.length; i++) {
    const c = text[i] as string;
    if (quote !== null) {
      if (c === quote) quote = null;
      continue;
    }
    if (c === '"' || c === "'" || c === '`') { quote = c; continue; }
    if (c === '{') depth++;
    else if (c === '}') {
      depth--;
      if (depth === 0) return text.slice(start, i + 1);
    }
  }
  return null;
}

export function parseAttributes(openTag: string): Attribute[] {
  const inner = openTag.replace(/^<\s*[A-Za-z_:][-\w:.]*/, '').replace(/\/?>\s*$/, '');
  const offset = openTag.length - inner.length - (openTag.endsWith('/>') ? 2 : 1);
  const out: Attribute[] = [];
  ATTR.lastIndex = 0;
  for (let m = ATTR.exec(inner); m; m = ATTR.exec(inner)) {
    if (m[0].trim() === '') continue;
    let value = m[3] ?? m[4] ?? m[5];
    let raw = m[0];

    // `name={…}` — take the whole balanced expression rather than the fragment
    // the regex stopped at, and re-anchor the scan past it.
    const eq = m[0].indexOf('=');
    if (eq !== -1) {
      const valueStart = m.index + eq + 1;
      const firstNonSpace = inner.slice(valueStart).search(/\S/);
      if (firstNonSpace !== -1 && inner[valueStart + firstNonSpace] === '{') {
        const expr = expressionAt(inner, valueStart + firstNonSpace);
        if (expr !== null) {
          value = expr;
          raw = inner.slice(m.index, valueStart + firstNonSpace + expr.length);
          ATTR.lastIndex = m.index + raw.length;
        }
      }
    }

    out.push({
      name: m[1] as string,
      ...(value === undefined ? {} : { value }),
      raw,
      index: offset + m.index,
    });
  }
  return out;
}

export function getAttribute(openTag: string, name: string): Attribute | undefined {
  const lower = name.toLowerCase();
  return parseAttributes(openTag).find((a) => a.name.toLowerCase() === lower);
}

export function hasAttribute(openTag: string, name: string): boolean {
  return getAttribute(openTag, name) !== undefined;
}

export type SetAttributeResult =
  | { readonly ok: true; readonly tag: string }
  | { readonly ok: false; readonly conflict: Attribute };

/**
 * Add an attribute, or refuse because it is already there.
 *
 * Never overwrites. Overwriting an existing `role`, `tabindex` or `aria-label`
 * is a semantic change — it can strip the only accessible name a widget has,
 * which is DMSMVR-4209 in the other direction — and it is not something a
 * pattern-applying transform is entitled to decide.
 */
export function setAttribute(openTag: string, name: string, value: string): SetAttributeResult {
  const conflict = getAttribute(openTag, name);
  if (conflict) return { ok: false, conflict };
  const selfClosing = /\/>\s*$/.test(openTag);
  const cut = openTag.length - (selfClosing ? 2 : 1);
  const head = openTag.slice(0, cut).replace(/\s+$/, '');
  // `alt="x"/>` parses, and `alt="x" />` is what every codebase writes. A
  // gratuitous formatting difference in a generated patch is one more thing for
  // a reviewer to wonder about.
  const tail = (selfClosing ? ' ' : '') + openTag.slice(cut);
  return { ok: true, tag: `${head} ${name}="${escapeAttributeValue(value)}"${tail}` };
}

export function removeAttribute(openTag: string, name: string): { tag: string; removed?: Attribute } {
  const attr = getAttribute(openTag, name);
  if (!attr) return { tag: openTag };
  const before = openTag.slice(0, attr.index).replace(/\s+$/, '');
  const after = openTag.slice(attr.index + attr.raw.length);
  const glue = after.startsWith('>') || after.startsWith('/>') || after.startsWith(' ') ? '' : ' ';
  return { tag: `${before}${glue}${after}`, removed: attr };
}

/**
 * Escape a value for a double-quoted attribute.
 *
 * A derived accessible name reaches this from source text. An unescaped `"`
 * closes the attribute early and silently produces different markup from the one
 * the change log describes — the same class of defect as the duplicate
 * attribute, arriving through the value instead of the name.
 */
export function escapeAttributeValue(value: string): string {
  return value.replace(/&/g, '&amp;').replace(/"/g, '&quot;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

/** Element ids and other literals reach RegExp by concatenation. */
export function rx(literal: string): string {
  return String(literal).replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * Regex source for `id="…"`, and *only* `id`.
 *
 * `\bid=` is the obvious spelling and it is wrong: `-` is a non-word character,
 * so `\b` sits happily inside `data-id=` and `aria-labelledby-id=`. A codemod
 * that matches the wrong attribute locates the wrong element, which PHASE3 §4
 * calls the fatal output. The lookbehind excludes a preceding word character or
 * hyphen, which leaves only a real `id` attribute.
 */
export function idAttrSource(id: string): string {
  return `(?<![-\\w])id\\s*=\\s*["']${rx(id)}["']`;
}
