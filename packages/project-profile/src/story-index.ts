/**
 * Building the component → story index by walking a stories directory.
 *
 * The whole point is that this is **derived, never written by hand**. A
 * hand-written index is a second copy of the truth that goes stale the first
 * time somebody adds a story, and a stale index is worse than none: it answers
 * "which stories render X" confidently and wrongly.
 */
import { readdirSync, readFileSync, statSync } from 'node:fs';
import { join, relative, sep } from 'node:path';
import { fileComponent, readLibraryComponents, readStoryFile, titleComponent } from './csf.js';
import type { ComponentStories, StoryEntry, StoryIndex, StoryReason } from './types.js';

const STORY_FILE = /\.stories\.[cm]?[jt]sx?$/i;
const SKIP_DIRS = new Set(['node_modules', '.git', 'dist', 'build', 'storybook-static']);

/** Git paths are POSIX. A Windows separator must never reach an index entry. */
function toPosix(p: string): string {
  return p.split(sep).join('/');
}

function walk(dir: string, out: string[]): void {
  let entries: string[];
  try {
    entries = readdirSync(dir);
  } catch {
    return;
  }
  for (const name of entries.sort()) {
    if (SKIP_DIRS.has(name)) continue;
    const full = join(dir, name);
    let st;
    try {
      st = statSync(full);
    } catch {
      continue;
    }
    if (st.isDirectory()) walk(full, out);
    else if (STORY_FILE.test(name)) out.push(full);
  }
}

export interface BuildStoryIndexOptions {
  /** Absolute path to the target repo checkout. Supplied at call time, never stored in a profile. */
  readonly repoRoot: string;
  /** Repo-relative stories directory, from `profile.ui.storiesRoot`. */
  readonly storiesRoot: string;
  /**
   * Import specifiers that mean "the library under test", from the profile.
   * Mosaic spells it `#mosaic`; another project will not.
   */
  readonly libraryPrefixes: readonly string[];
}

/**
 * Walk the stories directory and derive the index.
 *
 * Reads the working tree, not a git ref: a seat asks this question about the
 * checkout it is editing, including stories it has just added.
 */
export function buildStoryIndex(options: BuildStoryIndexOptions): StoryIndex {
  const root = join(options.repoRoot, options.storiesRoot);
  const files: string[] = [];
  walk(root, files);

  const stories: StoryEntry[] = [];
  const skipped: { file: string; reason: string }[] = [];
  // component -> id -> reasons. Keyed by id so one story reaching a component
  // through two signals is one entry carrying both, never two entries.
  const byComponent = new Map<string, Map<string, Set<StoryReason>>>();
  const entryById = new Map<string, StoryEntry>();

  const associate = (component: string, entries: readonly StoryEntry[], reason: StoryReason): void => {
    let perComponent = byComponent.get(component);
    if (perComponent === undefined) {
      perComponent = new Map();
      byComponent.set(component, perComponent);
    }
    for (const entry of entries) {
      let reasons = perComponent.get(entry.id);
      if (reasons === undefined) {
        reasons = new Set();
        perComponent.set(entry.id, reasons);
      }
      reasons.add(reason);
    }
  };

  for (const abs of files) {
    const file = toPosix(relative(options.repoRoot, abs));
    let text: string;
    try {
      text = readFileSync(abs, 'utf8');
    } catch (err) {
      skipped.push({ file, reason: `unreadable: ${err instanceof Error ? err.message : String(err)}` });
      continue;
    }

    const read = readStoryFile(file, text);
    if (read.skipped !== null) {
      skipped.push({ file, reason: read.skipped });
      continue;
    }
    for (const entry of read.stories) {
      stories.push(entry);
      entryById.set(entry.id, entry);
    }

    const fromTitle = titleComponent(read.stories[0]?.title ?? '');
    if (fromTitle !== null) associate(fromTitle, read.stories, 'title');
    const fromFile = fileComponent(file);
    if (fromFile !== null) associate(fromFile, read.stories, 'filename');
    for (const imported of readLibraryComponents(text, options.libraryPrefixes)) {
      associate(imported, read.stories, 'import');
    }
  }

  const components: ComponentStories[] = [...byComponent.entries()]
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0))
    .map(([component, perComponent]) => {
      const reasons = new Set<StoryReason>();
      const entries: StoryEntry[] = [];
      for (const [id, rs] of perComponent) {
        for (const r of rs) reasons.add(r);
        const entry = entryById.get(id);
        if (entry !== undefined) entries.push(entry);
      }
      return {
        component,
        reasons: [...reasons].sort(),
        stories: entries.sort((a, b) => (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)),
      };
    });

  return { stories, byComponent: components, skipped, filesRead: files.length };
}

/**
 * The stories that reference a component, strongest signal first.
 *
 * This is the question the MOS-1850 seat needed and could not ask. Matching is
 * case-insensitive on the component name, because a ticket says "the checkbox"
 * and the export is `Checkbox`.
 */
export function storiesForComponent(index: StoryIndex, component: string): readonly StoryEntry[] {
  const wanted = component.toLowerCase();
  const hit = index.byComponent.find((c) => c.component.toLowerCase() === wanted);
  return hit?.stories ?? [];
}

/**
 * Every component whose name contains the given text, for a seat that has a
 * phrase from a ticket title rather than an export name.
 *
 * `FormFieldCheckbox` and `Checkbox` both match `checkbox`, and returning both
 * is the point: the 2026-08-25 seat stopped at the first and the second was
 * the one that could reach the defect.
 */
export function componentsMatching(index: StoryIndex, text: string): readonly ComponentStories[] {
  const needle = text.toLowerCase();
  return index.byComponent.filter((c) => c.component.toLowerCase().includes(needle));
}

/**
 * Grammatical filler. Deliberately short, and deliberately grammatical only.
 *
 * A longer list would have to guess which domain nouns are never component
 * names, and a UI library can legitimately export a `Screen`, a `Form` or a
 * `Table`. Dropping a real component to keep a list tidy is the failure this
 * whole function exists to prevent, so the list stops at words that cannot be
 * a component in any project.
 */
const STOPWORDS = new Set([
  'that', 'this', 'with', 'from', 'have', 'has', 'been', 'when', 'what', 'which',
  'should', 'would', 'could', 'must', 'will', 'does', 'not', 'and', 'the', 'for',
  'are', 'was', 'were', 'its', 'their', 'there', 'here', 'into', 'onto', 'than',
  'then', 'they', 'them', 'some', 'each', 'every', 'also', 'because', 'about',
]);

/**
 * The tokens a ticket phrase yields, for matching against component names.
 *
 * Three transformations, each one added because its absence lost a real match:
 *
 * 1. **camelCase yields its SUFFIXES.** `FormFieldCheckbox` gives
 *    `formfieldcheckbox`, `fieldcheckbox` and `checkbox` — but not `form` and
 *    not `field` on their own. Without any splitting, a ticket naming the
 *    composite never reaches the primitive it composes. With *every* part, the
 *    first measured render of this index returned fifty components, because
 *    `field` matches `Field`, `FieldDef`, `CopyField`, `DateField` and twenty
 *    more, and the one component that mattered was buried in four hundred
 *    lines. A composite's suffix is the primitive it composes; its prefix is a
 *    category.
 * 2. **Simple plurals are reduced.** The classifier's target on MOS-1850 was
 *    the string `the checkboxes`, and `'checkbox'.includes('checkboxes')` is
 *    false. That one letter is why the standalone `Checkbox` — whose story
 *    reproduces the defect on the unmodified baseline — was absent from the
 *    first render of this index.
 * 3. **Tokens shorter than four characters are dropped.** `has`, `the`, `no`
 *    match component names by accident and nothing else.
 */
export function phraseTokens(text: string): readonly string[] {
  const out = new Set<string>();
  const add = (raw: string): void => {
    const token = raw.toLowerCase();
    if (token.length < 4 || STOPWORDS.has(token)) return;
    out.add(token);
    // `boxes` -> `box`, `issues` -> `issue`, `fields` -> `field`. Applied after
    // the plural form is added, so both spellings match.
    const singular = /(?:s|x|z|ch|sh)es$/.test(token)
      ? token.slice(0, -2)
      : /[^s]s$/.test(token)
        ? token.slice(0, -1)
        : null;
    if (singular !== null && singular.length >= 3) out.add(singular);
  };

  for (const word of text.match(/[A-Za-z][A-Za-z0-9]*/g) ?? []) {
    add(word);
    // Split on a lower→upper boundary, which is the only camel boundary that
    // is unambiguous, then keep the suffixes: `FormFieldCheckbox` ->
    // `fieldcheckbox`, `checkbox`.
    const parts = word.split(/(?<=[a-z0-9])(?=[A-Z])/);
    for (let i = 1; i < parts.length; i += 1) add(parts.slice(i).join(''));
  }
  return [...out];
}

/**
 * Candidate components for a ticket, from its own words.
 *
 * This is stage 3 of north-star §3 — *Locate* — reduced to what a component
 * library needs: ticket prose in, a ranked list of components and their stories
 * out.
 *
 * **It returns more than the ticket names, on purpose.** MOS-1850's title says
 * `FormFieldCheckbox`; the story that reproduces the defect on the unmodified
 * baseline belongs to `Checkbox`. A list that stopped at the ticket's own noun
 * would reproduce the exact 2026-08-25 failure, in which a seat spent $1.53 and
 * fifteen minutes inside the wrong component and then reported that the defect
 * was unreachable.
 *
 * Ranked longest-matching-token first, so the most specific name a reader sees
 * is the one the ticket actually said. Nothing is truncated: a caller that wants
 * fewer can slice, and a silent cap here would read as "this is all there is".
 */
export function candidatesFromText(index: StoryIndex, text: string): readonly ComponentStories[] {
  const tokens = phraseTokens(text);
  const best = new Map<string, number>();
  for (const c of index.byComponent) {
    const name = c.component.toLowerCase();
    let longest = 0;
    for (const token of tokens) {
      if (name.includes(token) && token.length > longest) longest = token.length;
    }
    if (longest > 0) best.set(c.component, longest);
  }
  return index.byComponent
    .filter((c) => best.has(c.component))
    .sort((a, b) => {
      const byToken = (best.get(b.component) ?? 0) - (best.get(a.component) ?? 0);
      if (byToken !== 0) return byToken;
      const byLength = a.component.length - b.component.length;
      if (byLength !== 0) return byLength;
      return a.component < b.component ? -1 : 1;
    });
}
