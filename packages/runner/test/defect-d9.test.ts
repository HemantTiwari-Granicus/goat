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
const summaryOf = (result: RunResult): string => 'summary' in result.outcome ? result.outcome.summary : JSON.stringify(result.outcome);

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

/**
 * Enough to exhaust deliberately, small enough not to slow the suite. Every case
 * below that expects a settle to RUN OUT states it; the cases that expect the
 * substrate to catch up state `LATE_SETTLE` instead.
 */
const SHORT_SETTLE = 1_200;
/** A budget comfortably longer than `LANDS_AFTER_MS`, so catching up can happen. */
const LATE_SETTLE = 15_000;
/**
 * How long a write takes to become visible in the "served app". Chosen to be
 * longer than one verification of this fixture (which is well under a second, or
 * the nine cases here could not run in ~12 s), so the FIRST re-check reliably
 * reads the stale state and the settle is genuinely exercised rather than
 * accidentally satisfied.
 */
const LANDS_AFTER_MS = 1_200;

/** A write that lands on "disk" now and in the "served app" later. */
const landsLate = (contents: string): void => {
  setTimeout(() => writeFileSync(live, contents), LANDS_AFTER_MS).unref?.();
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
    const result = await run({});

    expect(result.outcome.kind).toBe('VACUOUS-PASS');
    if (result.outcome.kind !== 'VACUOUS-PASS') throw new Error(summaryOf(result));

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
    if (result.outcome.kind !== 'REVERT-FAILED') throw new Error(summaryOf(result));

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
    if (result.outcome.kind !== 'REVERT-FAILED') throw new Error(summaryOf(result));
    expect(result.outcome.reason).toContain('restored no file');
    expect(result.outcome.substrateLeft).toBe('patched');
  }, 60_000);

  it('still catches a genuinely vacuous PASS once the fix is physically removed', async () => {
    // A reverter that claims to restore but writes the FIXED file: the defect
    // cannot come back, so the guard must still refuse. This is the case the
    // whole step exists for, and revert-and-recheck must not weaken it.
    //
    // The budget is stated rather than defaulted because this case SPENDS it in
    // full — the defect never comes back, so every re-check the settle is willing
    // to make gets made. A run that has to wait 10 s to say so is correct and
    // slow; here the number is small so the suite is not.
    const result = await run({
      substrateSettleMs: SHORT_SETTLE,
      revertPatch: () => {
        writeFileSync(live, FIXED_HTML);
        return { ok: true, restored: ['containers/app/x.html'] };
      },
    });

    expect(result.outcome.kind).toBe('VACUOUS-PASS');
    if (result.outcome.kind !== 'VACUOUS-PASS') throw new Error(summaryOf(result));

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
    if (result.outcome.kind !== 'REVERT-FAILED') throw new Error(summaryOf(result));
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
    if (result.outcome.kind !== 'SUBSTRATE-LEFT-REVERTED') throw new Error(summaryOf(result));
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
      substrateSettleMs: SHORT_SETTLE,
      revertPatch: () => ({ ok: true, restored: ['containers/app/x.html'] }),
    });

    expect(result.outcome.kind).toBe('VACUOUS-PASS');
    if (result.outcome.kind !== 'VACUOUS-PASS') throw new Error(summaryOf(result));
    expect(result.outcome.action).toContain('caught up');
    expect(result.outcome.action).toContain('rebuilds on its own schedule');

    // And the reading is now BOUNDED, which is the half round 13 left open. "It
    // may not have rebuilt yet" is a possibility a triager cannot act on; "the
    // spec was re-run N times over Xms" tells them what to compare their app's
    // rebuild against, and what to raise if it is slower.
    expect(result.outcome.action).toMatch(/re-run \d+ time\(s\) over \d+ms/);
    expect(result.outcome.action).toContain('substrateSettleMs');
    expect(summaryOf(result)).toMatch(/after \d+ re-check\(s\)/);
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
    if (result.outcome.kind !== 'SUBSTRATE-LEFT-REVERTED') throw new Error(summaryOf(result));

    expect(result.outcome.substrateLeft).toBe('reverted');
    expect(result.outcome.reason).toContain('disk full');
    // The finding survives the failure: the defect DID reproduce without the fix.
    expect(result.outcome.vacuity.verdict).toBe('FAIL');
    expect(readFileSync(live, 'utf8')).toBe(BROKEN_HTML);
  }, 60_000);
});

/**
 * D9's residual — **a write lands on disk; the app serves it when it feels like
 * it.** Step 10 writes twice and used to read the substrate once, immediately,
 * after each. On live Apex that won by ~500–800 ms of webpack, which is one
 * observation and not a guarantee.
 *
 * Both cases below make the lag explicit: the writer reports success at once and
 * the "served app" catches up `LANDS_AFTER_MS` later, which is what a dev server
 * that recompiles does. **The two sides fail in opposite directions**, and that
 * is why the re-apply half matters more than the half the handoff named:
 *
 * - revert side — reads a still-patched app, sees PASS, blames the fix.
 *   `VACUOUS-PASS`: fails **closed**, costs a correct fix.
 * - re-apply side — step 11 diffs a page that never had the patch against a
 *   before-scan of the same page, finds nothing new, and reports G5 clean.
 *   Fails **open**: a PR-READY whose regression verdict measured nothing.
 */
describe("D9 residual — waiting for the app, not for the write", () => {
  it('waits for the reverted app to catch up instead of blaming the fix', async () => {
    // Read once, this is a PASS on the "unpatched" substrate — the exact shape
    // the round-13 probe named as still-open, and a `VACUOUS-PASS` against a fix
    // that is real.
    const result = await run({
      substrateSettleMs: LATE_SETTLE,
      revertPatch: () => {
        landsLate(BROKEN_HTML);
        return { ok: true, restored: ['containers/app/x.html'] };
      },
    });

    expect(result.outcome.kind).not.toBe('VACUOUS-PASS');
    const vacuity = result.steps.find((s) => s.step === 'vacuity');
    expect(vacuity?.status).toBe('ok');
    // It did not merely pass — it passed BY WAITING, which is the whole claim.
    // A first-attempt success here would mean the lag never happened and this
    // case measured nothing.
    expect(vacuity?.detail).toMatch(/reproduced after \d+ re-check\(s\) over \d+ms/);
  }, 60_000);

  it('refuses to let step 11 measure a page the re-applied fix never reached', async () => {
    // The applier claims to have re-written the file and does not. Step 11 would
    // then navigate to the REVERTED page, diff it against the step-6 scan of that
    // same page, find nothing new and report G5 clean — so before this guard the
    // run reached PR-READY carrying a regression verdict that never saw the patch.
    let applies = 0;
    const claimsSecondTime: PatchApplier = () => {
      applies += 1;
      if (applies === 1) writeFileSync(live, FIXED_HTML);
      return { ok: true, written: ['containers/app/x.html'] };
    };

    const result = await run({
      substrateSettleMs: SHORT_SETTLE,
      applyPatch: claimsSecondTime,
      revertPatch: reverter,
    });

    expect(result.outcome.kind).toBe('REAPPLY-NOT-OBSERVED');
    if (result.outcome.kind !== 'REAPPLY-NOT-OBSERVED') throw new Error(summaryOf(result));

    // The finding is good news and must survive: the defect DID come back once
    // the fix was off disk, so the patch is real and worth opening by hand.
    expect(result.outcome.vacuity.verdict).toBe('FAIL');
    expect(result.outcome.afterReapply.verdict).not.toBe('PASS');
    expect(result.outcome.reason).toMatch(/\d+ re-check\(s\) over \d+ms/);
    // `substrateLeft` is the applier's claim and the escalation has to say so —
    // this run could not observe the state it is reporting.
    expect(result.outcome.substrateLeft).toBe('patched');
    expect(result.outcome.action).toContain('CHECK THE WORKING TREE');
    // And on disk it is not patched at all, which is exactly why the claim is
    // reported as a claim.
    expect(readFileSync(live, 'utf8')).toBe(BROKEN_HTML);
  }, 60_000);

  it('continues once a slow re-apply becomes observable', async () => {
    // Same lag, honest applier: the fix comes back `LANDS_AFTER_MS` later. The
    // run must wait for it rather than escalate — a guard that refuses every app
    // slower than instant would make the D9 path unusable on the substrate it
    // was built for.
    let applies = 0;
    const landsLateSecondTime: PatchApplier = () => {
      applies += 1;
      if (applies === 1) writeFileSync(live, FIXED_HTML);
      else landsLate(FIXED_HTML);
      return { ok: true, written: ['containers/app/x.html'] };
    };

    const result = await run({
      substrateSettleMs: LATE_SETTLE,
      applyPatch: landsLateSecondTime,
      revertPatch: reverter,
    });

    expect(result.outcome.kind).not.toBe('REAPPLY-NOT-OBSERVED');
    const vacuity = result.steps.find((s) => s.step === 'vacuity');
    expect(vacuity?.status).toBe('ok');
    expect(vacuity?.detail).toMatch(/observable again after \d+ re-check\(s\) over \d+ms/);
    // Step 11 ran against a page that really does carry the patch.
    expect(readFileSync(live, 'utf8')).toBe(FIXED_HTML);
  }, 60_000);
});

/**
 * The `{ alreadyApplied }` + reverter combination — **reasoned through when D9
 * was built, never executed until now.**
 *
 * A caller whose patch is already materialised supplies no `PatchApplier`, so
 * step 10 can take the fix away and has nothing to put it back with. The runner
 * refuses to pretend otherwise: it escalates `SUBSTRATE-LEFT-REVERTED` and says
 * the substrate is now missing a fix this run did not write. Saying `{ ok: true }`
 * there would be the defect this file exists to prevent — a success flag standing
 * in for an action nobody took.
 */
describe('D9 — a reverter with no applier to undo it', () => {
  it('escalates SUBSTRATE-LEFT-REVERTED, and names what it cannot put back', async () => {
    // The caller's own pipeline materialises the patch, which is what
    // `{ alreadyApplied }` is for: the fixer writes as it fixes, so by step 8
    // there is nothing left for the runner to do.
    const materialisingFixer: Fixer = (req) => {
      writeFileSync(live, FIXED_HTML);
      return fixer(req);
    };

    const result = await run({
      fix: materialisingFixer,
      applyPatch: { alreadyApplied: 'the fixer wrote it as it produced it' },
      revertPatch: reverter,
    });

    expect(result.outcome.kind).toBe('SUBSTRATE-LEFT-REVERTED');
    if (result.outcome.kind !== 'SUBSTRATE-LEFT-REVERTED') throw new Error(summaryOf(result));

    // The guard did its job first — this is a proven fix, not a failed one.
    expect(result.outcome.vacuity.verdict).toBe('FAIL');
    // And the reason points at the missing capability, not at the transform.
    expect(result.outcome.reason).toContain('already-applied');
    expect(result.outcome.reason).toContain('applyPatch');
    expect(result.outcome.substrateLeft).toBe('reverted');
    // The fix really is off disk. The caller has to put its own patch back.
    expect(readFileSync(live, 'utf8')).toBe(BROKEN_HTML);
  }, 60_000);
});
