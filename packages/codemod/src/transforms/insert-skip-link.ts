/**
 * Insert a skip link and make the main region focusable. DMSMVR-4196.
 *
 * Three properties, each of which was a real defect:
 *
 * 1. **The link goes before the nav and the target after it**, which is the
 *    ordering the shipped fix got wrong.
 * 2. **`role` and `tabindex` are added, never overwritten.** Appending them
 *    blindly emits a duplicate attribute, and *the HTML parser discards the
 *    duplicate* — first occurrence wins — so the element keeps its old
 *    `role="region" tabindex="0"` while the transform reports it has been made
 *    focusable with `role="main"`. That is exactly how DMSMVR-4196 shipped a
 *    false-PASS the first time.
 * 3. **The target must not contain the nav.** The fix that actually shipped put
 *    `id="main-content"` on a wrapper `div` that still contained the navigation:
 *    focus moved, every structural assertion passed, and the next Tab went
 *    straight back into the block being skipped. A bypass block that bypasses
 *    nothing is the failure this ticket was filed for, twice.
 *
 * Anchors are resolved with `eachOpenTag`, not `/<…\b[^>]*>/`. Truncating on a
 * `>` inside a JSX attribute handed `setAttribute` a half-tag and corrupted
 * `.tsx` the same way the toolbar/card transforms did.
 */

import { getAttribute, rx, setAttribute } from '../html/attrs.js';
import { applyEdits, elementExtent, type RangeEdit } from '../html/edit.js';
import { eachOpenTag, type OpenTag } from '../html/tags.js';
import { detectEol } from '../text.js';
import { refuse, type AttributeChange, type SourceFile } from '../types.js';
import { isRefusal, param, type Transform } from './kit.js';

function classValue(tag: string): string {
  return getAttribute(tag, 'class')?.value ?? getAttribute(tag, 'className')?.value ?? '';
}

function matchesId(tag: OpenTag, id: string): boolean {
  return getAttribute(tag.tag, 'id')?.value === id;
}

function matchesIdOrClass(tag: OpenTag, token: string): boolean {
  if (matchesId(tag, token)) return true;
  return new RegExp(`\\b${rx(token)}\\b`).test(classValue(tag.tag));
}

/** Every open tag in `files` that satisfies `pred`, with file provenance. */
function findTags(
  files: readonly SourceFile[],
  pred: (tag: OpenTag) => boolean,
): { file: SourceFile; tag: OpenTag }[] {
  const out: { file: SourceFile; tag: OpenTag }[] = [];
  for (const file of files) {
    for (const tag of eachOpenTag(file.text)) {
      if (pred(tag)) out.push({ file, tag });
    }
  }
  return out;
}

function uniqueTag(
  hits: { file: SourceFile; tag: OpenTag }[],
  what: string,
): { ok: true; file: SourceFile; tag: OpenTag } | ReturnType<typeof refuse> {
  if (hits.length === 0) {
    return refuse('target-not-found', `could not find ${what}.`, []);
  }
  const files = [...new Set(hits.map((h) => h.file.path))];
  if (files.length > 1 || hits.length > 1) {
    // One logical anchor per ticket. Two tags (even in one file) is ambiguous.
    return refuse(
      'ambiguous-target',
      `${what} appears ${hits.length} time(s) across ${files.length} file(s). Picking one would be a guess, and a ` +
        `fix applied to the wrong instance passes every gate while the reported defect survives.`,
      hits.map((h) => `candidate: ${h.file.path}: ${h.tag.tag}`),
    );
  }
  return { ok: true, file: hits[0]!.file, tag: hits[0]!.tag };
}

export const insertSkipLink: Transform = (context) => {
  const nav = param(context, 'nav');
  if (isRefusal(nav)) return nav;
  const main = param(context, 'main');
  if (isRefusal(main)) return main;

  // ANY tag, and the anchor may be named by id OR class.
  //
  // `<nav id=…>` and `<div|main|section id=…>` were fixture-isms. Measured
  // against the real Apex source: the main region is `<StyledMainContent
  // id="main-content">` — a styled component, so the tag list matched nothing —
  // and there is **no `<nav>` element anywhere in the React source at all**; the
  // navigation is rendered by the design system, and the block the link must
  // precede is `<div className="headerContainer">`.
  //
  // Broadening is safe because the transform's contract is about ORDER — the
  // link precedes the repeated block, the target follows it, and the target must
  // not contain the block — and never about the block being a particular
  // element. Ambiguity still refuses when more than one place matches.
  const navHit = uniqueTag(
    findTags(context.files, (t) => matchesIdOrClass(t, nav.value)),
    `the bypassed block "${nav.value}"`,
  );
  if (isRefusal(navHit)) return navHit;
  const mainHit = uniqueTag(
    findTags(context.files, (t) => matchesId(t, main.value)),
    `the main region #${main.value}`,
  );
  if (isRefusal(mainHit)) return mainHit;

  const navFile = navHit.file;
  const mainFile = mainHit.file;
  const navTag = navHit.tag;
  const mainOpen = mainHit.tag;

  // Already bypassable? Then the defect is not a missing link, and moving or
  // repointing an existing one is repairing behaviour, not adding it.
  const existing = eachOpenTag(navFile.text).find((t) => {
    if (t.name !== 'a') return false;
    const href = getAttribute(t.tag, 'href')?.value;
    return href === `#${main.value}`;
  });
  if (existing) {
    return refuse(
      'existing-behaviour',
      `a link to #${main.value} already exists, so this page already has a bypass mechanism of some shape. ` +
        `Adding a second one does not repair a broken first one — and the first DMSMVR-4196 fix failed ` +
        `precisely by targeting a wrapper that still contained the nav, which is a repair, not an insertion.`,
      [`${navFile.path}: ${existing.tag}`],
    );
  }

  const mainTag = mainOpen.tag;
  const roleValue = getAttribute(mainTag, 'role');
  const tabindexValue = getAttribute(mainTag, 'tabindex') ?? getAttribute(mainTag, 'tabIndex');

  // "Already exactly what I would set" is IDEMPOTENCE, not conflict.
  //
  // Refusing on mere presence made the transform unable to fix any page whose
  // main region was already prepared — which is the ordinary case, and the one
  // real Apex is in: `<StyledMainContent id="main-content" tabIndex={-1}
  // role="main">` is precisely the end state, so the only thing missing is the
  // link. Refusing there declines a ticket the transform can fully and safely
  // solve.
  //
  // A DIFFERENT value is still a refusal, and must stay one: overwriting is a
  // semantic change, and appending a duplicate is worse because the parser keeps
  // the FIRST occurrence — the element stays `role="region"` while the change
  // log claims `role="main"`. That is how DMSMVR-4196 shipped a false-PASS.
  // `getAttribute` returns an Attribute record, not a string, and JSX wraps
  // expression values in braces — `tabIndex={-1}` reads as `{-1}`.
  const norm = (a: { value?: string } | undefined): string | undefined =>
    a?.value === undefined ? undefined : a.value.trim().replace(/^\{+|\}+$/g, '').replace(/^["']|["']$/g, '').trim();
  const roleOk = roleValue === undefined || norm(roleValue) === 'main';
  const tabindexOk = tabindexValue === undefined || norm(tabindexValue) === '-1';
  if (!roleOk || !tabindexOk) {
    const conflicts = [
      !roleOk && `role="${norm(roleValue)}" (would need "main")`,
      !tabindexOk && `tabindex="${norm(tabindexValue)}" (would need "-1")`,
    ].filter(Boolean);
    return refuse(
      'attribute-conflict',
      `#${main.value} already carries ${conflicts.join(' and ')}. Overwriting is a semantic change this ` +
        `transform cannot make safely, and appending a duplicate is worse: the parser keeps the FIRST ` +
        `occurrence, so the element would be unchanged while the change log claimed otherwise.`,
      [`${mainFile.path}: ${mainTag}`],
    );
  }
  const mainAlreadyFocusable = roleValue !== undefined && tabindexValue !== undefined;

  // Does the target contain the nav? Only answerable when they share a file;
  // when they do not, say so rather than implying the check passed.
  const notes: string[] = [];
  if (mainFile.path === navFile.path) {
    const extent = elementExtent(
      mainFile.text,
      // Case PRESERVED. Lowercasing was safe while the tag list was
      // `div|main|section`; against a component it turns `StyledMainContent`
      // into `styledmaincontent`, which matches no closing tag, so the extent
      // comes back null and the containment check silently passes — the exact
      // wrapper-div bug this check exists to catch. (`elementExtent` itself is
      // case-insensitive on the walk; the preserved name is for the call site.)
      /^<([A-Za-z][\w.$-]*)/.exec(mainTag)?.[1] ?? 'div',
      mainOpen.index,
      mainOpen.index + mainTag.length,
    );
    const navInsideMain =
      extent !== null &&
      navTag.index > mainOpen.index &&
      navTag.index < mainOpen.index + mainTag.length + extent.inner.length;
    if (navInsideMain) {
      return refuse(
        'target-not-found',
        `#${main.value} CONTAINS the bypassed block "${nav.value}", so a link to it skips nothing — the next Tab goes ` +
          `straight back into the block being bypassed. This is the wrapper-div bug that shipped as the first ` +
          `DMSMVR-4196 fix and had to be fixed again; the skip target must be a sibling that follows the nav.`,
        [`${mainFile.path}: ${mainTag}`, `${navFile.path}: ${navTag.tag}`],
      );
    }
  } else {
    notes.push(
      `the nav and the skip target are in different files (${navFile.path}, ${mainFile.path}), so ` +
        `"the target does not contain the nav" could not be checked structurally — verify it in review`,
    );
  }

  let withBoth = { ok: true as const, tag: mainTag };
  if (!mainAlreadyFocusable) {
    const withRole = roleValue === undefined ? setAttribute(mainTag, 'role', 'main') : { ok: true as const, tag: mainTag };
    if (!withRole.ok) return refuse('attribute-conflict', `#${main.value} already carries role`, [mainTag]);
    const next = tabindexValue === undefined ? setAttribute(withRole.tag, 'tabindex', '-1') : { ok: true as const, tag: withRole.tag };
    if (!next.ok) return refuse('attribute-conflict', `#${main.value} already carries tabindex`, [mainTag]);
    withBoth = { ok: true as const, tag: next.tag };
  }

  // `class` in a .tsx file is not a class — React drops it with a console
  // warning, so the link renders UNSTYLED. That matters here specifically:
  // the skip-link idiom is visually hidden until focused, so an ignored class
  // leaves a permanently visible link at the top of every page.
  //
  // No gate can see this. The accessible name, the role and the focus movement
  // are all identical either way, so the oracle says PASS and the reviewer says
  // no — the house-style failure mode ROADMAP §5 describes, in its smallest
  // possible form.
  const jsx = /\.[jt]sx$/.test(navFile.path);
  const classAttr = jsx ? 'className' : 'class';
  // Reuse the class the target file already styles, when it has one, rather
  // than inventing `skip` and leaving it undefined in every stylesheet.
  //
  // Collect every class token the file mentions and pick one that reads as a
  // skip link. Matching "skip" mid-token (`[A-Za-z][\\w-]*skip`) misses
  // `skipLink`, where it sits at the START — which is the name Apex actually
  // uses, so the transform emitted an unstyled `class="skip"` and the spec's
  // own `a.skipLink` selector then failed to match its own fix.
  const classTokens = [
    ...navFile.text.matchAll(/[.&]\s*\.?([A-Za-z][\w-]*)/g),
    ...navFile.text.matchAll(/class(?:Name)?=["']([^"']+)["']/g),
  ].flatMap((m) => (m[1] ?? '').split(/\s+/));
  const skipClass = classTokens.find((t) => /skip/i.test(t)) ?? 'skip';
  const skipLink = `<a href="#${main.value}" ${classAttr}="${skipClass}">Skip to main content</a>`;
  const byFile = new Map<string, { file: SourceFile; edits: RangeEdit[] }>();
  const push = (file: SourceFile, edit: RangeEdit): void => {
    const entry = byFile.get(file.path) ?? { file, edits: [] };
    entry.edits.push(edit);
    byFile.set(file.path, entry);
  };
  // Match the anchor's own indentation. Splicing the link in with no newline
  // put it and the block on one line and destroyed the indent — technically
  // fine, and the first thing a reviewer would reject.
  //
  // Searching for a bare '\n' to find the line start is correct even on a CRLF
  // file — CRLF always contains '\n', so this lands right after it either way.
  // The line WRITTEN back is the reconstruction site: a hard-coded '\n' here
  // would insert the one LF line in an otherwise-CRLF file, so the separator
  // matches whatever this file already uses (`detectEol`, `text.ts`).
  const lineStart = navFile.text.lastIndexOf('\n', navTag.index) + 1;
  const indent = /^[\t ]*/.exec(navFile.text.slice(lineStart, navTag.index))?.[0] ?? '';
  const eol = detectEol(navFile.text);
  push(navFile, {
    start: navTag.index,
    end: navTag.index,
    replacement: `${skipLink}${eol}${indent}`,
  });
  if (!mainAlreadyFocusable) {
    push(mainFile, { start: mainOpen.index, end: mainOpen.index + mainTag.length, replacement: withBoth.tag });
  }

  const edits: { path: string; before: string; after: string }[] = [];
  for (const { file, edits: ranges } of byFile.values()) {
    const applied = applyEdits(file.text, ranges);
    if (!applied.ok) return refuse('io-error', applied.reason, [file.path]);
    edits.push({ path: file.path, before: file.text, after: applied.text });
  }

  const attributeChanges: AttributeChange[] = mainAlreadyFocusable
    ? []
    : [
        { path: mainFile.path, op: 'add', name: 'role', value: 'main', element: mainTag },
        { path: mainFile.path, op: 'add', name: 'tabindex', value: '-1', element: mainTag },
      ];

  return {
    ok: true,
    edits,
    changes: [
      `inserted a skip link immediately before the bypassed block "${nav.value}", so its target follows it`,
      mainAlreadyFocusable
        ? `#${main.value} was already focusable with role="main" and tabindex="-1" — left untouched`
        : `made #${main.value} focusable with tabindex="-1" and role="main"`,
    ],
    attributeChanges,
    notes,
  };
};
