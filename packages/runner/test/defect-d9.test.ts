/**
 * D9 — the vacuity guard could not run on a substrate that has one instance.
 *
 * **Proven on live Apex, not deduced.** The bot fixed DMSMVR-4196, step 9
 * verified PASS with real evidence, and step 10 returned `VACUOUS-PASS` — because
 * the source is hostPath-mounted and hot-reloads, so writing the patch destroyed
 * the very baseline the guard re-reads. **There is only one Apex.** A PASS with no
 * vacuity guard is not evidence, so the guard was right to refuse; the
 * consequence was that a live single-instance substrate could never produce a PR.
 *
 * The fix is revert → re-check → re-apply: take the fix away, require the defect
 * to come back, then put it back. That is the same evidence a second deployment
 * would give, bought with two extra writes instead of another instance.
 *
 * Everything here runs against **one file that is rewritten in place**, which is
 * the property that matters — `baselineUrl === patchedUrl`, and whoever wrote
 * last owns what the next navigation sees.
 *
 * **All six are red on the pre-fix build** (`4615a1d`), where every one of them
 * returns `VACUOUS-PASS`: the first because the escalation cannot name the D9
 * reading, and the rest because `deps.revertPatch` does not exist, so nothing
 * ever reverts. Restore with `git checkout 4615a1d -- packages/runner/src`,
 * rebuild, run — never `git stash`, which is shared across worktrees here.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { PlaywrightSubstrate, type PageSession } from '@wcag-bot/a11y-verify';
import type { AssertionSpec } from '@wcag-bot/assertion-spec';
import {
  runTicket,
  type Fixer,
  type PatchReverter,
  type PatchApplier,
  type RunResult,
  type RunTicketDeps,
  type RunTicketInput,
} from '../src/index.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const BROKEN_HTML = readFileSync(join(HERE, 'fixtures/broken.html'), 'utf8');
const FIXED_HTML = readFileSync(join(HERE, 'fixtures/fixed.html'), 'utf8');
const url = (path: string): string => pathToFileURL(path).href;

let dir: string;
let live: string;
let substrate: PlaywrightSubstrate;
let session: PageSession;

beforeAll(async () => {
  // One file, standing in for one hostPath-mounted app.
  dir = mkdtempSync(join(tmpdir(), 'wcag-d9-'));
  live = join(dir, 'live.html');
  writeFileSync(live, BROKEN_HTML);
  substrate = new PlaywrightSubstrate();
  session = await substrate.open({ substrate: { kind: 'page', url: url(live) } } as AssertionSpec);
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
  if (dir) rmSync(dir, { recursive: true, force: true });
});

/** Back to the defect, before every case — these tests all write to one file. */
const resetLive = (): void => writeFileSync(live, BROKEN_HTML);

const sharedOpener = () => async () => ({ session, dispose: async () => {} });

const KEY = 'pattern:generic-wrapper-has-no-aria-label';

const input = (): RunTicketInput => ({
  ticket: {
    key: 'D9-1',
    url: 'https://example.test/browse/D9-1',
    title: 'aria-label on a generic wrapper, on a live single-instance substrate',
    body: '',
  },
  // No `patchedSubstrateUrl` anywhere: the patched app is served from the same
  // URL as the baseline, which is the whole point.
  substrate: { kind: 'component', harnessUrl: url(live), component: 'Fixture', fixture: 'default' },
  classification: { key: KEY, params: {} },
  selectors: { selector: '#edit .wrap > div' },
  targetSelector: '#edit .wrap > div',
  intendedScope: '#edit',
  scope: { allowedWritePaths: ['containers/**'], maxFilesChanged: 5, maxLinesChanged: 100 },
});

const fixer: Fixer = () => ({
  ok: true,
  patch: {
    files: [{ path: 'containers/app/x.html', linesChanged: 1 }],
    changes: ['removed aria-label="record-title" from a generic <div>'],
  },
});

/** Writes the fix into the one live file, exactly as a hot-reloading app would see it. */
const applier: PatchApplier = () => {
  writeFileSync(live, FIXED_HTML);
  return { ok: true, written: ['containers/app/x.html'] };
};

/** Puts the defect back. */
const reverter: PatchReverter = () => {
  writeFileSync(live, BROKEN_HTML);
  return { ok: true, restored: ['containers/app/x.html'] };
};

const run = (deps: Partial<RunTicketDeps>): Promise<RunResult> => {
  resetLive();
  return runTicket(input(), {
    openSession: sharedOpener(),
    fix: fixer,
    applyPatch: applier,
    ...deps,
  } as RunTicketDeps);
};

describe('D9 — one substrate, and the guard has nothing left to read', () => {
  it('still refuses without a reverter, but names the D9 reading it cannot rule out', async () => {
    // The live-Apex run, exactly: patch applied in place, step 9 PASSes, and the
    // guard re-reads a URL the patch has already overwritten.
    //
    // The KIND stays `VACUOUS-PASS`, deliberately. "The fixer wrote into the
    // baseline" and "this app has one instance" are the same observation from
    // here, and promoting this to a missing-capability escalation would soften a
    // fixer that clobbered the baseline — a real oracle defect — into "inject a
    // dependency". What must change is the diagnosis: the third reading has to be on
    // the page, with the remedy, or a triager rewrites a correct fix.
    const result = await run({ revertPatch: undefined });

    expect(result.outcome.kind).toBe('VACUOUS-PASS');
    if (result.outcome.kind !== 'VACUOUS-PASS') throw new Error(result.outcome.summary);

    // Both original readings survive — this is still an oracle defect until proven otherwise.
    expect(result.outcome.action).toContain('Do not ship');
    expect(result.outcome.action).toContain('the fixer wrote into the baseline');
    // And the D9 reading, with the remedy, actionable without reading this file.
    expect(result.outcome.action).toContain('D9');
    expect(result.outcome.action).toContain(url(live));
    expect(result.outcome.action).toContain('revertPatch');
    // It was NOT reverted: nothing was asked to revert it.
    expect(result.outcome.afterRevert).toBeUndefined();
  }, 60_000);

  it('reverts, reproduces the defect, re-applies, and lets the run continue', async () => {
    const result = await run({ revertPatch: reverter });

    // The guard answered, so the run is no longer stuck at step 10.
    expect(result.outcome.kind).not.toBe('VACUOUS-PASS');

    const vacuity = result.steps.find((s) => s.step === 'vacuity');
    expect(vacuity?.status).toBe('ok');
    // The evidence a reviewer needs: the fix came off, the defect came back.
    expect(vacuity?.detail).toContain('reverted');
    expect(vacuity?.detail).toContain('re-applied');

    // The substrate is left PATCHED, because step 11 measures against a patched
    // page. A guard that leaves the app reverted has broken the next step.
    expect(readFileSync(live, 'utf8')).toBe(FIXED_HTML);
  }, 60_000);

  it('reports REVERT-FAILED, and says the substrate is still patched', async () => {
    const result = await run({
      revertPatch: () => ({ ok: false, reason: 'read-only mount' }),
    });

    expect(result.outcome.kind).toBe('REVERT-FAILED');
    if (result.outcome.kind !== 'REVERT-FAILED') throw new Error(result.outcome.summary);

    expect(result.outcome.substrateLeft).toBe('patched');
    expect(result.outcome.reason).toContain('read-only mount');
    // The live tree carries an unreviewed change: that has to be the loud part.
    expect(result.outcome.action).toContain('STILL PATCHED');
    expect(readFileSync(live, 'utf8')).toBe(FIXED_HTML);
  }, 60_000);

  it('treats "reverted ok, restored nothing" as a failed revert', async () => {
    // D14's rule applied to the reverter: a success flag standing in for an
    // action nobody took. Without this the runner would re-verify a still-patched
    // page and call the PASS proof that the fix was load-bearing — the vacuous
    // PASS arriving through the guard itself.
    const result = await run({ revertPatch: () => ({ ok: true, restored: [] }) });

    expect(result.outcome.kind).toBe('REVERT-FAILED');
    if (result.outcome.kind !== 'REVERT-FAILED') throw new Error(result.outcome.summary);
    expect(result.outcome.reason).toContain('restored no file');
    expect(result.outcome.substrateLeft).toBe('patched');
  }, 60_000);

  it('still catches a genuinely vacuous PASS once the fix is physically removed', async () => {
    // A reverter that claims to restore but writes the FIXED file: the defect
    // cannot come back, so the guard must still refuse. This is the case the
    // whole step exists for, and revert-and-recheck must not weaken it.
    const result = await run({
      revertPatch: () => {
        writeFileSync(live, FIXED_HTML);
        return { ok: true, restored: ['containers/app/x.html'] };
      },
    });

    expect(result.outcome.kind).toBe('VACUOUS-PASS');
    if (result.outcome.kind !== 'VACUOUS-PASS') throw new Error(result.outcome.summary);

    // And it is the *stronger* reading, so it says so and states where it left things.
    expect(result.outcome.afterRevert?.substrateLeft).toBe('reverted');
    expect(result.outcome.afterRevert?.restored).toEqual(['containers/app/x.html']);
  }, 60_000);

  it('turns a THROWING reverter into REVERT-FAILED, not an exception', async () => {
    // Found by adversarial probe, not by this file's own first draft. The runner
    // already wraps `deps.fix` and the step-8 applier so a throwing dependency
    // becomes a typed refusal; the reverter was not wrapped, so `runTicket`
    // REJECTED. That is worse here than for either of them: the reverter runs
    // after a write, so the exception left the substrate patched AND took away
    // the escalation that would have said so.
    const result = await run({
      revertPatch: () => {
        throw new Error('read-only filesystem');
      },
    });

    expect(result.outcome.kind).toBe('REVERT-FAILED');
    if (result.outcome.kind !== 'REVERT-FAILED') throw new Error(result.outcome.summary);
    expect(result.outcome.reason).toContain('threw rather than refusing');
    expect(result.outcome.reason).toContain('read-only filesystem');
    expect(result.outcome.substrateLeft).toBe('patched');
    expect(readFileSync(live, 'utf8')).toBe(FIXED_HTML);
  }, 60_000);

  it('turns a THROWING re-apply into SUBSTRATE-LEFT-REVERTED, not an exception', async () => {
    // Same gap, the other side of the guard. Here the finding is good news — the
    // defect DID reproduce without the fix — and an escaping exception would
    // have thrown that away along with the fact that the app is now unpatched.
    let applies = 0;
    const throwsSecondTime: PatchApplier = () => {
      applies += 1;
      if (applies === 1) {
        writeFileSync(live, FIXED_HTML);
        return { ok: true, written: ['containers/app/x.html'] };
      }
      throw new Error('disk full');
    };

    const result = await run({ applyPatch: throwsSecondTime, revertPatch: reverter });

    expect(result.outcome.kind).toBe('SUBSTRATE-LEFT-REVERTED');
    if (result.outcome.kind !== 'SUBSTRATE-LEFT-REVERTED') throw new Error(result.outcome.summary);
    expect(result.outcome.reason).toContain('threw while re-applying');
    expect(result.outcome.vacuity.verdict).toBe('FAIL');
    expect(readFileSync(live, 'utf8')).toBe(BROKEN_HTML);
  }, 60_000);

  it('names the not-caught-up reading before blaming the spec', async () => {
    // A reverter that restores the FILE but leaves the SERVED app patched is the
    // live hot-reload race: webpack has not rebuilt yet, so the re-check reads a
    // still-passing page. It fails closed (VACUOUS-PASS, never a PR) — but on
    // live Apex the honest cause is "the app had not caught up", and a message
    // that only says "the spec asserts nothing" sends someone to rewrite a
    // correct fix. That is the same misdiagnosis this defect started as.
    const result = await run({
      revertPatch: () => ({ ok: true, restored: ['containers/app/x.html'] }),
    });

    expect(result.outcome.kind).toBe('VACUOUS-PASS');
    if (result.outcome.kind !== 'VACUOUS-PASS') throw new Error(result.outcome.summary);
    expect(result.outcome.action).toContain('caught up');
    expect(result.outcome.action).toContain('rebuilds on its own schedule');
  }, 60_000);

  it('reports SUBSTRATE-LEFT-REVERTED when the guard passed and the re-apply failed', async () => {
    // Good news attached to a broken write path: the fix is proven and the app no
    // longer has it. Separate kind from REVERT-FAILED because the substrate is in
    // the opposite state and a human has to restore the opposite thing.
    let applies = 0;
    const failsSecondTime: PatchApplier = () => {
      applies += 1;
      if (applies === 1) {
        writeFileSync(live, FIXED_HTML);
        return { ok: true, written: ['containers/app/x.html'] };
      }
      return { ok: false, reason: 'disk full on re-apply' };
    };

    const result = await run({ applyPatch: failsSecondTime, revertPatch: reverter });

    expect(result.outcome.kind).toBe('SUBSTRATE-LEFT-REVERTED');
    if (result.outcome.kind !== 'SUBSTRATE-LEFT-REVERTED') throw new Error(result.outcome.summary);

    expect(result.outcome.substrateLeft).toBe('reverted');
    expect(result.outcome.reason).toContain('disk full');
    // The finding survives the failure: the defect DID reproduce without the fix.
    expect(result.outcome.vacuity.verdict).toBe('FAIL');
    expect(readFileSync(live, 'utf8')).toBe(BROKEN_HTML);
  }, 60_000);
});
