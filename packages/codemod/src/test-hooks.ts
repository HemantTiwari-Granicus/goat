/**
 * Does this patch break the test suite?
 *
 * COMPLETENESS §4, measured: **5 of 10 real fixes had to update Playwright
 * selectors in lockstep.** DMSMVR-4209 removed `aria-label="record-title"` —
 * correctly, screen readers were announcing it verbatim — and had to rewrite
 * `containers/test-ui/src/pages/NutshellContent.ts` in the same commit. A bot
 * that ships the first half turns CI red, and **the PR is rejected regardless of
 * the oracle's verdict.** No gate can see this: the page is more accessible, the
 * assertions pass, and the build fails.
 *
 * PHASE5 §4 sets the bar at *detect and report*, not fix, and that is what this
 * does. Rewriting a selector means deciding what the test meant to select, which
 * is authoring — the same line the transforms refuse to cross.
 *
 * **It errs toward reporting.** A false positive costs a reviewer one glance; a
 * miss costs a red build and a rejected PR. The value must still appear
 * delimited (quoted, or inside an attribute selector) so that prose containing
 * the word does not match.
 */

import { splitLines } from './text.js';
import type { AttributeChange, SourceFile, TestHookScan, TestHookUsage } from './types.js';

const TEST_FILE = /\.(spec|test|cy|e2e)\.[cm]?[jt]sx?$/;
const TEST_DIR = new Set([
  'test',
  'tests',
  '__tests__',
  'e2e',
  'test-ui',
  'cypress',
  'playwright',
  'integration-tests',
  'testing',
]);
const CODE_FILE = /\.[cm]?[jt]sx?$/;
const SKIP_DIR = new Set(['node_modules', '.git', 'dist', 'build', 'coverage', '.next', 'out', '.work', '.turbo']);

/** Bound the walk. A repo that blows past this is reported, not silently cut. */
const MAX_FILES = 5000;

export function looksLikeTestFile(path: string): boolean {
  const parts = path.split('/');
  const base = parts[parts.length - 1] ?? '';
  if (TEST_FILE.test(base)) return true;
  return CODE_FILE.test(base) && parts.slice(0, -1).some((p) => TEST_DIR.has(p));
}

/**
 * Walk a repo for test sources. Sorted, so two runs produce the same report.
 */
export async function discoverTestFiles(repoRoot: string): Promise<{ paths: string[]; truncated: boolean }> {
  const { readdir } = await import('node:fs/promises');
  const { join } = await import('node:path');
  const found: string[] = [];
  let truncated = false;

  const walk = async (relative: string): Promise<void> => {
    if (truncated) return;
    let entries;
    try {
      // `join` for the real filesystem call — `repoRoot` is an absolute OS path,
      // and a template-literal `/` join reads correctly on Windows only because
      // its fs layer tolerates a foreign separator, which is a coincidence, not
      // a contract. `rel` below stays a template-literal join deliberately: it
      // is the repo-relative, POSIX-style identifier this package hands back
      // (`SourceFile.path`'s own convention), never passed to `fs` directly.
      entries = await readdir(relative === '' ? repoRoot : join(repoRoot, relative), { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of [...entries].sort((a, b) => (a.name < b.name ? -1 : 1))) {
      if (truncated) return;
      const rel = relative === '' ? entry.name : `${relative}/${entry.name}`;
      if (entry.isDirectory()) {
        if (SKIP_DIR.has(entry.name)) continue;
        await walk(rel);
      } else if (entry.isFile() && looksLikeTestFile(rel)) {
        if (found.length >= MAX_FILES) {
          truncated = true;
          return;
        }
        found.push(rel);
      }
    }
  };

  await walk('');
  return { paths: found, truncated };
}

export function detectTestHooks(
  testFiles: readonly SourceFile[],
  changes: readonly AttributeChange[],
  options: { readonly truncated?: boolean } = {},
): TestHookScan {
  const targets = changes.map((c) => ({
    value: c.op === 'add' ? (c.value ?? '') : c.value,
    attribute: c.name,
    impact: (c.op === 'add' ? 'may-add-match' : 'breaks-selector') as TestHookUsage['impact'],
  }));

  const usages: TestHookUsage[] = [];
  for (const file of testFiles) {
    // ANALYSIS split (`text.ts`) — a CRLF test file (real on a Windows-authored
    // Playwright/Cypress suite) must scan exactly as its LF twin would.
    const lines = splitLines(file.text);
    for (let i = 0; i < lines.length; i++) {
      const text = lines[i] as string;
      if (isComment(text)) continue; // a comment cannot break a build
      for (const target of targets) {
        if (target.value === '') continue;
        if (!usesAsSelector(text, target.value)) continue;
        if (target.impact === 'may-add-match' && !isNameBasedSelector(text)) continue;
        usages.push({
          path: file.path,
          line: i + 1,
          text: text.trim(),
          value: target.value,
          attribute: target.attribute,
          shape: shapeOf(text),
          impact: target.impact,
        });
      }
    }
  }

  const note = describe(usages, testFiles.length, options.truncated === true);
  return { usages, filesScanned: testFiles.length, note };
}

/**
 * "Nothing found" and "nothing looked at" must never read alike.
 *
 * This is the same rule the oracle runs on — *"I could not look is never a
 * pass"*. An empty scan over zero files is not evidence that the patch is safe
 * for CI, and a report that renders both as silence would say it is.
 */
function describe(usages: readonly TestHookUsage[], filesScanned: number, truncated: boolean): string {
  if (filesScanned === 0) {
    return `no test files were scanned, so this patch's effect on the test suite is UNKNOWN, not clear.`;
  }
  const cap = truncated ? ` (the walk hit its ${MAX_FILES}-file ceiling and stopped early)` : '';
  if (usages.length === 0) {
    return `no test selector in the ${filesScanned} test file(s) scanned uses a value this patch changes${cap}.`;
  }
  const breaks = usages.filter((u) => u.impact === 'breaks-selector');
  const adds = usages.filter((u) => u.impact === 'may-add-match');
  const parts: string[] = [];
  if (breaks.length) {
    parts.push(
      `${breaks.length} test selector(s) use a value this patch removes or rewrites and MUST be updated ` +
        `in the same commit or CI goes red: ${list(breaks)}`,
    );
  }
  if (adds.length) {
    parts.push(
      `${adds.length} test selector(s) already select by a name this patch introduces, which can turn a ` +
        `unique match into an ambiguous one: ${list(adds)}`,
    );
  }
  return parts.join(' ') + cap;
}

const list = (u: readonly TestHookUsage[]): string =>
  u.map((x) => `${x.path}:${x.line} (${x.attribute}="${x.value}", ${x.shape})`).join(', ');

/**
 * The value must appear as a *selector*, not as prose.
 *
 * Quoted on both sides, or inside an attribute selector's brackets. Without this
 * a removed `aria-label="Edit"` matches every line of every test that mentions
 * editing, and a detector that cries wolf gets switched off.
 */
function usesAsSelector(line: string, value: string): boolean {
  const v = escapeRegExp(value);
  const quoted = new RegExp(`(["'\`/])\\s*${v}\\s*\\1`);
  const inQuotes = new RegExp(`["'\`]${v}["'\`]`);
  const attrSelector = new RegExp(`\\[[^\\]]*=\\s*["']?${v}["']?[^\\]]*\\]`);
  return quoted.test(line) || inQuotes.test(line) || attrSelector.test(line);
}

const NAME_BASED = /getByRole\s*\(|getByLabel\s*\(|getByText\s*\(|getByTitle\s*\(|getByPlaceholder\s*\(|aria-label/;

function isNameBasedSelector(line: string): boolean {
  return NAME_BASED.test(line);
}

function shapeOf(line: string): string {
  const idioms: [RegExp, string][] = [
    [/getByLabel\s*\(/, 'getByLabel'],
    [/getByRole\s*\(/, 'getByRole'],
    [/getByTestId\s*\(/, 'getByTestId'],
    [/getByText\s*\(/, 'getByText'],
    [/getByTitle\s*\(/, 'getByTitle'],
    [/\[aria-label\s*=/, '[aria-label=…]'],
    [/\[data-testid\s*=/, '[data-testid=…]'],
    [/cy\.get\s*\(/, 'cy.get'],
    [/\.locator\s*\(|page\.\$\$?\s*\(|querySelector/, 'locator'],
  ];
  for (const [pattern, name] of idioms) if (pattern.test(line)) return name;
  return 'string literal';
}

function escapeRegExp(s: string): string {
  return s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
}

/**
 * A line that is only a comment cannot select anything, so it cannot break CI.
 *
 * Without this the detector reports its own documentation: the staged
 * `NutshellContent.ts` explains in prose that `aria-label="record-title"` is the
 * hook, and that sentence matched alongside the two real selectors. Three hits
 * where there are two is how a reviewer learns to skim the section.
 */
function isComment(line: string): boolean {
  return /^\s*(\/\/|\/\*|\*|<!--)/.test(line);
}
