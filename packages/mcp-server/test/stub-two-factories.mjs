/**
 * A module exporting both factory names, as `@wcag-bot/codemod` does.
 *
 * `createFixer` is the runner-shaped one; `createCodemodFixer` returns an object
 * whose `fix` takes an entirely different request. Probing in the wrong order
 * injects a fixer that refuses everything it is given, so the order is pinned.
 */
export const createFixer = () => () => ({ ok: false, reason: 'runner-shaped' });
export const createCodemodFixer = () => ({
  name: 'wrong-shape',
  codemods: [],
  fix: () => ({ ok: false, reason: 'codemod-shaped' }),
});
