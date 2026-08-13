/**
 * Remove `aria-*` attributes that WAI-ARIA does not define. ACT `5f99a7`,
 * oracle `aria-valid-attr`.
 *
 * `aria-not-checked="true"` and `aria-labelled="label"` are the corpus's two
 * failures and they show the shape: both are near-misses for real attributes
 * (`aria-checked`, `aria-labelledby`), both were plainly *meant* to do
 * something, and both do nothing at all. An undefined `aria-*` attribute is
 * ignored by every AT, so the author's intent is already lost — the markup only
 * looks like it was expressed.
 *
 * **Deleting is the entire fix, and repairing is out of scope.** Rewriting
 * `aria-labelled` to `aria-labelledby` would be a guess that happens to look
 * obvious; `aria-not-checked="true"` maps to `aria-checked="false"`, which is
 * the *inverse* of a naive rename and would silently invert a control's state.
 * That is the DMSMVR-5192 lesson — repairing wrong logic is authoring — arriving
 * through an attribute name.
 *
 * The whitelist is in `html/aria.ts`, and it fails toward doing nothing: an
 * attribute this file has not heard of is left in place, and the oracle keeps
 * reporting FAIL.
 */

import { removeAttribute } from '../html/attrs.js';
import { undefinedAriaAttributes } from '../html/aria.js';
import { applyEdits, type RangeEdit } from '../html/edit.js';
import { sectionWindow } from '../html/section.js';
import { eachOpenTag } from '../html/tags.js';
import { refuse, type AttributeChange } from '../types.js';
import { isRefusal, scopeWindow, type Transform } from './kit.js';

export const stripUndefinedAriaAttrs: Transform = (context) => {
  const changes: string[] = [];
  const attributeChanges: AttributeChange[] = [];
  const notes: string[] = [];
  const changedFiles: { path: string; before: string; after: string }[] = [];

  for (const file of context.files) {
    const window = scopeWindow(context, file.text, sectionWindow);
    if (isRefusal(window)) return window;

    const fileEdits: RangeEdit[] = [];
    for (const { name, tag, index } of eachOpenTag(window.body)) {
      // A JSX expression value is still removable here, because this rule turns
      // only on whether the attribute NAME exists in ARIA — `aria-lable={t('x')}`
      // is undefined whatever the expression evaluates to. That is the one place
      // in this batch where an expression does not force a skip.
      const bad = undefinedAriaAttributes(tag);
      if (bad.length === 0) continue;

      // Several bad attributes on one element are removed in a single rewrite of
      // that tag. Emitting one edit per attribute would produce overlapping
      // ranges over the same tag, which `applyEdits` correctly refuses.
      let next = tag;
      for (const attr of bad) next = removeAttribute(next, attr.name).tag;
      if (next === tag) continue;

      const at = window.start + index;
      fileEdits.push({ start: at, end: at + tag.length, replacement: next });
      for (const attr of bad) {
        const shown = attr.value === undefined ? attr.name : `${attr.name}="${attr.value}"`;
        changes.push(`removed ${shown} from <${name}> — WAI-ARIA defines no such attribute, so it was inert`);
        // A bare `aria-foo` with no value records the empty string rather than
        // being dropped from the log: the reviewer still needs to see that an
        // attribute left the element.
        attributeChanges.push({
          path: file.path,
          op: 'remove',
          name: attr.name,
          value: attr.value ?? '',
          element: tag,
        });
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
      'no element carries an aria-* attribute outside the WAI-ARIA vocabulary',
      ['scanned every open tag in the supplied files'],
    );
  }

  return { ok: true, edits: changedFiles, changes, attributeChanges, notes };
};
