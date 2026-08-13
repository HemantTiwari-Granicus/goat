import { describe, expect, it } from 'vitest';
import { assertBranchNameSafe, deriveBranchName, ruleSlug } from '../src/branch-name.js';
import { BranchNameError } from '../src/errors.js';

describe('ruleSlug', () => {
  it('strips the namespace prefix', () => {
    expect(ruleSlug('act:97a4e1')).toBe('97a4e1');
    expect(ruleSlug('pattern:generic-wrapper-has-no-aria-label')).toBe('generic-wrapper-has-no-aria-label');
  });

  it('takes the segment after the LAST colon', () => {
    expect(ruleSlug('act:foo:bar')).toBe('bar');
  });

  it('is the whole string when there is no colon', () => {
    expect(ruleSlug('nocolon')).toBe('nocolon');
  });
});

describe('deriveBranchName — the brief\'s own example', () => {
  it('matches wcag/DMSMVR-4569-97a4e1 exactly', () => {
    expect(deriveBranchName('DMSMVR-4569', 'act:97a4e1')).toBe('wcag/DMSMVR-4569-97a4e1');
  });

  it('is deterministic: same inputs, same output, every time', () => {
    const a = deriveBranchName('DMSMVR-4913', 'act:97a4e1');
    const b = deriveBranchName('DMSMVR-4913', 'act:97a4e1');
    expect(a).toBe(b);
  });

  it('does not depend on specId or any other run-varying input (only ticket key + rule)', () => {
    // Same call signature twice, nothing time- or run-dependent to feed it.
    expect(deriveBranchName('DMSMVR-4209', 'pattern:generic-wrapper-has-no-aria-label')).toBe(
      'wcag/DMSMVR-4209-generic-wrapper-has-no-aria-label',
    );
  });

  it('sanitises spaces and slashes in the ticket key, without adding a THIRD ref segment', () => {
    const name = deriveBranchName('DMSMVR 4569/x', 'act:97a4e1');
    expect(name.startsWith('wcag/')).toBe(true);
    const rest = name.slice('wcag/'.length);
    expect(rest).not.toMatch(/[\s/]/);
    expect(name.split('/')).toHaveLength(2);
  });

  it('sanitises git-forbidden characters (~^:?*[\\)', () => {
    const name = deriveBranchName('DMS~V^R:4?5*6[9\\', 'act:97a4e1');
    assertBranchNameSafe(name); // must not throw
    expect(name).not.toMatch(/[~^:?*[\\]/);
  });

  it('collapses ".." so a traversal-shaped key cannot smuggle one into the ref', () => {
    const name = deriveBranchName('DMSMVR..4569', 'act:97a4e1');
    expect(name).not.toContain('..');
  });

  it('guards Windows-reserved device names in either half', () => {
    expect(deriveBranchName('CON', 'act:97a4e1')).toBe('wcag/CON-ref-97a4e1');
    expect(deriveBranchName('DMSMVR-1', 'pattern:NUL')).toBe('wcag/DMSMVR-1-NUL-ref');
    expect(deriveBranchName('com1', 'act:97a4e1')).toBe('wcag/com1-ref-97a4e1');
  });

  it('refuses when the ticket key sanitises to nothing', () => {
    expect(() => deriveBranchName('...', 'act:97a4e1')).toThrow(BranchNameError);
    expect(() => deriveBranchName('~~~', 'act:97a4e1')).toThrow(BranchNameError);
  });

  it('refuses when the rule key sanitises to nothing', () => {
    expect(() => deriveBranchName('DMSMVR-1', 'act:')).toThrow(BranchNameError);
  });

  it('strips a trailing dot rather than leaving one on the ref', () => {
    const name = deriveBranchName('DMSMVR-4569.', 'act:97a4e1');
    for (const seg of name.split('/')) expect(seg.endsWith('.')).toBe(false);
  });

  it('refuses a name that would end in .lock — git\'s own lock-file suffix', () => {
    // The rule half legitimately ends up spelling '...lock' here (from
    // 'act:97a4e1.lock' — an adversarial but not impossible compileKey), and
    // assertBranchNameSafe inside deriveBranchName must catch it rather than
    // handing git checkout -b a ref name git itself would refuse anyway.
    expect(() => deriveBranchName('DMSMVR-4569', 'act:97a4e1.lock')).toThrow(BranchNameError);
  });

  it('strips control characters', () => {
    const name = deriveBranchName('DMSMVR\x00\x1f-4569', 'act:97a4e1');
    // eslint-disable-next-line no-control-regex
    expect(name).not.toMatch(/[\x00-\x1f\x7f]/);
  });

  it('produces two ref segments only ("wcag" and the joined key-rule), never more', () => {
    const name = deriveBranchName('a/b/c', 'act:97a4e1');
    expect(name.split('/')).toHaveLength(2);
    expect(name.split('/')[0]).toBe('wcag');
  });
});

describe('assertBranchNameSafe', () => {
  it('accepts a normal derived name', () => {
    expect(() => assertBranchNameSafe('wcag/DMSMVR-4569-97a4e1')).not.toThrow();
  });

  it.each([
    'wcag/has space',
    'wcag/has~tilde',
    'wcag/has^caret',
    'wcag/has:colon',
    'wcag/has?question',
    'wcag/has*star',
    'wcag/has[bracket',
    'wcag/has\\backslash',
    'wcag/double..dot',
    'wcag/.leading-dot',
    'wcag/-leading-dash',
    'wcag/trailing-dot.',
    'wcag/trailing.lock',
    'wcag/has@{at',
    '',
  ])('rejects %j', (bad) => {
    expect(() => assertBranchNameSafe(bad)).toThrow(BranchNameError);
  });
});
