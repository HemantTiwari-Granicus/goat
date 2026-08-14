/**
 * L2: replay fixer, refusal precedent, zero-model-call property.
 */
import { describe, it, expect } from 'vitest';
import type { FixRequest } from '@wcag-bot/runner';
import {
  composeL2Fixers,
  createRefusalPrecedentFixer,
  createReplayFixer,
} from '../src/l2.js';
import { makeRequest } from './fixture.js';

describe('createReplayFixer', () => {
  it('returns a replay: provenance patch with zero model involvement', async () => {
    let modelCalls = 0;
    const model: typeof createReplayFixer extends never ? never : (req: FixRequest) => Promise<{ ok: false; reason: string }> =
      async () => {
        modelCalls += 1;
        return { ok: false, reason: 'model must not run' };
      };

    const replay = createReplayFixer({
      tryMaterialize: async () => ({
        provenance: 'replay:T-1@abc123def456',
        priorTicket: 'T-1',
        summary: 'restore trap',
        edits: [
          {
            path: 'containers/react/src/Dialog.tsx',
            before: 'const x = 1;\n',
            after: 'const x = 1;\ntrap();\n',
          },
        ],
      }),
    });

    const composed = composeL2Fixers({ replay, inner: model });
    const outcome = await composed(makeRequest());
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.patch.provenance?.startsWith('replay:')).toBe(true);
    expect(outcome.patch.changes.some((c) => c.includes('T-1'))).toBe(true);
    expect(modelCalls).toBe(0);
  });

  it('falls through to the inner fixer when materialize returns null', async () => {
    let innerCalls = 0;
    const inner = async () => {
      innerCalls += 1;
      return { ok: false as const, reason: 'inner refused' };
    };
    const replay = createReplayFixer({ tryMaterialize: async () => null });
    const composed = composeL2Fixers({ replay, inner });
    const outcome = await composed(makeRequest());
    expect(outcome.ok).toBe(false);
    expect(innerCalls).toBe(1);
  });

  it('skips replay when skipProvenancePrefixes includes replay:', async () => {
    let materializeCalls = 0;
    const replay = createReplayFixer({
      tryMaterialize: async () => {
        materializeCalls += 1;
        return {
          provenance: 'replay:T-1@abc',
          priorTicket: 'T-1',
          summary: 'x',
          edits: [{ path: 'a.tsx', before: 'a\n', after: 'b\n' }],
        };
      },
    });
    const inner = async () => ({ ok: false as const, reason: 'inner' });
    const composed = composeL2Fixers({ replay, inner });
    const outcome = await composed({
      ...makeRequest(),
      skipProvenancePrefixes: ['replay:'],
    });
    expect(outcome.ok).toBe(false);
    expect(materializeCalls).toBe(0);
  });
});

describe('createRefusalPrecedentFixer', () => {
  it('refuses immediately with the precedent linked and does not call inner', async () => {
    let innerCalls = 0;
    const inner = async () => {
      innerCalls += 1;
      return { ok: true as const, patch: { files: [], changes: ['nope'] } };
    };
    const precedent = createRefusalPrecedentFixer({
      linkLine: 'refusal precedent T@id: previously escalated as FIX-REFUSED at 2026-08-01',
    });
    const composed = composeL2Fixers({ refusalPrecedent: precedent, inner });
    const outcome = await composed(makeRequest());
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.reason).toContain('refusal precedent');
    expect(outcome.reason).toContain('FIX-REFUSED');
    expect(innerCalls).toBe(0);
  });
});
