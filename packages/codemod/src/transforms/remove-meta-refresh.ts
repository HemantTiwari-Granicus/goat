/**
 * Stop a page reloading itself. ACT `bc659a`, SC 2.2.1 / 2.2.4, oracle
 * `meta-refresh`.
 *
 * `<meta http-equiv="refresh" content="30">` reloads the document out from under
 * whoever is reading it. For a screen-reader user the reload throws focus back
 * to the top and re-announces the page; for anyone reading slowly, filling in a
 * form, or using magnification, it discards where they were. There is no way to
 * turn it off from the page, which is what makes it a failure rather than an
 * annoyance.
 *
 * **Delay 0 is kept, and that is the whole subtlety.** A zero-delay refresh is
 * an immediate client-side redirect — the user never sees the page, so there is
 * nothing to interrupt — and ACT passes it. So does a delay over 20 hours, on
 * the reasoning that the session is over by then. Only the band in between is
 * removed:
 *
 *     content="0; URL='…'"      kept — a redirect, not an interruption
 *     content="30"              REMOVED
 *     content="72000; …"        REMOVED — exactly 20 hours is not *more* than 20 hours
 *     content="90000; …"        kept
 *
 * The whole `<meta>` element goes, not just its `content`. A refresh meta with
 * its content stripped is a meaningless element, and leaving one behind invites
 * someone to "restore" it.
 */

import { getAttribute } from '../html/attrs.js';
import { applyEdits, type RangeEdit } from '../html/edit.js';
import { eachOpenTag } from '../html/tags.js';
import { refuse, type AttributeChange } from '../types.js';
import { rejectSectionParam, type Transform } from './kit.js';

/** ACT passes a delay above 20 hours. 20 hours exactly still fails. */
const LONG_ENOUGH_SECONDS = 72000;

/**
 * The delay a browser would use, or `null` when the content parses to no refresh
 * at all.
 *
 * HTML's own algorithm: skip leading whitespace, read digits. Anything after
 * them only decides the *URL*, never whether a refresh happens — so
 * `content="0: https://w3.org"`, whose separator is a colon rather than a
 * semicolon, still refreshes, at 0 seconds. Reading that as "malformed,
 * therefore inert" is the mistake `maximum-scale=yes` already taught once.
 */
function refreshDelay(content: string): number | null {
  const m = /^\s*(\d+)/.exec(content);
  return m ? Number(m[1]) : null;
}

export const removeMetaRefresh: Transform = (context) => {
  const scoped = rejectSectionParam(context, 'a meta refresh belongs to the document head');
  if (scoped) return scoped;

  const changes: string[] = [];
  const attributeChanges: AttributeChange[] = [];
  const notes: string[] = [];
  const changedFiles: { path: string; before: string; after: string }[] = [];

  for (const file of context.files) {
    const fileEdits: RangeEdit[] = [];

    for (const { name, tag, index } of eachOpenTag(file.text)) {
      if (name !== 'meta') continue;
      if (getAttribute(tag, 'http-equiv')?.value?.trim().toLowerCase() !== 'refresh') continue;

      const content = getAttribute(tag, 'content');
      if (content?.value === undefined) continue;

      const delay = refreshDelay(content.value);
      if (delay === null) {
        notes.push(`left <meta http-equiv="refresh" content="${content.value}"> alone — it parses to no refresh`);
        continue;
      }
      if (delay === 0) {
        notes.push(`kept content="${content.value}" — a zero delay is an immediate redirect, which interrupts nobody`);
        continue;
      }
      if (delay > LONG_ENOUGH_SECONDS) {
        notes.push(`kept content="${content.value}" — a delay beyond 20 hours outlives the session`);
        continue;
      }

      // Take any trailing newline with the element, so removing a meta from its
      // own line does not leave a blank one behind.
      let end = index + tag.length;
      const trailing = /^[ \t]*\r?\n/.exec(file.text.slice(end));
      if (trailing) end += trailing[0].length;

      fileEdits.push({ start: index, end, replacement: '' });
      changes.push(
        `removed <meta http-equiv="refresh" content="${content.value}"> — the page reloaded itself after ${delay}s, discarding where the reader had got to`,
      );
      attributeChanges.push({ path: file.path, op: 'remove', name: 'content', value: content.value, element: tag });
    }

    if (fileEdits.length === 0) continue;
    const applied = applyEdits(file.text, fileEdits);
    if (!applied.ok) return refuse('io-error', applied.reason, [file.path]);
    changedFiles.push({ path: file.path, before: file.text, after: applied.text });
  }

  if (changes.length === 0) {
    return refuse(
      'target-not-found',
      'no <meta http-equiv="refresh"> sets a delay between 0 and 20 hours',
      notes.length ? notes : ['scanned every <meta> in the supplied files'],
    );
  }

  return { ok: true, edits: changedFiles, changes, attributeChanges, notes };
};
