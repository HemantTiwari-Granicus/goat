/**
 * WAI-ARIA reference vocabulary, and the focusability test that goes with it.
 *
 * Three transforms need to answer "is this name real": `strip-invalid-role`,
 * `strip-undefined-aria-attrs` and `hide-focusable-from-aria-hidden`. These are
 * closed, published sets — WAI-ARIA 1.2 — so listing them is reference data, not
 * a judgment a transform is making up. That distinction is the whole line
 * PHASE3 draws around what a codemod may decide.
 *
 * **Every list here is a whitelist, and each is used in the removing direction
 * only.** A name missing from one of these tables causes a *removal* to be
 * skipped, never an invention: if ARIA 1.3 adds `aria-brailleroledescription`
 * and this file has not caught up, the transform leaves it alone and the oracle
 * still says FAIL. The failure mode of a stale table is a refusal, which is the
 * side this project has repeatedly chosen — see CLAUDE.md on optional fields
 * defaulting to the wrong side.
 *
 * The oracle does not read any of this. Verification is axe-core's
 * `aria-roles`, `aria-valid-attr` and `aria-hidden-focus`, so a disagreement
 * between this table and the real vocabulary shows up as a transform that
 * claimed a fix the gate then refuses to confirm — loudly, at step 9, rather
 * than silently.
 */

import { getAttribute, parseAttributes } from './attrs.js';

/**
 * Non-abstract WAI-ARIA 1.2 roles.
 *
 * Abstract roles (`command`, `composite`, `input`, `landmark`, `range`,
 * `roletype`, `section`, `sectionhead`, `select`, `structure`, `widget`,
 * `window`) are deliberately absent: they are not valid author values, so an
 * element carrying one should have it removed exactly like a misspelling.
 */
export const ARIA_ROLES: ReadonlySet<string> = new Set([
  'alert', 'alertdialog', 'application', 'article', 'associationlist',
  'associationlistitemkey', 'associationlistitemvalue', 'banner', 'blockquote',
  'button', 'caption', 'cell', 'checkbox', 'code', 'columnheader', 'combobox',
  'comment', 'complementary', 'contentinfo', 'definition', 'deletion', 'dialog',
  'directory', 'document', 'emphasis', 'feed', 'figure', 'form', 'generic',
  'grid', 'gridcell', 'group', 'heading', 'img', 'insertion', 'link', 'list',
  'listbox', 'listitem', 'log', 'main', 'mark', 'marquee', 'math', 'menu',
  'menubar', 'menuitem', 'menuitemcheckbox', 'menuitemradio', 'meter',
  'navigation', 'none', 'note', 'option', 'paragraph', 'presentation',
  'progressbar', 'radio', 'radiogroup', 'region', 'row', 'rowgroup',
  'rowheader', 'scrollbar', 'search', 'searchbox', 'separator', 'slider',
  'spinbutton', 'status', 'strong', 'subscript', 'suggestion', 'superscript',
  'switch', 'tab', 'table', 'tablist', 'tabpanel', 'term', 'textbox', 'time',
  'timer', 'toolbar', 'tooltip', 'tree', 'treegrid', 'treeitem',
]);

/** Defined `aria-*` states and properties, WAI-ARIA 1.2. */
export const ARIA_ATTRIBUTES: ReadonlySet<string> = new Set([
  'aria-activedescendant', 'aria-atomic', 'aria-autocomplete', 'aria-braillelabel',
  'aria-brailleroledescription', 'aria-busy', 'aria-checked', 'aria-colcount',
  'aria-colindex', 'aria-colindextext', 'aria-colspan', 'aria-controls',
  'aria-current', 'aria-describedby', 'aria-description', 'aria-details',
  'aria-disabled', 'aria-dropeffect', 'aria-errormessage', 'aria-expanded',
  'aria-flowto', 'aria-grabbed', 'aria-haspopup', 'aria-hidden', 'aria-invalid',
  'aria-keyshortcuts', 'aria-label', 'aria-labelledby', 'aria-level', 'aria-live',
  'aria-modal', 'aria-multiline', 'aria-multiselectable', 'aria-orientation',
  'aria-owns', 'aria-placeholder', 'aria-posinset', 'aria-pressed', 'aria-readonly',
  'aria-relevant', 'aria-required', 'aria-roledescription', 'aria-rowcount',
  'aria-rowindex', 'aria-rowindextext', 'aria-rowspan', 'aria-selected',
  'aria-setsize', 'aria-sort', 'aria-valuemax', 'aria-valuemin', 'aria-valuenow',
  'aria-valuetext',
]);

/**
 * Elements that are in sequential focus order without an author `tabindex`.
 *
 * `<a>` and `<area>` are conditional on `href`, which is why this is a function
 * over the whole open tag rather than a set of tag names — an anchor without
 * `href` is not focusable, and treating it as if it were would add a
 * `tabindex="-1"` that changes nothing and reports that it did.
 */
const NATIVELY_FOCUSABLE = new Set(['button', 'input', 'select', 'textarea', 'summary', 'iframe', 'object']);

export interface FocusableVerdict {
  readonly focusable: boolean;
  /** Why, in the words the change log will use. */
  readonly reason: string;
}

/**
 * Whether an open tag is in sequential focus navigation.
 *
 * Deliberately narrow. `contenteditable` and elements made focusable by a
 * framework at runtime are not detectable from source text, so they answer
 * `false` and the container keeps failing — visible to the oracle, rather than a
 * fix that silently misses half its targets.
 */
export function isFocusable(openTag: string): FocusableVerdict {
  const tagName = /^<\s*([A-Za-z][-\w:.]*)/.exec(openTag)?.[1]?.toLowerCase();
  if (!tagName) return { focusable: false, reason: 'not an element open tag' };

  const tabindex = getAttribute(openTag, 'tabindex');
  if (tabindex?.value !== undefined) {
    const n = Number(tabindex.value.trim());
    // A non-numeric tabindex is invalid and the browser ignores it, so it
    // neither adds nor removes focusability — fall through to the native test
    // rather than reading it as "author said -1".
    if (Number.isFinite(n)) {
      return n >= 0
        ? { focusable: true, reason: `tabindex="${tabindex.value}" puts <${tagName}> in sequential focus order` }
        : { focusable: false, reason: `tabindex="${tabindex.value}" already removes <${tagName}> from focus order` };
    }
  }

  if (tagName === 'a' || tagName === 'area') {
    return getAttribute(openTag, 'href') !== undefined
      ? { focusable: true, reason: `<${tagName} href> is focusable by default` }
      : { focusable: false, reason: `<${tagName}> without href is not focusable` };
  }

  // `hidden` and `disabled` take the element out of focus order on their own, so
  // a tabindex here would be a change that fixes nothing.
  if (getAttribute(openTag, 'disabled') !== undefined) {
    return { focusable: false, reason: `<${tagName}> is disabled` };
  }
  if (getAttribute(openTag, 'hidden') !== undefined) {
    return { focusable: false, reason: `<${tagName}> is hidden` };
  }
  if (tagName === 'input' && getAttribute(openTag, 'type')?.value?.toLowerCase() === 'hidden') {
    return { focusable: false, reason: '<input type="hidden"> is not focusable' };
  }

  return NATIVELY_FOCUSABLE.has(tagName)
    ? { focusable: true, reason: `<${tagName}> is focusable by default` }
    : { focusable: false, reason: `<${tagName}> is not focusable` };
}

/** `aria-*` attributes on a tag that are not defined in WAI-ARIA. */
export function undefinedAriaAttributes(openTag: string): { name: string; value?: string }[] {
  return parseAttributes(openTag)
    .filter((a) => /^aria-/i.test(a.name) && !ARIA_ATTRIBUTES.has(a.name.toLowerCase()))
    .map((a) => (a.value === undefined ? { name: a.name } : { name: a.name, value: a.value }));
}

/**
 * Does a `role` attribute value contain any usable token?
 *
 * ARIA role is a *fallback list*: `role="bibliographic-reference lnik"` uses the
 * first token that names a real role, so the attribute is only worthless when
 * **none** of its tokens is one. Removing an attribute that still had a working
 * fallback would delete live semantics.
 */
export function roleTokens(value: string): { readonly tokens: string[]; readonly valid: string[] } {
  const tokens = value.trim().split(/\s+/).filter((t) => t !== '');
  return { tokens, valid: tokens.filter((t) => ARIA_ROLES.has(t.toLowerCase())) };
}
