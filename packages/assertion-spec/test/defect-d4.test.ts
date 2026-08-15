import { describe, it, expect } from 'vitest';
import { parseSpec, withSpecId, SpecValidationError, type AssertionSpec } from '../src/index.js';

/**
 * docs/defects.md **D4**, first half — `expectPhrases: z.array(z.string().min(1))`
 * accepted `' '`.
 *
 * G3 normalises before matching, so `' '` became `''`, and an empty needle
 * matches an empty announcement segment: **an assertion that cannot fail.**
 * This is the same validator-vs-consumer disagreement round 7 fixed for
 * selectors, where `min(1)` accepted a whitespace string that `rules.ts`
 * treated as absent.
 *
 * The rule is stated in the vocabulary the consumer actually uses. G3 matches
 * whole comma-delimited SEGMENTS, so the validator rejects any phrase with a
 * segment that is empty after trimming — not merely a phrase that is blank as
 * a whole, which would still admit `'Ada, , Lovelace'` and `','`.
 */

const base: Omit<AssertionSpec, 'specId'> = {
  specVersion: 1,
  ticket: { key: 'D4-1', url: 'https://tracker.example.com/D4-1', title: 'announcement', body: '' },
  criterion: { wcagSc: '4.1.2', level: 'A' },
  substrate: {
    kind: 'component',
    harnessUrl: 'http://localhost:6006/iframe.html?id=nav--default',
    component: 'Nav',
    fixture: 'default',
  },
  target: { selector: 'nav' },
  assertions: [{ kind: 'announcement', id: 'a1', steps: [], expectPhrases: ['navigation, Primary'] }],
  scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 60 },
};

const withPhrases = (phrases: string[]) =>
  withSpecId({
    ...base,
    assertions: [{ kind: 'announcement', id: 'a1', steps: [], expectPhrases: phrases }],
  });

describe('expectPhrases must agree with the gate about "empty"', () => {
  it('accepts an ordinary phrase, including one spanning several segments', () => {
    expect(() => parseSpec(withPhrases(['navigation, Primary']))).not.toThrow();
    expect(() => parseSpec(withPhrases(['Smith, John', 'not checked']))).not.toThrow();
  });

  it('rejects a whitespace-only phrase — the assertion that cannot fail', () => {
    expect(() => parseSpec(withPhrases([' ']))).toThrow(SpecValidationError);
    expect(() => parseSpec(withPhrases([' ']))).toThrow(/whitespace/);
  });

  it('rejects an empty phrase', () => {
    expect(() => parseSpec(withPhrases(['']))).toThrow(/whitespace/);
  });

  it('rejects a blank segment inside an otherwise real phrase', () => {
    // `'Ada, , Lovelace'` is what `${first}, ${middle}, ${last}` produces with
    // no middle name. Its empty segment asserts nothing, so the phrase claims
    // more than it checks.
    expect(() => parseSpec(withPhrases(['Ada, , Lovelace']))).toThrow(/whitespace/);
    expect(() => parseSpec(withPhrases([',']))).toThrow(/whitespace/);
    expect(() => parseSpec(withPhrases(['button,']))).toThrow(/whitespace/);
  });

  it('rejects the blank phrase even when a real one accompanies it', () => {
    // One vacuous entry in a list is still an assertion nobody can fail.
    expect(() => parseSpec(withPhrases(['navigation', ' ']))).toThrow(/whitespace/);
  });

  it('still rejects an empty phrase list', () => {
    expect(() => parseSpec(withPhrases([]))).toThrow(SpecValidationError);
  });
});
