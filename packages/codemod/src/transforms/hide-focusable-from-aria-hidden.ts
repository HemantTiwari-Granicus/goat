/**
 * Take focusable content out of the tab order when it sits inside
 * `aria-hidden="true"`. ACT `6cfa84`, SC 4.1.2, oracle `aria-hidden-focus`.
 *
 * This is the contradiction a keyboard screen-reader user actually experiences:
 * the container is removed from the accessibility tree, so the AT says nothing,
 * but the control inside it is still in sequential focus order — so Tab lands on
 * an element that announces as nothing at all. The user is stranded on a control
 * that, as far as their software is concerned, does not exist.
 *
 * **The fix takes focus away rather than revealing the container**, and the
 * choice matters. Removing `aria-hidden` would be the other repair, and it is
 * the one a transform must not make: the author hid that subtree deliberately —
 * an offscreen menu, a decorative duplicate, a closed dialog — and un-hiding it
 * adds content to the accessibility tree that nobody asked to expose. Adding
 * `tabindex="-1"` is valid whatever the intent was: the element stays reachable
 * programmatically and by mouse, and only leaves the Tab sequence. It cannot be
 * the wrong call, which is the property this project selects for.
 *
 * **`aria-hidden="false"` on a descendant does not rescue it.** `aria-hidden`
 * inherits, and the specification gives no way to un-hide a subtree from inside
 * a hidden one — so `2749b82a…`, whose button sits under
 * `aria-hidden="false"` under `aria-hidden="true"`, is still a failure and is
 * still fixed here. Reading that inner `false` as an exemption is the obvious
 * mistake and it would leave the corpus case failing.
 */

import { getAttribute, removeAttribute, setAttribute } from '../html/attrs.js';
import { isFocusable } from '../html/aria.js';
import { applyEdits, elementExtent, type RangeEdit } from '../html/edit.js';
import { sectionWindow } from '../html/section.js';
import { eachOpenTag } from '../html/tags.js';
import { refuse, type AttributeChange } from '../types.js';
import { isRefusal, scopeWindow, type Transform } from './kit.js';

const isHidden = (tag: string): boolean =>
  getAttribute(tag, 'aria-hidden')?.value?.trim().toLowerCase() === 'true';

export const hideFocusableFromAriaHidden: Transform = (context) => {
  const changes: string[] = [];
  const attributeChanges: AttributeChange[] = [];
  const notes: string[] = [];
  const changedFiles: { path: string; before: string; after: string }[] = [];

  for (const file of context.files) {
    const window = scopeWindow(context, file.text, sectionWindow);
    if (isRefusal(window)) return window;
    const body = window.body;
    const tags = eachOpenTag(body);

    // Every region an `aria-hidden="true"` element covers. Computed first and
    // used as a membership test, so an element inside two nested hidden
    // containers is still rewritten exactly once — one edit per tag. Emitting an
    // edit per (container, descendant) pair would produce overlapping ranges,
    // which `applyEdits` refuses outright.
    const hiddenRegions: { start: number; end: number }[] = [];
    for (const t of tags) {
      if (!isHidden(t.tag)) continue;
      // A SELF-CLOSING hidden element has no children, so its region is the tag
      // itself. `elementExtent` counts from depth 1 regardless, so
      // `<span aria-hidden="true" />` swallowed everything up to the PARENT's
      // close tag — and the next visible <button> was taken out of the tab
      // order and reported as a fix. Measured on JSX, where self-closing is the
      // common spelling.
      if (t.selfClosing) {
        hiddenRegions.push({ start: t.index, end: t.index + t.tag.length });
        continue;
      }
      const extent = elementExtent(body, t.name, t.index, t.index + t.tag.length);
      // A void or unclosed hidden element covers only itself. `<input
      // aria-hidden="true">` has no descendants to strand, so this is not a gap.
      hiddenRegions.push(extent ? { start: t.index, end: extent.end } : { start: t.index, end: t.index + t.tag.length });
    }
    if (hiddenRegions.length === 0) continue;

    const fileEdits: RangeEdit[] = [];
    for (const { name, tag, index } of tags) {
      const insideHidden = hiddenRegions.some((r) => index >= r.start && index < r.end);
      if (!insideHidden) continue;

      const verdict = isFocusable(tag);
      if (!verdict.focusable) continue;

      const existing = getAttribute(tag, 'tabindex');
      // A positive or zero tabindex is the defect itself, so it is replaced
      // rather than preserved — unlike `role` or `aria-label`, whose values can
      // be load-bearing. `setAttribute` never overwrites, so clear it first.
      const cleared = existing === undefined ? tag : removeAttribute(tag, 'tabindex').tag;
      const next = setAttribute(cleared, 'tabindex', '-1');
      if (!next.ok) {
        notes.push(`left <${name}> alone — tabindex survived removal, so the rewrite would have been a duplicate`);
        continue;
      }

      fileEdits.push({ start: window.start + index, end: window.start + index + tag.length, replacement: next.tag });
      changes.push(
        existing?.value === undefined
          ? `added tabindex="-1" to <${name}> inside aria-hidden="true" — ${verdict.reason}, so Tab reached an element no AT announces`
          : `changed tabindex="${existing.value}" to "-1" on <${name}> inside aria-hidden="true" — it was explicitly placed in the tab order of a subtree no AT announces`,
      );
      attributeChanges.push(
        existing?.value === undefined
          ? { path: file.path, op: 'add', name: 'tabindex', value: '-1', element: tag }
          : { path: file.path, op: 'modify', name: 'tabindex', value: existing.value, newValue: '-1', element: tag },
      );
    }

    if (fileEdits.length === 0) continue;
    const applied = applyEdits(file.text, fileEdits);
    if (!applied.ok) return refuse('io-error', applied.reason, [file.path]);
    changedFiles.push({ path: file.path, before: file.text, after: applied.text });
  }

  if (changes.length === 0) {
    return refuse(
      'target-not-found',
      'no aria-hidden="true" element contains anything in sequential focus order',
      notes.length ? notes : ['scanned every aria-hidden="true" subtree in the supplied files'],
    );
  }

  return { ok: true, edits: changedFiles, changes, attributeChanges, notes };
};
