/**
 * Remove a `role` attribute whose value names no real role. ACT `674b10`,
 * SC 1.3.1, oracle `aria-roles`.
 *
 * A misspelled role is worse than no role: `role="lnik"` on a clickable `<span>`
 * does not make it a link, and it also suppresses nothing, so the element is
 * exposed as generic with a broken promise attached. Removing the attribute
 * returns the element to its native semantics, which is the strongest thing a
 * transform can say without authoring.
 *
 * **`role` is a fallback list, and that is what makes this safe.** The attribute
 * takes a space-separated sequence and the first token naming a real role wins,
 * so `role="bibliographic-reference lnik"` is still worthless while
 * `role="lnik button"` is a working button. Only the former is removed — see
 * `roleTokens`. An earlier reading of this rule as "remove if the whole string
 * is not a role" would have deleted live semantics from the latter.
 *
 * This transform never *repairs* a role, and the distinction is Phase 2's
 * central finding: guessing that `lnik` meant `link` is authoring, and a
 * confident fix to the wrong problem is the worst output the system can produce.
 * Deleting a value that is inert either way cannot be wrong in that direction.
 */

import { getAttribute, isExpressionValue, removeAttribute } from '../html/attrs.js';
import { roleTokens } from '../html/aria.js';
import { applyEdits, type RangeEdit } from '../html/edit.js';
import { sectionWindow } from '../html/section.js';
import { eachOpenTag } from '../html/tags.js';
import { refuse, type AttributeChange } from '../types.js';
import { isRefusal, scopeWindow, type Transform } from './kit.js';

export const stripInvalidRole: Transform = (context) => {
  const edits: RangeEdit[] = [];
  const changes: string[] = [];
  const attributeChanges: AttributeChange[] = [];
  const notes: string[] = [];
  const changedFiles: { path: string; before: string; after: string }[] = [];

  for (const file of context.files) {
    const window = scopeWindow(context, file.text, sectionWindow);
    if (isRefusal(window)) return window;

    const fileEdits: RangeEdit[] = [];
    for (const { name, tag, index } of eachOpenTag(window.body)) {
      const role = getAttribute(tag, 'role');
      if (role?.value === undefined) continue;
      // `role={props.role}` is a real role this cannot read. Judging it deleted
      // a valid dynamic role and reported it as a misspelling.
      if (isExpressionValue(role.value)) {
        notes.push(`left role=${role.value} on <${name}> — a JSX expression, so its value is not decidable from source`);
        continue;
      }

      const { tokens, valid } = roleTokens(role.value);
      if (tokens.length === 0) {
        // `role=""` names nothing and is equally inert; remove it too.
      } else if (valid.length > 0) {
        notes.push(
          `kept role="${role.value}" on <${name}> — "${valid[0]}" is a real role, so the value still resolves`,
        );
        continue;
      }

      const next = removeAttribute(tag, 'role');
      if (next.tag === tag) continue;
      const at = window.start + index;
      fileEdits.push({ start: at, end: at + tag.length, replacement: next.tag });
      changes.push(
        `removed role="${role.value}" from <${name}> — no token names a WAI-ARIA role, so it exposed a promise the element could not keep`,
      );
      attributeChanges.push({ path: file.path, op: 'remove', name: 'role', value: role.value, element: tag });
    }

    if (fileEdits.length === 0) continue;
    const applied = applyEdits(file.text, fileEdits);
    if (!applied.ok) return refuse('io-error', applied.reason, [file.path]);
    changedFiles.push({ path: file.path, before: file.text, after: applied.text });
    edits.push(...fileEdits);
  }

  if (changes.length === 0) {
    return refuse(
      'target-not-found',
      'no element carries a role attribute whose value names no WAI-ARIA role',
      notes.length ? notes : ['scanned every open tag in the supplied files'],
    );
  }

  return { ok: true, edits: changedFiles, changes, attributeChanges, notes };
};
