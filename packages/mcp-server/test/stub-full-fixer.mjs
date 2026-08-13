/**
 * A fixer module supplying all three fixer-side dependencies.
 *
 * The runner injects `fix`, `applyPatch` and `findTestReferences` separately —
 * `fix` returns data, `checkScope` runs on it, and only `applyPatch` touches
 * disk. This module exists to prove all three are forwarded when present.
 */
export const fix = () => ({ ok: false, reason: 'stub: no transform' });
export const applyPatch = () => ({ ok: true, files: [] });
export const findTestReferences = () => [];
