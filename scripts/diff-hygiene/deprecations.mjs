// Deprecated identifiers used by added lines.
//
// Why this exists, measured 2026-08-21. MOS-1850 forwarded a checkbox's
// accessible name through MUI's `inputProps`. `@mui/material@7.3.8` marks that
// prop `@deprecated Use slotProps.input instead` and resolves the two paths as
// `slotProps.input ?? inputProps`, so any later caller passing `slotProps.input`
// for an unrelated reason would silently drop the accessible name, with no test
// in the package failing.
//
// The authoring rule it breaks is subtler than "the agent guessed". The agent
// read a neighbour first, exactly as D-culture rule 1 asks — `RadioButton.tsx`
// uses `inputProps` to forward `required`. That neighbour is the package's one
// remaining deprecated holdout; twelve other files already use `slotProps`.
// **Matching a neighbour is not enough when the neighbour is stale**, and no
// amount of reading sibling components fixes that. The dependency's own type
// declarations know, so ask them.
//
// The index is built from the installed `.d.ts` files rather than from a
// hand-kept deny-list, because a hand-kept list silently stops covering
// whatever shipped since someone last edited it — and would report "clean"
// while doing so.
//
// Two design choices, both learned by getting them wrong first:
//
//   1. **Index only the packages the changed files import**, resolved from
//      each changed file's own directory. A first attempt walked
//      `<repo>/node_modules` instead. On sv-mosaic — a pnpm workspace, where
//      `@mui/material` lives under `packages/mosaic/node_modules` — that walk
//      indexed 454 names, none of them MUI's, and missed `inputProps`: the
//      single case the check was written for. It printed "454 names indexed",
//      which reads as thorough. An index that cannot reach the package under
//      test is a check that cannot fail.
//
//   2. **Keep only deprecations that name a migration.** `lib.dom`-style
//      declarations mark dozens of legacy DOM members `@deprecated` with
//      nothing but an MDN link — `name`, `value`, `description`. Those drowned
//      the one real hit. A deprecation worth a warning says what to use
//      instead, or says it is going away.
//
// This reports WARNINGS. A name deprecated in one package is often perfectly
// current in another, and this index is name-keyed, not type-resolved. Every
// warning carries the deprecation text so a human can dismiss it in seconds.
//
// **The admitted gap.** The index covers packages imported by the *changed*
// files. A component's props are often declared in a types file the fix never
// touches — after MOS-1850's rework, `Checkbox.tsx` imports only `react` and
// local modules, and `@mui/material` enters through `CheckboxTypes.tsx`, which
// the reworked branch no longer changes. So this check would not re-catch that
// same regression on that same branch. It catches the line that *introduces* a
// deprecated name, which is where the defect is authored, and it does not
// pretend to audit a component's whole prop surface. Closing the gap means
// resolving each changed file's local imports too, which is a type-resolution
// problem, not a grep.
//
// A worked example of the name-keying limit, from the run this file was built against.
// The `inputProps` hit reported "Use `slotProps.htmlInput` instead", which is
// the note on TextField's `inputProps`, not Checkbox's. Checkbox declares its
// slots as `root` and `input`, with `slotProps.input` typed `SlotProps<'input',
// …>` — the native element. So the warning found the right line and quoted the
// wrong replacement, and a human settled it by reading `Checkbox.d.ts`. That
// is the intended division of labour: the check finds the line, the human
// decides the fix.

/** A member marked `@deprecated` in a package's type declarations. */
/** @typedef {{ name: string, note: string, source: string }} DeprecatedMember */

const DEPRECATED_BLOCK = /\/\*\*([\s\S]*?)\*\//g;
const MEMBER_AFTER_BLOCK = /^\s*(?:readonly\s+)?['"]?([A-Za-z_$][\w$-]*)['"]?\s*\??\s*:/;

/**
 * Extract `@deprecated` members from one `.d.ts` file's text.
 * @param {string} text
 * @param {string} source a label for where this came from
 * @returns {DeprecatedMember[]}
 */
export function parseDeprecated(text, source) {
  const out = [];
  DEPRECATED_BLOCK.lastIndex = 0;
  let m;
  while ((m = DEPRECATED_BLOCK.exec(text)) !== null) {
    const body = m[1];
    if (!/@deprecated\b/.test(body)) continue;
    const after = text.slice(m.index + m[0].length);
    const firstLine = after.split('\n').find((l) => l.trim().length > 0) ?? '';
    const nameMatch = MEMBER_AFTER_BLOCK.exec(firstLine);
    if (nameMatch === null) continue;
    const note = (body.split(/@deprecated\b/)[1] ?? '')
      .split('\n')
      .map((l) => l.replace(/^\s*\*\s?/, '').trim())
      .filter((l) => l.length > 0 && !l.startsWith('@'))
      .join(' ')
      .trim();
    out.push({ name: nameMatch[1], note: note || '(no replacement stated)', source });
  }
  return out;
}

/**
 * Does this deprecation note name a migration, rather than just marking a
 * legacy DOM member? See design choice 2 at the top of this file.
 * @param {string} note
 * @returns {boolean}
 */
export function namesAMigration(note) {
  return /\b(use\s|instead|replaced\s+by|will\s+be\s+removed|prefer\s|in\s+favou?r\s+of)\b/i.test(note);
}

/**
 * Bare package specifiers imported by a source file. Relative imports resolve
 * inside the repo under test and carry no dependency deprecations.
 * @param {string} text
 * @returns {string[]}
 */
export function importedPackages(text) {
  const out = new Set();
  const specifiers = [
    ...text.matchAll(/(?:^|\n)\s*import\s[^;'"]*from\s*['"]([^'"]+)['"]/g),
    ...text.matchAll(/(?:^|\n)\s*import\s*['"]([^'"]+)['"]/g),
    ...text.matchAll(/\brequire\(\s*['"]([^'"]+)['"]\s*\)/g),
  ];
  for (const m of specifiers) {
    const spec = m[1];
    if (spec.startsWith('.') || spec.startsWith('/') || spec.startsWith('@root/')) continue;
    const parts = spec.split('/');
    out.add(spec.startsWith('@') ? parts.slice(0, 2).join('/') : parts[0]);
  }
  return [...out];
}

/**
 * Relative specifiers imported by a source file — `./sibling`, `../parent`.
 *
 * These are the input to the **one-hop** widening measured on 2026-08-25. The
 * MOS-1850 gate reported `0 rules to apply. 1 package(s) resolved (react)`,
 * because the reworked `Checkbox.tsx` no longer imports `@mui/material`
 * directly: it imports `StyledCheckbox` from a sibling, and the sibling
 * imports MUI. The deprecation table for the package the component actually
 * renders was therefore never loaded.
 *
 * **One hop, and local only.** Not transitive, and never through a bare
 * package specifier. The wider option — index every direct dependency in
 * `package.json` — was rejected: matching here is name-keyed rather than
 * type-resolved (design choice 1 at the top of this file), so every extra
 * package loaded is extra chances for a name current in one library to be
 * reported against an unrelated file. A local re-export is a real edge in the
 * component's own graph; a sibling entry in `dependencies` is not.
 *
 * @param {string} text
 * @returns {string[]}
 */
export function relativeImports(text) {
  const out = new Set();
  const specifiers = [
    ...text.matchAll(/(?:^|\n)\s*import\s[^;'"]*from\s*['"]([^'"]+)['"]/g),
    ...text.matchAll(/(?:^|\n)\s*export\s[^;'"]*from\s*['"]([^'"]+)['"]/g),
    ...text.matchAll(/(?:^|\n)\s*import\s*['"]([^'"]+)['"]/g),
    ...text.matchAll(/\brequire\(\s*['"]([^'"]+)['"]\s*\)/g),
  ];
  for (const m of specifiers) {
    if (m[1].startsWith('.')) out.add(m[1]);
  }
  return [...out];
}

/**
 * Names used by added lines, as JSX props (`foo={`, `foo="`) or object keys
 * (`foo:`). Deliberately not a parser: this runs over diff fragments, which
 * are not valid programs.
 * @param {string} line
 * @returns {string[]}
 */
export function namesUsed(line) {
  const names = new Set();
  for (const m of line.matchAll(/(?:^|[\s{,])([A-Za-z_$][\w$]*)\s*(?:=\{|=["']|:)/g)) {
    names.add(m[1]);
  }
  return [...names];
}

/**
 * @param {readonly {path: string, line: string}[]} addedLines
 * @param {readonly DeprecatedMember[]} index
 */
export function findDeprecatedUsage(addedLines, index) {
  const byName = new Map();
  for (const d of index) {
    if (!byName.has(d.name)) byName.set(d.name, d);
  }
  const hits = [];
  for (const { path, line } of addedLines) {
    for (const name of namesUsed(line)) {
      const hit = byName.get(name);
      if (hit !== undefined) hits.push({ path, name, note: hit.note, source: hit.source });
    }
  }
  // `indexSize` is reported by the caller precisely so that an index that
  // built nothing cannot read as "no deprecated usage found". Zero rules
  // checked and zero hits are different answers.
  return { hits, indexSize: byName.size };
}
