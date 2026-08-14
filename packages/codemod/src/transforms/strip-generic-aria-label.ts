/**
 * Delete `aria-label` from generic containers. DMSMVR-4209.
 *
 * The ticket: an `aria-label` used as a Playwright hook on a wrapper `<div>`, so
 * a screen reader announces `record-title` verbatim instead of reading the
 * title. The correct property is that a generic wrapper exposes **no** accessible
 * name — which is why G8 exists at all, since a nameless roleless element is not
 * a node in the accessibility tree and no AX gate can decide it.
 *
 * **Scoped to div/span with no role.** Removing a name from an element that has
 * a role can strip the only name a widget has.
 *
 * This is also the transform most likely to break CI, and the one the
 * test-hook detector was written for: the human's own commit had to rewrite
 * `containers/test-ui/src/pages/NutshellContent.ts` in the same change. The
 * removed values are reported as attribute changes so the detector can find
 * every selector that depends on them.
 *
 * Uses `eachOpenTag` (removal-safe for truncation historically, but the same
 * scanner the insertion transforms now share, so a `>` inside a JSX attribute
 * cannot desynchronise the match).
 */

import { getAttribute, idAttrSource, removeAttribute } from '../html/attrs.js';
import { applyEdits, type RangeEdit } from '../html/edit.js';
import { sectionWindow } from '../html/section.js';
import { eachOpenTag } from '../html/tags.js';
import { locateUnique } from '../locate.js';
import { refuse, type AttributeChange } from '../types.js';
import { isRefusal, param, type Transform } from './kit.js';

export const stripGenericAriaLabel: Transform = (context) => {
  const section = param(context, 'section');
  if (isRefusal(section)) return section;

  const located = locateUnique(
    context.files,
    new RegExp(idAttrSource(section.value)),
    `<section id="${section.value}">`,
  );
  if (isRefusal(located)) return located;
  const file = located.file;

  const window = sectionWindow(file.text, section.value);
  if (!window.ok) return refuse(window.kind, window.reason, [file.path]);
  const body = window.body;
  const base = window.start;

  const edits: RangeEdit[] = [];
  const changes: string[] = [];
  const attributeChanges: AttributeChange[] = [];
  const notes: string[] = [];

  for (const { name, tag, index } of eachOpenTag(body)) {
    if (name !== 'div' && name !== 'span') continue;
    const label = getAttribute(tag, 'aria-label');
    if (!label || label.value === undefined) continue;
    if (getAttribute(tag, 'role') !== undefined) {
      notes.push(`kept aria-label="${label.value}" on a <${name}> that carries a role — the name may be load-bearing`);
      continue;
    }
    const next = removeAttribute(tag, 'aria-label');
    if (next.tag === tag) continue; // nothing removed; claim nothing
    const at = base + index;
    edits.push({ start: at, end: at + tag.length, replacement: next.tag });
    changes.push(`removed aria-label="${label.value}" from a generic <${name}> wrapper`);
    attributeChanges.push({ path: file.path, op: 'remove', name: 'aria-label', value: label.value, element: tag });
  }

  if (changes.length === 0) {
    return refuse('target-not-found', `no generic containers carry aria-label in <section id="${section.value}">`, [
      file.path,
      ...notes,
    ]);
  }

  const applied = applyEdits(file.text, edits);
  if (!applied.ok) return refuse('io-error', applied.reason, [file.path]);

  return {
    ok: true,
    edits: [{ path: file.path, before: file.text, after: applied.text }],
    changes,
    attributeChanges,
    notes,
  };
};
