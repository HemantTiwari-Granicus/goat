import { describe, expect, it } from 'vitest';
import { classifyEndings, findLineEndingChurn } from '../../../scripts/diff-hygiene/line-endings.mjs';

const bytes = (s) => Buffer.from(s, 'utf8');

describe('classifyEndings', () => {
  it('reads a CRLF file as crlf', () => {
    expect(classifyEndings(bytes('a\r\nb\r\n'))).toBe('crlf');
  });

  it('reads an LF file as lf', () => {
    expect(classifyEndings(bytes('a\nb\n'))).toBe('lf');
  });

  it('reads a file with both as mixed', () => {
    expect(classifyEndings(bytes('a\r\nb\n'))).toBe('mixed');
  });

  it('reads a single-line file with no newline as none', () => {
    expect(classifyEndings(bytes('a'))).toBe('none');
  });

  it('does not read a lone CR as a line ending', () => {
    // Classic Mac endings are not something this repo produces, and treating
    // them as LF would report churn on a file nobody changed.
    expect(classifyEndings(bytes('a\rb'))).toBe('none');
  });
});

describe('findLineEndingChurn', () => {
  it('reports CRLF stripped to LF', () => {
    const { findings } = findLineEndingChurn([{ path: 'a.ts', base: 'crlf', head: 'lf' }]);
    expect(findings).toEqual([{ path: 'a.ts', from: 'crlf', to: 'lf' }]);
  });

  it('reports LF converted to CRLF — the other direction is a finding too', () => {
    const { findings } = findLineEndingChurn([{ path: 'a.ts', base: 'lf', head: 'crlf' }]);
    expect(findings).toEqual([{ path: 'a.ts', from: 'lf', to: 'crlf' }]);
  });

  it('reports a file the branch made mixed', () => {
    const { findings } = findLineEndingChurn([{ path: 'a.ts', base: 'crlf', head: 'mixed' }]);
    expect(findings).toEqual([{ path: 'a.ts', from: 'crlf', to: 'mixed' }]);
  });

  it('says nothing about a file whose endings did not change', () => {
    const { findings } = findLineEndingChurn([
      { path: 'a.ts', base: 'crlf', head: 'crlf' },
      { path: 'b.ts', base: 'lf', head: 'lf' },
    ]);
    expect(findings).toEqual([]);
  });

  it('does not blame a file the branch added', () => {
    const { findings } = findLineEndingChurn([{ path: 'new.ts', base: 'none', head: 'lf' }]);
    expect(findings).toEqual([]);
  });

  it('declares an already-mixed base undecidable rather than picking a side', () => {
    const { findings, undecidable } = findLineEndingChurn([{ path: 'a.ts', base: 'mixed', head: 'lf' }]);
    expect(findings).toEqual([]);
    expect(undecidable).toEqual([
      { path: 'a.ts', reason: 'the base version already mixes CRLF and LF, so there is no single correct ending to restore' },
    ]);
  });

  it('reproduces the measured MOS-1850 shape: ten files, all crlf -> lf', () => {
    const files = Array.from({ length: 10 }, (_, i) => ({ path: `f${i}.tsx`, base: 'crlf', head: 'lf' }));
    files.push({ path: 'already-lf.tsx', base: 'lf', head: 'lf' });
    const { findings } = findLineEndingChurn(files);
    expect(findings).toHaveLength(10);
    expect(findings.every((f) => f.from === 'crlf' && f.to === 'lf')).toBe(true);
  });
});
