/**
 * `resolveFixer` against the REAL, BUILT `@wcag-bot/codemod` module — not a
 * stub. Every other fixture in this directory is a small `.mjs` written for
 * the test; this one points `--fixer` at the actual package the doc comments
 * tell an operator to use.
 *
 * ## The bug this guards
 *
 * `@wcag-bot/codemod`'s `createFixer` (aliased from `createRunnerFixer`)
 * returns a bare function — no `.fix` property, just a callable — so
 * `resolveFixer` falls into its "factory produced a bare function" branch.
 * That branch used to finish with `withOptional({fix: built}, mod)`, reading
 * `applyPatch` / `findTestReferences` off the WHOLE MODULE NAMESPACE. Codemod
 * also exports `applyPatch` at the package root — `patch.ts`'s raw, low-level
 * `applyPatch(patch, {repoRoot, scope})`, re-exported for three live eval
 * scripts that call it in exactly that two-`ApplyOptions`-argument shape, not
 * the runner-shaped `(patch, request) => ApplyOutcome` the runner calls its
 * `deps.applyPatch` with. The names collided by coincidence, not contract:
 * pointing `--fixer` at `packages/codemod/dist/index.js` — which the
 * package's own `createFixer` doc comment invites — wired the raw applier in
 * and crashed step 8 with `PATCH-NOT-APPLIED`, confidently, because
 * something *did* answer to the name `applyPatch`.
 *
 * Proven directly: calling the raw export with a `FixRequest`-shaped second
 * argument (no `.repoRoot`, no `.scope`) throws `Cannot read properties of
 * undefined (reading 'deniedWritePaths')` inside `checkPatchScope`, and
 * `packages/runner/src/run.ts` catches exactly that throw and escalates
 * `PATCH-NOT-APPLIED`.
 *
 * The fix (`factoryProvidedExtras` in `../src/runner-binding.ts`) makes that
 * branch trust only OTHER FACTORIES on the same module —
 * `createRunnerPatchApplier` / `createRunnerTestHookScanner`, codemod's own
 * names for the correctly-shaped siblings of `createRunnerFixer` — never bare
 * same-named properties on the module namespace.
 *
 * This test does not call `resolveFixer` in isolation: it drives the whole
 * pipeline through `runTicket` (this package's `operations.ts`, exactly what
 * an MCP tool call or `wcag run --fixer <path>` does) with a real ticket
 * (DMSMVR-4569, the "+" button ticket CLAUDE.md names) all the way to
 * `PR-READY`. A wiring test that only checked `fixerProvides` would pass on a
 * wrongly-wired `applyPatch` just as readily as a correctly-wired one — both
 * are "provided". Only actually writing the patch and re-verifying the
 * result tells them apart.
 */
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { afterEach, describe, expect, it } from 'vitest';
import { runTicket } from '../src/operations.js';

// Absolute, and via `fileURLToPath`/`pathToFileURL(...).href` — never a
// hand-built `file://` string and never a `.pathname` round-trip. This
// checkout lived at a path containing a space ("Wcag bot") until 2026-08-15; other checkouts still can; `.pathname` would
// percent-encode it and double-encode on the way back, which is the exact
// defect this session already found once in a different test.
const REPO_ROOT = join(dirname(fileURLToPath(import.meta.url)), '..', '..', '..');
const CODEMOD_DIST = new URL('../../codemod/dist/index.js', import.meta.url).href;
const RUNNER_DIST = new URL('../../runner/dist/index.js', import.meta.url).href;
const PRISTINE_FIXTURE = join(REPO_ROOT, 'eval', 'phase2', 'fixtures', 'tickets.html');
const SOURCE_REL = join('containers', 'react', 'src', 'fixtures', 'tickets.html');

/**
 * Give every existing axe finding in the changed surface an author-controlled
 * identity. The production-shaped fixture deliberately has none: its headings
 * are plain `<h2>` elements and its icon buttons share the same markup as two
 * broken buttons outside `#t4569`. That is a useful negative control, but it
 * cannot prove which same-shaped nodes survived a before/after render.
 */
function withStableTargetIdentity(source: string): string {
  const sectionPattern = /<section id="t4569">[\s\S]*?<\/section>/;
  const section = sectionPattern.exec(source)?.[0];
  if (!section) throw new Error('DMSMVR-4569 fixture section is missing');

  let cards = 0;
  const stable = section.replace(
    /<div class="card" data-card="([^"]+)" data-adds="[^"]+">([\s\S]*?)<\/div>/g,
    (card, cardName: string, content: string) => {
      cards += 1;
      const slug = cardName.toLowerCase().replace(/[^a-z0-9]+/g, '-');
      return card.replace(
        content,
        content
          .replace('<h2>', `<h2 id="t4569-${slug}-heading">`)
          .replace('<button ', `<button id="t4569-${slug}-add" `),
      );
    },
  );
  if (cards !== 4) throw new Error(`expected four DMSMVR-4569 cards, found ${cards}`);
  return source.replace(sectionPattern, stable);
}

describe('resolveFixer, against the real built @wcag-bot/codemod module', () => {
  let stagedRoot: string | undefined;
  let baselineRoot: string | undefined;

  afterEach(() => {
    if (stagedRoot) rmSync(stagedRoot, { recursive: true, force: true });
    if (baselineRoot) rmSync(baselineRoot, { recursive: true, force: true });
    stagedRoot = undefined;
    baselineRoot = undefined;
  });

  async function runRealCodemod(stableIdentity: boolean) {
    // Two distinct files stand in for "more than one Apex": `harnessUrl`
    // below is a never-written baseline copy, and the codemod writes into a
    // separate staged copy. `fixHint.substratePath`
    // is what makes `createRunnerPatchApplier` report a distinct
    // `patchedSubstrateUrl`, so step 9/10's vacuity guard never needs
    // `deps.revertPatch` at all — the same trick `eval/fix-agent/phase5-fallback.mjs`
    // uses for the same ticket.
    stagedRoot = mkdtempSync(join(tmpdir(), 'wcag-bot-resolvefixer-'));
    baselineRoot = mkdtempSync(join(tmpdir(), 'wcag-bot-resolvefixer-baseline-'));
    mkdirSync(join(stagedRoot, dirname(SOURCE_REL)), { recursive: true });
    mkdirSync(join(baselineRoot, dirname(SOURCE_REL)), { recursive: true });
    const original = readFileSync(PRISTINE_FIXTURE, 'utf8');
    const fixture = stableIdentity ? withStableTargetIdentity(original) : original;
    writeFileSync(join(stagedRoot, SOURCE_REL), fixture);
    writeFileSync(join(baselineRoot, SOURCE_REL), fixture);

    return runTicket(
      {
        ticket: {
          key: 'DMSMVR-4569',
          url: 'https://example.test/browse/DMSMVR-4569',
          title: 'Notes "+" button has no label',
          body: 'The "+" button on the Notes card has no accessible name. A screen reader announces only "button".',
          wcagSc: '4.1.2',
        },
        substrate: {
          kind: 'component',
          harnessUrl: pathToFileURL(join(baselineRoot, SOURCE_REL)).href,
          component: 'DMSMVR-4569',
          fixture: 'default',
        },
        classification: { key: 'act:97a4e1', params: {} },
        targetSelector: '#t4569 button.add',
        intendedScope: '#t4569',
        scope: { allowedWritePaths: ['containers/**'], maxFilesChanged: 15, maxLinesChanged: 400 },
        fixHint: {
          codemod: 'name-card-icon-buttons',
          repoRoot: stagedRoot,
          files: [SOURCE_REL],
          substratePath: SOURCE_REL,
          params: { section: 't4569' },
        },
      },
      { fixerModule: CODEMOD_DIST, env: { WCAG_BOT_RUNNER: RUNNER_DIST } },
    );
  }

  it('drives a stably identified DMSMVR-4569 fixture to PR-READY end to end', async () => {
    const result = await runRealCodemod(true);

    expect(result.status).toBe('ran');
    if (result.status !== 'ran') throw new Error(`unreachable: ${JSON.stringify(result)}`);

    // The old wiring reported these identically — `applyPatch` "provided" is
    // true whether it is the runner-shaped one or the raw one that then
    // throws. The outcome kind below is what actually distinguishes them.
    expect(result.fixerProvides).toEqual(['fix', 'applyPatch', 'findTestReferences']);

    const outcome = (result.result as {
      outcome: {
        kind: string;
        reason?: string;
        regression?: { measured: boolean; status: string; regression?: { unresolvedIncomplete?: unknown[] } | null };
      };
    }).outcome;
    // Before the fix this was 'PATCH-NOT-APPLIED' — the raw `applyPatch`
    // receiving a `FixRequest` in place of `{repoRoot, scope}` and throwing
    // inside `checkPatchScope`. Print the reason on failure rather than just
    // the kind, so a real regression here does not have to be re-diagnosed.
    expect(outcome.kind, outcome.reason ?? JSON.stringify(outcome)).toBe('PR-READY');
    expect(outcome.regression?.measured).toBe(true);
    expect(outcome.regression?.status).toBe('pass');
    expect(outcome.regression?.regression?.unresolvedIncomplete).toEqual([]);
  }, 120_000);

  it('does not claim readiness when required findings have no stable identity', async () => {
    const result = await runRealCodemod(false);

    expect(result.status).toBe('ran');
    if (result.status !== 'ran') throw new Error(`unreachable: ${JSON.stringify(result)}`);

    const outcome = (result.result as {
      outcome: {
        kind: string;
        summary?: string;
        regression?: {
          regression?: {
            newViolations?: unknown[];
            unresolvedIncomplete?: Array<{ reason?: string; inTargetScope?: boolean }>;
          } | null;
        };
      };
    }).outcome;
    const unresolved = outcome.regression?.regression?.unresolvedIncomplete ?? [];
    expect(outcome.kind).toBe('REGRESSION-NOT-MEASURED');
    expect(outcome.regression?.regression?.newViolations).toEqual([]);
    expect(unresolved.length).toBeGreaterThan(0);
    expect(unresolved.every((finding) => finding.reason === 'identity-ambiguous')).toBe(true);
    expect(unresolved.every((finding) => finding.inTargetScope === true)).toBe(true);
    expect(outcome.summary).toMatch(/remain unresolved/);
  }, 120_000);
});
