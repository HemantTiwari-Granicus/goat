// Stray files a fix branch added that nobody meant to add.
//
// Measured 2026-08-25 on the MOS-1850 re-run: round 2 left
// `packages/mosaic/src/components/Checkbox/Checkbox.tsx-e` in the tree — a
// full duplicate of the source file, written by BSD `sed -i` when it is called
// with the GNU argument order. It was committed. The hygiene gate saw it,
// counted it (`3 file(s) changed (2 source)`), classified it as non-source, and
// **exited 0**. Being non-source is exactly what made it invisible: the comment
// and deprecation checks skip non-source by design, and nothing else looked at
// the file list at all.
//
// So this check reads the added-file list itself, and asks one question of each
// name: is this a shape that is never deliberate?
//
// ## Two answers, and they are not the same answer
//
// - **`stray`** — a shape that is never deliberate. `foo.tsx-e`, `foo.orig`,
//   `foo.rej`, `foo.bak`, `foo~`, `.DS_Store`. Nobody writes these on purpose,
//   in any repository, so calling one out needs no knowledge of the project.
//   This is a **FAIL**: mechanical, no judgment, which is the gate's own bar
//   for a FAIL.
// - **`unknown`** — an extension this list does not recognise. That is a
//   statement about the list, not about the file. A repository is allowed to
//   add a `.foo`. This is a **WARNING** that names the file.
//
// Collapsing the two would make the check either useless or unusable: FAIL on
// every unknown extension and the first legitimate `.mdx` blocks a real fix;
// WARN on `.tsx-e` and the finding scrolls past with everything else.
//
// ## An empty added-file list is reported as empty, never as clean
//
// `scan([])` returns `{ examined: 0 }`, and the caller prints that a branch
// which added no files had nothing to check. "I looked at nothing and found
// nothing" and "I looked at eleven files and found nothing" are different
// claims, and the second one is the only one that is evidence.

/**
 * Shapes that are never deliberate, each with the tool that writes it.
 *
 * Order matters only for the message: the first match wins, and every pattern
 * here is disjoint in practice.
 */
const STRAY_SHAPES = [
  { test: /\.[A-Za-z0-9]+-e$/, shape: '-e', wrote: "BSD `sed -i` given GNU's argument order" },
  { test: /\.orig$/, shape: '.orig', wrote: 'a `patch` or a merge conflict' },
  { test: /\.rej$/, shape: '.rej', wrote: 'a `patch` hunk that did not apply' },
  { test: /\.bak$/, shape: '.bak', wrote: 'an editor or a hand-rolled backup' },
  { test: /\.sw[a-p]$/, shape: '.swp', wrote: 'a vim session that did not exit cleanly' },
  { test: /~$/, shape: '~', wrote: 'an emacs or gedit backup' },
];

/** Whole names that are never deliberate, whatever directory they land in. */
const STRAY_NAMES = new Map([
  ['.DS_Store', 'macOS Finder'],
  ['Thumbs.db', 'Windows Explorer'],
  ['desktop.ini', 'Windows Explorer'],
]);

/**
 * Extensions a fix branch may legitimately add.
 *
 * Deliberately broad. The cost of a missing entry is one warning line on a
 * real file; the cost of being narrow is a gate people learn to ignore.
 */
const KNOWN_EXTENSIONS = new Set([
  // source
  'ts', 'tsx', 'js', 'jsx', 'mjs', 'cjs', 'mts', 'cts', 'vue', 'svelte',
  'css', 'scss', 'sass', 'less', 'html', 'htm',
  'py', 'rb', 'go', 'rs', 'java', 'kt', 'swift', 'sh', 'bash', 'zsh',
  // data and config
  'json', 'jsonc', 'json5', 'yaml', 'yml', 'toml', 'ini', 'env', 'xml', 'csv', 'tsv',
  'lock', 'graphql', 'gql', 'proto', 'sql',
  // docs
  'md', 'mdx', 'txt', 'rst', 'adoc',
  // assets
  'svg', 'png', 'jpg', 'jpeg', 'gif', 'webp', 'avif', 'ico',
  'woff', 'woff2', 'ttf', 'otf', 'eot',
  'mp3', 'mp4', 'webm', 'ogg', 'wav', 'pdf',
  // type declarations arrive as `.d.ts`, whose extension reads as `ts` here
]);

/**
 * Extension-less names that are ordinary in a repository. Anything starting
 * with a dot is a config convention (`.gitignore`, `.npmrc`, `.nvmrc`) and is
 * accepted as a family rather than enumerated.
 */
const KNOWN_BARE_NAMES = new Set([
  'LICENSE', 'LICENCE', 'NOTICE', 'README', 'CHANGELOG', 'AUTHORS', 'CONTRIBUTING',
  'Makefile', 'Dockerfile', 'Procfile', 'Gemfile', 'Rakefile', 'Brewfile', 'Justfile',
]);

/**
 * The extension of a path, lowercased, or `null` when it has none.
 *
 * A leading dot is not an extension: `.gitignore` is a name, not a file of
 * type `gitignore`, and treating it as one would put every dotfile in the
 * unknown bucket.
 *
 * @param {string} path
 * @returns {string|null}
 */
export function extensionOf(path) {
  const base = path.split('/').pop() ?? '';
  const dot = base.lastIndexOf('.');
  if (dot <= 0) return null;
  return base.slice(dot + 1).toLowerCase();
}

/**
 * The stray shape this path matches, or `null`.
 *
 * @param {string} path
 * @returns {{ shape: string, wrote: string }|null}
 */
export function strayShape(path) {
  const base = path.split('/').pop() ?? '';
  const byName = STRAY_NAMES.get(base);
  if (byName !== undefined) return { shape: base, wrote: byName };
  for (const { test, shape, wrote } of STRAY_SHAPES) {
    if (test.test(base)) return { shape, wrote };
  }
  return null;
}

/**
 * Whether this path's type is one the list recognises.
 *
 * @param {string} path
 * @returns {boolean}
 */
export function isKnownType(path) {
  const base = path.split('/').pop() ?? '';
  if (base.startsWith('.')) return true; // a dotfile is a config convention
  if (KNOWN_BARE_NAMES.has(base)) return true;
  const ext = extensionOf(path);
  return ext !== null && KNOWN_EXTENSIONS.has(ext);
}

/**
 * Sort the added files into strays, unknown types, and the rest.
 *
 * `examined` is returned so the caller can say how many files this ran over.
 * A clean result on nothing examined is not a clean result.
 *
 * @param {readonly string[]} addedPaths
 * @returns {{ examined: number, strays: {path: string, shape: string, wrote: string}[], unknown: string[] }}
 */
export function scanArtifacts(addedPaths) {
  const strays = [];
  const unknown = [];
  for (const path of addedPaths) {
    const stray = strayShape(path);
    if (stray !== null) {
      strays.push({ path, shape: stray.shape, wrote: stray.wrote });
      continue;
    }
    if (!isKnownType(path)) unknown.push(path);
  }
  return { examined: addedPaths.length, strays, unknown };
}
