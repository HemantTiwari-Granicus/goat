/**
 * Give a form field the name its own markup already contains. ACT `e086e5`,
 * SC 4.1.2, oracle `hasAccessibleName`.
 *
 * WebAIM's most common real-world failure, and **a split rule** — which is the
 * whole reason this transform is interesting. Roughly half of unnamed fields
 * have label text sitting right there in the DOM, merely wired up wrong; the
 * other half have no label text anywhere, and naming those means *writing* the
 * label. This transform does the first and refuses the second, and the routing
 * test between them is purely structural — *does a text-bearing candidate
 * exist?* — never a judgment about whether some nearby text reads like a label.
 *
 * **Nothing is ever invented.** The name is always text already on the page, so
 * a sighted user and a screen-reader user end up with the same words. Inventing
 * "Last name" for an unlabelled input would be authoring content, it would be
 * unreviewable in a diff (it always looks plausible), and it is the fatal output
 * PHASE3 §4 names.
 *
 * The two wiring faults it repairs, both from the corpus:
 *
 *   `<label>first name <div role="textbox"></div></label>`
 *        A label wrapping a widget that is not a labelable element. Implicit
 *        association only works for real form controls, so the label names
 *        nothing. The text is copied to `aria-label`.
 *
 *   `<label for="firstname">first name</label><div role="textbox" id="firstname">`
 *        `for` likewise only resolves to labelable elements, so this label is
 *        also inert. Same repair.
 *
 * And what it refuses, every one of which the corpus also contains:
 *
 *   `<input disabled />`                    nothing to reuse
 *   `<input aria-label=" " />`              nothing to reuse
 *   `<div id="c"></div><select aria-labelledby="c">`
 *                                           the target exists but is EMPTY, so
 *                                           there is no text to promote
 *   `<div role="textbox">first name</div>`  for a textbox, content is the
 *                                           VALUE, not a label — reusing it
 *                                           would announce the field's contents
 *                                           as its name
 *
 * That last one is the sharpest. It looks exactly like a fixable case and is
 * not, and a transform that pattern-matched on "there is text near the widget"
 * would confidently mislabel it.
 */

import { getAttribute, setAttribute } from '../html/attrs.js';
import { applyEdits, elementExtent, visibleText, type RangeEdit } from '../html/edit.js';
import { eachOpenTag } from '../html/tags.js';
import { refuse, type AttributeChange } from '../types.js';
import { type Transform } from './kit.js';

/** Elements `<label for>` and an enclosing `<label>` actually associate with. */
const LABELABLE = new Set(['button', 'input', 'meter', 'output', 'progress', 'select', 'textarea']);

/** Widget roles whose accessible name may come from a label rather than content. */
const NAMED_BY_LABEL = new Set([
  'textbox', 'searchbox', 'combobox', 'listbox', 'spinbutton', 'slider', 'checkbox', 'radio', 'switch',
]);

const hasName = (tag: string): boolean => {
  const label = getAttribute(tag, 'aria-label')?.value;
  if (label !== undefined && label.trim() !== '') return true;
  const by = getAttribute(tag, 'aria-labelledby')?.value;
  return by !== undefined && by.trim() !== '';
};

export const wireExistingLabel: Transform = (context) => {
  const changes: string[] = [];
  const attributeChanges: AttributeChange[] = [];
  const notes: string[] = [];
  const changedFiles: { path: string; before: string; after: string }[] = [];

  for (const file of context.files) {
    const text = file.text;
    const tags = eachOpenTag(text);
    const fileEdits: RangeEdit[] = [];

    for (const label of tags.filter((t) => t.name === 'label')) {
      const extent = elementExtent(text, 'label', label.index, label.index + label.tag.length);
      if (!extent) continue;

      // The label's own words, with any nested widget's markup stripped out.
      const labelText = visibleText(extent.inner);
      if (labelText === '') {
        notes.push('skipped an empty <label> — there is no text to promote to a name');
        continue;
      }

      // Candidate 1: a widget WRAPPED by this label.
      const inner = eachOpenTag(extent.inner).map((t) => ({ ...t, index: t.index + label.index + label.tag.length }));
      let target = inner.find((t) => NAMED_BY_LABEL.has(getAttribute(t.tag, 'role')?.value?.trim().toLowerCase() ?? ''));

      // Candidate 2: `for="id"` pointing at a non-labelable element, which is
      // why the association silently failed.
      if (!target) {
        const forId = getAttribute(label.tag, 'for')?.value?.trim();
        if (forId !== undefined && forId !== '') {
          target = tags.find((t) => getAttribute(t.tag, 'id')?.value === forId);
        }
      }
      if (!target) continue;

      // A label that already works is not a defect. Leaving it alone matters:
      // adding `aria-label` to a correctly-labelled control OVERRIDES the
      // visible text, which is DMSMVR-4209 arriving from the other side.
      if (LABELABLE.has(target.name)) {
        notes.push(`left <${target.name}> alone — it is a labelable element, so the <label> already names it`);
        continue;
      }
      if (hasName(target.tag)) {
        notes.push(`left <${target.name}> alone — it already carries an accessible name`);
        continue;
      }

      const next = setAttribute(target.tag, 'aria-label', labelText);
      if (!next.ok) {
        notes.push(`left <${target.name}> alone — it already carries ${next.conflict.name}`);
        continue;
      }

      fileEdits.push({ start: target.index, end: target.index + target.tag.length, replacement: next.tag });
      changes.push(
        `set aria-label="${labelText}" on <${target.name}> — the <label> beside it was never associated, because a label only attaches to a real form control`,
      );
      attributeChanges.push({ path: file.path, op: 'add', name: 'aria-label', value: labelText, element: target.tag });
    }

    if (fileEdits.length === 0) continue;
    const applied = applyEdits(text, fileEdits);
    if (!applied.ok) return refuse('io-error', applied.reason, [file.path]);
    changedFiles.push({ path: file.path, before: text, after: applied.text });
  }

  if (changes.length === 0) {
    return refuse(
      'signal-missing',
      'no unnamed field has label text already present in the DOM to reuse. Naming it means writing the ' +
        'label, which is authoring content rather than applying a pattern — a human decides what this ' +
        'field is called.',
      notes.length ? notes : ['scanned every <label> in the supplied files'],
    );
  }

  return { ok: true, edits: changedFiles, changes, attributeChanges, notes };
};
