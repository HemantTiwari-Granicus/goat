/**
 * Icon-only "+" buttons in summary cards get an accessible name. DMSMVR-4569.
 *
 * **The name comes from what the button creates. Never from the card heading.**
 *
 * This is the near-miss `eval/phase2/RESULTS.md` records, and it is binding. The
 * first version singularised the heading, which matched the human's commit three
 * times in four:
 *
 *   Notes → "Add Note" ✓ · Tasks → "Add Task" ✓ · Activities → "Add Activity" ✓
 *   Approvals → "Add Approval" ✗   (the human wrote "Add Activity" — that card's
 *                                   "+" adds an Activity)
 *
 * **Every gate passed the wrong name.** `namePattern: '.+'` verifies that a name
 * exists, never that it describes the control, and no assertion in the IR can
 * express the difference. A wrong name is worse than a missing one: unreviewable
 * at a glance, and it silences the reviewer's own suspicion.
 *
 * It was fixed by removing the guess, not by improving it. The signal is an
 * explicit, machine-readable statement of what the button creates — `data-adds`
 * in the fixture, the `common.navigate` callback naming the drawer type in
 * apex — and **where that signal is absent the whole ticket is escalated**
 * rather than naming three of four. WCAG is conjunctive, so a partial fix FAILs
 * anyway, and an escalation costs less than a plausible lie.
 *
 * Card and button open tags come from `eachOpenTag`. The old
 * `/<div\b[^>]*class=…[^>]*>/` / `/<button\b[^>]*>/` form truncated on JSX
 * arrows and handed a half-tag to `setAttribute`.
 */

import { getAttribute, idAttrSource, setAttribute } from '../html/attrs.js';
import { applyEdits, elementExtent, visibleText, type RangeEdit } from '../html/edit.js';
import { sectionWindow } from '../html/section.js';
import { eachOpenTag } from '../html/tags.js';
import { locateUnique } from '../locate.js';
import { nameEmission } from '../house-style.js';
import { refuse, type AttributeChange } from '../types.js';
import { isRefusal, param, type Transform } from './kit.js';

function classValue(tag: string): string {
  return getAttribute(tag, 'class')?.value ?? getAttribute(tag, 'className')?.value ?? '';
}

export const nameCardIconButtons: Transform = (context) => {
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

  // Match each card's OWN open tag, then look for the button inside it.
  //
  // The previous form used one regex with a lazy `[\s\S]*?` between the card tag
  // and the button, which walks straight past intervening cards: a read-only
  // card with no "+" button made the next card's button inherit the wrong card's
  // noun. Demonstrated end to end — a button that adds an Activity shipped
  // announcing "Add Task", with the change log naming a card that has no button
  // at all, and the verdict PASS. So a card ends where the next one begins,
  // never later.
  const cards = eachOpenTag(body).filter((t) => t.name === 'div' && /\bcard\b/.test(classValue(t.tag)));
  if (cards.length === 0) {
    return refuse('target-not-found', `no cards in <section id="${section.value}">`, [file.path]);
  }

  const edits: RangeEdit[] = [];
  const changes: string[] = [];
  const attributeChanges: AttributeChange[] = [];
  const notes: string[] = [];
  const unresolved: string[] = [];

  for (let i = 0; i < cards.length; i++) {
    const card = cards[i]!;
    const end = i + 1 < cards.length ? cards[i + 1]!.index : body.length;
    const inner = body.slice(card.index + card.tag.length, end);

    let button: { tag: string; at: number; selfClosing: boolean } | null = null;
    for (const t of eachOpenTag(inner)) {
      if (t.name !== 'button') continue;
      if (/\badd\b/.test(classValue(t.tag))) {
        button = { tag: t.tag, at: t.index, selfClosing: t.selfClosing };
        break;
      }
    }
    if (!button) continue; // a card with no "+" button is simply not in scope

    const cardName = getAttribute(card.tag, 'data-card')?.value ?? `card ${i + 1}`;

    const extent = button.selfClosing
      ? { inner: '' }
      : elementExtent(inner, 'button', button.at, button.at + button.tag.length);
    const alreadyNamed =
      getAttribute(button.tag, 'aria-label') !== undefined ||
      getAttribute(button.tag, 'aria-labelledby') !== undefined ||
      getAttribute(button.tag, 'title') !== undefined ||
      (extent !== null && visibleText(extent.inner) !== '');
    if (alreadyNamed) {
      // NOT a refusal and NOT a change: this button is not the reported defect.
      // Replacing a name that is already there would be repairing existing
      // behaviour, which is the line this layer does not cross.
      notes.push(`skipped the "${cardName}" card's button — it already carries a name, which this transform will not overwrite`);
      continue;
    }

    const verb = getAttribute(button.tag, 'data-icon')?.value;
    const noun = getAttribute(card.tag, 'data-adds')?.value;
    if (verb === undefined || noun === undefined) {
      unresolved.push(cardName);
      continue;
    }

    const name = `${verb} ${noun}`;
    const emission = nameEmission(context.houseStyle, name);
    const at = base + card.index + card.tag.length + button.at;

    if (emission.kind === 'attribute') {
      const next = setAttribute(button.tag, emission.name, emission.value);
      if (!next.ok) {
        return refuse(
          'attribute-conflict',
          `the "${cardName}" card's button already carries ${next.conflict.name}="${next.conflict.value ?? ''}". ` +
            `Appending a second one emits a duplicate attribute, which the parser silently discards — the ` +
            `transform would report a change it did not make.`,
          [`${file.path}: ${button.tag}`],
        );
      }
      edits.push({ start: at, end: at + button.tag.length, replacement: next.tag });
      attributeChanges.push({ path: file.path, op: 'add', name: emission.name, value: emission.value, element: button.tag });
    } else {
      // A child cannot go inside a self-closing tag. Inserting after `/>` makes
      // it a SIBLING, which names nothing and reads as a fix in the change log.
      if (button.selfClosing) {
        return refuse(
          'attribute-conflict',
          `the "${cardName}" card's button is self-closing, so this repo's visually-hidden idiom ` +
            `(${emission.markup}) cannot be placed inside it — appending it would produce a sibling that names ` +
            `nothing. Give the button children, or name it with aria-label deliberately.`,
          [`${file.path}: ${button.tag}`],
        );
      }
      const insertAt = at + button.tag.length;
      edits.push({ start: insertAt, end: insertAt, replacement: emission.markup });
      attributeChanges.push({ path: file.path, op: 'add', name: 'textContent', value: name, element: button.tag });
    }
    changes.push(`${cardName}: named its "+" button "${name}" (derived from what it creates, not from the heading)`);
  }

  if (unresolved.length) {
    return refuse(
      'signal-missing',
      `cannot derive what the "+" button creates for: ${unresolved.join(', ')}. The card heading is not the ` +
        `answer — the "Approvals" card adds an Activity, and naming it "Add Approval" passed every gate. ` +
        `Escalating the whole ticket rather than naming ${changes.length} of ${changes.length + unresolved.length}: ` +
        `WCAG is conjunctive, so a partial fix FAILs anyway, and a plausible wrong name is worse than a missing one.`,
      [`${file.path}: cards without a machine-readable "creates" signal: ${unresolved.join(', ')}`],
    );
  }
  if (changes.length === 0) {
    return refuse('target-not-found', `no unnamed card icon buttons in <section id="${section.value}">`, [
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
