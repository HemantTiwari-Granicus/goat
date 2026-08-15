import { describe, it, expect } from 'vitest';
import { pathToFileURL } from 'node:url';
import { isMainModule } from '../src/server.js';

/**
 * `isMainModule` decides whether `server.ts` should call `main()` — the
 * difference between the real `wcag-mcp` process and this same module being
 * imported in-process by the CLI or a test. The old version compared
 * `import.meta.url` against `new URL(\`file://${argv1}\`)`, a hand-built URL
 * that depends on the parser's own leniency rather than a real contract:
 * verified directly (see the fix's commit) that on current Node it happens to
 * survive a bare space or a Windows-style `\`, but desyncs the moment the path
 * contains a URL-reserved character the naive construction does not
 * percent-encode — `#`, `?`, `%`. `server-process.test.ts` proves the
 * end-to-end spawned case still works; these are the predicate's edge cases in
 * isolation, including the one this repo's own checkout has today (a space —
 * a space, as this checkout did until 2026-08-15) and the ones that actually reproduce the defect.
 */
describe('isMainModule', () => {
  it('is true when argv1 resolves to the same file as the module URL', () => {
    const path = '/repo/dist/server.js';
    expect(isMainModule(path, pathToFileURL(path).href)).toBe(true);
  });

  it('is false when argv1 is undefined — imported, not executed', () => {
    expect(isMainModule(undefined, pathToFileURL('/repo/dist/server.js').href)).toBe(false);
  });

  it('is false when argv1 names a different file', () => {
    expect(isMainModule('/repo/dist/cli.js', pathToFileURL('/repo/dist/server.js').href)).toBe(false);
  });

  it('is true for this checkout\'s own shape — a space in the path ("Wcag bot")', () => {
    const path = '/Users/example/Wcag bot/packages/mcp-server/dist/server.js';
    expect(isMainModule(path, pathToFileURL(path).href)).toBe(true);
  });

  it('is true for a path with characters a hand-built URL mis-encodes — the reproduced defect', () => {
    // Verified directly: `new URL(\`file://${p}\`).href` for a path containing
    // '#', '?' or '%' does NOT equal `pathToFileURL(p).href` — the naive parse
    // leaves '#' unescaped (reading it as a fragment start), '?' unescaped
    // (reading it as a query start), and '%' unescaped (a bare percent is not
    // valid percent-encoding). `import.meta.url` is built the correct way, so
    // the old comparison desynced on exactly these paths and the server never
    // started — silently, since nothing on this path writes a diagnostic.
    for (const path of ['/repo/weird #dir/server.js', '/repo/weird?dir/server.js', '/repo/100%/server.js']) {
      expect(isMainModule(path, pathToFileURL(path).href)).toBe(true);
    }
  });

  it('is false for two different real files even when both are valid file URLs', () => {
    const a = pathToFileURL('/repo/a/server.js').href;
    expect(isMainModule('/repo/b/server.js', a)).toBe(false);
  });
});
