/**
 * Round-16 finding 2: the runner threw where no step handles it.
 *
 * A substrate that RESTARTS on write (`tsnd --respawn`, 6–8 s dead) instead of
 * hot-reloading made Playwright raise `TimeoutError`. It left `runTicket` raw —
 * the caller got a stack trace instead of a `RunResult` — while the `finally`
 * disposed the browser and left the patch sitting in the working tree.
 *
 * Two invariants were broken at once, and these tests pin both:
 *   1. `run.ts` opens by stating *"a step that cannot proceed returns a typed
 *      escalation."* The one path that returned nothing at all was the path
 *      nobody wrote.
 *   2. A run that faults after step 8 must not leave an unreviewed change in
 *      someone's tree without saying so.
 */

import { describe, it, expect } from 'vitest';
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PlaywrightSubstrate, type PageSession } from '@wcag-bot/a11y-verify';
import type { AssertionSpec } from '@wcag-bot/assertion-spec';
import {
  runTicket,
  type Fixer,
  type PatchApplier,
  type PatchReverter,
  type RunResult,
  type RunTicketDeps,
  type RunTicketInput,
} from '../src/index.js';

const HERE = dirname(fileURLToPath(import.meta.url));
const BROKEN = join(HERE, 'fixtures/broken.html');
const FIXED = join(HERE, 'fixtures/fixed.html');

const KEY = 'pattern:generic-wrapper-has-no-aria-label';

let scratch: string;
let live: string;

function resetLive(): void {
  scratch ??= mkdtempSync(join(tmpdir(), 'wcag-fault-'));
  const dir = join(scratch, 'containers/app');
  mkdirSync(dir, { recursive: true });
  live = join(dir, 'x.html');
  writeFileSync(live, readFileSync(BROKEN, 'utf8'));
}

const input = (): RunTicketInput => ({
  ticket: {
    key: 'DMSMVR-FAULT',
    url: 'https://example.test/browse/DMSMVR-FAULT',
    title: 'aria-label used as a test hook on a wrapper',
    body: '',
    wcagSc: '1.3.1',
  },
  substrate: {
    kind: 'component',
    harnessUrl: pathToFileURL(live).href,
    component: 'Fixture',
    fixture: 'default',
  },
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
    changes: ['removed aria-label from a generic <div>'],
  },
});

const applier: PatchApplier = () => {
  writeFileSync(live, readFileSync(FIXED, 'utf8'));
  return { ok: true, written: ['containers/app/x.html'] };
};

/**
 * The observed fault, by its real name: Playwright raises `TimeoutError` when a
 * respawning dev server is dead for the 5 s the navigation waits.
 */
class TimeoutError extends Error {}

/**
 * A session whose page throws the way a respawning dev server makes it throw.
 * `faultAt` fires on the Nth navigation, so the fault can be placed before or
 * after step 8 has written.
 */
function faultingOpener(faultOnNavigation: number) {
  return async () => {
    const substrate = new PlaywrightSubstrate();
    const session = await substrate.open(
      { substrate: { kind: 'page', url: pathToFileURL(live).href } } as AssertionSpec,
      {},
    );
    let navigations = 0;
    const page = new Proxy(session.page, {
      get(target, prop, receiver) {
        if (prop === 'goto') {
          return async (...args: unknown[]) => {
            navigations += 1;
            if (navigations >= faultOnNavigation) {
              throw new TimeoutError('page.goto: Timeout 5000ms exceeded.');
            }
            return (target.goto as (...a: unknown[]) => unknown).apply(target, args);
          };
        }
        return Reflect.get(target, prop, receiver);
      },
    });
    return {
      session: { ...session, page } as unknown as PageSession,
      dispose: async () => {
        await session.close().catch(() => undefined);
        await substrate.dispose().catch(() => undefined);
      },
    };
  };
}

const run = (deps: Partial<RunTicketDeps>): Promise<RunResult> => {
  resetLive();
  return runTicket(input(), {
    fix: fixer,
    applyPatch: applier,
    ...deps,
  } as RunTicketDeps);
};

describe('RUNNER-FAULT — an exception no step handles', () => {
  it('returns a typed escalation instead of throwing out of runTicket', async () => {
    // Pre-fix this rejected, and the caller got a stack trace rather than a
    // RunResult — the one exit that broke the file's opening invariant.
    const result = await run({ openSession: faultingOpener(1) });
    expect(result.outcome.kind).toBe('RUNNER-FAULT');
    if (result.outcome.kind !== 'RUNNER-FAULT') return;
    expect(result.outcome.errorName).toBe('TimeoutError');
    expect(result.outcome.error).toContain('Timeout');
    // It names the cause a triager would otherwise spend the evening finding.
    expect(result.outcome.action).toMatch(/RESTARTS on write/);
    expect(result.outcome.action).toMatch(/substrateSettleMs/);
  });

  it('says it is a bot defect, not a verdict on the ticket', async () => {
    const result = await run({ openSession: faultingOpener(1) });
    if (result.outcome.kind !== 'RUNNER-FAULT') throw new Error('expected RUNNER-FAULT');
    expect(result.outcome.action).toMatch(/bot defect, not a verdict/);
    // Nothing was established, so no verdict may appear anywhere in the outcome.
    expect(JSON.stringify(result.outcome)).not.toContain('"verdict"');
  });

  it('reports a clean tree when the fault happened before anything was written', async () => {
    const result = await run({ openSession: faultingOpener(1) });
    if (result.outcome.kind !== 'RUNNER-FAULT') throw new Error('expected RUNNER-FAULT');
    expect(result.outcome.substrateLeft).toBe('clean');
    expect(result.outcome.written).toBeUndefined();
  });

  it('records the fault on the step that was in flight, not on step 1', async () => {
    const result = await run({ openSession: faultingOpener(1) });
    const escalated = result.steps.filter((s) => s.status === 'escalated');
    expect(escalated).toHaveLength(1);
    expect(escalated[0]!.detail).toContain('RUNNER-FAULT');
  });

  it('does NOT fire when nothing throws — the neighbouring run still completes', async () => {
    // A handler that swallows every run is indistinguishable from a broken one.
    const result = await run({ openSession: faultingOpener(999) });
    expect(result.outcome.kind).not.toBe('RUNNER-FAULT');
  });
});

describe('RUNNER-FAULT — the tree it leaves behind', () => {
  /**
   * The damaging half of round-16 finding 2. The `finally` disposed the browser
   * and said nothing about the patch, so a run that exploded after step 8 left
   * an unreviewed change in someone's working tree.
   */
  it('reverts its own write when it faults after step 8, and says so', async () => {
    const before = readFileSync(join(HERE, 'fixtures/broken.html'), 'utf8');
    let restored = false;
    const reverter: PatchReverter = () => {
      writeFileSync(live, before);
      restored = true;
      return { ok: true, restored: ['containers/app/x.html'] };
    };
    // Navigation 1 is the open; the fault lands on a later one, after the write.
    const result = await run({ openSession: faultingOpener(3), revertPatch: reverter });
    if (result.outcome.kind !== 'RUNNER-FAULT') throw new Error(`got ${result.outcome.kind}`);
    expect(restored).toBe(true);
    expect(result.outcome.substrateLeft).toBe('clean');
    expect(result.outcome.revertNote).toMatch(/reverted 1 file/);
    expect(readFileSync(live, 'utf8')).toBe(before);
  });

  it('SHOUTS when it wrote and cannot revert — the state a human must know first', async () => {
    const result = await run({
      openSession: faultingOpener(3),
      revertPatch: () => ({ ok: false, reason: 'read-only mount' }),
    });
    if (result.outcome.kind !== 'RUNNER-FAULT') throw new Error(`got ${result.outcome.kind}`);
    expect(result.outcome.substrateLeft).toBe('patched');
    expect(result.outcome.written).toEqual(['containers/app/x.html']);
    expect(result.outcome.revertNote).toContain('read-only mount');
    expect(result.outcome.action).toMatch(/STILL PATCHED/);
  });

  it('says UNKNOWN rather than guessing when the revert itself throws', async () => {
    const result = await run({
      openSession: faultingOpener(3),
      revertPatch: () => {
        throw new Error('git checkout failed');
      },
    });
    if (result.outcome.kind !== 'RUNNER-FAULT') throw new Error(`got ${result.outcome.kind}`);
    expect(result.outcome.substrateLeft).toBe('unknown');
    expect(result.outcome.revertNote).toContain('git checkout failed');
    expect(result.outcome.action).toMatch(/STATE IS UNKNOWN/);
  });

  it('admits it cannot clean up when no reverter was supplied', async () => {
    const result = await run({ openSession: faultingOpener(3) });
    if (result.outcome.kind !== 'RUNNER-FAULT') throw new Error(`got ${result.outcome.kind}`);
    expect(result.outcome.substrateLeft).toBe('patched');
    expect(result.outcome.revertNote).toMatch(/no `revertPatch` was supplied/);
  });
});

afterAllCleanup();
function afterAllCleanup(): void {
  process.on('exit', () => {
    if (scratch) rmSync(scratch, { recursive: true, force: true });
  });
}
