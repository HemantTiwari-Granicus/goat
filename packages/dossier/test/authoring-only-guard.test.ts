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
 *
 * **On cost and timeouts.** Walking the real files on disk is what makes this
 * guard worth having, and also what makes it the slowest file in the package:
 * its cost grows with every package added, and it is the repo's job to keep
 * adding them. (No count is quoted here on purpose — a number in a comment
 * rots the same way the allowlist this guard replaced would.) Under a full
 * parallel `pnpm test` every package's vitest runs at once, so this walk
 * competes for cores with a dozen other workers, and vitest's default 5s
 * per-test timeout eventually became marginal: the suite began flaking under
 * load while passing in isolation. That is the worst possible failure mode for
 * a load-bearing guard — one that cries wolf is one people learn to ignore.
 * Two changes below fix it without touching a single assertion: the graph is
 * built once per file instead of once per test, and the tests carry an
 * explicit generous timeout. `import-graph.ts` was made cheaper too, verified
 * edge-for-edge against the previous implementation.
 */
import { beforeAll, describe, expect, it } from 'vitest';
import { type ImportGraph, buildImportGraph, discoverPackages, reachablePackages } from './import-graph.js';

const VERIFICATION_PACKAGES = ['@wcag-bot/a11y-verify', '@wcag-bot/gate0', '@wcag-bot/assertion-spec'] as const;
const DOSSIER = '@wcag-bot/dossier';

/**
 * Deliberately far above the measured cost (~0.3s idle for the whole walk) —
 * this is protecting against contention, not slow code.
 *
 * A timeout this generous is safe *here specifically* because the work is
 * bounded and non-blocking: a synchronous walk of a few hundred files on the
 * local disk, with no network, no subprocess, and nothing to wait on. It has
 * no way to hang; it can only be slow. So a large ceiling cannot mask a
 * deadlock the way it could on a test that awaits something external — it can
 * only absorb the machine being busy. Prefer raising this over ever loosening
 * what the assertions below check.
 */
const GUARD_TIMEOUT_MS = 60_000;

/**
 * Built ONCE for the whole file. Previously each test called
 * `buildImportGraph()` itself — five full walks (one for the known-edge sanity
 * check, three from the `it.each`, one for the reverse direction), four of
 * them re-deriving a result identical to the first.
 *
 * Sharing it weakens nothing. Every test still asserts over a graph built from
 * the real files on disk by the real scanner; the files cannot change midway
 * through a single run, so the four extra walks bought wall-clock and no
 * additional coverage. The red-proof documented above is likewise unaffected:
 * a probe file added before the run starts is on disk when this one build
 * happens, so the guard still goes red exactly as it did.
 */
let graph: ImportGraph;

beforeAll(() => {
  graph = buildImportGraph();
}, GUARD_TIMEOUT_MS);

describe('authoring-only guard — scanner sanity (a guard that finds nothing proves nothing)', () => {
  it('discovers a realistic number of workspace packages', () => {
    // Its own scan, not the shared graph: this asserts on package DISCOVERY,
    // which is the input the graph is built from — a graph derived from an
    // empty or wrong directory would look perfectly clean.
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
  }, GUARD_TIMEOUT_MS);

  it('finds the KNOWN real edge gate0 -> assertion-spec (packages/gate0/package.json declares it, and gate0/src imports it)', () => {
    expect(graph.edges.get('@wcag-bot/gate0')?.has('@wcag-bot/assertion-spec')).toBe(true);
    // And transitively, from inference (which depends on gate0):
    const reachableFromInference = reachablePackages(graph, '@wcag-bot/inference');
    expect(reachableFromInference.has('@wcag-bot/gate0')).toBe(true);
    expect(reachableFromInference.has('@wcag-bot/assertion-spec')).toBe(true);
  }, GUARD_TIMEOUT_MS);
});

describe('authoring-only guard — LEARNING.md §0: "Verification never learns. Only authoring learns."', () => {
  it.each(VERIFICATION_PACKAGES)(
    '%s cannot reach @wcag-bot/dossier, directly or transitively',
    (verifier) => {
      const reachable = reachablePackages(graph, verifier);
      expect(
        reachable.has(DOSSIER),
        `${verifier} must never import ${DOSSIER}, directly or transitively. ` +
          `Reachable from ${verifier}: [${[...reachable].sort().join(', ')}]`,
      ).toBe(false);
    },
    GUARD_TIMEOUT_MS,
  );

  it('@wcag-bot/dossier cannot reach any verification module, directly or transitively', () => {
    const reachable = reachablePackages(graph, DOSSIER);
    for (const verifier of VERIFICATION_PACKAGES) {
      expect(
        reachable.has(verifier),
        `${DOSSIER} must never import ${verifier}. Reachable from ${DOSSIER}: [${[...reachable].sort().join(', ')}]`,
      ).toBe(false);
    }
  }, GUARD_TIMEOUT_MS);

  it('@wcag-bot/dossier declares zero runtime dependencies in package.json (belt-and-suspenders on top of the graph check)', async () => {
    const { readFile } = await import('node:fs/promises');
    const { fileURLToPath } = await import('node:url');
    const pkgPath = fileURLToPath(new URL('../package.json', import.meta.url));
    const pkg = JSON.parse(await readFile(pkgPath, 'utf8')) as { dependencies?: Record<string, string> };
    expect(pkg.dependencies ?? {}).toEqual({});
  }, GUARD_TIMEOUT_MS);
});
