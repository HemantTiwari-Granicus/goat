/**
 * `pattern:keyboard-focus-exposes-tooltip` is detect-and-verify only.
 *
 * Tooltip text is content authoring; wiring hover-only tooltips to focus is
 * repairing existing interactive logic. Both are HUMAN. This file pins that a
 * run through the real codemod fixer yields a typed refusal — not a crash and
 * not a silent no-op — so the runner escalates as FIX-REFUSED.
 */
import { describe, it, expect } from 'vitest';
import { mkdtemp, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { join, dirname } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { compileFromKey } from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));

const ticket = {
  key: 'DMSMVR-5139',
  url: 'https://t.example.com/DMSMVR-5139',
  title: 'keyboard focus exposes tooltip',
  body: 'Verify that when tabbing through the page actions the focused action exposes tooltip.',
};

describe('keyboard-focus-exposes-tooltip has no codemod', () => {
  // 30s, not the 5s default. This case dynamically loads a sibling package's
  // dist and does real filesystem work, and `pnpm test` runs it alongside ~40
  // other turbo tasks. Measured on one tree on 2026-08-21: 385ms standalone,
  // 5,013ms under that load — a timeout flake, with no assertion relaxed.
  it('compiles, and the real codemod fixer refuses with a typed unknown-codemod reason', async () => {
    // Import the built sibling package by URL so gate0 does not grow a runtime
    // dependency on the fixer. pnpm build runs before pnpm test across packages.
    const codemodUrl = pathToFileURL(join(here, '../../codemod/dist/index.js')).href;
    const { createRunnerFixer, CODEMOD_NAMES } = await import(codemodUrl);

    expect(CODEMOD_NAMES).not.toContain('keyboard-focus-exposes-tooltip');

    const compiled = compileFromKey({
      key: 'pattern:keyboard-focus-exposes-tooltip',
      params: { actions: '#page-actions' },
      ticket,
      substrate: {
        kind: 'component',
        harnessUrl: 'http://localhost:6006/iframe.html?id=x',
        component: 'PageActions',
        fixture: 'default',
      },
      targetSelector: '#page-actions',
    });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) throw new Error(compiled.reason);

    const root = await mkdtemp(join(tmpdir(), 'tooltip-key-'));
    await writeFile(join(root, 'stub.tsx'), 'export const x = 1;\n');

    const fix = createRunnerFixer({
      repoRoot: root,
      files: ['stub.tsx'],
      // Deliberately name the catalogue key: there is no transform of that name.
      codemod: 'keyboard-focus-exposes-tooltip',
    });

    const outcome = await fix({
      ticket,
      spec: compiled.spec,
      compileKey: 'pattern:keyboard-focus-exposes-tooltip',
      params: {},
      baseline: { verdict: 'FAIL', assertions: [] },
    });

    expect(outcome.ok).toBe(false);
    if (outcome.ok) throw new Error('unreachable');
    expect(outcome.reason).toMatch(/\[unknown-codemod\]/);
    expect(outcome.reason).toMatch(/keyboard-focus-exposes-tooltip/);
  }, 30_000);

  it('refuses Gate 0 compilation when params.actions is missing (typed cause)', () => {
    const r = compileFromKey({
      key: 'pattern:keyboard-focus-exposes-tooltip',
      params: {},
      ticket,
      substrate: {
        kind: 'component',
        harnessUrl: 'http://localhost:6006/iframe.html?id=x',
        component: 'PageActions',
        fixture: 'default',
      },
    });
    expect(r.ok).toBe(false);
    if (r.ok) throw new Error('unreachable');
    expect(r.reason).toMatch(/actions/);
  });
});
