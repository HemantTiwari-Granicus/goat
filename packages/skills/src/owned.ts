/**
 * Classes the deterministic transforms already own. A skill for these is dead
 * weight (LEARNING.md §4): labels, names, lang, viewport. The loader refuses
 * to inject for these keys even if a file lists them in `appliesTo`.
 */
export const CODEMOD_OWNED_KEYS: ReadonlySet<string> = new Set([
  // Names / labels
  'act:97a4e1',
  'act:c487ae',
  'act:e086e5',
  'act:23a2a8',
  'act:59796f',
  'act:cae760',
  'act:m6b1q3',
  'act:ffd0e9',
  'pattern:generic-wrapper-has-no-aria-label',
  // Lang
  'act:b5c3f8',
  'act:bf051a',
  // Viewport
  'act:b4f0c3',
]);

export function isCodemodOwnedKey(ruleKey: string): boolean {
  return CODEMOD_OWNED_KEYS.has(ruleKey);
}
