/**
 * The authoring-only guard.
 *
 * LEARNING.md §0, verbatim: **"Verification never learns. Only authoring
 * learns."** — and, specific to this package, TICKET-CALIBRATION.md §9 lever
 * 2 / SESSION-REPORT-cost-critique.md's Lever 2: dossiers "feed authoring only
 * — never the verifier". The safety argument for shipping a discovery cache
 * at all rests entirely on this: verification is memoryless, so a stale or
 * wrong dossier can only cost a fix-authoring round, never a false PASS. If
 * `@wcag-bot/dossier` were reachable from `@wcag-bot/a11y-verify` (the
 * oracle), `@wcag-bot/gate0` (the spec compiler), or `@wcag-bot/assertion-spec`
 * (the IR both of those are built on), a wrong dossier could influence a
 * verdict — the exact hole LEARNING §0 exists to keep closed.
 *
 * This is checked mechanically, over the real files on disk, using a real
 * BFS over a real import graph (`import-graph.ts`) — not a hand-maintained
 * list of "packages known to be safe", which rots the moment a new package or
 * a new import is added and nobody remembers to update the list.
 *
 * **Proof that this guard can fail** (REQUIRED by the ticket — "a guard never
 * seen failing is not a guard"): during development, a throwaway file
 * (`packages/gate0/src/__temp_guard_probe.ts`, containing
 * `export type { ComponentDossier } from '@wcag-bot/dossier';`) was added,
 * this suite was run and DID fail red, the failure output was captured
 * verbatim, and the probe file was deleted before committing. The captured
 * red output is in `docs/history/sessions/2026-08-15-dossiers.md`, not
 * reproduced here — a permanently-red assertion has no place in a passing
 * suite; the point is that the assertion demonstrably CAN go red.
 */
import { describe, expect, it } from 'vitest';
import { buildImportGraph, discoverPackages, reachablePackages } from './import-graph.js';

const VERIFICATION_PACKAGES = ['@wcag-bot/a11y-verify', '@wcag-bot/gate0', '@wcag-bot/assertion-spec'] as const;
const DOSSIER = '@wcag-bot/dossier';

describe('authoring-only guard — scanner sanity (a guard that finds nothing proves nothing)', () => {
  it('discovers a realistic number of workspace packages', () => {
    const packages = discoverPackages();
    const names = packages.map((p) => p.name);
    expect(names).toContain(DOSSIER);
    expect(names).toContain('@wcag-bot/gate0');
    expect(names).toContain('@wcag-bot/assertion-spec');
    expect(names).toContain('@wcag-bot/a11y-verify');
    // Loose lower bound, not an exact count: this is a sanity floor against
    // "the scanner walked an empty or wrong directory", not a pin on the
    // workspace's package count (which is free to grow).
    expect(packages.length).toBeGreaterThanOrEqual(10);
  });

  it('finds the KNOWN real edge gate0 -> assertion-spec (packages/gate0/package.json declares it, and gate0/src imports it)', () => {
    const graph = buildImportGraph();
    expect(graph.edges.get('@wcag-bot/gate0')?.has('@wcag-bot/assertion-spec')).toBe(true);
    // And transitively, from inference (which depends on gate0):
    const reachableFromInference = reachablePackages(graph, '@wcag-bot/inference');
    expect(reachableFromInference.has('@wcag-bot/gate0')).toBe(true);
    expect(reachableFromInference.has('@wcag-bot/assertion-spec')).toBe(true);
  });
});

describe('authoring-only guard — LEARNING.md §0: "Verification never learns. Only authoring learns."', () => {
  it.each(VERIFICATION_PACKAGES)('%s cannot reach @wcag-bot/dossier, directly or transitively', (verifier) => {
    const graph = buildImportGraph();
    const reachable = reachablePackages(graph, verifier);
    expect(
      reachable.has(DOSSIER),
      `${verifier} must never import ${DOSSIER}, directly or transitively. ` +
        `Reachable from ${verifier}: [${[...reachable].sort().join(', ')}]`,
    ).toBe(false);
  });

  it('@wcag-bot/dossier cannot reach any verification module, directly or transitively', () => {
    const graph = buildImportGraph();
    const reachable = reachablePackages(graph, DOSSIER);
    for (const verifier of VERIFICATION_PACKAGES) {
      expect(
        reachable.has(verifier),
        `${DOSSIER} must never import ${verifier}. Reachable from ${DOSSIER}: [${[...reachable].sort().join(', ')}]`,
      ).toBe(false);
    }
  });

  it('@wcag-bot/dossier declares zero runtime dependencies in package.json (belt-and-suspenders on top of the graph check)', async () => {
    const { readFile } = await import('node:fs/promises');
    const { fileURLToPath } = await import('node:url');
    const pkgPath = fileURLToPath(new URL('../package.json', import.meta.url));
    const pkg = JSON.parse(await readFile(pkgPath, 'utf8')) as { dependencies?: Record<string, string> };
    expect(pkg.dependencies ?? {}).toEqual({});
  });
});
