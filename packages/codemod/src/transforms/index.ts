/**
 * The registry. Unknown names refuse rather than no-op silently — a fixer that
 * returns "nothing to do" for a typo looks exactly like a fixer that decided the
 * code was already correct.
 *
 * Every transform is wrapped with the post-transform re-parse guard so a
 * transform cannot opt out: broken output on a parsed extension
 * (`.ts`/`.tsx`/`.js`/`.jsx`/`.mjs`/`.cjs`/`.vue`/`.svelte`/`.scss`/`.css`), and
 * any edit to an extension with no synchronous verifying parser (`.astro`,
 * `.erb`, …), become a typed `unparseable-output` refusal rather than an
 * emitted patch. `.html`/`.htm` stay skipped on purpose (ACT corpus).
 * `buildPatch` re-checks as a second backstop. Deterministic transforms remain
 * HTML/JSX-bound; framework parsers here are verification only.
 */

import { guardTransformOutput } from '../parse-guard.js';
import type { Transform, TransformResult } from './kit.js';
import { nameCardIconButtons } from './name-card-icon-buttons.js';
import { nameToolbarActions } from './name-toolbar-actions.js';
import { stripGenericAriaLabel } from './strip-generic-aria-label.js';
import { insertSkipLink } from './insert-skip-link.js';
import { applyRovingTabindex } from './apply-roving-tabindex.js';
import { focusRegionOnOpen } from './focus-region-on-open.js';
import { stripInvalidRole } from './strip-invalid-role.js';
import { stripUndefinedAriaAttrs } from './strip-undefined-aria-attrs.js';
import { allowViewportZoom } from './allow-viewport-zoom.js';
import { setHtmlLang } from './set-html-lang.js';
import { hideFocusableFromAriaHidden } from './hide-focusable-from-aria-hidden.js';
import { removeMetaRefresh } from './remove-meta-refresh.js';
import { dropBrokenHeadersAttr } from './drop-broken-headers-attr.js';
import { stripAriaNotPermitted } from './strip-aria-not-permitted.js';
import { restoreFocusIndicator } from './restore-focus-indicator.js';
import { wireExistingLabel } from './wire-existing-label.js';
import { strengthenTextContrast } from './strengthen-text-contrast.js';

function guarded(transform: Transform): Transform {
  return (context): TransformResult => {
    const result = transform(context);
    if (!result.ok) return result;
    return guardTransformOutput(result);
  };
}

export const TRANSFORMS: Readonly<Record<string, Transform>> = {
  'name-card-icon-buttons': guarded(nameCardIconButtons),
  'name-toolbar-actions': guarded(nameToolbarActions),
  'strip-generic-aria-label': guarded(stripGenericAriaLabel),
  'insert-skip-link': guarded(insertSkipLink),
  'apply-roving-tabindex': guarded(applyRovingTabindex),
  'focus-region-on-open': guarded(focusRegionOnOpen),
  // Phase 4 batch 2. Each is backed by an existing Gate 0 template, so the
  // oracle can confirm it end to end against the ACT corpus rather than against
  // a fixture written alongside the transform — see
  // `eval/phase4/verify-transforms.mjs`.
  'strip-invalid-role': guarded(stripInvalidRole),
  'strip-undefined-aria-attrs': guarded(stripUndefinedAriaAttrs),
  'allow-viewport-zoom': guarded(allowViewportZoom),
  'set-html-lang': guarded(setHtmlLang),
  'hide-focusable-from-aria-hidden': guarded(hideFocusableFromAriaHidden),
  // Batch 3 — the rest of the rules Gate 0 can already decide. `set-html-lang`
  // covers bf051a too: an invalid tag is the same defect as a missing one.
  'remove-meta-refresh': guarded(removeMetaRefresh),
  'drop-broken-headers-attr': guarded(dropBrokenHeadersAttr),
  'strip-aria-not-permitted': guarded(stripAriaNotPermitted),
  // The only transform that edits CSS rather than markup.
  'restore-focus-indicator': guarded(restoreFocusIndicator),
  // A split rule: it repairs miswired labels and refuses to write missing ones.
  'wire-existing-label': guarded(wireExistingLabel),
  // Arithmetic, not structure — and the one transform whose output must never
  // auto-merge, because it always changes a visible brand colour.
  'strengthen-text-contrast': guarded(strengthenTextContrast),
};

export const CODEMOD_NAMES: readonly string[] = Object.keys(TRANSFORMS).sort();

export * from './kit.js';
export { findKeydownBindings } from './apply-roving-tabindex.js';
export { ROVING_RECIPE, FOCUS_ON_OPEN_RECIPE, rovingMarker, focusOnOpenMarker } from './recipes.js';
