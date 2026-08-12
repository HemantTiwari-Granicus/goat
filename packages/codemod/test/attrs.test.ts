import { describe, it, expect } from 'vitest';
import { getAttribute, idAttrSource, parseAttributes, removeAttribute, setAttribute } from '../src/html/attrs.js';
import { applyEdits, elementExtent, visibleText } from '../src/html/edit.js';
import { sectionWindow } from '../src/html/section.js';

/**
 * The primitives underneath every transform.
 *
 * CLAUDE.md, round 6: *"a duplicate attribute is silently discarded by the
 * parser, so a transform that appends `tabindex`/`role` to an element that
 * already has them reports a change it did not make — the DMSMVR-4196 shape that
 * shipped a false-PASS the first time."* Three transforms append attributes;
 * each used to guard it differently, and two of them only by accident of the
 * regex they happened to match with. The guard lives here now, once.
 */

describe('attributes', () => {
  it('parses quoted, single-quoted and bare attributes', () => {
    const attrs = parseAttributes(`<button class="add" data-icon='Add' disabled>`);
    expect(attrs.map((a) => [a.name, a.value])).toEqual([
      ['class', 'add'],
      ['data-icon', 'Add'],
      ['disabled', undefined],
    ]);
  });

  it('REFUSES to set an attribute that is already present', () => {
    const r = setAttribute(`<div id="main" role="region">`, 'role', 'main');
    expect(r.ok).toBe(false);
    if (!r.ok) expect(r.conflict.value).toBe('region');
  });

  it('is case-insensitive about the name, as HTML is', () => {
    expect(setAttribute(`<div ROLE="region">`, 'role', 'main').ok).toBe(false);
  });

  it('appends before the tag close, and handles a self-closing tag', () => {
    const r = setAttribute(`<img src="x.png" />`, 'alt', 'x');
    expect(r.ok && r.tag).toBe(`<img src="x.png" alt="x" />`);
  });

  it('escapes the value — an unescaped quote closes the attribute early', () => {
    const r = setAttribute(`<button>`, 'aria-label', 'Add "Note" & more');
    expect(r.ok && r.tag).toBe(`<button aria-label="Add &quot;Note&quot; &amp; more">`);
  });

  it('removes an attribute without leaving stray whitespace', () => {
    expect(removeAttribute(`<div aria-label="x">`, 'aria-label').tag).toBe(`<div>`);
    expect(removeAttribute(`<div class="a" aria-label="x" id="b">`, 'aria-label').tag).toBe(`<div class="a" id="b">`);
    expect(removeAttribute(`<div class="a">`, 'aria-label').removed).toBeUndefined();
  });

  it('matches id and NOT data-id', () => {
    // `\bid=` is the obvious spelling and it is wrong: `-` is a non-word
    // character, so the boundary sits happily inside `data-id=`. This test found
    // a live instance of it in `insert-skip-link`, which located a `data-id`
    // element and reported a fix against the wrong node.
    const p = new RegExp(idAttrSource('main'));
    expect(p.test('<div id="main">')).toBe(true);
    expect(p.test("<div id='main'>")).toBe(true);
    expect(p.test('<div data-id="main">')).toBe(false);
    expect(p.test('<div aria-controls-id="main">')).toBe(false);
  });

  it('escapes a literal dot in an id — a `.` in an id is legal HTML', () => {
    expect(new RegExp(idAttrSource('a.b')).test('<div id="axb">')).toBe(false);
    expect(new RegExp(idAttrSource('a.b')).test('<div id="a.b">')).toBe(true);
  });
});

describe('element extents and windows', () => {
  it('finds the MATCHING close tag, not the first one', () => {
    const html = `<section id="a"><section id="b">inner</section>tail</section>`;
    const w = sectionWindow(html, 'a');
    expect(w.ok && w.body).toContain('tail');
  });

  it('refuses an unclosed section rather than running on into the sibling', () => {
    const w = sectionWindow(`<section id="a"><div></section>`, 'b');
    expect(w.ok).toBe(false);
  });

  it('refuses a duplicate section id instead of taking the first', () => {
    const w = sectionWindow(`<section id="a">1</section><section id="a">2</section>`, 'a');
    expect(w.ok).toBe(false);
    if (!w.ok) expect(w.kind).toBe('ambiguous-target');
  });

  it('reads visible text through an icon, so an icon-only control reads as nameless', () => {
    expect(visibleText('<svg><path d="M1"/></svg>')).toBe('');
    expect(visibleText('<svg></svg> Restore ')).toBe('Restore');
    expect(visibleText('&nbsp;')).toBe('');
  });

  it('elementExtent counts nesting', () => {
    const html = `<button><span><button>x</button></span></button>`;
    const e = elementExtent(html, 'button', 0, 8);
    expect(e?.inner).toBe('<span><button>x</button></span>');
  });
});

describe('applyEdits', () => {
  it('applies right to left so earlier offsets stay valid', () => {
    const r = applyEdits('0123456789', [
      { start: 0, end: 2, replacement: 'AA-' },
      { start: 8, end: 10, replacement: '-ZZ' },
    ]);
    expect(r.ok && r.text).toBe('AA-234567-ZZ');
  });

  it('refuses two edits that overlap rather than letting one silently lose', () => {
    const r = applyEdits('0123456789', [
      { start: 0, end: 5, replacement: 'a' },
      { start: 3, end: 8, replacement: 'b' },
    ]);
    expect(r.ok).toBe(false);
  });
});
