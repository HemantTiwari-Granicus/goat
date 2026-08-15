/**
 * deps.ledger: called once per completed run, never consulted for control flow.
 */
import { describe, expect, it } from 'vitest';
import { runTicket, type RunResult, type RunTicketDeps, type RunTicketInput } from '../src/index.js';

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

  // F6: the comment above `runTicket` claims the ledger is "never consulted
  // for control flow" and a sink failure "must not change the outcome" — but
  // `readonly` is compile-time only, and a sink handed the live RunResult can
  // mutate it at runtime, or hang the run by never resolving.
  it('F6a — a mutating sink cannot change the outcome kind the caller receives', async () => {
    const result = await runTicket(
      {
        ticket: { key: 'T-4', url: 'https://example.test/T-4', title: 't', body: 'b' },
        substrate: { kind: 'page', url: 'about:blank' },
        intendedScope: null,
      } as RunTicketInput,
      {
        fix: async () => ({ ok: false, reason: 'unused' }),
        applyPatch: { alreadyApplied: 'unused' },
        ledger: (r) => {
          // A real outcome of NO-KEY, rewritten to look like a solved ticket.
          (r.outcome as { kind: string }).kind = 'PR-READY';
        },
      } as RunTicketDeps,
    );
    expect(result.outcome.kind).toBe('NO-KEY');
  });

  it('F6a — the sink is handed a clone, never the caller\'s own RunResult object', async () => {
    let seenBySink: RunResult | undefined;
    const result = await runTicket(
      {
        ticket: { key: 'T-5', url: 'https://example.test/T-5', title: 't', body: 'b' },
        substrate: { kind: 'page', url: 'about:blank' },
        intendedScope: null,
      } as RunTicketInput,
      {
        fix: async () => ({ ok: false, reason: 'unused' }),
        applyPatch: { alreadyApplied: 'unused' },
        ledger: (r) => {
          seenBySink = r as RunResult;
        },
      } as RunTicketDeps,
    );
    expect(seenBySink).toBeDefined();
    expect(seenBySink).not.toBe(result);
    expect(result.outcome.kind).toBe('NO-KEY');
  });

  it('F6a — the clone is frozen, so a mutation attempt throws loudly rather than silently succeeding', async () => {
    let mutationThrew = false;
    const result = await runTicket(
      {
        ticket: { key: 'T-6a-freeze', url: 'https://example.test/T-6a-freeze', title: 't', body: 'b' },
        substrate: { kind: 'page', url: 'about:blank' },
        intendedScope: null,
      } as RunTicketInput,
      {
        fix: async () => ({ ok: false, reason: 'unused' }),
        applyPatch: { alreadyApplied: 'unused' },
        ledger: (r) => {
          try {
            (r.outcome as { kind: string }).kind = 'PR-READY';
          } catch {
            mutationThrew = true;
          }
        },
      } as RunTicketDeps,
    );
    // Impossible-in-effect (already covered above) AND loud: a frozen
    // assignment throws in strict mode rather than silently doing nothing,
    // which is what would make a sink's own bug invisible to it.
    expect(mutationThrew).toBe(true);
    expect(result.outcome.kind).toBe('NO-KEY');
  });

  it('F6b — a sink that never settles cannot hang the run', async () => {
    const result = await runTicket(
      {
        ticket: { key: 'T-6', url: 'https://example.test/T-6', title: 't', body: 'b' },
        substrate: { kind: 'page', url: 'about:blank' },
        intendedScope: null,
      } as RunTicketInput,
      {
        fix: async () => ({ ok: false, reason: 'unused' }),
        applyPatch: { alreadyApplied: 'unused' },
        // Bounded to keep this test fast; the production default is larger.
        ledgerTimeoutMs: 50,
        ledger: () => new Promise<void>(() => undefined),
      } as RunTicketDeps,
    );
    expect(result.outcome.kind).toBe('NO-KEY');
  }, 2000);
});
