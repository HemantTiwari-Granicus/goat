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
import { execFileSync } from 'node:child_process';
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

/**
 * The composed fixer names the provider that was actually selected.
 *
 * Driven in a **child process**, because the module composes its fixer at import
 * time from the environment, and a second `import()` in this process would get
 * the already-evaluated module however the registry is reset. A subprocess is
 * the only way to observe the import-time decision honestly.
 */
describe('the attempt chain names the selected provider', () => {
  const drive = (env: NodeJS.ProcessEnv): { ok: boolean; attempted: { provider: string; detail: string }[] } => {
    const script =
      `const { fix } = await import(${JSON.stringify(MODULE)});` +
      `const out = await fix({ spec: { specId: 's1', scope: { writable: ['src/**'] } }, hint: {} });` +
      `process.stdout.write(JSON.stringify({ ok: out.ok, attempted: out.attempted }));`;
    const stdout = execFileSync(process.execPath, ['--input-type=module', '-e', script], {
      encoding: 'utf8',
      env: { ...process.env, ...env },
    });
    return JSON.parse(stdout) as { ok: boolean; attempted: { provider: string; detail: string }[] };
  };

  it('is model:cursor-agent when nothing is configured — the unchanged default', () => {
    const result = drive({ WCAG_BOT_PROVIDER: '' });
    expect(result.ok).toBe(false);
    expect(result.attempted.map((a) => a.provider)).toEqual(['codemod', 'model:cursor-agent']);
    // The model half refused for its own reason, not a provider one: with no
    // provider configured the default resolves and the request simply has no
    // sources. This is the assertion that pins "nothing changed by default".
    expect(result.attempted[1]?.detail).toBe('no-sources');
  });

  it('follows WCAG_BOT_PROVIDER, so the label cannot disagree with the provider', () => {
    const result = drive({ WCAG_BOT_PROVIDER: 'bedrock' });
    expect(result.attempted.map((a) => a.provider)).toEqual(['codemod', 'model:bedrock']);
    expect(result.attempted[1]?.detail).toBe('provider-unresolved');
  });

  it('an unresolvable provider does not take down the codemod half', () => {
    // 7 of 10 real tickets never reach a model. A misspelled env var must not
    // turn those into failures — the codemod still gets its attempt, and here
    // it refuses for its own, unrelated reason.
    const result = drive({ WCAG_BOT_PROVIDER: 'nonsense' });
    expect(result.attempted[0]?.provider).toBe('codemod');
    expect(result.attempted[0]?.detail).toContain('no codemod named');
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
