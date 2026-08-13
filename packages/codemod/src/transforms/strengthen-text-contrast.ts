/**
 * Darken or lighten text until it meets 4.5:1. ACT `afw4f7`, SC 1.4.3, oracle
 * the contrast gate.
 *
 * WebAIM's single most common real-world WCAG failure, and unusual in this
 * library because the fix is *arithmetic* rather than a structural repair:
 * measure the ratio, step the text colour's lightness away from the background
 * until it clears the bar, keep hue and saturation. Nothing is invented — the
 * output is the author's own colour, adjusted.
 *
 * **This transform's output must never auto-merge, and that is a product rule
 * rather than a technical limit.** Every other transform in this library is
 * invisible to a sighted user; this one always changes a visible brand colour.
 * ROADMAP §Phase 4 carves it out for exactly that reason: the diff goes to a PR
 * with design sign-off. Consider it a proposal with the maths already done.
 *
 * **It only acts when it knows both colours exactly**, and the corpus is a good
 * argument for that strictness. Of eight `failed` cases, the oracle itself can
 * only decide two — the two with a solid `color` on a solid `background`. The
 * other six put text over a gradient, a photograph, a partly transparent
 * colour, an `opacity` on the element, a shadow root, or an offset background
 * image, and in every one of those the effective background is a *rendered*
 * property that no amount of reading the stylesheet will yield. The gate
 * abstains on all six, and so does this transform:
 *
 *   - a gradient or image background          → refuse; there is no one colour
 *   - `rgba()` / 8-digit hex with alpha       → refuse; depends on what is behind
 *   - `opacity` on the element                → refuse; scales the composite
 *   - a colour this file cannot parse         → refuse
 *
 * Refusing where the oracle abstains is not a coincidence worth hiding: both
 * are answering the same question — *is the effective colour knowable from the
 * source?* — and the honest answer for six of eight is no.
 *
 * The smallest step that clears the bar is used, rather than jumping to black or
 * white, because the point is to keep the design recognisable.
 */

import { getAttribute } from '../html/attrs.js';
import { contrastRatio, darkenOrLightenToMeet, parseColor, toHex } from '../html/color.js';
import { applyEdits, type RangeEdit } from '../html/edit.js';
import { eachOpenTag } from '../html/tags.js';
import { refuse, type AttributeChange } from '../types.js';
import { type Transform } from './kit.js';

/** SC 1.4.3 for body text. Large text is 3:1, but "large" is a rendered property. */
const TARGET_RATIO = 4.5;

/** A `background` shorthand carrying anything other than a plain colour. */
const NOT_A_FLAT_COLOR = /url\(|gradient\(|image-set\(/i;

const declarations = (style: string): { prop: string; value: string }[] =>
  style
    .split(';')
    .map((d) => d.split(':'))
    .filter((p) => p.length >= 2)
    .map((p) => ({ prop: p[0]!.trim().toLowerCase(), value: p.slice(1).join(':').trim() }));

export const strengthenTextContrast: Transform = (context) => {
  const changes: string[] = [];
  const attributeChanges: AttributeChange[] = [];
  const notes: string[] = [];
  const changedFiles: { path: string; before: string; after: string }[] = [];

  for (const file of context.files) {
    const fileEdits: RangeEdit[] = [];

    for (const { name, tag, index } of eachOpenTag(file.text)) {
      const style = getAttribute(tag, 'style');
      if (style?.value === undefined) continue;

      const decls = declarations(style.value);
      const colorDecl = decls.find((d) => d.prop === 'color');
      const bgDecl = decls.find((d) => d.prop === 'background' || d.prop === 'background-color');
      if (!colorDecl || !bgDecl) continue;

      if (NOT_A_FLAT_COLOR.test(bgDecl.value)) {
        notes.push(`skipped <${name}> — its background is an image or gradient, so there is no single colour to measure against`);
        continue;
      }
      const opacity = decls.find((d) => d.prop === 'opacity');
      if (opacity && Number(opacity.value) < 1) {
        notes.push(`skipped <${name}> — opacity:${opacity.value} composites the whole element against whatever is behind it`);
        continue;
      }

      // A `background` shorthand may carry position/repeat as well; the colour
      // is whichever token parses as one.
      const bg = bgDecl.value.split(/\s+/).map(parseColor).find((c) => c !== null) ?? null;
      const fg = parseColor(colorDecl.value);
      if (!fg || !bg) {
        notes.push(`skipped <${name}> — could not read ${!fg ? `color: ${colorDecl.value}` : `background: ${bgDecl.value}`} as a colour`);
        continue;
      }
      if (fg.a < 1 || bg.a < 1) {
        notes.push(`skipped <${name}> — a partly transparent colour depends on what is painted behind it`);
        continue;
      }

      const before = contrastRatio(fg, bg);
      if (before >= TARGET_RATIO) continue;

      const fixed = darkenOrLightenToMeet(fg, bg, TARGET_RATIO);
      if (!fixed) {
        notes.push(`skipped <${name}> — no lightness of this hue reaches ${TARGET_RATIO}:1 against ${toHex(bg)}; the BACKGROUND has to change, which is a design decision`);
        continue;
      }

      const hex = toHex(fixed);
      const at = index + style.index;
      const nextStyle = style.raw.replace(colorDecl.value, hex);
      fileEdits.push({ start: at, end: at + style.raw.length, replacement: nextStyle });
      changes.push(
        `changed color from ${colorDecl.value} to ${hex} on <${name}> — contrast against ${toHex(bg)} was ${before.toFixed(2)}:1, now ${contrastRatio(fixed, bg).toFixed(2)}:1 (needs ${TARGET_RATIO}:1)`,
      );
      attributeChanges.push({
        path: file.path, op: 'modify', name: 'style',
        value: colorDecl.value, newValue: hex, element: tag,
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
      'no element declares a solid text colour on a solid background below 4.5:1. Where the effective ' +
        'colour depends on a gradient, an image, alpha or opacity, it is a rendered property that cannot ' +
        'be read from source — the same reason the contrast gate abstains on those cases.',
      notes.length ? notes : ['scanned every inline style in the supplied files'],
    );
  }

  return { ok: true, edits: changedFiles, changes, attributeChanges, notes };
};
