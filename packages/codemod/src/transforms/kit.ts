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
