import { describe, it, expect } from 'vitest';
import { measureHouseStyle, nameEmission } from '../src/house-style.js';
import type { SourceFile } from '../src/types.js';

/**
 * House style is the failure the oracle structurally cannot see.
 *
 * Both forms compute the same accessible name, so every gate is green either
 * way and the PR is rejected in review anyway (ROADMAP §5). The instruction is
 * "count existing usages, follow the majority" — and the half that matters is
 * the corollary: **if you cannot measure it, do not guess.**
 */

const f = (text: string, path = 'a.tsx'): SourceFile => ({ path, text });

describe('measureHouseStyle', () => {
  it('follows the majority when one form clearly wins', () => {
    const style = measureHouseStyle([f('aria-label="a" aria-label="b" aria-label="c"'), f('<VisuallyHidden>x</VisuallyHidden>')]);
    expect(style.mechanism).toBe('aria-label');
    expect(style.measured).toBe(true);
    expect(style.counts).toEqual({ ariaLabel: 3, visuallyHidden: 1 });
  });

  it('follows the majority the other way, and carries the repo\'s own spelling', () => {
    const style = measureHouseStyle([
      f('<ScreenReaderOnly>a</ScreenReaderOnly><ScreenReaderOnly>b</ScreenReaderOnly>'),
      f('aria-label="only one"'),
    ]);
    expect(style.mechanism).toBe('visually-hidden');
    expect(style.token).toEqual({ kind: 'component', name: 'ScreenReaderOnly' });
    expect(nameEmission(style, 'Add Note')).toEqual({
      kind: 'child',
      markup: '<ScreenReaderOnly>Add Note</ScreenReaderOnly>',
    });
  });

  it('recognises the class-based spelling too', () => {
    const style = measureHouseStyle([f('<span className="sr-only">a</span><span class="sr-only">b</span>')]);
    expect(style.mechanism).toBe('visually-hidden');
    expect(nameEmission(style, 'Restore')).toEqual({ kind: 'child', markup: '<span class="sr-only">Restore</span>' });
  });

  it('emits the plain form AND SAYS SO when there is no evidence at all', () => {
    const style = measureHouseStyle([f('<div>nothing to go on</div>')]);
    expect(style.mechanism).toBe('aria-label');
    expect(style.measured).toBe(false);
    expect(style.note).toContain('could not be measured');
    expect(style.note).toContain('need reworking in review');
  });

  it('treats a TIE as unmeasured — a repo mid-migration is the worst one to guess about', () => {
    const style = measureHouseStyle([f('aria-label="a" aria-label="b"'), f('<VisuallyHidden>x</VisuallyHidden><VisuallyHidden>y</VisuallyHidden>')]);
    expect(style.mechanism).toBe('aria-label');
    expect(style.measured).toBe(false);
    expect(style.note).toContain('not a majority');
  });

  it('falls back when visually-hidden wins but its SPELLING is ambiguous', () => {
    const style = measureHouseStyle([f('<VisuallyHidden>a</VisuallyHidden><SrOnly>b</SrOnly>')]);
    expect(style.mechanism).toBe('aria-label');
    expect(style.measured).toBe(false);
    expect(style.note).toContain('equally common');
  });

  it('does not count an import or a styled-component definition as a usage', () => {
    const style = measureHouseStyle([f("import VisuallyHidden from './VisuallyHidden';\nconst VisuallyHidden = styled.span``;")]);
    expect(style.counts.visuallyHidden).toBe(0);
  });

  it('is independent of file order', () => {
    const files = [f('<VisuallyHidden>a</VisuallyHidden>', 'b.tsx'), f('aria-label="x"', 'a.tsx')];
    expect(measureHouseStyle(files)).toEqual(measureHouseStyle([...files].reverse()));
  });
});
