import { describe, expect, it } from 'vitest';
import { looksLikeDisabledCode, readComment, scanComments } from '../../../scripts/diff-hygiene/comments.mjs';

describe('readComment', () => {
  it('reads a line comment', () => {
    expect(readComment('  // hello')).toEqual({ isComment: true, body: 'hello' });
  });

  it('reads a block-comment opener, body line and closer', () => {
    expect(readComment('/** doc').isComment).toBe(true);
    expect(readComment(' * more').isComment).toBe(true);
    expect(readComment(' */').isComment).toBe(true);
  });

  it('does not read a URL in code as a comment', () => {
    expect(readComment('const u = "https://example.com";').isComment).toBe(false);
  });
});

describe('looksLikeDisabledCode', () => {
  for (const [label, body] of [
    ['an assignment', 'foo = bar'],
    ['a keyword line', 'const x = 1;'],
    ['a call', 'doThing(a, b);'],
    ['a JSX open tag', '<Component prop={1}>'],
    ['a JSX close tag', '</div>'],
    ['a closing bracket run', '});'],
    ['an object entry', 'buttons: [{ label: "x" }],'],
  ]) {
    it(`flags ${label}`, () => {
      expect(looksLikeDisabledCode(body)).toBe(true);
    });
  }

  for (const [label, body] of [
    ['plain prose', 'This is why the popper stays mounted.'],
    ['prose naming a symbol', 'aria-label wins over the visible label here.'],
    ['a heading', 'Root cause'],
    ['an empty body', '   '],
    ['prose ending in a bracket-ish word', 'see the note in Checkbox (below)'],
  ]) {
    it(`does not flag ${label}`, () => {
      expect(looksLikeDisabledCode(body)).toBe(false);
    });
  }
});

describe('scanComments', () => {
  const lines = (...ls) => ls.map((line) => ({ path: 'a.tsx', line }));

  it('counts added comment lines and holds them under the threshold', () => {
    const r = scanComments(lines('// one', 'const x = 1;', '// two'), { commentWarnAt: 8 });
    expect(r.commentLines).toHaveLength(2);
    expect(r.overThreshold).toBe(false);
  });

  it('warns above the threshold', () => {
    const r = scanComments(lines('// a', '// b', '// c'), { commentWarnAt: 2 });
    expect(r.overThreshold).toBe(true);
  });

  it('treats a threshold of 0 as "warn on any comment", not as unset', () => {
    // `?? 0` vs `|| 0`: the strictest setting must not silently become the
    // default. This is the repo's recurring "optional, with a safe-looking
    // default" shape, so it gets its own test.
    const r = scanComments(lines('// a'), { commentWarnAt: 0 });
    expect(r.warnAt).toBe(0);
    expect(r.overThreshold).toBe(true);
  });

  it('defaults the threshold when none is given', () => {
    expect(scanComments(lines('// a')).warnAt).toBe(8);
  });

  it('separates disabled-looking code from ordinary comments', () => {
    const r = scanComments(lines('// this explains the fix', '// doThing(a);'));
    expect(r.commentLines).toHaveLength(2);
    expect(r.disabledCode).toEqual([{ path: 'a.tsx', line: '// doThing(a);' }]);
  });

  it('finds nothing in a diff with no comments', () => {
    const r = scanComments(lines('const x = 1;', 'return x;'));
    expect(r.commentLines).toEqual([]);
    expect(r.disabledCode).toEqual([]);
    expect(r.overThreshold).toBe(false);
  });
});
