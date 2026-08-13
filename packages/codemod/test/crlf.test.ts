import { describe, it, expect } from 'vitest';
import { diffLines } from '../src/diff.js';
import { findAll, filesMatching } from '../src/locate.js';
import { detectTestHooks } from '../src/test-hooks.js';
import { detectEol, splitLines } from '../src/text.js';
import { buildPatch } from '../src/patch.js';
import { measureHouseStyle } from '../src/house-style.js';
import { TRANSFORMS, type TransformResult } from '../src/transforms/index.js';
import type { AttributeChange, SourceFile } from '../src/types.js';

/**
 * The repo this bot fixes is not this repo. A target file can be CRLF
 * throughout regardless of which OS the bot itself runs on — Windows-authored
 * source, or a `.gitattributes` that forces it — so every line-boundary-aware
 * site has to be correct for it. Two roles, tested separately:
 *
 *   ANALYSIS        diffLines, findAll/filesMatching, detectTestHooks — must
 *                    treat a CRLF file exactly as its LF twin, never reporting
 *                    a changed/found line for a `\r` alone.
 *   RECONSTRUCTION   insert-skip-link, apply-roving-tabindex (via
 *                    injectBeforeLastScript) — insert a NEW line break, and
 *                    must match the file's own convention rather than
 *                    hard-coding `\n`, which would leave one foreign LF line
 *                    inside an otherwise-CRLF file: not a page-wide diff (that
 *                    would at least get caught), a quiet single-line one.
 *
 * The strongest, cheapest invariant for a reconstruction site is checked
 * directly: `after` contains no bare `\n` at all when the source was
 * uniformly CRLF — i.e. every line terminator in the output is `\r\n`, touched
 * or not.
 */

const run = (name: string, files: readonly SourceFile[], params: Record<string, string>): TransformResult => {
  const transform = TRANSFORMS[name];
  if (!transform) throw new Error(`no transform ${name}`);
  return transform({ files, params, houseStyle: measureHouseStyle(files) });
};

const ok = (r: TransformResult) => {
  if (!r.ok) throw new Error(`expected a patch, got ${r.kind}: ${r.reason}`);
  return r;
};

/** No bare `\n` anywhere — every terminator in the text is `\r\n`. */
const isUniformCrlf = (text: string): boolean => !/(?<!\r)\n/.test(text);
/** No `\r` anywhere — every terminator in the text is a bare `\n`. */
const isUniformLf = (text: string): boolean => !text.includes('\r');

describe('text.ts — the EOL policy primitives', () => {
  it('splitLines is EOL-agnostic: CRLF and LF produce identical line content', () => {
    expect(splitLines('a\r\nb\r\nc')).toEqual(['a', 'b', 'c']);
    expect(splitLines('a\nb\nc')).toEqual(['a', 'b', 'c']);
    expect(splitLines('a\r\nb\r\nc')).toEqual(splitLines('a\nb\nc'));
  });

  it('detectEol votes by majority', () => {
    expect(detectEol('a\r\nb\r\nc\r\n')).toBe('\r\n');
    expect(detectEol('a\nb\nc\n')).toBe('\n');
    expect(detectEol('a\r\nb\nc\r\n')).toBe('\r\n'); // 2 CRLF vs 1 LF
    expect(detectEol('a\nb\nc\r\n')).toBe('\n'); // 2 LF vs 1 CRLF
  });

  it('defaults to \\n for a file with no terminator at all', () => {
    expect(detectEol('single line, no newline')).toBe('\n');
    expect(detectEol('')).toBe('\n');
  });
});

describe('diffLines — ANALYSIS must not see a bare EOL-style change as content', () => {
  it('a line whose CONTENT is unchanged reports no change, even if its terminator style differs', () => {
    // This is the scenario a hard-coded '\n' insertion into a CRLF file used to
    // produce: everything else in the file is untouched, but the OLD `.split('\n')`
    // read 'a\r' and 'a' as different lines because the trailing '\r' rode along
    // as content. Splitting is EOL-agnostic now, so this reports zero change.
    const d = diffLines('a\r\nb\r\n', 'a\nb\r\n');
    expect(d.linesAdded).toBe(0);
    expect(d.linesRemoved).toBe(0);
  });

  it('still finds the real change, and the hunk carries no stray \\r', () => {
    const d = diffLines('a\r\nb\r\nc\r\n', 'a\r\nB\r\nc\r\n');
    expect(d.linesRemoved).toBe(1);
    expect(d.linesAdded).toBe(1);
    expect(d.hunks).toEqual([{ beforeStart: 2, beforeLines: ['b'], afterStart: 2, afterLines: ['B'] }]);
  });

  it('a pure-CRLF before/after diffs identically to its LF twin', () => {
    const crlf = diffLines('a\r\nb\r\nc\r\nd\r\n', 'a\r\nc\r\nd\r\nE\r\n');
    const lf = diffLines('a\nb\nc\nd\n', 'a\nc\nd\nE\n');
    expect(crlf.linesAdded).toBe(lf.linesAdded);
    expect(crlf.linesRemoved).toBe(lf.linesRemoved);
    expect(crlf.hunks.map((h) => [h.beforeStart, h.afterStart])).toEqual(lf.hunks.map((h) => [h.beforeStart, h.afterStart]));
  });
});

describe('locate.ts — ANALYSIS over a CRLF file', () => {
  const crlfFiles: SourceFile[] = [
    { path: 'a.html', text: '<div>one</div>\r\n<div id="target">two</div>\r\n<div>three</div>\r\n' },
  ];

  it('findAll reports the same line number and trimmed text as the LF twin', () => {
    const crlf = findAll(crlfFiles, /id="target"/);
    const lf = findAll(
      [{ path: 'a.html', text: '<div>one</div>\n<div id="target">two</div>\n<div>three</div>\n' }],
      /id="target"/,
    );
    expect(crlf).toEqual(lf);
    expect(crlf).toEqual([{ path: 'a.html', line: 2, text: '<div id="target">two</div>' }]);
  });

  it('filesMatching matches a CRLF file the same as its LF twin', () => {
    expect(filesMatching(crlfFiles, /id="target"/)).toHaveLength(1);
  });
});

describe('detectTestHooks — ANALYSIS over a CRLF test file', () => {
  const change: AttributeChange = {
    path: 'containers/react/src/X.tsx',
    op: 'remove',
    name: 'aria-label',
    value: 'record-title',
    element: '<div aria-label="record-title">',
  };

  it('finds a selector usage identically whether the test file is CRLF or LF', () => {
    const crlf: SourceFile[] = [
      { path: 'test/spec.ts', text: `import { test } from '@playwright/test';\r\nconst t = page.locator('[aria-label="record-title"]');\r\n` },
    ];
    const lf: SourceFile[] = [
      { path: 'test/spec.ts', text: `import { test } from '@playwright/test';\nconst t = page.locator('[aria-label="record-title"]');\n` },
    ];
    const scanCrlf = detectTestHooks(crlf, [change]);
    const scanLf = detectTestHooks(lf, [change]);
    expect(scanCrlf.usages).toHaveLength(1);
    expect(scanCrlf.usages[0]!.line).toBe(2);
    expect(scanCrlf.usages).toEqual(scanLf.usages);
  });
});

describe('insert-skip-link — RECONSTRUCTION must match the file\'s own EOL', () => {
  const before =
    '<!DOCTYPE html>\r\n' +
    '<html>\r\n' +
    '<body>\r\n' +
    '<nav id="nav"><a href="#a">A</a></nav>\r\n' +
    '<div id="main" class="region"><p>content</p></div>\r\n' +
    '</body>\r\n' +
    '</html>\r\n';

  it('inserts a skip link whose new line ends in \\r\\n, and leaves the file uniformly CRLF', () => {
    const r = ok(run('insert-skip-link', [{ path: 'a.html', text: before }], { nav: 'nav', main: 'main' }));
    const after = r.edits[0]!.after;

    // The defect this guards: a hard-coded '\n' insertion left exactly one bare
    // LF line inside an otherwise-CRLF file. Byte-exact reconstruction means
    // EVERY terminator in the output matches the file's own convention.
    expect(isUniformCrlf(after)).toBe(true);

    // Every untouched line reproduces verbatim, including its own \r\n.
    for (const untouched of ['<!DOCTYPE html>\r\n', '<html>\r\n', '<body>\r\n', '</body>\r\n', '</html>\r\n']) {
      expect(after).toContain(untouched);
    }
    // The nav element itself is untouched content, just relocated after the link.
    expect(after).toContain('<nav id="nav"><a href="#a">A</a></nav>\r\n');

    // The new line is really there, terminated the same way as its neighbours.
    expect(after).toMatch(/<a href="#main" class="skip">Skip to main content<\/a>\r\n<nav id="nav">/);
  });

  it('does the mirror-image thing on a pure-LF file: no CRLF is introduced', () => {
    const lfBefore = before.replace(/\r\n/g, '\n');
    const r = ok(run('insert-skip-link', [{ path: 'a.html', text: lfBefore }], { nav: 'nav', main: 'main' }));
    const after = r.edits[0]!.after;
    expect(isUniformLf(after)).toBe(true);
    expect(after).toMatch(/<a href="#main" class="skip">Skip to main content<\/a>\n<nav id="nav">/);
  });

  it('buildPatch reports a byte-exact hunk set for the CRLF fixture — no line outside the edit moves', () => {
    const patch = buildPatch({
      codemod: 'insert-skip-link',
      specId: 'spec-1',
      edits: [
        { path: 'containers/a.html', before, after: ok(run('insert-skip-link', [{ path: 'a.html', text: before }], { nav: 'nav', main: 'main' })).edits[0]!.after },
      ],
      changes: ['x'],
      houseStyle: measureHouseStyle([]),
    });
    if (!patch.ok) throw new Error('expected a patch');
    const file = patch.patch.files[0]!;
    // One line added (the skip link) and the main div's tag line changed
    // (role/tabindex) — nothing else. If the reconstruction or the diff
    // regressed to treating every line as changed (a wholesale CRLF->LF
    // conversion reads exactly like this), this count would balloon to the
    // size of the whole file.
    expect(file.linesAdded).toBeLessThanOrEqual(2);
    expect(file.linesRemoved).toBeLessThanOrEqual(1);
  });
});

describe('apply-roving-tabindex — injectBeforeLastScript must match the file\'s own EOL', () => {
  const before =
    '<!DOCTYPE html>\r\n' +
    '<div id="composite" role="listbox">\r\n' +
    '<a role="option">One</a>\r\n' +
    '</div>\r\n' +
    '<script>\r\n' +
    'console.log("hi");\r\n' +
    '</script>\r\n';

  it('injects the recipe and keeps the outer seam CRLF, matching the rest of the file', () => {
    const r = ok(run('apply-roving-tabindex', [{ path: 'a.html', text: before }], { composite: 'composite' }));
    const after = r.edits[0]!.after;

    // Everything up to and including the original script body is untouched byte
    // for byte, including its own \r\n.
    expect(after.startsWith(before.slice(0, before.indexOf('</script>')))).toBe(true);
    // The seam right before the closing tag is \r\n, not a bare \n — the exact
    // defect a hard-coded '\n' in injectBeforeLastScript produced.
    expect(after).toMatch(/\)\(\);\r\n<\/script>\r\n$/);
    expect(after.endsWith('</script>\r\n')).toBe(true);
  });

  it('does the mirror-image thing on a pure-LF file: the seam stays \\n', () => {
    const lfBefore = before.replace(/\r\n/g, '\n');
    const r = ok(run('apply-roving-tabindex', [{ path: 'a.html', text: lfBefore }], { composite: 'composite' }));
    const after = r.edits[0]!.after;
    expect(after).toMatch(/\)\(\);\n<\/script>\n$/);
    expect(after.includes('\r')).toBe(false);
  });
});
