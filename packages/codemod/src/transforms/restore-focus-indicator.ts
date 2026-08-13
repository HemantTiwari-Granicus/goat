/**
 * Give focus back its outline. ACT `oj04fd`, SC 2.4.7, oracle `focus-visible`
 * via the corpus fixtures.
 *
 * `:focus { outline: none }` is the single most common accessibility defect
 * introduced on purpose. Someone dislikes the focus ring, removes it, and every
 * keyboard user loses the only indication of where they are on the page —
 * the caret equivalent for people who do not use a mouse. The corpus fixture
 * even carries the author's own comment: *"Never do that without defining other
 * focus indication!"*
 *
 * **The first transform here that edits a stylesheet rather than markup**, which
 * is why it takes a file set rather than a section: the offending declaration is
 * usually not in the component's own file, and in the ACT case it is in a
 * `<link>`ed stylesheet the page never mentions again.
 *
 * The fix deletes the suppressing declaration so the browser's native focus ring
 * returns. It does **not** invent a replacement indicator — writing
 * `outline: 2px solid #005fcc` would be authoring a visual design, and the
 * colour chosen could fail contrast against a background this transform cannot
 * see. Restoring the platform default is the one option that is correct without
 * knowing anything about the page.
 *
 * **A rule that defines a real alternative indicator is left alone.** A block
 * like `:focus { outline: none; box-shadow: 0 0 0 3px #005fcc }` already
 * satisfies 2.4.7 — the author replaced the indicator rather than deleting it —
 * and stripping `outline: none` there would produce a doubled ring. Only the
 * blocks that suppress and give nothing back are touched.
 */

import { applyEdits, type RangeEdit } from '../html/edit.js';
import { refuse, type AttributeChange } from '../types.js';
import { rejectSectionParam, type Transform } from './kit.js';

/** `outline: none | 0 | none !important` and the longhand `outline-style`. */
const SUPPRESSES = /^\s*outline(-style)?\s*:\s*(none|0|0px|hidden)\s*(!important)?\s*$/i;

/**
 * Properties that can carry a focus indicator on their own.
 *
 * If a `:focus` block sets any of these, the author replaced the ring rather
 * than removing it, and the block is left exactly as written.
 */
const ALTERNATIVE_INDICATOR = /^\s*(box-shadow|border|border-[a-z-]+|background|background-color|text-decoration|outline-offset|filter)\s*:/i;

/** A `:focus` / `:focus-visible` / `:focus-within` rule block. */
const FOCUS_BLOCK = /([^{}]*)\{([^{}]*)\}/g;

/**
 * Selectors that PRESERVE the keyboard ring while removing the mouse one.
 *
 * `:focus:not(:focus-visible) { outline: none }` is the standard modern idiom
 * and the page it appears on has no defect at all — deleting it puts back the
 * click ring the author removed on purpose. The `.focus-visible` spelling is the
 * polyfill's. Review caught this stripping both from passing pages.
 */
const PRESERVES_KEYBOARD_RING = /:not\(\s*(:focus-visible|\.focus-visible)\s*\)/i;

export const restoreFocusIndicator: Transform = (context) => {
  const scoped = rejectSectionParam(context, 'it edits stylesheets, which have no section structure');
  if (scoped) return scoped;

  const changes: string[] = [];
  const attributeChanges: AttributeChange[] = [];
  const notes: string[] = [];
  const changedFiles: { path: string; before: string; after: string }[] = [];

  for (const file of context.files) {
    // Markup files carry `:focus` only inside <style>; the regex finds those
    // too, so no separate path is needed for an inline stylesheet.
    const fileEdits: RangeEdit[] = [];

    // Comments are masked before matching. `FOCUS_BLOCK`'s selector group runs
    // from the previous `}`, so a comment that merely MENTIONS :focus made the
    // next unrelated rule look like a focus block:
    //   /* focus rings live in tokens.css, via :focus-visible */
    //   .badge { outline: none; }        ← was rewritten
    const masked = file.text.replace(/\/\*[\s\S]*?\*\//g, (c) => ' '.repeat(c.length));

    FOCUS_BLOCK.lastIndex = 0;
    for (let m = FOCUS_BLOCK.exec(masked); m; m = FOCUS_BLOCK.exec(masked)) {
      const selector = (m[1] as string).trim();
      // The pseudo-class must be in the SELECTOR, not in a comment beside it.
      if (!/:focus(-visible|-within)?\b/i.test(selector)) continue;
      if (PRESERVES_KEYBOARD_RING.test(selector)) {
        notes.push(`left "${selector}" alone — :not(:focus-visible) keeps the keyboard ring and only drops the mouse one`);
        continue;
      }
      // A sibling rule for the same subject that DOES paint a ring means the
      // author replaced the indicator across two blocks rather than one.
      const subject = selector.replace(/:focus(-visible|-within)?\b/gi, '').replace(/:not\([^)]*\)/g, '').trim();
      if (subject !== '' && new RegExp(`${subject.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}:focus-visible\\b`, 'i').test(masked)) {
        notes.push(`left "${selector}" alone — a sibling ${subject}:focus-visible rule defines the indicator`);
        continue;
      }
      const body = m[2] as string;
      const bodyStart = m.index + (m[0] as string).indexOf('{') + 1;

      // Comments are stripped for the TEST only, never from the output. A CSS
      // comment carries no semicolon, so it lands in the same split segment as
      // the declaration after it — and the corpus fixture's declaration is
      // preceded by the author's own `/* Never do that … */`, which made
      // `outline: none` unmatchable and the case refuse. Measured, not guessed:
      // the transform reported target-not-found on a case the oracle had just
      // reproduced as a failure.
      const declarations = body.split(';');
      const bare = (d: string) => d.replace(/\/\*[\s\S]*?\*\//g, ' ');

      const suppressing = declarations.filter((d) => SUPPRESSES.test(bare(d)));
      if (suppressing.length === 0) continue;

      if (declarations.some((d) => ALTERNATIVE_INDICATOR.test(bare(d)))) {
        notes.push(
          `left "${selector}" alone — it suppresses the outline but defines another indicator, which satisfies 2.4.7`,
        );
        continue;
      }

      const kept = declarations.filter((d) => !SUPPRESSES.test(bare(d)));
      // All that remained was the suppression. An empty block is inert, but
      // leaving `:focus {}` behind invites someone to "restore" it.
      const nextBody = kept.every((d) => d.trim() === '') ? '' : kept.join(';');

      fileEdits.push({ start: bodyStart, end: bodyStart + body.length, replacement: nextBody });
      changes.push(
        `removed ${suppressing.map((d) => `"${d.trim()}"`).join(', ')} from "${selector}" — it hid the focus ring with nothing in its place, so keyboard users could not see where they were`,
      );
      attributeChanges.push({
        path: file.path,
        op: 'remove',
        name: 'outline',
        value: suppressing.map((d) => d.trim()).join('; '),
        element: `${selector} { … }`,
      });
    }

    if (fileEdits.length === 0) continue;
    const applied = applyEdits(file.text, fileEdits);
    if (!applied.ok) return refuse('io-error', applied.reason, [file.path]);
    changedFiles.push({ path: file.path, before: file.text, after: applied.text });
  }

  if (changes.length === 0) {
    return refuse(
      'target-not-found',
      'no :focus rule suppresses the outline without providing another indicator',
      notes.length
        ? notes
        : [
            'scanned every :focus, :focus-visible and :focus-within block in the supplied files',
            'if the suppression lives in a stylesheet, that stylesheet must be in the file set — this rule is rarely fixable from the component file alone',
          ],
    );
  }

  return { ok: true, edits: changedFiles, changes, attributeChanges, notes };
};
