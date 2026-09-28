/**
 * JSX tag-truncation class: insertion transforms must handle real JSX, and the
 * post-transform re-parse guard must refuse broken output rather than emit it.
 *
 * The ACT corpus is static HTML with no JSX, so these fixtures are the only
 * place this class is visible.
 */

import { describe, it, expect } from 'vitest';
import * as ts from 'typescript';
import { buildPatch } from '../src/patch.js';
import { checkScriptParses, dispositionForPath, refuseIfUnparseable } from '../src/parse-guard.js';
import { eachOpenTag, endOfTag } from '../src/html/tags.js';
import { setAttribute } from '../src/html/attrs.js';
import { TRANSFORMS, type TransformResult } from '../src/transforms/index.js';
import { measureHouseStyle } from '../src/house-style.js';
import { PLAIN_FORM } from '../src/house-style.js';
const PLAIN_STYLE = { mechanism: PLAIN_FORM, measured: false, counts: { ariaLabel: 0, visuallyHidden: 0 }, filesScanned: 0, note: 'test fixture' } as const;
import type { Refusal, SourceFile } from '../src/types.js';

function run(name: string, files: readonly SourceFile[], params: Record<string, string>): TransformResult {
  const transform = TRANSFORMS[name];
  if (!transform) throw new Error(`no transform ${name}`);
  return transform({ files, params, houseStyle: measureHouseStyle(files) });
}

const ok = (r: TransformResult) => {
  if (!r.ok) throw new Error(`expected a patch, got ${r.kind}: ${r.reason}`);
  return r;
};
const refused = (r: TransformResult): Refusal => {
  if (r.ok) throw new Error(`expected a refusal, got changes: ${r.changes.join(' | ')}`);
  return r;
};

function assertParses(path: string, text: string): void {
  const check = checkScriptParses(path, text);
  if (!check.ok) throw new Error(`expected parseable output:\n${check.diagnostics.join('\n')}`);
}

describe('eachOpenTag — JSX reality', () => {
  it('keeps the full tag when an attribute holds an arrow function', () => {
    const src = `<button onClick={() => go()} data-action="Save"><svg/></button>`;
    const tags = eachOpenTag(src);
    expect(tags).toHaveLength(2); // button + svg
    expect(tags[0]!.tag).toBe(`<button onClick={() => go()} data-action="Save">`);
  });

  it('handles nested braces', () => {
    const src = `<button onClick={() => { if (x > 1) go(); }} data-action="Save"></button>`;
    expect(eachOpenTag(src)[0]!.tag).toContain('data-action="Save"');
    expect(eachOpenTag(src)[0]!.tag.endsWith('>')).toBe(true);
  });

  it('handles a template literal containing `>` inside a JSX expression', () => {
    const src = '<button title={`a > b`} data-action="Save"></button>';
    expect(eachOpenTag(src)[0]!.tag).toBe('<button title={`a > b`} data-action="Save">');
  });

  it('handles a generic type argument on a component open tag', () => {
    const src = `<Foo<Bar> data-action="Save">x</Foo>`;
    const tags = eachOpenTag(src);
    expect(tags[0]!.tag).toBe(`<Foo<Bar> data-action="Save">`);
  });

  it('handles a multi-line tag with a spread', () => {
    const src = `<button\n  {...props}\n  onClick={() => go()}\n  data-action="Save"\n>\n  <svg/>\n</button>`;
    const button = eachOpenTag(src).find((t) => t.name === 'button');
    expect(button?.tag).toContain('{...props}');
    expect(button?.tag).toContain('data-action="Save"');
    expect(button?.tag.endsWith('>')).toBe(true);
  });

  it('does not let a self-closing element swallow its sibling', () => {
    const src = `<span aria-hidden="true" /><button data-action="Save"><svg/></button>`;
    const tags = eachOpenTag(src);
    expect(tags.map((t) => t.name)).toEqual(['span', 'button', 'svg']);
    expect(tags[0]!.selfClosing).toBe(true);
  });

  it('endOfTag returns null on an unterminated quote rather than inventing a close', () => {
    expect(endOfTag(`<button aria-label="oops>`, `<button aria-label="oops>`.indexOf(' ') + 1)).toBeNull();
  });
});

describe('name-toolbar-actions — JSX fixtures', () => {
  const path = 'containers/react/src/Toolbar.tsx';

  it('names a button whose onClick is an arrow with `>`', () => {
    const files: SourceFile[] = [
      {
        path,
        text: `<section id="tb"><button onClick={() => go()} data-action="Save"><svg/></button></section>`,
      },
    ];
    const result = ok(run('name-toolbar-actions', files, { section: 'tb' }));
    const after = result.edits[0]!.after;
    assertParses(path, after);
    expect(after).toMatch(/<button onClick=\{\(\) => go\(\)\} data-action="Save" aria-label="Save">/);
    // Truncation class: `onClick={() = aria-label=…` (equals not followed by `>`).
    expect(after).not.toMatch(/onClick=\{\(\) =(?!>)/);
  });

  it('names through nested braces, template literals, and multi-line spreads', () => {
    const files: SourceFile[] = [
      {
        path,
        text: `<section id="tb">
  <button
    {...shared}
    onClick={() => { if (n > 0) save(); }}
    className={\`ratio > 1\`}
    data-action="Save"
  ><svg/></button>
</section>`,
      },
    ];
    const after = ok(run('name-toolbar-actions', files, { section: 'tb' })).edits[0]!.after;
    assertParses(path, after);
    expect(after).toContain('aria-label="Save"');
    expect(after).toContain('{...shared}');
    expect(after).toContain('className={`ratio > 1`}');
  });
});

describe('name-card-icon-buttons — JSX fixtures', () => {
  const path = 'containers/react/src/Cards.tsx';

  it('names a card "+" button with an arrow onClick', () => {
    const files: SourceFile[] = [
      {
        path,
        text: `<section id="s">
  <div className="card" data-card="Notes" data-adds="Note">
    <button className="add" data-icon="Add" onClick={() => open()}><svg/></button>
  </div>
</section>`,
      },
    ];
    const after = ok(run('name-card-icon-buttons', files, { section: 's' })).edits[0]!.after;
    assertParses(path, after);
    expect(after).toContain('aria-label="Add Note"');
    expect(after).toContain('onClick={() => open()}');
    expect(after).not.toMatch(/onClick=\{\(\) =(?!>)/);
  });
});

describe('insert-skip-link — JSX fixtures', () => {
  it('inserts before a header whose attributes hold `>`, and keeps main parseable', () => {
    const path = 'containers/react/src/App.tsx';
    const files: SourceFile[] = [
      {
        path,
        text: `<div className="wrap">
  <div className="headerContainer" onClick={() => focus()}>nav</div>
  <div id="main">main</div>
</div>`,
      },
    ];
    const after = ok(run('insert-skip-link', files, { nav: 'headerContainer', main: 'main' })).edits[0]!.after;
    assertParses(path, after);
    expect(after).toContain('href="#main"');
    expect(after).toContain('className="headerContainer"');
    expect(after).toMatch(/id="main"[^>]*role="main"/);
  });

  it('handles a styled main with a generic type argument', () => {
    const path = 'containers/react/src/App.tsx';
    const files: SourceFile[] = [
      {
        path,
        text: `export const App = () => (
  <div>
    <div className="headerContainer">nav</div>
    <StyledMain<Props> id="main">body</StyledMain>
  </div>
);`,
      },
    ];
    const after = ok(run('insert-skip-link', files, { nav: 'headerContainer', main: 'main' })).edits[0]!.after;
    assertParses(path, after);
    expect(after).toContain('<StyledMain<Props> id="main"');
    expect(after).toContain('role="main"');
  });
});

describe('hide-focusable-from-aria-hidden — removal half stays fixed on JSX', () => {
  it('does not take a sibling button out of tab order after a self-closing hidden span', () => {
    const path = 'containers/react/src/Hidden.tsx';
    const files: SourceFile[] = [
      {
        path,
        text: `<div aria-hidden="true"><span aria-hidden="true" /></div>
<button onClick={() => go()}>Visible</button>`,
      },
    ];
    // No focusable inside the hidden region → refuse / no change is fine; the
    // sibling must not be rewritten.
    const r = run('hide-focusable-from-aria-hidden', files, {});
    if (r.ok) {
      expect(r.edits[0]!.after).toContain('<button onClick={() => go()}>Visible</button>');
      expect(r.edits[0]!.after).not.toMatch(/Visible<\/button>.*tabindex/s);
    }
  });

  it('adds tabindex inside aria-hidden without truncating an arrow handler', () => {
    const path = 'containers/react/src/Hidden.tsx';
    const files: SourceFile[] = [
      {
        path,
        text: `<div aria-hidden="true"><button onClick={() => go()}>x</button></div>`,
      },
    ];
    const after = ok(run('hide-focusable-from-aria-hidden', files, {})).edits[0]!.after;
    assertParses(path, after);
    expect(after).toContain('onClick={() => go()}');
    expect(after).toContain('tabindex="-1"');
    expect(after).not.toMatch(/onClick=\{\(\) =(?!>)/);
  });
});

describe('post-transform re-parse guard', () => {
  it('refuses a deliberately corrupted .tsx after-text instead of emitting a patch', () => {
    // Reproduce the exact truncation class: setAttribute on a half-tag.
    const brokenTag = `<button onClick={() => go()}>`;
    const truncated = brokenTag.slice(0, brokenTag.indexOf('>') + 1); // up to first `>`
    // Simulate what the old regex captured: `<button onClick={() => go()>` wait —
    // the first `>` is inside `=>`. So the match is `<button onClick={() =>`.
    const oldMatch = `<button onClick={() =>`;
    expect(oldMatch).toBe(`<button onClick={() =>`);
    // setAttribute inserts before the last character of the "tag".
    const bogus = setAttribute(oldMatch + '>', 'aria-label', 'Save');
    expect(bogus.ok).toBe(true);
    if (!bogus.ok) return;
    // Character after insert is the `>` that sat inside the arrow.
    expect(bogus.tag).toMatch(/onClick=\{\(\) =/);

    const after = `<section id="tb">${bogus.tag} go()}>x</button></section>`;
    expect(checkScriptParses('x.tsx', after).ok).toBe(false);

    const refusal = refuseIfUnparseable([{ path: 'x.tsx', after }], 'test-corrupt');
    expect(refusal).not.toBeNull();
    expect(refusal!.kind).toBe('unparseable-output');

    const built = buildPatch({
      codemod: 'test-corrupt',
      specId: 'spec-test',
      edits: [{ path: 'x.tsx', before: '<section id="tb"><button onClick={() => go()}>x</button></section>', after }],
      changes: ['deliberately broken'],
      houseStyle: PLAIN_STYLE,
    });
    expect(built.ok).toBe(false);
    if (built.ok) return;
    expect(built.kind).toBe('unparseable-output');
    expect(built.reason).toContain('does not parse');
  });

  it('re-parses .html under the fatal-code policy (valid fragment passes)', () => {
    const after = `<button type="button">ok</button>`;
    expect(dispositionForPath('page.html')).toBe('parse');
    expect(checkScriptParses('page.html', after).ok).toBe(true);
    expect(refuseIfUnparseable([{ path: 'page.html', after }], 'html')).toBeNull();
  });

  it('re-parses .css with postcss (valid CSS accepted)', () => {
    const after = `:focus { outline: 2px solid blue; }`;
    expect(dispositionForPath('app.css')).toBe('parse');
    expect(checkScriptParses('app.css', after).ok).toBe(true);
    expect(refuseIfUnparseable([{ path: 'app.css', after }], 'css')).toBeNull();
  });

  it('accepts parseable TSX that a transform actually emits', () => {
    const after = `export const B = () => <button aria-label="Save" onClick={() => go()}/>;`;
    expect(checkScriptParses('B.tsx', after).ok).toBe(true);
    const sf = ts.createSourceFile('B.tsx', after, ts.ScriptTarget.Latest, true, ts.ScriptKind.TSX);
    expect(sf.statements.length).toBeGreaterThan(0);
  });

  it('fails closed on extensions with no verifying parser (.astro / .erb / .less)', () => {
    // .vue/.svelte/.scss are parsed now; .astro stays refused (sync compiler
    // does not surface diagnostics — see docs/history/sessions/2026-08-14-framework-parsers.md).
    const after = `<button onClick={() = aria-label="Save"> go()}>x</button>`;
    for (const path of ['Page.astro', 'theme.less', 'form.erb'] as const) {
      expect(dispositionForPath(path)).toBe('refuse');
      expect(checkScriptParses(path, after).ok).toBe(false);
      const refusal = refuseIfUnparseable([{ path, after }], 'test-unverifiable');
      expect(refusal).not.toBeNull();
      expect(refusal!.kind).toBe('unparseable-output');
      expect(refusal!.reason).toMatch(/cannot verify/i);
    }

    const built = buildPatch({
      codemod: 'test-unverifiable',
      specId: 'spec-test',
      edits: [{ path: 'form.erb', before: '<button>x</button>', after }],
      changes: ['would have been silent'],
      houseStyle: PLAIN_STYLE,
    });
    expect(built.ok).toBe(false);
    if (built.ok) return;
    expect(built.kind).toBe('unparseable-output');
    expect(built.reason).toMatch(/cannot verify/i);
  });
});
