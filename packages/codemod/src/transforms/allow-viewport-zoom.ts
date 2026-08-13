/**
 * Let the user zoom. ACT `b4f0c3`, SC 1.4.4, oracle `meta-viewport`.
 *
 * `<meta name="viewport" content="user-scalable=no">` disables pinch zoom for
 * everyone on the page, and it is almost always there to stop iOS auto-zooming
 * a form field — a layout annoyance traded against the only magnification some
 * low-vision users have. `maximum-scale=1.0` is the same bargain spelled
 * differently.
 *
 * The fix is token surgery on one attribute:
 *
 *  - `user-scalable=no` (also `0`, `false`) is dropped, restoring the `yes`
 *    default.
 *  - `maximum-scale` below 2 is dropped, restoring the browser default rather
 *    than pinning it to exactly 2. A page that asked for 1.5 has no opinion
 *    worth preserving about the ceiling; leaving the token out lets the platform
 *    decide, which is what pages that never set it get.
 *
 * **Everything else in `content` is preserved, in order.** `initial-scale`,
 * `width=device-width` and vendor tokens are layout decisions this transform has
 * no business touching, and rewriting the whole attribute to a canonical string
 * would produce a diff a reviewer cannot skim. `c5f7985…` in the corpus carries
 * `user-scalable=yes, initial-scale=0.8, maximum-scale=1.5` and must come back
 * as `user-scalable=yes, initial-scale=0.8` — the offending token gone and the
 * other two untouched.
 */

import { escapeAttributeValue, getAttribute } from '../html/attrs.js';
import { applyEdits, type RangeEdit } from '../html/edit.js';
import { eachOpenTag } from '../html/tags.js';
import { refuse, type AttributeChange } from '../types.js';
import { rejectSectionParam, type Transform } from './kit.js';

/** The floor SC 1.4.4 needs: text must reach 200%. */
const MIN_MAX_SCALE = 2;

const isViewport = (tag: string): boolean =>
  getAttribute(tag, 'name')?.value?.trim().toLowerCase() === 'viewport';

export const allowViewportZoom: Transform = (context) => {
  const scoped = rejectSectionParam(context, 'the viewport meta belongs to the document head, not to any section');
  if (scoped) return scoped;

  const changes: string[] = [];
  const attributeChanges: AttributeChange[] = [];
  const notes: string[] = [];
  const changedFiles: { path: string; before: string; after: string }[] = [];

  for (const file of context.files) {
    const fileEdits: RangeEdit[] = [];

    for (const { name, tag, index } of eachOpenTag(file.text)) {
      if (name !== 'meta' || !isViewport(tag)) continue;
      const content = getAttribute(tag, 'content');
      if (content?.value === undefined) continue;

      const dropped: string[] = [];
      const kept = content.value
        .split(',')
        .map((token) => token.trim())
        .filter((token) => token !== '')
        .filter((token) => {
          const [rawKey, rawValue] = token.split('=');
          const key = rawKey?.trim().toLowerCase();
          const value = rawValue?.trim().toLowerCase();

          if (key === 'user-scalable' && (value === 'no' || value === '0' || value === 'false')) {
            dropped.push(token);
            return false;
          }
          if (key === 'maximum-scale') {
            // Kept ONLY when it parses to a number at or above the floor.
            //
            // The first cut read a non-numeric value as harmless — "the browser
            // ignores it, so it restricts nothing" — and the corpus disproved
            // it: `94bfda6a…` is `maximum-scale=yes`, which ACT labels a failure
            // and our own oracle independently reproduced as one. An
            // unparseable scale does not mean "no limit"; it means the limit is
            // whatever the engine makes of it, which is not 2. Removing the
            // token restores the platform default, and that is defined.
            const n = Number(value);
            if (!(Number.isFinite(n) && n >= MIN_MAX_SCALE)) {
              dropped.push(token);
              return false;
            }
          }
          return true;
        });

      if (dropped.length === 0) continue;

      const nextValue = kept.join(', ');
      // Every token was a zoom restriction. An empty `content=""` is legal but
      // says nothing; dropping the attribute is the same meaning, less noise.
      const nextTag =
        nextValue === ''
          ? tag.slice(0, content.index).replace(/\s+$/, '') + tag.slice(content.index + content.raw.length)
          : tag.slice(0, content.index) +
            `content="${escapeAttributeValue(nextValue)}"` +
            tag.slice(content.index + content.raw.length);

      fileEdits.push({ start: index, end: index + tag.length, replacement: nextTag });
      changes.push(
        `removed ${dropped.join(', ')} from the viewport meta — the page blocked zoom, which SC 1.4.4 requires up to 200%`,
      );
      // `value` is the OLD value in both directions, so the test-hook detector
      // can find selectors that depended on it. `newValue` carries the new one.
      attributeChanges.push({
        path: file.path,
        ...(nextValue === ''
          ? { op: 'remove' as const }
          : { op: 'modify' as const, newValue: nextValue }),
        name: 'content',
        value: content.value,
        element: tag,
      });
      if (nextValue !== '') notes.push(`kept the rest of the viewport content unchanged: ${nextValue}`);
    }

    if (fileEdits.length === 0) continue;
    const applied = applyEdits(file.text, fileEdits);
    if (!applied.ok) return refuse('io-error', applied.reason, [file.path]);
    changedFiles.push({ path: file.path, before: file.text, after: applied.text });
  }

  if (changes.length === 0) {
    return refuse(
      'target-not-found',
      'no <meta name="viewport"> restricts zoom — nothing sets user-scalable=no or a maximum-scale below 2',
      ['scanned every <meta> in the supplied files'],
    );
  }

  return { ok: true, edits: changedFiles, changes, attributeChanges, notes };
};
