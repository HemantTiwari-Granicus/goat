/**
 * Remove `aria-*` state the element's role does not support. ACT `5c01ea`,
 * oracle `aria-allowed-attr`.
 *
 * Distinct from `strip-undefined-aria-attrs`, and the difference is worth
 * holding onto: there the attribute does not exist in ARIA at all; here it is a
 * real attribute on the wrong element. `<button aria-sort="">` uses an
 * attribute that only means something on a column or row header, and
 * `<audio aria-orientation="horizontal">` puts one on an element with no ARIA
 * role whatsoever. Both are ignored by assistive technology, so the author's
 * intent was already lost — the markup only looks like it was expressed.
 *
 * **This is the transform in this batch most able to do harm, and it is built
 * to fail toward doing nothing.** Deleting an attribute the role *does* support
 * strips live state — `aria-sort` off a genuine column header removes the only
 * announcement that a table is sorted. So three separate conditions must all
 * hold before anything is removed:
 *
 *   1. the attribute is **not** global (globals are legal everywhere);
 *   2. `ATTRIBUTE_ROLES` has an entry for it — an attribute the table has not
 *      heard of is left alone rather than assumed unsupported;
 *   3. the element's role is **determinable** — an explicit `role`, or an
 *      unambiguous implicit one. An unknown element is skipped.
 *
 * Any of the three failing means the oracle keeps reporting FAIL, which costs
 * an escalation. Getting it wrong costs a working widget.
 */

import { getAttribute, isExpressionValue, parseAttributes, removeAttribute } from '../html/attrs.js';
import { implicitRole, isAttributePermitted } from '../html/aria-allowed.js';
import { roleTokens } from '../html/aria.js';
import { applyEdits, type RangeEdit } from '../html/edit.js';
import { sectionWindow } from '../html/section.js';
import { eachOpenTag } from '../html/tags.js';
import { refuse, type AttributeChange } from '../types.js';
import { isRefusal, scopeWindow, type Transform } from './kit.js';

/**
 * The role in force: an explicit valid `role` token wins, otherwise the
 * implicit one. `undefined` means undecidable, `null` means "no role at all".
 */
function effectiveRole(tag: string, name: string, ancestorTableRole?: string | null): string | null | undefined {
  const explicit = getAttribute(tag, 'role')?.value;
  // A dynamic role is a real role this cannot read. Skip the element entirely.
  if (isExpressionValue(explicit)) return undefined;
  if (explicit !== undefined) {
    const { valid } = roleTokens(explicit);
    // An invalid role falls back to the element's native semantics — the same
    // reading `strip-invalid-role` acts on.
    if (valid.length > 0) return valid[0]!.toLowerCase();
  }
  return implicitRole(name, (a) => getAttribute(tag, a)?.value, ancestorTableRole);
}

export const stripAriaNotPermitted: Transform = (context) => {
  const changes: string[] = [];
  const attributeChanges: AttributeChange[] = [];
  const notes: string[] = [];
  const changedFiles: { path: string; before: string; after: string }[] = [];

  for (const file of context.files) {
    const window = scopeWindow(context, file.text, sectionWindow);
    if (isRefusal(window)) return window;

    const fileEdits: RangeEdit[] = [];
    for (const { name, tag, index } of eachOpenTag(window.body)) {
      const role = effectiveRole(tag, name);
      if (role === undefined) continue; // undecidable — leave it to a human

      const offending = parseAttributes(tag).filter((a) => {
        const attr = a.name.toLowerCase();
        if (!attr.startsWith('aria-')) return false;
        // `aria-selected={sel ? true : false}` is valid and undecidable from
        // source. Judging it deleted half the expression.
        if (isExpressionValue(a.value)) return false;
        // `undefined` = axe has nothing to say, so leave it alone.
        return isAttributePermitted(attr, role) === false;
      });
      if (offending.length === 0) continue;

      let next = tag;
      for (const a of offending) next = removeAttribute(next, a.name).tag;
      if (next === tag) continue;

      const at = window.start + index;
      fileEdits.push({ start: at, end: at + tag.length, replacement: next });
      for (const a of offending) {
        const shown = a.value === undefined ? a.name : `${a.name}="${a.value}"`;
        changes.push(
          role === null
            ? `removed ${shown} from <${name}> — the element exposes no ARIA role, so a non-global state is ignored`
            : `removed ${shown} from <${name}> — role="${role}" does not support it, so assistive technology ignored it`,
        );
        attributeChanges.push({ path: file.path, op: 'remove', name: a.name, value: a.value ?? '', element: tag });
      }
    }

    if (fileEdits.length === 0) continue;
    const applied = applyEdits(file.text, fileEdits);
    if (!applied.ok) return refuse('io-error', applied.reason, [file.path]);
    changedFiles.push({ path: file.path, before: file.text, after: applied.text });
  }

  if (changes.length === 0) {
    return refuse(
      'target-not-found',
      'every aria-* attribute is either global or supported by its element’s role',
      notes.length ? notes : ['scanned every open tag whose role could be determined'],
    );
  }

  return { ok: true, edits: changedFiles, changes, attributeChanges, notes };
};
