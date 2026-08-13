/**
 * The deliverable is loadable through the seam that already exists.
 *
 * Not asserted by reading `commands.ts` — **executed**, through
 * `@wcag-bot/mcp-server`'s own `resolveFixer`, which is the function behind both
 * `wcag run --fixer <module>` and the MCP tool's `fixerModule` argument. If the
 * probe order ever changes, or the module stops exporting the shape it looks
 * for, this goes red here rather than at a demo.
 *
 * It loads the built `dist/`, deliberately: that is what a module specifier
 * resolves to, and a `src` import would test a file no host ever loads.
 */
import { describe, it, expect } from 'vitest';
import { resolveFixer } from '@wcag-bot/mcp-server';
import type { Patch } from '@wcag-bot/runner';

// import.meta.url is already a file URL; deriving the sibling URL directly is
// lossless. Round-tripping through `.pathname` double-encodes any %-escape in
// the checkout path (a space becomes %2520), which is how this test failed on
// the real checkout while passing in a space-free worktree.
const MODULE = new URL('../dist/loadable.js', import.meta.url).href;

describe('the fixer module the CLI loads', () => {
  it('resolves through resolveFixer, with all three dependencies', async () => {
    const resolution = await resolveFixer(MODULE, {});
    expect(resolution.available).toBe(true);
    if (!resolution.available) return;
    // `fix` is found first by the probe, so the runner gets a plain function in
    // its own shape — not `@wcag-bot/codemod`'s object, whose `fix` takes an
    // entirely different request.
    expect(resolution.shape).toBe('function');
    expect([...resolution.provides].sort()).toEqual(['applyPatch', 'findTestReferences', 'fix']);
  });

  it('is also reachable through WCAG_BOT_FIXER, which is how a host configures it', async () => {
    const resolution = await resolveFixer(undefined, { WCAG_BOT_FIXER: MODULE });
    expect(resolution.available).toBe(true);
  });

  it('refuses to scan test hooks for a model-authored patch, rather than reporting none', async () => {
    // "Nothing found" and "nobody looked" must not read alike: 5 of 10 real
    // fixes had to update a Playwright selector in lockstep, and the runner
    // records `checked: false` when this throws.
    const { findTestReferences } = (await import('../dist/loadable.js')) as {
      findTestReferences: (patch: Patch, req: unknown) => unknown;
    };
    const modelPatch: Patch = {
      files: [{ path: 'containers/a.html', linesChanged: 2 }],
      changes: ['x'],
      provenance: 'model:cursor-agent',
    };
    expect(() => findTestReferences(modelPatch, {})).toThrow(/never ran/);
  });

  it('scans a codemod-authored patch as it always did', async () => {
    const { findTestReferences } = (await import('../dist/loadable.js')) as {
      findTestReferences: (patch: Patch, req: unknown) => readonly unknown[];
    };
    const codemodPatch = {
      files: [{ path: 'containers/a.html', linesChanged: 2 }],
      changes: ['x'],
      provenance: 'codemod:name-toolbar-actions',
      codemod: 'name-toolbar-actions',
      specId: 'abc',
      attributeChanges: [],
      testHookUsages: [
        { path: 'containers/test-ui/x.ts', line: 3, text: 'getByLabel("Add")', value: 'Add', attribute: 'aria-label', shape: 'getByLabel', impact: 'breaks-selector' },
      ],
    } as unknown as Patch;
    expect(findTestReferences(codemodPatch, {})).toHaveLength(1);
  });
});

describe('the timeout override', () => {
  it('takes the documented default when unset', async () => {
    const { resolveTimeoutMs } = await import('../src/loadable.js');
    expect(resolveTimeoutMs({})).toBe(300_000);
  });

  it('takes a positive integer', async () => {
    const { resolveTimeoutMs } = await import('../src/loadable.js');
    expect(resolveTimeoutMs({ WCAG_BOT_CURSOR_TIMEOUT_MS: '60000' })).toBe(60_000);
  });

  it.each(['5m', '0', '-1', 'abc', '1.5'])('throws on %s rather than silently defaulting', async (value) => {
    // A botched declaration must not be downgraded into silence: somebody who
    // set this meant to change the budget.
    const { resolveTimeoutMs } = await import('../src/loadable.js');
    expect(() => resolveTimeoutMs({ WCAG_BOT_CURSOR_TIMEOUT_MS: value })).toThrow(/positive integer/);
  });
});
