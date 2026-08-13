/**
 * deps.ledger: called once per completed run, never consulted for control flow.
 */
import { describe, expect, it } from 'vitest';
import { runTicket, type RunTicketDeps, type RunTicketInput } from '../src/index.js';

describe('deps.ledger', () => {
  it('is not required and does not change the outcome when absent', async () => {
    // Minimal escalation path: no classifier, no classification → NO-KEY.
    const result = await runTicket(
      {
        ticket: { key: 'T-1', url: 'https://example.test/T-1', title: 't', body: 'b' },
        substrate: { kind: 'page', url: 'about:blank' },
        intendedScope: null,
      } as RunTicketInput,
      {
        fix: async () => ({ ok: false, reason: 'unused' }),
        applyPatch: { alreadyApplied: 'unused' },
      } as RunTicketDeps,
    );
    expect(result.outcome.kind).toBe('NO-KEY');
  });

  it('invokes the sink with the completed result for every outcome', async () => {
    const seen: unknown[] = [];
    const result = await runTicket(
      {
        ticket: { key: 'T-2', url: 'https://example.test/T-2', title: 't', body: 'b' },
        substrate: { kind: 'page', url: 'about:blank' },
        intendedScope: null,
      } as RunTicketInput,
      {
        fix: async () => ({ ok: false, reason: 'unused' }),
        applyPatch: { alreadyApplied: 'unused' },
        ledger: (r) => {
          seen.push(r);
        },
      } as RunTicketDeps,
    );
    expect(result.outcome.kind).toBe('NO-KEY');
    expect(seen).toHaveLength(1);
    expect(seen[0]).toMatchObject({ ticket: 'T-2', outcome: { kind: 'NO-KEY' } });
  });

  it('swallows sink failures so verification stays unchanged', async () => {
    const result = await runTicket(
      {
        ticket: { key: 'T-3', url: 'https://example.test/T-3', title: 't', body: 'b' },
        substrate: { kind: 'page', url: 'about:blank' },
        intendedScope: null,
      } as RunTicketInput,
      {
        fix: async () => ({ ok: false, reason: 'unused' }),
        applyPatch: { alreadyApplied: 'unused' },
        ledger: () => {
          throw new Error('disk full');
        },
      } as RunTicketDeps,
    );
    expect(result.outcome.kind).toBe('NO-KEY');
  });
});
