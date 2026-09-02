/**
 * Reading Storybook CSF files without running Storybook.
 *
 * The story index has to be derivable from source, because the alternative is
 * booting Storybook to ask it — 60–90 s and a port, to answer a question a
 * prompt builder needs before anything is served.
 *
 * **These are regexes over source, not a parser, and that is a stated limit.**
 * A CSF file is a TypeScript module and this reads it with patterns. Anything
 * it cannot read is reported in `StoryIndex.skipped` with a reason rather than
 * dropped, so the index's silence never has to be interpreted.
 *
 * The id arithmetic is checked against ground truth, not derived from
 * documentation: `Components/Checkbox` + `Playground` must produce
 * `components-checkbox--playground`, and `FormFields/FormFieldCheckbox` +
 * `Playground` must produce `formfields-formfieldcheckbox--playground`. Both
 * are ids the 2026-08-25 acceptance oracle actually loaded.
 */
import type { StoryEntry } from './types.js';

/**
 * Storybook's own id sanitizer, reimplemented.
 *
 * Lowercase, then every character outside `[a-z0-9]` becomes a hyphen, then
 * hyphen runs collapse and the ends are trimmed. `_` survives in Storybook's
 * version; it is folded here because no mosaic title uses one and a divergence
 * that cannot be observed is not worth carrying.
 */
export function sanitize(part: string): string {
  return part
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+/, '')
    .replace(/-+$/, '');
}

/** `Components/Checkbox` + `Playground` → `components-checkbox--playground`. */
export function toStoryId(title: string, exportName: string): string {
  return `${sanitize(title)}--${sanitize(exportName)}`;
}

/**
 * The CSF title from a file's default export.
 *
 * Only a *string literal* title is read. A computed title (`title: makeTitle()`)
 * is not resolvable from source, and guessing one would put a wrong id in the
 * index — worse than an admitted skip, because a wrong id sends the oracle to
 * a page that does not exist and the failure reads as a page defect.
 */
export function readTitle(text: string): string | null {
  const def = text.match(/export\s+default\s*(?:\{|[A-Za-z_$][\w$]*\s+satisfies)/);
  if (def === null) return null;
  const m = text.slice(def.index).match(/\btitle\s*:\s*["'`]([^"'`]+)["'`]/);
  return m === null ? null : (m[1] ?? null);
}

/**
 * Exported story names.
 *
 * A CSF module's named exports are its stories, minus the conventional
 * non-story exports. `export default` is the meta and is excluded by the
 * pattern itself.
 */
const NOT_A_STORY = new Set(['__namedExportsOrder', 'decorators', 'parameters', 'argTypes', 'args', 'loaders', 'tags']);

export function readStoryExports(text: string): string[] {
  const out: string[] = [];
  const seen = new Set<string>();
  for (const m of text.matchAll(/^export\s+(?:const|let|var|function)\s+([A-Za-z_$][\w$]*)/gm)) {
    const name = m[1];
    if (name === undefined || NOT_A_STORY.has(name) || seen.has(name)) continue;
    seen.add(name);
    out.push(name);
  }
  // `export { A, B }` — a re-export list, still stories.
  for (const m of text.matchAll(/^export\s*\{([^}]*)\}\s*(?:;|$)/gm)) {
    for (const raw of (m[1] ?? '').split(',')) {
      const name = raw.trim().split(/\s+as\s+/).pop()?.trim();
      if (name === undefined || name === '' || NOT_A_STORY.has(name) || seen.has(name)) continue;
      if (!/^[A-Za-z_$][\w$]*$/.test(name)) continue;
      seen.add(name);
      out.push(name);
    }
  }
  return out;
}

/**
 * Component names a story file imports out of the library under test.
 *
 * Two shapes, both seen in mosaic:
 *
 * - a path tail — `#mosaic/components/Checkbox` yields `Checkbox`
 * - named bindings — `import { FormFieldCheckbox } from "#mosaic/components/Field"`
 *   yields `FormFieldCheckbox`
 *
 * `libraryPrefixes` is supplied by the profile rather than assumed, because
 * `#mosaic` is a mosaic convention and Apex will spell it differently.
 *
 * Type-only bindings are read too. `import type { FormFieldCheckboxInputSettings }`
 * is weak evidence, but the cost of a spurious association is one extra story
 * on a list a seat is choosing from, and the cost of missing one is what
 * 2026-08-25 measured.
 */
export function readLibraryComponents(text: string, libraryPrefixes: readonly string[]): string[] {
  const out = new Set<string>();
  const importRe = /import\s+(type\s+)?([^;'"]*?)\s*from\s*["']([^"']+)["']/g;
  for (const m of text.matchAll(importRe)) {
    const clause = m[2] ?? '';
    const spec = m[3] ?? '';
    if (!libraryPrefixes.some((p) => spec === p || spec.startsWith(`${p}/`))) continue;

    const tail = spec.split('/').pop();
    if (tail !== undefined && /^[A-Z][\w$]*$/.test(tail)) out.add(tail);

    const named = clause.match(/\{([^}]*)\}/);
    if (named !== null) {
      for (const raw of (named[1] ?? '').split(',')) {
        const name = raw.trim().replace(/^type\s+/, '').split(/\s+as\s+/).pop()?.trim();
        if (name !== undefined && /^[A-Z][\w$]*$/.test(name)) out.add(name);
      }
    }

    const bareDefault = clause.replace(/\{[^}]*\}/g, '').split(',')[0]?.trim();
    if (bareDefault !== undefined && /^[A-Z][\w$]*$/.test(bareDefault)) out.add(bareDefault);
  }
  return [...out];
}

/**
 * Every story in one CSF file, or the reason there are none.
 *
 * @param file repo-relative path, carried into each entry
 */
export function readStoryFile(
  file: string,
  text: string,
): { stories: StoryEntry[]; skipped: string | null } {
  const title = readTitle(text);
  if (title === null) {
    return { stories: [], skipped: 'no string-literal `title` in the default export' };
  }
  const names = readStoryExports(text);
  if (names.length === 0) {
    return { stories: [], skipped: `title \`${title}\` but no exported story` };
  }
  return {
    stories: names.map((name) => ({ id: toStoryId(title, name), title, name, file })),
    skipped: null,
  };
}

/**
 * The string-valued args a story declares, with their default values.
 *
 * Two forms are read, both seen in the wild:
 *
 *   Playground.args = { label: "Example", disabled: false };   // CSF2
 *   export const Playground = { args: { label: "Example" } };  // CSF3
 *
 * **Only string values are returned.** The question this answers is "which knob
 * can I blank", and blanking a boolean is not a thing storybook's `--args` can
 * express. A non-string arg is not a limitation to work around; it is simply
 * not what is being asked for.
 *
 * This is regexes over source, so a computed or spread args object is invisible.
 * That limit is why the caller reports what it tried rather than concluding
 * anything from an empty result.
 */
export function readStoryArgs(text: string, exportName: string): Record<string, string> {
  const out: Record<string, string> = {};
  const escaped = exportName.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
  const bodies = [
    // CSF2: `Playground.args = { ... };`
    new RegExp(`\\b${escaped}\\.args\\s*=\\s*\\{([\\s\\S]*?)\\n\\s*\\}`, 'm'),
    // CSF3: `export const Playground = { ... args: { ... } ... }`
    new RegExp(`export\\s+const\\s+${escaped}\\s*(?::[^=]*)?=\\s*\\{[\\s\\S]*?\\bargs\\s*:\\s*\\{([\\s\\S]*?)\\n\\s*\\}`, 'm'),
  ];
  for (const re of bodies) {
    const m = text.match(re);
    if (m === null) continue;
    for (const entry of (m[1] ?? '').matchAll(/["']?([A-Za-z_$][\w$]*)["']?\s*:\s*(["'])((?:\\.|(?!\2)[^\\])*)\2/g)) {
      const name = entry[1];
      const value = entry[3];
      if (name !== undefined && value !== undefined) out[name] = value;
    }
    if (Object.keys(out).length > 0) break;
  }
  return out;
}

/** The last segment of a CSF title — `FormFields/FormFieldCheckbox` → `FormFieldCheckbox`. */
export function titleComponent(title: string): string | null {
  const tail = title.split('/').pop()?.trim();
  return tail === undefined || tail === '' ? null : tail;
}

/** `stories/components/Checkbox/Checkbox.stories.tsx` → `Checkbox`. */
export function fileComponent(file: string): string | null {
  const base = file.split('/').pop() ?? '';
  const m = base.match(/^(.+?)\.stories\.[a-z]+$/i);
  const name = m?.[1];
  return name !== undefined && /^[A-Z][\w$]*$/.test(name) ? name : null;
}
