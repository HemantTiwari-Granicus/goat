/**
 * D6 — `applyPatch` was optional, so "the patch was never written" arrived as
 * "the patch did not work".
 *
 * **Observed on the first live-Apex run**, not deduced: step 8 reported success,
 * the working tree was untouched, step 9 verified the *unpatched* page and the
 * run escalated `FIX-DID-NOT-VERIFY` — a sentence that sends a triager to read a
 * transform that never ran. It fails closed (no false PR-READY is reachable this
 * way), which is why it is Tier 2 and not Tier 1, but a confident wrong diagnosis
 * is still a wrong output.
 *
 * The family is `EMPTY_REGRESSION`: two different facts sharing one
 * representation, fixed by making the caller declare. `applyPatch` is now
 * required and takes either a `PatchApplier` or `{ alreadyApplied: <why> }`;
 * silence is `NO-PATCH-APPLIER`.
 *
 * **Every test here is red on the pre-fix build.** Counts are in the commit
 * message: stash `packages/runner/src`, rebuild, run.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PlaywrightSubstrate, type PageSession } from '@wcag-bot/a11y-verify';
import type { AssertionSpec } from '@wcag-bot/assertion-spec';
import {
  runTicket,
  type Fixer,
  type Patch,
  type RunResult,
  type RunTicketDeps,
  type RunTicketInput,
} from '../src/index.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const BROKEN = join(HERE, 'fixtures/broken.html');
const FIXED = join(HERE, 'fixtures/fixed.html');
const url = (path: string): string => pathToFileURL(path).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open({ substrate: { kind: 'page', url: url(BROKEN) } } as AssertionSpec);
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

const sharedOpener = () => async () => ({ session, dispose: async () => {} });

const KEY = 'pattern:generic-wrapper-has-no-aria-label';

const input = (): RunTicketInput => ({
  ticket: {
    key: 'D6-1',
    url: 'https://example.test/browse/D6-1',
    title: 'aria-label on a generic wrapper',
    body: '',
  },
  substrate: { kind: 'component', harnessUrl: url(BROKEN), component: 'Fixture', fixture: 'default' },
  classification: { key: KEY, params: {} },
  selectors: { selector: '#edit .wrap > div' },
  targetSelector: '#edit .wrap > div',
  intendedScope: '#edit',
  scope: { allowedWritePaths: ['containers/**'], maxFilesChanged: 5, maxLinesChanged: 100 },
});

/**
 * The live-Apex shape: a real patch, described but not materialised, naming no
 * URL of its own. Nothing has been written, so the only page the runner can
 * reach is the one it started from.
 */
const fixerDescribingOnly = (
  files = [{ path: 'containers/app/x.html', linesChanged: 1 }],
): Fixer => () => ({
  ok: true,
  patch: { files, changes: ['removed aria-label="record-title" from a generic <div>'] },
});

/** A fixer that points at a second copy already on disk. Nothing to apply. */
const fixerServing = (path: string): Fixer => () => ({
  ok: true,
  patch: {
    files: [{ path: 'containers/app/x.html', linesChanged: 1 }],
    changes: ['removed aria-label="record-title" from a generic <div>'],
    patchedSubstrateUrl: url(path),
  },
});

/**
 * The cast is the test, not a shortcut around it.
 *
 * `RunTicketDeps.applyPatch` is required now, so a TypeScript caller cannot
 * reach this state at all — which is half the fix. The other half is that the
 * runner's real callers are not all typed: `packages/mcp-server` binds it
 * through `runTicket(input: unknown, deps: unknown)` and forwards `applyPatch`
 * only when the fixer module happens to export one, and both eval harnesses are
 * `.mjs`. For those the type is advice and the escalation is the enforcement, so
 * that is what is exercised here.
 */
const untyped = (deps: Record<string, unknown>): RunTicketDeps => deps as unknown as RunTicketDeps;

const run = (deps: Record<string, unknown>): Promise<RunResult> =>
  runTicket(input(), untyped({ openSession: sharedOpener(), ...deps }));
const summaryOf = (result: RunResult): string => 'summary' in result.outcome ? result.outcome.summary : JSON.stringify(result.outcome);

describe('D6 — a patch nobody was asked to write', () => {
  it('reports the missing applier, NOT that the transform failed', async () => {
    // The exact live run: a patch, no applier, and a fixer that names no URL.
    // Before the fix this reached step 9, re-verified the untouched page and
    // returned FIX-DID-NOT-VERIFY.
    const result = await run({ fix: fixerDescribingOnly() });

    expect(result.outcome.kind).toBe('NO-PATCH-APPLIER');
    expect(result.outcome.kind).not.toBe('FIX-DID-NOT-VERIFY');
    if (result.outcome.kind !== 'NO-PATCH-APPLIER') throw new Error(summaryOf(result));

    // A triager reads these three and acts. `applyPatch` is named by the field
    // it is missing from, so the sentence points at the wiring, not the fixer.
    expect(result.outcome.reason).toContain('applyPatch');
    expect(result.outcome.reason).toContain('absent');
    expect(result.outcome.action).toContain('deps.applyPatch');
    expect(summaryOf(result)).toContain('nothing was asked to write it');
  }, 60_000);

  it('escalates at step 8 and never runs step 9 at all', async () => {
    const result = await run({ fix: fixerDescribingOnly() });
    if (result.outcome.kind !== 'NO-PATCH-APPLIER') throw new Error(summaryOf(result));

    expect(result.outcome.step).toBe('scope');
    expect(result.outcome.stepIndex).toBe(8);
    // Nothing was measured about the fix, so no verdict is claimed about one.
    // Before the fix this run carried a FAIL taken against the unpatched page.
    expect(result.steps.map((s) => s.step)).not.toContain('verify');
    expect(result.steps.map((s) => s.step)).not.toContain('vacuity');
  }, 60_000);

  it('carries the patch and the URL step 9 would have read', async () => {
    const result = await run({ fix: fixerDescribingOnly() });
    if (result.outcome.kind !== 'NO-PATCH-APPLIER') throw new Error(summaryOf(result));

    // The patch is evidence: it exists, it passed the write boundary, and it is
    // what a human now applies by hand or re-runs with an applier wired in.
    expect(result.outcome.patch.files).toHaveLength(1);
    expect(result.outcome.patch.changes).toHaveLength(1);
    // The whole defect in one field: the "patched" URL is the baseline's.
    expect(result.outcome.wouldHaveVerified).toBe(url(BROKEN));
    expect(result.outcome.reason).toContain('UNPATCHED');
  }, 60_000);

  it('fires even when the fixer names a patched URL, if nobody produced it', async () => {
    // `patchedSubstrateUrl` is a claim about where the patch can be observed. It
    // does not write anything, and a run with no applier and no declaration has
    // still had nothing applied — the difference is only which page it would
    // have measured.
    const result = await run({ fix: fixerServing(FIXED) });
    if (result.outcome.kind !== 'NO-PATCH-APPLIER') throw new Error(summaryOf(result));
    expect(result.outcome.wouldHaveVerified).toBe(url(FIXED));
    expect(result.outcome.reason).toContain('no step of this run produced');
  }, 60_000);
});

describe('D6 — a declaration is an answer; an empty one is not', () => {
  it('accepts `{ alreadyApplied }` and says so in the trace', async () => {
    const result = await run({
      fix: fixerServing(FIXED),
      applyPatch: { alreadyApplied: 'the fixture is pre-built on disk' },
    });
    expect(result.outcome.kind).toBe('PR-READY');
    const scope = result.steps.find((s) => s.step === 'scope');
    expect(scope?.status).toBe('ok');
    expect(scope?.detail).toContain('not written; caller declares: the fixture is pre-built on disk');
  }, 120_000);

  it('prints the declaration in the PR-READY warnings rather than keeping it', async () => {
    // Round 10's rule for the regression waiver: a waiver is printed in the
    // outcome. A reviewer is told the runner did not write what it verified.
    const result = await run({
      fix: fixerServing(FIXED),
      applyPatch: { alreadyApplied: 'the fixture is pre-built on disk' },
    });
    if (result.outcome.kind !== 'PR-READY') throw new Error(summaryOf(result));
    const waiver = result.outcome.warnings.find((w) => w.includes('this run wrote nothing'));
    expect(waiver).toBeDefined();
    expect(waiver).toContain('the fixture is pre-built on disk');
    expect(waiver).toContain(url(FIXED));
  }, 120_000);

  it('refuses a whitespace declaration, which is the same as no answer', async () => {
    // The validator-vs-consumer disagreement this repo has already paid for
    // twice: `min(1)` accepting `' '`. A declaration that says nothing is not a
    // declaration.
    const result = await run({ fix: fixerDescribingOnly(), applyPatch: { alreadyApplied: '   ' } });
    expect(result.outcome.kind).toBe('NO-PATCH-APPLIER');
  }, 60_000);

  it('refuses a malformed declaration rather than downgrading it to silence', async () => {
    // Round 9's `params: { nonesuch }` shape, one layer out: a botched claim
    // must not be quietly treated as no claim.
    for (const bad of [{}, { alreadyApplied: true }, { applied: 'yes' }, null]) {
      const result = await run({ fix: fixerDescribingOnly(), applyPatch: bad });
      expect(result.outcome.kind).toBe('NO-PATCH-APPLIER');
      if (result.outcome.kind !== 'NO-PATCH-APPLIER') throw new Error('unreachable');
      expect(result.outcome.reason).toContain('neither a function nor a non-empty');
    }
  }, 120_000);
});

describe('D6 — the guard does not fire on the cases it must not', () => {
  it('does not fire when an applier is injected', async () => {
    let applied = 0;
    const result = await run({
      fix: fixerServing(FIXED),
      // `written` is required and the runner checks it is non-empty: an applier
      // that says `ok` and names no file wrote nothing, which is this very
      // defect wearing a success flag (round 12). A double standing in for an
      // applier that really wrote has to say what it wrote.
      applyPatch: (): { ok: true; patchedSubstrateUrl: string; written: string[] } => {
        applied += 1;
        return {
          ok: true,
          patchedSubstrateUrl: url(FIXED),
          written: ['containers/app/x.html'],
        };
      },
    });
    expect(applied).toBe(1);
    expect(result.outcome.kind).toBe('PR-READY');
  }, 120_000);

  it('does not mask OUT-OF-SCOPE — the boundary is still checked first', async () => {
    // Ordering matters more than the new cause does. A patch that left the write
    // boundary is refused on its own terms whether or not anything would have
    // written it, or the wiring error would hide the safety property.
    const result = await run({
      fix: fixerDescribingOnly([{ path: 'docs/notes.md', linesChanged: 1 }]),
    });
    expect(result.outcome.kind).toBe('OUT-OF-SCOPE');
  }, 60_000);

  it('does not mask FIX-REFUSED — a run with no patch has nothing to apply', async () => {
    const result = await run({ fix: () => ({ ok: false, reason: 'no bounded transform covers it' }) });
    expect(result.outcome.kind).toBe('FIX-REFUSED');
  }, 60_000);
});

describe('D6 — FIX-DID-NOT-VERIFY says when nothing wrote the patch', () => {
  it('repeats the declaration on the escalation it used to be confused with', async () => {
    // The residual after the fix: a caller CAN declare `alreadyApplied` wrongly,
    // and the runner cannot check the claim against the world. What it can do is
    // repeat it exactly where the wrong diagnosis would otherwise be read.
    const result = await run({
      fix: fixerServing(BROKEN),
      applyPatch: { alreadyApplied: 'the dev server rebuilt in place' },
    });
    if (result.outcome.kind !== 'FIX-DID-NOT-VERIFY') throw new Error(summaryOf(result));
    expect(result.outcome.action).toContain('nothing wrote this patch during the run');
    expect(result.outcome.action).toContain('the dev server rebuilt in place');
    // Same URL as step 5 read, which is the fact that makes the verdict suspect.
    expect(result.outcome.action).toContain('the same URL step 5 did');
    expect(result.outcome.fixed.url).toBe(url(BROKEN));
  }, 60_000);

  it('says nothing of the sort when an applier really wrote it', async () => {
    // The neighbour: an applier ran, the patch is on disk, and the escalation is
    // about the transform — which is what FIX-DID-NOT-VERIFY has always meant.
    //
    // The double declares `written` because the runner now requires it. It has
    // to: this test's whole premise is "the patch IS on disk", and before round
    // 12 that premise was unstateable — `{ ok: true }` meant it equally well
    // whether the applier had written everything or nothing, so the sentence
    // this test asserts is absent could still have been the right one.
    const result = await run({
      fix: fixerServing(BROKEN),
      applyPatch: (_p: Patch): { ok: true; written: string[] } => ({
        ok: true,
        written: ['containers/app/x.html'],
      }),
    });
    if (result.outcome.kind !== 'FIX-DID-NOT-VERIFY') throw new Error(summaryOf(result));
    expect(result.outcome.action).not.toContain('nothing wrote this patch');
  }, 60_000);
});

/**
 * Round 12 — the same defect one layer down.
 *
 * D6 closed *"nobody was asked to write the patch"*. It did not close
 * *"somebody was asked, said yes, and wrote nothing"* — and `ApplyOutcome` was
 * shaped so that the two were indistinguishable: `written?: readonly string[]`
 * was **optional and read by nothing**, so `{ ok: true }` from an applier that
 * wrote every file and from one that wrote none were the same value.
 *
 * The consequence is byte-identical to the live-Apex observation D6 was raised
 * from: step 8 records success, step 9 verifies the *unpatched* page, and the
 * run escalates `FIX-DID-NOT-VERIFY` — blaming a transform that never reached
 * disk. The mitigation D6 leans on (print the declaration) does not reach here,
 * because a function applier printed a flat ` — written` whether or not it had.
 *
 * `written` is now required and non-empty, and step 8 names the files.
 */
describe('round 12 — an applier that reports success and writes nothing', () => {
  it('escalates rather than verifying the unpatched page', async () => {
    const result = await run({
      fix: fixerDescribingOnly(),
      // The pre-fix shape, verbatim: ok, and not a word about what it wrote.
      applyPatch: (): { ok: true } => ({ ok: true }),
    });

    // Pre-fix this reached step 9 and came back FIX-DID-NOT-VERIFY.
    expect(result.outcome.kind).toBe('PATCH-NOT-APPLIED');
    if (result.outcome.kind !== 'PATCH-NOT-APPLIED') throw new Error('unreachable');
    expect(result.outcome.step).toBe('scope');
    expect(result.outcome.reason).toContain('no `written` list at all');
    expect(result.outcome.reason).toContain('FIX-DID-NOT-VERIFY');
    expect(result.outcome.action).toContain('alreadyApplied');
    // Nothing about the fix was measured, so no verdict is claimed about one.
    expect(result.steps.map((s) => s.step)).not.toContain('verify');
  }, 60_000);

  it('treats an empty list the same as a missing one — both mean nothing is on disk', async () => {
    const result = await run({
      fix: fixerDescribingOnly(),
      applyPatch: (): { ok: true; written: string[] } => ({ ok: true, written: [] }),
    });
    expect(result.outcome.kind).toBe('PATCH-NOT-APPLIED');
    if (result.outcome.kind !== 'PATCH-NOT-APPLIED') throw new Error('unreachable');
    expect(result.outcome.reason).toContain('an empty `written` list');
  }, 60_000);

  it('names the files it wrote, instead of asserting that it wrote', async () => {
    // ` — written` was a claim step 8 never checked: it printed identically for
    // an applier that wrote everything and one that wrote nothing, which is the
    // whole defect stated as a log line.
    const result = await run({
      fix: fixerServing(FIXED),
      applyPatch: (): { ok: true; patchedSubstrateUrl: string; written: string[] } => ({
        ok: true,
        patchedSubstrateUrl: url(FIXED),
        written: ['containers/app/x.html'],
      }),
    });
    expect(result.outcome.kind).toBe('PR-READY');
    const scope = result.steps.find((s) => s.step === 'scope');
    expect(scope?.detail).toContain('wrote 1: containers/app/x.html');
  }, 120_000);
});
