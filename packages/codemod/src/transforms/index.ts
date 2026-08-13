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
};

export const CODEMOD_NAMES: readonly string[] = Object.keys(TRANSFORMS).sort();

export * from './kit.js';
export { findKeydownBindings } from './apply-roving-tabindex.js';
export { ROVING_RECIPE, FOCUS_ON_OPEN_RECIPE, rovingMarker, focusOnOpenMarker } from './recipes.js';
