/**
 * The contract every transform implements, and the few helpers they share.
 *
 * A transform never touches disk and never decides whether its patch is
 * allowed. It reads a candidate file set, returns replacement text for the files
 * it changed, and says — in `changes` and `attributeChanges` — exactly what it
 * claims to have done. `buildPatch` then checks that claim against the actual
 * diff, and the runner checks the diff against the spec's scope.
 */

import { refuse, type AttributeChange, type HouseStyle, type Refusal, type SourceFile } from '../types.js';

export interface TransformContext {
  readonly files: readonly SourceFile[];
  readonly params: Readonly<Record<string, string>>;
  /** Measured before the transform runs, so every transform sees the same answer. */
  readonly houseStyle: HouseStyle;
}

export interface TransformOk {
  readonly ok: true;
  /** Full replacement text, per changed file. No-ops are dropped downstream. */
  readonly edits: readonly { readonly path: string; readonly before: string; readonly after: string }[];
  readonly changes: readonly string[];
  readonly attributeChanges: readonly AttributeChange[];
  /** Anything the reviewer must know that is not a change — skips, especially. */
  readonly notes: readonly string[];
}

export type TransformResult = TransformOk | Refusal;
export type Transform = (context: TransformContext) => TransformResult;

/**
 * A required parameter, or a refusal.
 *
 * Round 9's lesson, one layer up: *"a param name a scenario does not read must
 * ABSTAIN, never retarget"* — an unrecognised or absent name was silently
 * ignored and the assertion silently retargeted. The same failure here would
 * point a codemod at a default element. There is no default.
 */
export function param(context: TransformContext, name: string): { ok: true; value: string } | Refusal {
  const value = context.params[name];
  if (value === undefined || value.trim() === '') {
    return refuse(
      'missing-param',
      `${name} was not supplied, and there is no default. Resolving a prose phrase to a selector is the ` +
        `runner's step 2 (PHASE5 §2); a codemod that invented one would fix a confidently wrong element.`,
      Object.keys(context.params).length
        ? [`params given: ${Object.keys(context.params).sort().join(', ')}`]
        : ['params given: (none)'],
    );
  }
  return { ok: true, value };
}

export const isRefusal = (r: { ok: boolean }): r is Refusal => r.ok === false;

/**
 * Refuse a `section` this transform cannot honour.
 *
 * Round 9's rule, which five document-scoped transforms were quietly breaking:
 * *a param name a scenario does not read must ABSTAIN, never retarget.* They
 * took `section` and edited the whole file anyway, so a caller narrowing the
 * blast radius silently got a document-wide rewrite — and the two behaviours sat
 * side by side, since the section-aware transforms refuse an unknown id.
 *
 * A document-scoped rule (`<html lang>`, the viewport meta) genuinely has no
 * narrower target, so the honest answer is to refuse the param rather than
 * pretend to honour it.
 */
export function rejectSectionParam(context: TransformContext, why: string): Refusal | null {
  const id = context.params['section'];
  if (id === undefined || id.trim() === '') return null;
  return refuse(
    'missing-param',
    `this transform cannot be scoped to a section: ${why}. It was given section="${id}", and editing the ` +
      `whole file anyway would silently ignore a boundary the caller asked for.`,
    [`params given: ${Object.keys(context.params).sort().join(', ')}`],
  );
}

/**
 * The window a transform may rewrite: one `<section id="…">`, or the whole file.
 *
 * `param()` above refuses when a required name is missing, and that stays right
 * for a transform whose job is *this button*. It is wrong for the rules whose
 * applicability is the document — `html-has-lang`'s target is `<html>`, and
 * `aria-valid-attr`'s is every element that carries a bad attribute. Compiling
 * those rules produces a `html` or `body` selector precisely because there is
 * nothing narrower to name.
 *
 * So `section` is *optional* here, and its absence is not a defaulted target:
 * the target is "every defective element in this file", which is complete and
 * checkable, not a guess at which one the author meant. When a caller does pass
 * a section the rewrite narrows to it, which is what a real repo wants.
 */
export function scopeWindow(
  context: TransformContext,
  text: string,
  sectionWindow: (html: string, id: string) => { ok: true; body: string; start: number } | { ok: false; kind: 'target-not-found' | 'ambiguous-target'; reason: string },
): { ok: true; body: string; start: number; label: string } | Refusal {
  const id = context.params['section'];
  if (id === undefined || id.trim() === '') {
    return { ok: true, body: text, start: 0, label: 'the whole file' };
  }
  const w = sectionWindow(text, id);
  if (!w.ok) return refuse(w.kind, w.reason);
  return { ok: true, body: w.body, start: w.start, label: `<section id="${id}">` };
}
