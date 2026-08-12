/**
 * Step 2 — prose params to selectors. **The seam Phase 5 exists to close.**
 *
 * Inference emits `composite: "the main navigation"`; Gate 0 needs a CSS
 * selector. PHASE3 §3 deferred the join deliberately, because it cannot be done
 * without a running page: the ground-truth selectors in the eval fixtures are
 * inventions of the fixture, and a classifier that produced one would have
 * guessed a fixture id.
 *
 * PHASE5 §2 is binding, and this file implements exactly it:
 *
 *   1. **Caller-supplied wins.** A ticket or a human that names the selector is
 *      always right, and this is the ordinary way a triager unblocks an
 *      escalation from here.
 *   2. **Otherwise resolve against the live substrate by role + accessible
 *      name**, which is what the phrase actually describes.
 *   3. **Otherwise escalate.** Zero matches and more than one match are BOTH
 *      escalations.
 *
 * **Nothing in this file ranks candidates.** A wrong selector produces a
 * confident fix to the wrong element — PHASE3 §4's fatal output, one layer down
 * — and a scoring function is how that happens. There is no "best match", no
 * fuzzy distance, no first-wins. One match resolves; anything else hands the
 * ticket back with every candidate it saw.
 */
import type { PageSession } from '@wcag-bot/a11y-verify';
import { parseAriaSnapshotNode } from '@wcag-bot/a11y-verify';
import { getPattern, ACT_KEY_PREFIX, PATTERN_KEY_PREFIX } from '@wcag-bot/gate0';
import type { Locator } from 'playwright';
import type {
  ElementEvidence,
  ParamResolutionFailure,
  ResolvedParam,
  ResolvedParams,
} from './types.js';

/**
 * Prose noun → ARIA role.
 *
 * A fixed dictionary, not a similarity search: CLAUDE.md's "no RAG, no vector
 * store, no embeddings" applies here for the same reason it applies to Gate 0 —
 * a nearest-neighbour lookup makes the resolution non-reproducible, and a
 * resolution that changes between runs cannot be evidence.
 *
 * Multi-word entries come first so the longest spelling wins ("tab list" before
 * "tab"). A word absent from this table is not a role, and a phrase containing
 * no role escalates rather than being queried as text.
 */
export const ROLE_LEXICON: ReadonlyArray<readonly [phrase: string, role: string]> = [
  // landmarks
  //
  // Multi-word entries are here only where the extra word is a SYNONYM and not a
  // qualifier. "navigation bar" is one name for one role; "main navigation" is
  // not — "main" is the qualifier that distinguishes it from the other three
  // navs on the page, and it is almost always part of the accessible name. So
  // "main navigation" is deliberately absent: it reads as role `navigation` with
  // the name needle "main", which is exactly what PHASE5 §2 describes. Adding
  // it as one token would swallow the qualifier and query by role alone, which
  // on any real page with a second nav is an ambiguity escalation.
  ['navigation bar', 'navigation'],
  ['navigation', 'navigation'],
  ['navbar', 'navigation'],
  ['nav bar', 'navigation'],
  ['nav', 'navigation'],
  ['main content', 'main'],
  ['main region', 'main'],
  ['main', 'main'],
  ['banner', 'banner'],
  ['page header', 'banner'],
  ['content info', 'contentinfo'],
  ['contentinfo', 'contentinfo'],
  ['page footer', 'contentinfo'],
  ['search landmark', 'search'],
  ['complementary', 'complementary'],
  ['sidebar', 'complementary'],
  ['form', 'form'],
  ['region', 'region'],
  ['landmark', 'region'],
  ['article', 'article'],
  // composites
  ['menu bar', 'menubar'],
  ['menubar', 'menubar'],
  ['menu item', 'menuitem'],
  ['menu', 'menu'],
  ['tab list', 'tablist'],
  ['tablist', 'tablist'],
  ['tab panel', 'tabpanel'],
  ['tabpanel', 'tabpanel'],
  ['tab', 'tab'],
  ['list box', 'listbox'],
  ['listbox', 'listbox'],
  ['list item', 'listitem'],
  ['list', 'list'],
  ['option', 'option'],
  ['toolbar', 'toolbar'],
  ['tree item', 'treeitem'],
  ['tree', 'tree'],
  ['grid', 'grid'],
  ['table', 'table'],
  ['radio group', 'radiogroup'],
  ['group', 'group'],
  // widgets
  ['dialog', 'dialog'],
  ['modal', 'dialog'],
  ['alert dialog', 'alertdialog'],
  ['button', 'button'],
  ['link', 'link'],
  ['checkbox', 'checkbox'],
  ['radio', 'radio'],
  ['switch', 'switch'],
  ['slider', 'slider'],
  ['progress bar', 'progressbar'],
  ['combo box', 'combobox'],
  ['combobox', 'combobox'],
  ['search box', 'searchbox'],
  ['searchbox', 'searchbox'],
  ['text box', 'textbox'],
  ['textbox', 'textbox'],
  ['text field', 'textbox'],
  ['heading', 'heading'],
  ['image', 'img'],
  ['status', 'status'],
  ['alert', 'alert'],
  ['tooltip', 'tooltip'],
  ['separator', 'separator'],
];

/** Words that carry no identity. Removed before the rest becomes a name needle. */
const STOPWORDS = new Set([
  'the',
  'a',
  'an',
  'this',
  'that',
  'these',
  'those',
  'its',
  'their',
  'our',
  'page',
  'component',
  'element',
  'widget',
  'control',
  'container',
  'wrapper',
  'section',
]);

/** Conjunctions that make a phrase name two things rather than one. */
const CONJUNCTIONS = /\b(and|or)\b|,/;

export interface PhraseReading {
  /** The ARIA role the phrase names, or `null` when it names none. */
  readonly role: string | null;
  /** Every distinct role the phrase names, in order. */
  readonly roles: readonly string[];
  /** What is left after the role and the stopwords — the accessible-name needle. */
  readonly name: string | null;
  /** True when the phrase joins two different roles with "and"/"or"/",". */
  readonly compound: boolean;
}

/**
 * Read a phrase as role + accessible name.
 *
 * **The role is the LAST role word in the phrase.** English noun phrases are
 * head-final: "the main navigation" is a navigation, not a main; "the search
 * results list" is a list. Taking the first hit instead resolves PHASE5 §2's own
 * worked example to the wrong role, and taking "any hit" makes the two-role case
 * ambiguous when it is not.
 *
 * Everything else becomes the name needle, which is why "the main navigation"
 * queries `role=navigation` whose accessible name contains "main" — the reading
 * PHASE5 §2 states.
 */
export function readPhrase(phrase: string): PhraseReading {
  const text = phrase.toLowerCase().replace(/["'`]/g, ' ').replace(/\s+/g, ' ').trim();

  // Longest spelling first, so "tab list" is not read as "tab" + "list".
  const ordered = [...ROLE_LEXICON].sort((a, b) => b[0].length - a[0].length);
  const hits: { role: string; at: number; len: number }[] = [];
  const consumed: boolean[] = new Array(text.length).fill(false);
  for (const [spelling, role] of ordered) {
    const needle = new RegExp(`(^|[^a-z])${escapeRegExp(spelling)}($|[^a-z])`, 'g');
    for (let m = needle.exec(text); m; m = needle.exec(text)) {
      const at = m.index + (m[1] ? m[1].length : 0);
      if (consumed.slice(at, at + spelling.length).some(Boolean)) continue;
      for (let i = at; i < at + spelling.length; i++) consumed[i] = true;
      hits.push({ role, at, len: spelling.length });
      // Overlapping scans would double-count "menu bar"/"menu".
      needle.lastIndex = at + spelling.length;
    }
  }
  hits.sort((a, b) => a.at - b.at);

  const roles = [...new Set(hits.map((h) => h.role))];
  const compound = roles.length > 1 && CONJUNCTIONS.test(text);

  // Head-final: the last role word is what the phrase is about.
  const head = hits.length > 0 ? hits[hits.length - 1]! : null;

  // Only the HEAD is removed. Every other word — including one that happens to
  // name a role — stays in the name needle, because that is what it is doing in
  // the sentence: "the main navigation" is a navigation whose accessible name
  // says "main". Deleting every role word instead left this phrase with no
  // needle at all, so it queried by role alone and reported three matches on a
  // page with three navs — an ambiguity manufactured by the reader.
  const rest = head ? `${text.slice(0, head.at)} ${text.slice(head.at + head.len)}` : text;
  const words = rest
    .split(/[^a-z0-9-]+/)
    .map((w) => w.trim())
    .filter((w) => w !== '' && !STOPWORDS.has(w));
  const name = words.length > 0 ? words.join(' ') : null;

  return { role: head?.role ?? null, roles, name, compound };
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/* ------------------------------------------------------------------------- *
 * Resolution against the live page
 * ------------------------------------------------------------------------- */

/** How many candidates an escalation carries. Enough to choose from, bounded. */
const MAX_CANDIDATES = 8;

export interface ResolveRequest {
  /**
   * The live substrate, or `null` when nothing needs asking.
   *
   * `null` is only legal when `resolutionNeedsPage` says so for the same
   * inputs; the two share one rule deliberately, because a runner that opened
   * no page and a resolver that wanted one would fail as a crash rather than as
   * an escalation.
   */
  readonly session: PageSession | null;
  readonly compileKey: string;
  /** Prose phrases from the classifier, per slot. */
  readonly phrases: Readonly<Record<string, string>>;
  /** Selectors and values the caller supplied, per slot. Always win. */
  readonly supplied: Readonly<Record<string, string | number>>;
}

/**
 * Does resolving these params require a live page?
 *
 * True when any declared slot is neither supplied nor answerable without the
 * substrate. Exported so the runner opens a browser only when step 2 has
 * something to ask — a key that will be refused at step 3 costs no launch.
 */
export function resolutionNeedsPage(
  compileKey: string,
  phrases: Readonly<Record<string, string>>,
  supplied: Readonly<Record<string, string | number>>,
): boolean {
  const filled = (slot: string): boolean =>
    supplied[slot] !== undefined && String(supplied[slot]).trim() !== '';

  if (Object.entries(phrases).some(([slot, v]) => v.trim() !== '' && !filled(slot))) return true;

  if (!compileKey.startsWith(PATTERN_KEY_PREFIX)) return false;
  const pattern = getPattern(compileKey.slice(PATTERN_KEY_PREFIX.length));
  if (!pattern) return false;
  // A `count` slot nobody supplied is answered by counting on the page: PHASE3
  // measured that prose structurally cannot supply it, so the substrate must.
  return pattern.params.some((p) => p.kind === 'count' && !filled(p.name));
}

export interface ResolveResult {
  readonly params: ResolvedParams;
  readonly failures: readonly ParamResolutionFailure[];
  /**
   * For `act:` keys, whose only variable is the target selector: the selector a
   * single prose slot resolved to. Empty for `pattern:` keys, which name their
   * target through a declared param.
   */
  readonly targetSelector?: string;
}

/**
 * Resolve every slot a key declares.
 *
 * Returns partial results deliberately: an escalation that says "these three
 * resolved, this one did not" costs a human one selector, where "resolution
 * failed" costs them the whole ticket.
 */
export async function resolveParams(req: ResolveRequest): Promise<ResolveResult> {
  const { compileKey } = req;
  const params: Record<string, ResolvedParam> = {};
  const failures: ParamResolutionFailure[] = [];

  /**
   * A caller bug, and it throws rather than escalating. An escalation would
   * report "this ticket could not be resolved" for a runner that simply forgot
   * to open a page — attributing a wiring defect to the ticket is how the
   * pipeline's own failures get filed as product limitations.
   */
  const page = (): PageSession => {
    if (!req.session) {
      throw new Error(
        'resolveParams needs the live substrate for this key but was given none — ' +
          'resolutionNeedsPage() and the caller disagree, which is a wiring defect, not a ticket outcome',
      );
    }
    return req.session;
  };

  if (compileKey.startsWith(ACT_KEY_PREFIX)) {
    // An ACT template takes no params — it is scoped by exactly one thing, the
    // target selector. So a prose slot here names the target and nothing else.
    const slots = Object.keys(req.phrases).filter((s) => req.phrases[s]?.trim());
    const suppliedSlots = Object.keys(req.supplied);
    if (suppliedSlots.length > 1) {
      failures.push({
        slot: suppliedSlots.join(', '),
        cause: 'multiple-target-slots',
        phrase: null,
        slots: suppliedSlots,
        detail:
          `${compileKey} is an ACT rule template: it is scoped by ONE target selector and ` +
          `declares no params, so ${suppliedSlots.length} supplied slots cannot be compiled. ` +
          `Supply the target selector alone.`,
      });
      return { params, failures };
    }
    if (suppliedSlots.length === 1) {
      const slot = suppliedSlots[0]!;
      const value = String(req.supplied[slot]);
      params[slot] = { slot, kind: 'selector', value, source: 'caller' };
      return { params, failures, targetSelector: value };
    }
    if (slots.length > 1) {
      failures.push({
        slot: slots.join(', '),
        cause: 'multiple-target-slots',
        phrase: null,
        slots,
        detail:
          `${compileKey} is scoped by ONE target selector, but the classification named ` +
          `${slots.length} slots (${slots.join(', ')}). Picking one would be a guess about ` +
          `which element the ticket is really about.`,
      });
      return { params, failures };
    }
    if (slots.length === 0) {
      // Legitimate: Gate 0 falls back to the rule's own applicability selector,
      // which is the right scope when the ticket names no narrower one.
      return { params, failures };
    }
    const slot = slots[0]!;
    const resolved = await resolveOne(page(), slot, req.phrases[slot]!);
    if ('cause' in resolved) {
      failures.push(resolved);
      return { params, failures };
    }
    params[slot] = resolved;
    return { params, failures, targetSelector: String(resolved.value) };
  }

  if (!compileKey.startsWith(PATTERN_KEY_PREFIX)) {
    // Not this file's error to report: `compileFromKey` refuses an unknown
    // namespace with a reason naming every key it does know, and duplicating
    // that judgement here would give a triager two different explanations of
    // the same fact.
    return { params, failures };
  }

  const pattern = getPattern(compileKey.slice(PATTERN_KEY_PREFIX.length));
  if (!pattern) return { params, failures };

  // Selector slots first: a `count` slot is answered by counting them.
  const selectorSlots = pattern.params.filter((p) => p.kind === 'selector');
  for (const declared of selectorSlots) {
    const supplied = req.supplied[declared.name];
    if (supplied !== undefined && String(supplied).trim() !== '') {
      params[declared.name] = {
        slot: declared.name,
        kind: 'selector',
        value: String(supplied),
        source: 'caller',
      };
      continue;
    }
    const phrase = req.phrases[declared.name];
    if (!phrase || phrase.trim() === '') {
      failures.push({
        slot: declared.name,
        cause: 'not-supplied',
        phrase: null,
        detail:
          `${compileKey} requires '${declared.name}' (${declared.description}) and neither a ` +
          `selector nor a phrase naming it was supplied. Gate 0 will not default it — the gates ` +
          `fall back to the spec's target selector, so the spec would verify the wrong scope.`,
      });
      continue;
    }
    const resolved = await resolveOne(page(), declared.name, phrase);
    if ('cause' in resolved) failures.push(resolved);
    else params[declared.name] = resolved;
  }

  for (const declared of pattern.params) {
    if (declared.kind !== 'count') continue;
    const supplied = req.supplied[declared.name];
    if (typeof supplied === 'number') {
      params[declared.name] = {
        slot: declared.name,
        kind: 'count',
        value: supplied,
        source: 'caller',
      };
      continue;
    }
    if (typeof supplied === 'string' && /^\d+$/.test(supplied.trim())) {
      params[declared.name] = {
        slot: declared.name,
        kind: 'count',
        value: Number(supplied.trim()),
        source: 'caller',
      };
      continue;
    }

    // PHASE3's own finding, closed here: `count` is a property of the PAGE, not
    // of the ticket. Both classifier arms abstained on DMSMVR-4209 because the
    // prose does not state it, and no reporter writes "there are exactly two
    // wrapper divs". A required param prose structurally cannot supply makes the
    // key uncompilable by construction — so it comes from the substrate.
    //
    // It is counted on the BASELINE page and then asserted against the PATCHED
    // one, which is what keeps it from being tautological: it pins "the fix did
    // not delete the elements it was supposed to change".
    if (selectorSlots.length !== 1) {
      failures.push({
        slot: declared.name,
        cause: 'not-supplied',
        phrase: null,
        detail:
          `${compileKey} declares ${selectorSlots.length} selector params, so this runner cannot ` +
          `tell which of them '${declared.name}' counts. Supply it explicitly.`,
      });
      continue;
    }
    const counted = params[selectorSlots[0]!.name];
    if (!counted) continue; // its selector already failed; one escalation is enough
    const n = await page().page.locator(String(counted.value)).count();
    if (n === 0) {
      failures.push({
        slot: declared.name,
        cause: 'empty-count',
        phrase: null,
        detail:
          `'${counted.value}' matched no element on the substrate, so '${declared.name}' would be ` +
          `0 — an assertion pinned to zero elements passes on an empty page and proves nothing. ` +
          `Either the selector is wrong or the substrate is not showing the state the ticket describes.`,
      });
      continue;
    }
    params[declared.name] = {
      slot: declared.name,
      kind: 'count',
      value: n,
      source: 'substrate',
      evidence: `counted ${n} element(s) matching ${counted.value} on the unpatched substrate`,
    };
  }

  return { params, failures };
}

/** One phrase → one selector, or a typed failure. Never a ranked guess. */
async function resolveOne(
  session: PageSession,
  slot: string,
  phrase: string,
): Promise<ResolvedParam | ParamResolutionFailure> {
  const reading = readPhrase(phrase);

  if (reading.compound) {
    return {
      slot,
      cause: 'ambiguous-role',
      phrase,
      roles: reading.roles,
      detail:
        `"${phrase}" names ${reading.roles.length} different roles (${reading.roles.join(', ')}) ` +
        `joined by "and"/"or" — it describes more than one element, and a spec can only be about ` +
        `one. Split the ticket, or supply the selector.`,
    };
  }

  if (!reading.role) {
    return {
      slot,
      cause: 'no-role-in-phrase',
      phrase,
      detail:
        `"${phrase}" names no element role this resolver knows, so there is nothing to query the ` +
        `page for. Resolution is by role + accessible name (PHASE5 §2); a phrase with neither is ` +
        `not resolvable, and guessing from the page's text is how a fix lands on the wrong element.`,
    };
  }

  const role = reading.role;
  const byRole = session.page.getByRole(role as Parameters<typeof session.page.getByRole>[0]);
  const scoped = reading.name
    ? session.page.getByRole(role as Parameters<typeof session.page.getByRole>[0], {
        name: reading.name,
      })
    : byRole;

  const count = await scoped.count();

  if (count === 0) {
    // The escalation carries every element of that role, WITH its accessible
    // name. That is what turns "could not resolve" into a 10-second fix: the
    // reader either recognises the element and supplies its selector, or sees
    // that the page is not in the state the ticket describes.
    return {
      slot,
      cause: 'no-match',
      phrase,
      role,
      name: reading.name,
      candidates: await describeAll(byRole),
      detail:
        `no element with role "${role}"${reading.name ? ` and an accessible name containing "${reading.name}"` : ''} ` +
        `on the substrate. ${await countLabel(byRole, role)}`,
    };
  }

  if (count > 1) {
    // PHASE5 §2: "Ambiguity is an escalation, not a ranking problem."
    return {
      slot,
      cause: 'ambiguous',
      phrase,
      role,
      name: reading.name,
      matches: await describeAll(scoped),
      detail:
        `${count} elements match role "${role}"${reading.name ? ` with a name containing "${reading.name}"` : ''}. ` +
        `Two matches is not a ranking problem: naming one of them would be a guess, and a wrong ` +
        `selector produces a confident fix to the wrong element. Supply the selector, or narrow the phrase.`,
    };
  }

  const selector = await deriveSelector(scoped.first());
  if (!selector) {
    return {
      slot,
      cause: 'unstable-selector',
      phrase,
      detail:
        `exactly one element matched role "${role}"${reading.name ? ` named like "${reading.name}"` : ''}, ` +
        `but no CSS selector could be derived that finds it again — it carries no stable id or ` +
        `test id and sits at a path that is not unique (or inside a shadow root, which a CSS ` +
        `selector cannot cross). The spec would be pinned to something the gates cannot re-find.`,
    };
  }

  const node = await describeOne(scoped.first(), selector);
  return {
    slot,
    kind: 'selector',
    value: selector,
    source: 'substrate',
    phrase,
    evidence:
      `role="${role}"${reading.name ? `, accessible name contains "${reading.name}"` : ''} ` +
      `matched exactly 1 element: <${node.tag}> named "${node.name}" → ${selector}`,
  };
}

async function countLabel(byRole: Locator, role: string): Promise<string> {
  const n = await byRole.count();
  return n === 0
    ? `The page has no element with that role at all.`
    : `The page has ${n} element(s) with role "${role}" — their accessible names are listed as candidates.`;
}

async function describeAll(locator: Locator): Promise<readonly ElementEvidence[]> {
  const n = Math.min(await locator.count(), MAX_CANDIDATES);
  const out: ElementEvidence[] = [];
  for (let i = 0; i < n; i++) {
    const one = locator.nth(i);
    out.push(await describeOne(one, await deriveSelector(one)));
  }
  return out;
}

async function describeOne(locator: Locator, selector: string | null): Promise<ElementEvidence> {
  // Parsing the ARIA snapshot is safe here in a way it is not generally: these
  // elements were matched BY ROLE, and the retarget trap (`ax/retarget.ts`) is
  // about roleless wrappers whose snapshot is really a descendant's. An element
  // Playwright's role engine returned for a concrete role has a role of its own.
  let role = '';
  let name = '';
  try {
    const parsed = parseAriaSnapshotNode(await locator.ariaSnapshot());
    role = parsed?.role ?? '';
    name = parsed?.name ?? '';
  } catch {
    // A detached or unreadable element still deserves a row in the evidence.
  }
  const shape = await locator
    .evaluate((el) => ({
      tag: el.tagName.toLowerCase(),
      snippet: el.outerHTML.slice(0, el.outerHTML.indexOf('>') + 1).slice(0, 160),
    }))
    .catch(() => ({ tag: '', snippet: '' }));
  return {
    role,
    name,
    tag: shape.tag,
    snippet: shape.snippet,
    ...(selector ? { selector } : {}),
  };
}

/**
 * A CSS selector that finds this element again, or `null`.
 *
 * Verified before it is returned: the derived selector must match exactly one
 * element AND that element must be this one. An unverified path is how a spec
 * ends up pinned to a sibling — the resolution would look successful and every
 * downstream gate would agree with it.
 */
export async function deriveSelector(locator: Locator): Promise<string | null> {
  return locator
    .evaluate((el) => {
      // Framework-generated ids are worse than no id: they are not
      // author-controlled and change between renders. The same filter G5's
      // identity uses, for the same reason — a key that moves is not a key.
      const GENERATED =
        /^(:r[0-9a-z]+:|«r[0-9a-z]+»|mui-\d+|radix-[:\w]+|headlessui-[\w-]*\d+)$/i;
      const usableId = (id: string): boolean =>
        id !== '' && !GENERATED.test(id) && /^[A-Za-z_][\w-]*$/.test(id);

      // A CSS selector cannot cross a shadow boundary, so a path derived inside
      // one would not find the element from `document`. Refuse rather than emit
      // a selector that silently resolves to nothing.
      if (!(el.getRootNode() instanceof Document)) return null;

      const unique = (sel: string): boolean => {
        try {
          const hits = document.querySelectorAll(sel);
          return hits.length === 1 && hits[0] === el;
        } catch {
          return false;
        }
      };

      if (el.id && usableId(el.id) && unique(`#${el.id}`)) return `#${el.id}`;
      const testId = el.getAttribute('data-testid');
      if (testId && unique(`[data-testid="${testId}"]`)) return `[data-testid="${testId}"]`;

      const segments: string[] = [];
      let node: Element | null = el;
      while (node && node.nodeType === 1 && node !== document.documentElement) {
        const tag = node.tagName.toLowerCase();
        if (node.id && usableId(node.id)) {
          segments.unshift(`#${node.id}`);
          break;
        }
        const parent: Element | null = node.parentElement;
        if (!parent) {
          segments.unshift(tag);
          break;
        }
        const sameTag = Array.from(parent.children).filter((c) => c.tagName === node!.tagName);
        segments.unshift(
          sameTag.length === 1 ? tag : `${tag}:nth-of-type(${sameTag.indexOf(node) + 1})`,
        );
        node = parent;
      }

      const candidate = segments.join(' > ');
      return candidate !== '' && unique(candidate) ? candidate : null;
    })
    .catch(() => null);
}
