import { describe, it, expect } from 'vitest';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { refusalDispositionFromReason } from '../src/index.js';

/**
 * **The disposition must not depend on build state.**
 *
 * The first version of this field reached fix-agent's classifier with
 * `await import(new URL('../../fix-agent/dist/index.js', import.meta.url))` inside
 * a bare `catch { return null }`. `dist/` is gitignored, so `disposition: null`
 * meant any of: fix-agent is not built (runner does not depend on it, so building
 * runner alone produces this), fix-agent is built from a commit predating the
 * exports, the install layout is not a pnpm workspace (from
 * `node_modules/.pnpm/@wcag-bot+runner@…/dist/run.js` the sibling is not there),
 * a bundled runner resolved `/fix-agent/dist/index.js` at the filesystem root, or
 * the cause genuinely was not one of fix-agent's. Nothing distinguished them, and
 * a memoised promise cached the failure for the process lifetime, so a long-lived
 * MCP server started before the build never recovered.
 *
 * Two proofs here, because the static one and the executed one fail for different
 * reasons:
 *
 * - **Executed.** A child process makes *every* specifier and every URL containing
 *   `fix-agent` unresolvable, which is strictly stronger than a missing `dist/`,
 *   and then classifies four reasons through the runner's own built entry point.
 *   The pre-fix build returns `null` for all four; the blocking hook is itself
 *   proved live in the same child, so the run cannot pass vacuously.
 * - **Static.** No file in `src/` names fix-agent or contains a dynamic import at
 *   all, and `package.json` does not depend on fix-agent, so there is no second
 *   route back to one.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const PKG = join(HERE, '..');
const SRC = join(PKG, 'src');
const RUNNER_DIST = join(PKG, 'dist/index.js');
const FIX_AGENT_DIST = join(PKG, '../fix-agent/dist/index.js');

/**
 * Node's synchronous module hooks, blocking fix-agent by name, then the runner's
 * own boundary function over four reason strings.
 *
 * `blocked` is the control: it imports fix-agent's built entry point *through the
 * hook* and records what happened. If that ever comes back `'imported'`, every
 * other line in this file is vacuous and the test says so.
 */
const PROBE = `
import { registerHooks } from 'node:module';

const bar = (s) => {
  if (String(s).includes('fix-agent')) {
    const err = new Error('blocked by the test: ' + s);
    err.code = 'ERR_MODULE_NOT_FOUND';
    throw err;
  }
};

registerHooks({
  resolve(specifier, context, nextResolve) {
    bar(specifier);
    const resolved = nextResolve(specifier, context);
    bar(resolved.url);
    return resolved;
  },
  load(url, context, nextLoad) {
    bar(url);
    return nextLoad(url, context);
  },
});

let blocked = 'imported';
try {
  await import(process.argv[2]);
} catch (err) {
  blocked = err?.code ?? 'threw';
}

const { refusalDispositionFromReason } = await import(process.argv[3]);

process.stdout.write(
  JSON.stringify({
    blocked,
    model: refusalDispositionFromReason('[model-unavailable] cursor-agent was not found on PATH'),
    modelTicket: refusalDispositionFromReason('[patch-empty] the model declined to propose a patch'),
    codemod: refusalDispositionFromReason('[existing-behaviour] #t5192-nav already binds keydown'),
    codemodInfra: refusalDispositionFromReason('[io-error] could not read the file'),
    unbracketed: refusalDispositionFromReason('existing-behaviour: #t5192-nav already binds keydown'),
    prototypeKey: refusalDispositionFromReason('[constructor] a refusal whose bracket is inherited'),
  }),
);
`;

describe('computing the disposition needs nothing built and nothing on disk', () => {
  it('classifies both namespaces in a process where fix-agent cannot be resolved at all', () => {
    // Requires `pnpm build`, exactly as every cross-package test in this repo
    // does. A skip here would be the fake check this file exists to rule out.
    expect(existsSync(RUNNER_DIST), `${RUNNER_DIST} missing — run pnpm build`).toBe(true);
    expect(existsSync(FIX_AGENT_DIST), `${FIX_AGENT_DIST} missing — run pnpm build`).toBe(true);

    const dir = mkdtempSync(join(tmpdir(), 'wcag-disposition-'));
    try {
      const probe = join(dir, 'probe.mjs');
      writeFileSync(probe, PROBE);
      const out = execFileSync(
        process.execPath,
        [probe, pathToFileURL(FIX_AGENT_DIST).href, pathToFileURL(RUNNER_DIST).href],
        { encoding: 'utf8' },
      );
      const seen = JSON.parse(out) as Record<string, unknown>;

      // The control. Without this, "the classifier works with fix-agent missing"
      // could just mean the hook never fired.
      expect(seen['blocked']).toBe('ERR_MODULE_NOT_FOUND');

      expect(seen['model']).toBe('infrastructure');
      expect(seen['modelTicket']).toBe('ticket');
      expect(seen['codemod']).toBe('ticket');
      expect(seen['codemodInfra']).toBe('infrastructure');
      expect(seen['unbracketed']).toBeNull();
      expect(seen['prototypeKey']).toBeNull();
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  }, 60_000);

  it('has no route from runner source back to fix-agent, dynamic or declared', () => {
    const files = readdirSync(SRC).filter((f) => f.endsWith('.ts'));
    expect(files.length).toBeGreaterThan(0);
    let specifiers = 0;
    for (const file of files) {
      const text = readFileSync(join(SRC, file), 'utf8');
      // Module specifiers, not prose: the doc comments here name fix-agent
      // deliberately, and a text search would forbid explaining the defect.
      for (const [, spec] of text.matchAll(/(?:from|import)\s*\(?\s*['"]([^'"]+)['"]/g)) {
        specifiers += 1;
        expect(spec, `${file} imports ${spec}`).not.toMatch(/fix-agent/);
      }
      // The loader was the only dynamic import in this package. Any new one is a
      // build-state dependence waiting to happen, so it fails here first.
      expect(text, `${file} contains a dynamic import`).not.toMatch(/\bimport\s*\(/);
    }
    // The scan is worthless if the pattern matched nothing: this package imports
    // three sibling packages and playwright.
    expect(specifiers).toBeGreaterThan(4);

    const pkg = JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8')) as {
      dependencies?: Record<string, string>;
      devDependencies?: Record<string, string>;
      peerDependencies?: Record<string, string>;
    };
    const deps = Object.keys({
      ...pkg.dependencies,
      ...pkg.devDependencies,
      ...pkg.peerDependencies,
    });
    expect(deps).not.toContain('@wcag-bot/fix-agent');
    expect(deps).toContain('@wcag-bot/assertion-spec');
  });

  it('narrows what it returns, so a hostile reason cannot smuggle a value out', () => {
    for (const reason of [
      '[constructor] a refusal whose bracket is an Object.prototype member',
      '[toString] likewise',
      '[valueOf] likewise',
      '[__proto__] naming the prototype itself',
      '[not-a-cause] a token neither namespace publishes',
      '',
      'the fixer threw rather than refusing: cannot read properties of undefined',
    ]) {
      const disposition = refusalDispositionFromReason(reason);
      expect(disposition).toBeNull();
      expect(typeof disposition).not.toBe('function');
      expect(JSON.stringify({ disposition })).toBe('{"disposition":null}');
    }
  });
});
