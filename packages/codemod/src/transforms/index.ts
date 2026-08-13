/**
 * The registry. Unknown names refuse rather than no-op silently — a fixer that
 * returns "nothing to do" for a typo looks exactly like a fixer that decided the
 * code was already correct.
 */

import type { Transform } from './kit.js';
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

export const TRANSFORMS: Readonly<Record<string, Transform>> = {
  'name-card-icon-buttons': nameCardIconButtons,
  'name-toolbar-actions': nameToolbarActions,
  'strip-generic-aria-label': stripGenericAriaLabel,
  'insert-skip-link': insertSkipLink,
  'apply-roving-tabindex': applyRovingTabindex,
  'focus-region-on-open': focusRegionOnOpen,
  // Phase 4 batch 2. Each is backed by an existing Gate 0 template, so the
  // oracle can confirm it end to end against the ACT corpus rather than against
  // a fixture written alongside the transform — see
  // `eval/phase4/verify-transforms.mjs`.
  'strip-invalid-role': stripInvalidRole,
  'strip-undefined-aria-attrs': stripUndefinedAriaAttrs,
  'allow-viewport-zoom': allowViewportZoom,
  'set-html-lang': setHtmlLang,
  'hide-focusable-from-aria-hidden': hideFocusableFromAriaHidden,
  // Batch 3 — the rest of the rules Gate 0 can already decide. `set-html-lang`
  // covers bf051a too: an invalid tag is the same defect as a missing one.
  'remove-meta-refresh': removeMetaRefresh,
  'drop-broken-headers-attr': dropBrokenHeadersAttr,
  'strip-aria-not-permitted': stripAriaNotPermitted,
  // The only transform that edits CSS rather than markup.
  'restore-focus-indicator': restoreFocusIndicator,
  // A split rule: it repairs miswired labels and refuses to write missing ones.
  'wire-existing-label': wireExistingLabel,
  // Arithmetic, not structure — and the one transform whose output must never
  // auto-merge, because it always changes a visible brand colour.
  'strengthen-text-contrast': strengthenTextContrast,
};

export const CODEMOD_NAMES: readonly string[] = Object.keys(TRANSFORMS).sort();

export * from './kit.js';
export { findKeydownBindings } from './apply-roving-tabindex.js';
export { ROVING_RECIPE, FOCUS_ON_OPEN_RECIPE, rovingMarker, focusOnOpenMarker } from './recipes.js';
