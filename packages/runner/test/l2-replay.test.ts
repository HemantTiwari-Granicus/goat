/**
 * L2: replay fall-through + gate-sequence identity for replay candidates.
 *
 * Uses the same G8 fixture path as escalations.test.ts so a replay patch and a
 * model patch exercise identical steps 8–12.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PlaywrightSubstrate, type PageSession } from '@wcag-bot/a11y-verify';
import type { AssertionSpec } from '@wcag-bot/assertion-spec';
import {
  PIPELINE_STEPS,
  runTicket,
  runTicketWithReplayFallthrough,
  type Fixer,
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
let scratch: string;

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open({ substrate: { kind: 'page', url: url(BROKEN) } } as AssertionSpec);
  scratch = mkdtempSync(join(tmpdir(), 'wcag-runner-l2-'));
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
  if (scratch) rmSync(scratch, { recursive: true, force: true });
});

const sharedOpener = () => async () => ({ session, dispose: async () => {} });
const KEY = 'pattern:generic-wrapper-has-no-aria-label';

const baseInput = (over: Partial<RunTicketInput> = {}): RunTicketInput => ({
  ticket: {
    key: 'TEST-L2',
    url: 'https://example.test/browse/TEST-L2',
    title: 'aria-label on a generic wrapper',
    body: '',
    wcagSc: '1.3.1',
  },
  substrate: {
    kind: 'component',
    harnessUrl: url(BROKEN),
    component: 'Fixture',
    fixture: 'default',
  },
  classification: { key: KEY, params: {} },
  selectors: { selector: '#edit .wrap > div' },
  targetSelector: '#edit .wrap > div',
  intendedScope: '#edit',
  scope: { allowedWritePaths: ['containers/**'], maxFilesChanged: 5, maxLinesChanged: 100 },
  ...over,
});

const SERVED = {
  alreadyApplied: 'the fixer serves a pre-built patched fixture at patchedSubstrateUrl',
} as const;

const fixerServing = (
  path: string,
  provenance: string,
): Fixer =>
  () => ({
    ok: true,
    patch: {
      files: [{ path: 'containers/app/x.html', linesChanged: 1 }],
      changes: ['removed aria-label from generic div'],
      patchedSubstrateUrl: url(path),
      provenance: provenance as `replay:${string}` | `model:${string}`,
    },
  });

const postApplySteps = ['scope', 'verify', 'vacuity', 'regression', 'outcome'] as const;

describe('replay re-verifies from zero (Decision B)', () => {
  it('a replay candidate walks the identical post-apply gate sequence as a model patch', async () => {
    const deps = (fix: Fixer): RunTicketDeps => ({
      fix,
      openSession: sharedOpener(),
      applyPatch: SERVED,
    });

    const replay = await runTicket(baseInput(), deps(fixerServing(FIXED, 'replay:T-prior@abc123def456')));
    const model = await runTicket(baseInput(), deps(fixerServing(FIXED, 'model:cursor-agent')));

    expect(replay.outcome.kind).toBe('PR-READY');
    expect(model.outcome.kind).toBe('PR-READY');
    if (replay.outcome.kind !== 'PR-READY' || model.outcome.kind !== 'PR-READY') return;

    const replayPost = replay.steps.filter((s) => (postApplySteps as readonly string[]).includes(s.step));
    const modelPost = model.steps.filter((s) => (postApplySteps as readonly string[]).includes(s.step));
    expect(replayPost.map((s) => s.step)).toEqual(modelPost.map((s) => s.step));
    expect(replayPost.every((s) => s.status === 'ok')).toBe(true);
    // Full twelve-step spine still present for both.
    expect(replay.steps.map((s) => s.step).filter((s) => (PIPELINE_STEPS as readonly string[]).includes(s)).length).toBeGreaterThanOrEqual(12);
    expect(replay.outcome.baseline.verdict).toBe('FAIL');
    expect(replay.outcome.fixed.verdict).toBe('PASS');
    expect(replay.outcome.vacuity.verdict).toBe('FAIL');
  });

  it('zero model calls when replay reaches PR-READY', async () => {
    let modelCalls = 0;
    const replayOnly: Fixer = async (req) => {
      if (req.skipProvenancePrefixes?.includes('replay:')) {
        modelCalls += 1;
        return { ok: false, reason: 'model must not run on success path' };
      }
      return fixerServing(FIXED, 'replay:T-prior@abc123def456')(req);
    };
    const result = await runTicket(baseInput(), {
      fix: replayOnly,
      openSession: sharedOpener(),
      applyPatch: SERVED,
    });
    expect(result.outcome.kind).toBe('PR-READY');
    expect(modelCalls).toBe(0);
  });
});

describe('replay fall-through', () => {
  it('retries without replay when a replay candidate fails verify', async () => {
    let calls = 0;
    const fix: Fixer = async (req) => {
      calls += 1;
      if (req.skipProvenancePrefixes?.includes('replay:')) {
        return fixerServing(FIXED, 'model:cursor-agent')(req);
      }
      // First attempt: replay that does not fix (still broken page).
      return fixerServing(BROKEN, 'replay:T-bad@abc123def456')(req);
    };

    const result = await runTicketWithReplayFallthrough(baseInput(), {
      fix,
      openSession: sharedOpener(),
      applyPatch: SERVED,
    });

    expect(calls).toBe(2);
    expect(result.outcome.kind).toBe('PR-READY');
    if (result.outcome.kind === 'PR-READY') {
      expect(result.outcome.patch.provenance?.startsWith('model:')).toBe(true);
    }
  });

  it('does not retry when a non-replay patch fails', async () => {
    let calls = 0;
    const fix: Fixer = async () => {
      calls += 1;
      return fixerServing(BROKEN, 'model:cursor-agent')();
    };
    const result = await runTicketWithReplayFallthrough(baseInput(), {
      fix,
      openSession: sharedOpener(),
      applyPatch: SERVED,
    });
    expect(calls).toBe(1);
    expect(result.outcome.kind).toBe('FIX-DID-NOT-VERIFY');
  });
});
