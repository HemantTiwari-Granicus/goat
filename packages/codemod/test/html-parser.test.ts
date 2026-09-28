/**
 * HTML re-parse guard: fatal-code policy derived from ACT corpus vs
 * tag-truncation corruption (docs/history/sessions/2026-08-14-html-parser.md).
 */

import { describe, it, expect } from 'vitest';
import { parse as parseHtml } from 'parse5';
import { buildPatch } from '../src/patch.js';
import {
  FATAL_HTML_PARSE_CODES,
  TOLERATED_HTML_PARSE_CODES,
  checkScriptParses,
  dispositionForPath,
  parserForPath,
  refuseIfUnparseable,
} from '../src/parse-guard.js';
import { PLAIN_FORM } from '../src/house-style.js';
const PLAIN_STYLE = { mechanism: PLAIN_FORM, measured: false, counts: { ariaLabel: 0, visuallyHidden: 0 }, filesScanned: 0, note: 'test fixture' } as const;

const VALID_PAGE = `<!DOCTYPE html>
<html lang="en">
<head>
  <meta charset="utf-8">
  <title>Page</title>
  <style>
    .ok { color: #111; }
  </style>
  <script>
    var n = 1 < 2;
  </script>
</head>
<body>
  <img src="a.png" alt="diagram">
  <br>
  <input type="text" name="q" disabled>
  <button type="button">Save</button>
</body>
</html>
`;

describe('HTML disposition', () => {
  it('parses .html and .htm', () => {
    expect(dispositionForPath('page.html')).toBe('parse');
    expect(dispositionForPath('page.htm')).toBe('parse');
    expect(parserForPath('page.html')?.id).toBe('parse5-html');
    expect(parserForPath('page.htm')?.id).toBe('parse5-html');
  });
});

describe('HTML parser — valid sources', () => {
  it('parses a realistic page (doctype, void elements, boolean attrs, script, style)', () => {
    expect(checkScriptParses('src/page.html', VALID_PAGE)).toEqual({ ok: true });
  });

  it('parses messy but legitimate HTML (implicit tbody, unclosed li, unclosed p)', () => {
    expect(
      checkScriptParses(
        'messy.html',
        `<!DOCTYPE html><html><body>
<table><tr><td>cell</td></tr></table>
<ul><li>one<li>two</ul>
<p>hello<p>world
</body></html>`,
      ),
    ).toEqual({ ok: true });
  });

  it('accepts CRLF line endings', () => {
    const crlf = VALID_PAGE.replace(/\n/g, '\r\n');
    expect(checkScriptParses('crlf.html', crlf)).toEqual({ ok: true });
  });
});

describe('HTML parser — tolerated corpus codes (named so tightening is deliberate)', () => {
  // Each fixture is crafted to produce exactly one of the codes measured in
  // the ACT corpus. If a future parse5 upgrade stops emitting one, this fails
  // loudly rather than silently expanding the fatal set's reach.
  const fixtures: ReadonlyArray<{ code: (typeof TOLERATED_HTML_PARSE_CODES)[number]; html: string }> = [
    { code: 'missing-doctype', html: `<html><body><p>x</p></body></html>` },
    {
      code: 'duplicate-attribute',
      html: `<!DOCTYPE html><html><body><div id="a" id="b">x</div></body></html>`,
    },
    {
      code: 'non-void-html-element-start-tag-with-trailing-solidus',
      html: `<!DOCTYPE html><html><body><div /></body></html>`,
    },
    {
      code: 'non-conforming-doctype',
      html: `<!DOCTYPE html PUBLIC "-//W3C//DTD HTML 4.01//EN"><html><body></body></html>`,
    },
    {
      code: 'unexpected-question-mark-instead-of-tag-name',
      html: `<!DOCTYPE html><html><body><?xml version="1.0"?><p>x</p></body></html>`,
    },
    {
      code: 'eof-in-element-that-can-contain-only-text',
      html: `<!DOCTYPE html><html><body><script>var x = 1`,
    },
  ];

  it('lists every measured corpus code exactly once', () => {
    expect(fixtures.map((f) => f.code).sort()).toEqual([...TOLERATED_HTML_PARSE_CODES].sort());
  });

  for (const { code, html } of fixtures) {
    it(`tolerates ${code}`, () => {
      const seen: string[] = [];
      parseHtml(html, { onParseError: (e) => seen.push(e.code) });
      expect(seen, `fixture must still emit ${code}`).toContain(code);
      const check = checkScriptParses(`tolerate-${code}.html`, html);
      expect(check, code).toEqual({ ok: true });
    });
  }

  it('pins the fatal set measured against truncation (disjoint from corpus)', () => {
    expect([...FATAL_HTML_PARSE_CODES].sort()).toEqual(
      [
        'end-tag-without-matching-open-element',
        'eof-in-tag',
        'missing-whitespace-between-attributes',
        'unexpected-character-in-attribute-name',
        'unexpected-character-in-unquoted-attribute-value',
        'unexpected-solidus-in-tag',
      ].sort(),
    );
    for (const code of TOLERATED_HTML_PARSE_CODES) {
      expect(FATAL_HTML_PARSE_CODES.has(code), code).toBe(false);
    }
  });
});

describe('HTML parser — tag-truncation class refuses', () => {
  it('refuses when an open tag is truncated at `>` inside an attribute value', () => {
    // Scanner `/<img\b[^>]*>/` on alt containing `>` stops mid-tag.
    const after = `<!DOCTYPE html><html><body><img alt="hello > world" src="a.png"></body></html>`.replace(
      /<img alt="hello > world" src="a.png">/,
      '<img alt="hello >',
    );
    const check = checkScriptParses('trunc.html', after);
    expect(check.ok).toBe(false);
    if (check.ok) return;
    expect(check.diagnostics.some((d) => d.includes('eof-in-tag'))).toBe(true);
  });

  it('refuses JSX-style truncation inside an HTML attribute (`=>`)', () => {
    const after = `<!DOCTYPE html><html><body><button onclick="() => go()">x</button></body></html>`.replace(
      /<button onclick="\(\) => go\(\)">/,
      '<button onclick="() =>',
    );
    const check = checkScriptParses('jsx-trunc.html', after);
    expect(check.ok).toBe(false);
    if (check.ok) return;
    expect(check.diagnostics.some((d) => /eof-in-tag/.test(d))).toBe(true);
  });

  it('refuses EOF mid-tag (dropped closing quote / unclosed tag)', () => {
    const after = `<!DOCTYPE html><html><body><button type="button" aria-label="Save`;
    const check = checkScriptParses('eof.htm', after);
    expect(check.ok).toBe(false);
    if (check.ok) return;
    expect(check.diagnostics[0]).toMatch(/eof\.htm:\d+:\d+: eof-in-tag/);
  });
});

describe('HTML buildPatch end-to-end', () => {
  it('returns a patch for a valid .html edit', () => {
    const before = VALID_PAGE;
    const after = VALID_PAGE.replace('Save', 'Save changes');
    const built = buildPatch({
      codemod: 'test-html-ok',
      specId: 'spec-test',
      edits: [{ path: 'src/page.html', before, after }],
      changes: ['rename button'],
      houseStyle: PLAIN_STYLE,
    });
    expect(built.ok).toBe(true);
    if (!built.ok) return;
    expect(built.patch.files[0]!.path).toBe('src/page.html');
  });

  it('refuses a corrupted .html edit instead of emitting a patch', () => {
    const before = VALID_PAGE;
    const after = VALID_PAGE.replace(
      '<button type="button">Save</button>',
      '<button type="button" onclick="() =>',
    );
    const built = buildPatch({
      codemod: 'test-html-bad',
      specId: 'spec-test',
      edits: [{ path: 'src/page.html', before, after }],
      changes: ['would truncate'],
      houseStyle: PLAIN_STYLE,
    });
    expect(built.ok).toBe(false);
    if (built.ok) return;
    expect(built.kind).toBe('unparseable-output');
    expect(built.reason).toMatch(/does not parse/);
    expect(built.evidence.some((e) => e.includes('eof-in-tag'))).toBe(true);
  });

  it('refuseIfUnparseable names the fatal code on truncation', () => {
    const after = `<img alt="a >`;
    const refusal = refuseIfUnparseable([{ path: 'x.html', after }], 'test-trunc');
    expect(refusal?.kind).toBe('unparseable-output');
    expect(refusal?.evidence.some((e) => e.includes('eof-in-tag'))).toBe(true);
  });
});

/**
 * The hole the fatal-code policy structurally cannot cover, and why the tag
 * names are checked as well.
 *
 * Deleting the `>` of a tag that has NO attributes leaves the tokenizer
 * swallowing what follows into the tag name. parse5 reports only
 * `non-void-html-element-start-tag-with-trailing-solidus`, which 3 clean corpus
 * files also emit and therefore cannot be fatal — so the edit shipped as `ok`.
 *
 * Measured over all 1,134 ACT corpus fixtures, truncating each file's first
 * open tag: codes alone caught 1,104 and missed 30. With the tag-name check,
 * 1,123 are caught and 1,134 of 1,134 clean files still parse. Of the 11 that
 * remain, 10 are the probe deleting a `>` INSIDE an attribute value
 * (`srcdoc="<a href='/'>"`, `onblur="setTimeout(() =>"`) — that corrupts string
 * content, not markup, and the document really is well-formed.
 */
describe('tag names the HTML grammar cannot produce', () => {
  it('refuses a bare tag whose `>` was deleted — invisible to the code policy', () => {
    const after = `<!DOCTYPE html> <labelUsername<input autocomplete=""/></label>`;
    const check = checkScriptParses('page.html', after);
    expect(check.ok).toBe(false);
    if (check.ok) return;
    expect(check.diagnostics.join('\n')).toMatch(/labelusername<input/);
  });

  it('accepts XML namespace prefixes — the corpus carries an EARL/RDF fixture', () => {
    // `rdf:RDF` / `earl:TestResult` are real corpus content. A tag-name rule
    // that excluded `:` produced exactly one false refusal across 1,134 files.
    const after =
      `<?xml version="1.0" encoding="UTF-8"?>\n<rdf:RDF xmlns:rdf="http://www.w3.org/1999/02/22-rdf-syntax-ns#"` +
      ` xmlns:earl="http://www.w3.org/ns/earl#">\n  <earl:TestResult rdf:about="#result"></earl:TestResult>\n</rdf:RDF>`;
    expect(checkScriptParses('report.html', after).ok).toBe(true);
  });

  it('accepts custom elements and camelCase foreign content', () => {
    const after =
      `<!DOCTYPE html><my-widget data-x="1"></my-widget>` +
      `<svg viewBox="0 0 1 1"><clipPath id="c"><path d="M0 0"/></clipPath></svg>`;
    expect(checkScriptParses('page.html', after).ok).toBe(true);
  });
});
