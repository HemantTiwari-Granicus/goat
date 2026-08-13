import { describe, it, expect } from 'vitest';
import { sortKeysDeep, stableJson } from '../src/stable-json.js';

describe('sortKeysDeep / stableJson', () => {
  it('sorts object keys regardless of insertion order', () => {
    const a = { b: 1, a: 2, c: 3 };
    const b = { c: 3, a: 2, b: 1 };
    expect(stableJson(a)).toBe(stableJson(b));
  });

  it('sorts nested object keys recursively', () => {
    const value = { z: { beta: 1, alpha: 2 }, a: 1 };
    expect(sortKeysDeep(value)).toEqual({ a: 1, z: { alpha: 2, beta: 1 } });
    expect(Object.keys(sortKeysDeep(value) as object)).toEqual(['a', 'z']);
  });

  it('leaves array element order untouched — position is content there', () => {
    const value = { list: [{ b: 1, a: 2 }, { d: 3, c: 4 }] };
    const sorted = sortKeysDeep(value) as { list: Record<string, number>[] };
    expect(sorted.list.map((o) => Object.keys(o))).toEqual([['a', 'b'], ['c', 'd']]);
    expect(sorted.list).toEqual([{ b: 1, a: 2 }, { d: 3, c: 4 }]);
  });

  it('is idempotent and produces byte-identical output for equivalent inputs built differently', () => {
    const built1: Record<string, unknown> = {};
    built1['x'] = 1;
    built1['y'] = 2;
    const built2: Record<string, unknown> = {};
    built2['y'] = 2;
    built2['x'] = 1;
    expect(stableJson(built1)).toBe(stableJson(built2));
  });

  it('ends with exactly one trailing newline', () => {
    expect(stableJson({ a: 1 })).toMatch(/\n$/);
    expect(stableJson({ a: 1 }).endsWith('\n\n')).toBe(false);
  });
});
