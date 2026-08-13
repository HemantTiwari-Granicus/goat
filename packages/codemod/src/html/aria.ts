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
import { VALID_ROLES } from './aria-allowed.js';

/**
 * Non-abstract WAI-ARIA 1.2 roles.
 *
 * Abstract roles (`command`, `composite`, `input`, `landmark`, `range`,
 * `roletype`, `section`, `sectionhead`, `select`, `structure`, `widget`,
 * `window`) are deliberately absent: they are not valid author values, so an
 * element carrying one should have it removed exactly like a misspelling.
 */
/**
 * Non-abstract roles an author may write — **re-exported from axe**, not listed.
 *
 * The hand-written list omitted every DPUB-ARIA and Graphics-ARIA role, so
 * `role="doc-abstract"` and `role="graphics-symbol"` were deleted as
 * misspellings. The docstring's safety argument — "an omission causes a removal
 * to be skipped, never an invention" — is INVERTED for this particular set: it
 * is a whitelist of things to KEEP, so an omission is a deletion. Deriving it
 * from the oracle removes the whole class.
 */
export { VALID_ROLES as ARIA_ROLES } from './aria-allowed.js';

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

/**
 * ISO 639-1 primary language subtags.
 *
 * The authority here is deliberately **axe's `valid-lang`**, because that is the
 * oracle deciding ACT `bf051a` — matching what the gate accepts is correct by
 * construction, and diverging would produce a "fix" the gate still fails.
 *
 * Known conservatism, stated because it is the sharp edge: a language with no
 * two-letter code (`haw`, `ckb`) reads as invalid here. That only ever matters
 * when a caller has *also* supplied a replacement `lang`, and even then it
 * swaps one language tag the oracle rejects for one it accepts. It is never
 * consulted to invent a language — see `set-html-lang`.
 */
export const ISO_639_1: ReadonlySet<string> = new Set([
  'aa', 'ab', 'ae', 'af', 'ak', 'am', 'an', 'ar', 'as', 'av', 'ay', 'az', 'ba',
  'be', 'bg', 'bh', 'bi', 'bm', 'bn', 'bo', 'br', 'bs', 'ca', 'ce', 'ch', 'co',
  'cr', 'cs', 'cu', 'cv', 'cy', 'da', 'de', 'dv', 'dz', 'ee', 'el', 'en', 'eo',
  'es', 'et', 'eu', 'fa', 'ff', 'fi', 'fj', 'fo', 'fr', 'fy', 'ga', 'gd', 'gl',
  'gn', 'gu', 'gv', 'ha', 'he', 'hi', 'ho', 'hr', 'ht', 'hu', 'hy', 'hz', 'ia',
  'id', 'ie', 'ig', 'ii', 'ik', 'io', 'is', 'it', 'iu', 'ja', 'jv', 'ka', 'kg',
  'ki', 'kj', 'kk', 'kl', 'km', 'kn', 'ko', 'kr', 'ks', 'ku', 'kv', 'kw', 'ky',
  'la', 'lb', 'lg', 'li', 'ln', 'lo', 'lt', 'lu', 'lv', 'mg', 'mh', 'mi', 'mk',
  'ml', 'mn', 'mr', 'ms', 'mt', 'my', 'na', 'nb', 'nd', 'ne', 'ng', 'nl', 'nn',
  'no', 'nr', 'nv', 'ny', 'oc', 'oj', 'om', 'or', 'os', 'pa', 'pi', 'pl', 'ps',
  'pt', 'qu', 'rm', 'rn', 'ro', 'ru', 'rw', 'sa', 'sc', 'sd', 'se', 'sg', 'si',
  'sk', 'sl', 'sm', 'sn', 'so', 'sq', 'sr', 'ss', 'st', 'su', 'sv', 'sw', 'ta',
  'te', 'tg', 'th', 'ti', 'tk', 'tl', 'tn', 'to', 'tr', 'ts', 'tt', 'tw', 'ty',
  'ug', 'uk', 'ur', 'uz', 've', 'vi', 'vo', 'wa', 'wo', 'xh', 'yi', 'yo', 'za',
  'zh', 'zu',
]);

/** BCP 47 shape, loosely: `en`, `en-GB`, `zh-Hant-TW`. */
const LANGUAGE_TAG = /^[A-Za-z]{2,8}(-[A-Za-z0-9]{1,8})*$/;

/**
 * Would the oracle accept this as a language tag?
 *
 * Both halves are needed and each catches cases the other misses: `#1` is
 * malformed shape, while `em-US` and `i-lux` are perfectly well-formed BCP 47
 * and simply name no language. Checking shape alone passes three of the corpus's
 * four failures.
 */
export function isUsableLanguageTag(value: string): boolean {
  const tag = value.trim();
  if (!LANGUAGE_TAG.test(tag)) return false;
  return ISO_639_1.has(tag.split('-')[0]!.toLowerCase());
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
  return { tokens, valid: tokens.filter((t) => VALID_ROLES.has(t.toLowerCase())) };
}
