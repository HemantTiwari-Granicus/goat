/**
 * Which `aria-*` attributes a role supports, and which roles exist —
 * **read from axe-core rather than hand-listed.**
 *
 * The first version of this file was a hand-maintained table, and adversarial
 * review destroyed it: it disagreed with axe on **46 roles**, every disagreement
 * in the deleting direction. `aria-expanded` alone was omitted from 43 roles
 * axe allows it on, so `<li aria-expanded="false">` in an ordinary disclosure
 * menu had its state stripped and the change reported as a fix. The table also
 * omitted every DPUB-ARIA and Graphics-ARIA role, so `role="doc-abstract"` and
 * `role="graphics-symbol"` were deleted as misspellings.
 *
 * **The lesson is structural, not clerical.** axe *is* the oracle deciding these
 * rules, so any table maintained beside it is a second source of truth that can
 * only drift — and drift here means deleting live semantics from a working
 * widget. Deriving from `axe.commons.aria` makes agreement true by construction:
 * the transform and the gate that grades it now read the same data, and an axe
 * upgrade moves both together.
 *
 * The one thing that cannot come from axe is the implicit role, because axe
 * computes it from a live DOM node and a transform only has text. That mapping
 * stays local, is deliberately partial, and returns `undefined` for anything it
 * is unsure of — which makes the caller skip the element.
 */

import axe from 'axe-core';

interface AriaCommons {
  allowedAttr(role: string): string[];
  lookupTable: { globalAttributes: string[] };
}
const aria = (axe as unknown as { commons: { aria: AriaCommons } }).commons.aria;

/** Allowed on any element whatever its role. axe's own global list. */
export const GLOBAL_ARIA: ReadonlySet<string> = new Set(aria.lookupTable.globalAttributes);

interface RoleStandard {
  type: string;
}
const standards = (axe as unknown as {
  utils: { getStandards?: () => { ariaRoles: Record<string, RoleStandard> } };
}).utils.getStandards?.();

const ariaRoles: Record<string, RoleStandard> = standards?.ariaRoles ?? {};

/**
 * Non-abstract roles an author may write, including DPUB and Graphics.
 *
 * Abstract roles (`widget`, `composite`, `structure`, …) are excluded: they are
 * not valid author values, so an element carrying one is as broken as a
 * misspelling, and `strip-invalid-role` should remove it.
 */
export const VALID_ROLES: ReadonlySet<string> = new Set(
  Object.keys(ariaRoles).filter((r) => ariaRoles[r]?.type !== 'abstract'),
);

/**
 * Is this attribute permitted on this role?
 *
 * `null` role means "the element exposes no ARIA role", where only globals are
 * permitted. Returns `undefined` when axe has nothing to say about the role, and
 * the caller must then leave the attribute alone.
 */
export function isAttributePermitted(attribute: string, role: string | null): boolean | undefined {
  const attr = attribute.toLowerCase();
  if (GLOBAL_ARIA.has(attr)) return true;
  if (role === null) return false;
  if (!VALID_ROLES.has(role)) return undefined;
  try {
    return aria.allowedAttr(role).includes(attr);
  } catch {
    return undefined;
  }
}

/**
 * Elements that expose no ARIA role, so only globals are permitted on them.
 */
const ROLELESS = new Set([
  'audio', 'video', 'base', 'head', 'html', 'link', 'meta', 'noscript', 'param',
  'script', 'source', 'style', 'template', 'title', 'track', 'col', 'colgroup',
]);

/**
 * Implicit roles, for the elements where the mapping is unambiguous.
 *
 * Partial by design, and partial in the safe direction — an element absent here
 * yields `undefined` and the caller leaves every attribute alone. Three entries
 * were WRONG in the first version rather than merely missing, which is the
 * dangerous kind, and each is now conditioned the way axe conditions it:
 *
 *   - `<td>` is `gridcell`, not `cell`, inside `role="grid"`/`treegrid`. The
 *     unconditional `cell` deleted `aria-selected` from real grid cells.
 *   - `<select>` is a `listbox` when `size > 1`, not only when `multiple`.
 *   - `<input type="text" list="…">` is a `combobox`, and `aria-expanded` —
 *     exactly the attribute such a control needs — was being removed.
 *
 * The `<td>` case needs the ancestor table's role, which text alone does not
 * give cheaply, so it is passed in by the caller and defaults to undecidable.
 */
export function implicitRole(
  tagName: string,
  attr: (name: string) => string | undefined,
  ancestorTableRole?: string | null,
): string | null | undefined {
  const tag = tagName.toLowerCase();
  if (ROLELESS.has(tag)) return null;

  switch (tag) {
    case 'a':
    case 'area':
      return attr('href') !== undefined ? 'link' : 'generic';
    case 'button':
      return 'button';
    case 'input': {
      const type = (attr('type') ?? 'text').toLowerCase();
      // A `list` pointing at a datalist makes this a combobox, whatever the type.
      if (attr('list') !== undefined && ['text', 'search', 'email', 'tel', 'url', ''].includes(type)) {
        return 'combobox';
      }
      const byType: Record<string, string> = {
        button: 'button', submit: 'button', reset: 'button', image: 'button',
        checkbox: 'checkbox', radio: 'radio', range: 'slider', number: 'spinbutton',
        text: 'textbox', search: 'searchbox', email: 'textbox', tel: 'textbox', url: 'textbox',
      };
      return byType[type];
    }
    case 'select':
      return attr('multiple') !== undefined || Number(attr('size') ?? '1') > 1 ? 'listbox' : 'combobox';
    case 'textarea': return 'textbox';
    case 'table': return 'table';
    case 'tr': return 'row';
    case 'td':
    case 'th': {
      // Undecidable without knowing the table's role — and guessing `cell` is
      // what deleted aria-selected from grids.
      if (ancestorTableRole === undefined) return undefined;
      if (ancestorTableRole === 'grid' || ancestorTableRole === 'treegrid') return 'gridcell';
      return tag === 'th' ? 'columnheader' : 'cell';
    }
    case 'ul': case 'ol': return 'list';
    case 'li': return 'listitem';
    case 'h1': case 'h2': case 'h3': case 'h4': case 'h5': case 'h6': return 'heading';
    case 'img': return attr('alt') === '' ? 'presentation' : 'img';
    case 'nav': return 'navigation';
    case 'main': return 'main';
    case 'aside': return 'complementary';
    case 'form': return 'form';
    case 'hr': return 'separator';
    case 'dialog': return 'dialog';
    case 'progress': return 'progressbar';
    case 'meter': return 'meter';
    case 'div': case 'span': case 'p': return 'generic';
    default:
      // `header`/`footer` depend on ancestry (banner only when not nested in a
      // sectioning element), so they are deliberately undecidable here.
      return undefined;
  }
}
