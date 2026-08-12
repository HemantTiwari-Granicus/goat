import { describe, it, expect } from 'vitest';
import { checkScope, DEFAULT_DENIED_WRITE_PATHS, type Scope } from '../src/index.js';

/**
 * The write boundary, finally enforced.
 *
 * `schema.ts` has always said this is how "the agent may not edit the test that
 * defines its own success" becomes structural — and until now nothing read the
 * fields. The gap was not theoretical: a deterministic transform stripped an
 * `aria-label` from a section its ticket never mentioned and every gate stayed
 * green, because the oracle only inspects the subtree the assertions name.
 */

const scope = (over: Partial<Scope> = {}): Scope => ({
  allowedWritePaths: ['**/src/**', 'src/**'],
  deniedWritePaths: [...DEFAULT_DENIED_WRITE_PATHS],
  maxFilesChanged: 20,
  maxLinesChanged: 400,
  ...over,
});

const f = (path: string, linesChanged = 1) => ({ path, linesChanged });

describe('paths', () => {
  it('allows the target app source a real fix needs', () => {
    const r = checkScope(scope(), [
      f('containers/react/src/components/Button.tsx'),
      f('containers/shared/src/buttons/summaryRestore.ts'),
    ]);
    expect(r.ok).toBe(true);
  });

  it("refuses the verifier's own source, which the allow list would otherwise admit", () => {
    // `**/src/**` has to be broad enough for an unknown repo's layout, so the
    // deny list is the only thing keeping it out of this repo's own packages.
    const r = checkScope(scope(), [f('packages/a11y-verify/src/verdict.ts')]);
    expect(r.ok).toBe(false);
    expect(r.reasons[0]).toMatch(/denied/);
  });

  it('refuses node_modules, CI config and lockfiles', () => {
    for (const path of [
      'node_modules/zod/src/index.ts',
      '.github/workflows/ci.yml',
      'pnpm-lock.yaml',
      'eval/phase2/fix.mjs',
    ]) {
      expect(checkScope(scope(), [f(path)]).ok, path).toBe(false);
    }
  });

  it('refuses anything outside the allow list even when not explicitly denied', () => {
    const r = checkScope(scope(), [f('containers/react/public/index.html')]);
    expect(r.ok).toBe(false);
    expect(r.reasons[0]).toMatch(/outside/);
  });

  /**
   * A traversal segment could otherwise satisfy an allow glob by its literal
   * prefix while pointing somewhere else entirely — the boundary would be
   * checking a string rather than a location.
   */
  it('resolves traversal before matching, so a prefix cannot smuggle a path out', () => {
    const r = checkScope(scope(), [f('containers/react/src/../../../.github/workflows/ci.yml')]);
    expect(r.ok).toBe(false);
  });

  it('normalises ./ and backslashes', () => {
    expect(checkScope(scope(), [f('./containers/react/src/a.tsx')]).ok).toBe(true);
    expect(checkScope(scope(), [f('containers\\react\\src\\a.tsx')]).ok).toBe(true);
  });
});

describe('ceilings', () => {
  it('refuses a patch touching more files than the spec allows', () => {
    const files = Array.from({ length: 21 }, (_, i) => f(`containers/react/src/f${i}.tsx`));
    const r = checkScope(scope(), files);
    expect(r.ok).toBe(false);
    expect(r.reasons.join(' ')).toMatch(/touches 21 files/);
  });

  it('refuses a patch changing more lines than the spec allows', () => {
    const r = checkScope(scope(), [f('containers/react/src/a.tsx', 401)]);
    expect(r.ok).toBe(false);
    expect(r.reasons.join(' ')).toMatch(/401 lines/);
  });

  it('reports every dimension at once rather than one per run', () => {
    // Otherwise the fixer discovers the limits one iteration at a time.
    const files = [f('packages/gate0/src/x.ts', 500), f('nope/y.ts', 1)];
    const r = checkScope(scope({ maxFilesChanged: 1 }), files);
    expect(r.violations.length).toBeGreaterThanOrEqual(3);
  });
});
