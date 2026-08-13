import { describe, it, expect } from 'vitest';
import { TRANSFORMS, type TransformResult } from '../src/transforms/index.js';
import { measureHouseStyle } from '../src/house-style.js';
import type { HouseStyle, Refusal, SourceFile } from '../src/types.js';

/**
 * Phase 4 batch 2 — the five transforms verified end to end by
 * `eval/phase4/verify-transforms.mjs` against the W3C ACT corpus.
 *
 * That harness is the real proof: it runs the shipped oracle over markup the
 * ACT maintainers labelled `failed` and requires FAIL to become PASS. These
 * tests exist for what a browser check cannot see cheaply — the refusal paths,
 * the "reported a change it did not make" direction, and the cases the corpus
 * has no fixture for. Round 6's lesson holds: a transform that refuses too much
 * costs an escalation, and a transform that over-claims costs the trust
 * everything downstream runs on.
 */

const html = (body: string): SourceFile[] => [{ path: 'containers/app/page.html', text: body }];

function run(name: string, files: readonly SourceFile[], params: Record<string, string> = {}, style?: HouseStyle): TransformResult {
  const transform = TRANSFORMS[name];
  if (!transform) throw new Error(`no transform ${name}`);
  return transform({ files, params, houseStyle: style ?? measureHouseStyle(files) });
}

const ok = (r: TransformResult) => {
  if (!r.ok) throw new Error(`expected a patch, got ${r.kind}: ${r.reason}`);
  return r;
};
const refused = (r: TransformResult): Refusal => {
  if (r.ok) throw new Error(`expected a refusal, got changes: ${r.changes.join(' | ')}`);
  return r;
};
const after = (r: TransformResult): string => ok(r).edits[0]!.after;

describe('strip-invalid-role', () => {
  it('removes a role that names nothing', () => {
    const r = run('strip-invalid-role', html('<span role="lnik">ACT</span>'));
    expect(after(r)).toBe('<span>ACT</span>');
    expect(ok(r).attributeChanges[0]).toMatchObject({ op: 'remove', name: 'role', value: 'lnik' });
  });

  it('keeps a role list that still resolves — the fallback is the whole point', () => {
    // `role` is a fallback list: the first token naming a real role wins, so
    // this element IS a button and removing the attribute would delete live
    // semantics. Reading the rule as "the whole string must be a role" is the
    // obvious mistake and it is destructive.
    const r = run('strip-invalid-role', html('<span role="lnik button">Go</span>'));
    expect(refused(r).kind).toBe('target-not-found');
    expect(refused(r).evidence.join(' ')).toContain('"button" is a real role');
  });

  it('removes a list where no token resolves', () => {
    const r = run('strip-invalid-role', html('<span role="bibliographic-reference lnik">x</span>'));
    expect(after(r)).toBe('<span>x</span>');
  });

  it('is case-insensitive about role names, as HTML is', () => {
    const r = run('strip-invalid-role', html('<div role="BUTTON">x</div>'));
    expect(refused(r).kind).toBe('target-not-found');
  });

  it('removes an abstract role — not a valid author value', () => {
    const r = run('strip-invalid-role', html('<div role="widget">x</div>'));
    expect(after(r)).toBe('<div>x</div>');
  });

  it('refuses rather than reporting a change when every role is valid', () => {
    const r = run('strip-invalid-role', html('<div role="button">x</div><div role="none">y</div>'));
    expect(refused(r).kind).toBe('target-not-found');
  });
});

describe('strip-undefined-aria-attrs', () => {
  it('removes an aria-* attribute WAI-ARIA does not define', () => {
    const r = run('strip-undefined-aria-attrs', html('<li role="menuitemcheckbox" aria-not-checked="true">x</li>'));
    expect(after(r)).toBe('<li role="menuitemcheckbox">x</li>');
  });

  it('never repairs a near-miss, because the obvious rename inverts the meaning', () => {
    // `aria-not-checked="true"` means `aria-checked="false"`. A rename to the
    // nearest real attribute would silently invert the control's state — the
    // DMSMVR-5192 lesson arriving through an attribute name.
    const r = run('strip-undefined-aria-attrs', html('<li aria-not-checked="true">x</li>'));
    expect(after(r)).not.toContain('aria-checked');
    expect(ok(r).changes.join(' ')).toContain('inert');
  });

  it('removes several bad attributes from one element in a single rewrite', () => {
    // Two edits over the same tag would overlap, and `applyEdits` refuses an
    // overlap rather than silently dropping one.
    const r = run('strip-undefined-aria-attrs', html('<div aria-labelled="a" aria-foo="b" aria-label="keep">x</div>'));
    expect(after(r)).toBe('<div aria-label="keep">x</div>');
    expect(ok(r).attributeChanges).toHaveLength(2);
  });

  it('leaves every defined attribute alone', () => {
    const r = run('strip-undefined-aria-attrs', html('<div aria-label="a" aria-hidden="true" aria-live="polite">x</div>'));
    expect(refused(r).kind).toBe('target-not-found');
  });

  it('records a bare attribute with an empty value rather than dropping it from the log', () => {
    const r = run('strip-undefined-aria-attrs', html('<div aria-bogus>x</div>'));
    expect(after(r)).toBe('<div>x</div>');
    expect(ok(r).attributeChanges[0]).toMatchObject({ name: 'aria-bogus', value: '' });
  });
});

describe('allow-viewport-zoom', () => {
  it('drops user-scalable=no', () => {
    const r = run('allow-viewport-zoom', html('<meta name="viewport" content="user-scalable=no" />'));
    expect(after(r)).toBe('<meta name="viewport" />');
  });

  it('keeps every other token, in order', () => {
    const r = run('allow-viewport-zoom', html('<meta name="viewport" content="user-scalable=yes, initial-scale=0.8, maximum-scale=1.5" />'));
    expect(after(r)).toBe('<meta name="viewport" content="user-scalable=yes, initial-scale=0.8" />');
  });

  it('keeps a maximum-scale that already allows 200%', () => {
    const r = run('allow-viewport-zoom', html('<meta name="viewport" content="width=device-width, maximum-scale=5" />'));
    expect(refused(r).kind).toBe('target-not-found');
  });

  it('drops a maximum-scale that does not parse — the corpus proves it is a failure', () => {
    // `maximum-scale=yes` (ACT 94bfda6a…) is labelled `failed` and our oracle
    // reproduced it. The first cut kept it, reasoning that an unparseable value
    // is ignored and therefore harmless. It is not: the limit becomes whatever
    // the engine makes of it, which is not 2.
    const r = run('allow-viewport-zoom', html('<meta name="viewport" content="maximum-scale=yes" />'));
    expect(after(r)).toBe('<meta name="viewport" />');
  });

  it('ignores meta elements that are not the viewport', () => {
    const r = run('allow-viewport-zoom', html('<meta name="description" content="user-scalable=no" />'));
    expect(refused(r).kind).toBe('target-not-found');
  });
});

describe('set-html-lang', () => {
  it('adds lang from the supplied configuration', () => {
    const r = run('set-html-lang', html('<html></html>'), { lang: 'en' });
    expect(after(r)).toBe('<html lang="en"></html>');
  });

  it('replaces an empty lang, which is the failure rather than a decision', () => {
    const r = run('set-html-lang', html('<html lang=" "></html>'), { lang: 'en-GB' });
    expect(after(r)).toBe('<html lang="en-GB"></html>');
    expect(ok(r).attributeChanges[0]).toMatchObject({ op: 'modify', value: ' ', newValue: 'en-GB' });
  });

  it('takes the language from xml:lang when no param is given — a stated value, not a guess', () => {
    const r = run('set-html-lang', html('<html xml:lang="fr"></html>'));
    expect(after(r)).toBe('<html xml:lang="fr" lang="fr"></html>');
    expect(ok(r).notes.join(' ')).toContain('xml:lang');
  });

  it('refuses when nothing states the language — it is never inferred from body text', () => {
    // Detecting a language from page copy is the fatal output PHASE3 §4 names:
    // confident, plausible, unreviewable, and wrong for exactly the users who
    // depend on it.
    const r = run('set-html-lang', html('<html><body><p>Bonjour le monde</p></body></html>'));
    expect(refused(r).kind).toBe('signal-missing');
  });

  it('never overwrites a language the author stated', () => {
    const r = run('set-html-lang', html('<html lang="de"></html>'), { lang: 'en' });
    expect(refused(r).kind).toBe('existing-behaviour');
  });

  it('refuses a malformed tag rather than writing one that fails the same rule', () => {
    const r = run('set-html-lang', html('<html></html>'), { lang: 'not a language!' });
    expect(refused(r).kind).toBe('signal-missing');
  });
});

describe('hide-focusable-from-aria-hidden', () => {
  it('takes a link inside aria-hidden out of the tab order', () => {
    const r = run('hide-focusable-from-aria-hidden', html('<div aria-hidden="true"><a href="/">L</a></div>'));
    expect(after(r)).toBe('<div aria-hidden="true"><a href="/" tabindex="-1">L</a></div>');
  });

  it('replaces a positive tabindex on the hidden element itself', () => {
    const r = run('hide-focusable-from-aria-hidden', html('<p tabindex="0" aria-hidden="true">x</p>'));
    expect(after(r)).toBe('<p aria-hidden="true" tabindex="-1">x</p>');
  });

  it('still fixes a descendant under aria-hidden="false" — false does not un-hide', () => {
    // `aria-hidden` inherits and there is no way to escape a hidden subtree from
    // inside it. Reading the inner `false` as an exemption leaves ACT case
    // 2749b82a… failing.
    const r = run('hide-focusable-from-aria-hidden', html('<div aria-hidden="true"><div aria-hidden="false"><button>B</button></div></div>'));
    expect(after(r)).toContain('<button tabindex="-1">B</button>');
  });

  it('does not touch an anchor without href — it was never focusable', () => {
    const r = run('hide-focusable-from-aria-hidden', html('<div aria-hidden="true"><a>not a link</a></div>'));
    expect(refused(r).kind).toBe('target-not-found');
  });

  it('leaves a disabled control alone — a tabindex there fixes nothing', () => {
    const r = run('hide-focusable-from-aria-hidden', html('<div aria-hidden="true"><button disabled>B</button></div>'));
    expect(refused(r).kind).toBe('target-not-found');
  });

  it('leaves content outside the hidden subtree in the tab order', () => {
    const r = run('hide-focusable-from-aria-hidden', html('<div aria-hidden="true"><a href="/">in</a></div><a href="/">out</a>'));
    expect(after(r)).toBe('<div aria-hidden="true"><a href="/" tabindex="-1">in</a></div><a href="/">out</a>');
  });

  it('rewrites an element under two nested hidden containers exactly once', () => {
    // One edit per tag. An edit per (container, descendant) pair would overlap,
    // and `applyEdits` refuses an overlap rather than discarding one silently.
    const r = run('hide-focusable-from-aria-hidden', html('<div aria-hidden="true"><section aria-hidden="true"><button>B</button></section></div>'));
    expect(after(r)).toContain('<button tabindex="-1">B</button>');
    expect(ok(r).attributeChanges).toHaveLength(1);
  });

  it('does not claim a change on an element already out of the tab order', () => {
    const r = run('hide-focusable-from-aria-hidden', html('<div aria-hidden="true"><button tabindex="-1">B</button></div>'));
    expect(refused(r).kind).toBe('target-not-found');
  });
});

describe('the registry', () => {
  it('exposes all eleven transforms', () => {
    expect(Object.keys(TRANSFORMS)).toHaveLength(11);
  });
});
