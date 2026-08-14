/**
 * Toolbar icon actions get an accessible name. DMSMVR-4913.
 *
 * **Only buttons whose content is an icon.** A button that already shows visible
 * text has a name, and adding `aria-label` *overrides* that text — which is the
 * exact defect DMSMVR-4209 reports, arriving from the other direction: a name
 * that is not what is on screen, announced instead of the real label.
 *
 * The name comes from the action the button performs (`data-action` here, the
 * button definition's own identifier in apex), not from anything on screen —
 * same rule as `name-card-icon-buttons`, same reason. An icon-only button with
 * no derivable action name escalates the ticket rather than being skipped
 * quietly: the ticket named a toolbar, and 2 of 2 name tickets in the eval set
 * turned out to touch every peer control, not the one instance reported
 * (COMPLETENESS §2).
 *
 * Open tags come from `eachOpenTag`, not `/<button\b[^>]*>/`. The truncated form
 * fed `setAttribute` a half-tag and emitted
 * `<button onClick={() = aria-label="…"> go()}>` — a syntax error in `.tsx`.
 */

import { getAttribute, idAttrSource, setAttribute } from '../html/attrs.js';
import { applyEdits, elementExtent, visibleText, type RangeEdit } from '../html/edit.js';
import { sectionWindow } from '../html/section.js';
import { eachOpenTag } from '../html/tags.js';
import { locateUnique } from '../locate.js';
import { nameEmission } from '../house-style.js';
import { refuse, type AttributeChange } from '../types.js';
import { isRefusal, param, type Transform } from './kit.js';

export const nameToolbarActions: Transform = (context) => {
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
  const unresolved: string[] = [];

  for (const { name, tag, index, selfClosing } of eachOpenTag(body)) {
    if (name !== 'button') continue;
    // A self-closing button has no content by definition; it is not unclosed.
    const extent = selfClosing ? { inner: '' } : elementExtent(body, 'button', index, index + tag.length);
    if (extent === null) {
      return refuse('target-not-found', `a <button> in <section id="${section.value}"> is never closed`, [file.path]);
    }

    if (visibleText(extent.inner) !== '') continue; // has visible text — already named
    if (
      getAttribute(tag, 'aria-label') !== undefined ||
      getAttribute(tag, 'aria-labelledby') !== undefined ||
      getAttribute(tag, 'title') !== undefined
    ) {
      notes.push(`skipped an icon button that already carries a name: ${tag}`);
      continue;
    }

    const action = getAttribute(tag, 'data-action')?.value;
    if (action === undefined) {
      unresolved.push(tag);
      continue;
    }

    const emission = nameEmission(context.houseStyle, action);
    const at = base + index;
    if (emission.kind === 'attribute') {
      const next = setAttribute(tag, emission.name, emission.value);
      if (!next.ok) {
        return refuse(
          'attribute-conflict',
          `${tag} already carries ${next.conflict.name}; appending a second one emits a duplicate the parser ` +
            `silently discards, and the change log would claim a change that did not happen.`,
          [`${file.path}: ${tag}`],
        );
      }
      edits.push({ start: at, end: at + tag.length, replacement: next.tag });
      attributeChanges.push({ path: file.path, op: 'add', name: emission.name, value: emission.value, element: tag });
    } else {
      if (selfClosing) {
        return refuse(
          'attribute-conflict',
          `${tag} is self-closing, so this repo's visually-hidden idiom cannot be placed inside it — the ` +
            `markup would land as a sibling and name nothing.`,
          [`${file.path}: ${tag}`],
        );
      }
      const insertAt = at + tag.length;
      edits.push({ start: insertAt, end: insertAt, replacement: emission.markup });
      attributeChanges.push({ path: file.path, op: 'add', name: 'textContent', value: action, element: tag });
    }
    changes.push(`${action}: named its icon-only toolbar button "${action}"`);
  }

  if (unresolved.length) {
    return refuse(
      'signal-missing',
      `${unresolved.length} icon-only button(s) in <section id="${section.value}"> carry no derivable action ` +
        `name. Escalating the whole ticket rather than naming the rest: a toolbar with one unnamed control ` +
        `still FAILs, and inventing a name for the others buys nothing but a plausible lie.`,
      unresolved.map((t) => `${file.path}: ${t}`),
    );
  }
  if (changes.length === 0) {
    return refuse('target-not-found', `no icon-only toolbar actions in <section id="${section.value}">`, [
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
