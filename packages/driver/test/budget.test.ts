import { describe, expect, it } from 'vitest';
import {
  BudgetExceededError,
  BudgetLedger,
  DEFAULT_CALL_ESTIMATES,
  InvalidConfigError,
  type CostReading,
} from '../src/index.js';

describe('the per-ticket budget ledger', () => {
  it('refuses a call it cannot afford, before the call happens', () => {
    const ledger = new BudgetLedger(100);
    ledger.settle(ledger.reserve('fix', 90), { available: true, tokens: 90 });
    expect(() => ledger.reserve('fix', 20)).toThrow(BudgetExceededError);
    expect(ledger.committedTokens).toBe(90);
    expect(ledger.callCount).toBe(1);
  });

  it('counts outstanding reservations, so two calls in flight cannot share the same headroom', () => {
    const ledger = new BudgetLedger(100);
    const a = ledger.reserve('fix', 60);
    expect(ledger.openReservations).toBe(1);
    expect(() => ledger.reserve('refute', 60)).toThrow(BudgetExceededError);
    ledger.settle(a, { available: true, tokens: 10 });
    expect(ledger.openReservations).toBe(0);
    // With the first call settled cheaply, the second now fits.
    expect(() => ledger.reserve('refute', 60)).not.toThrow();
  });

  it('carries the evidence a human needs in the refusal', () => {
    const ledger = new BudgetLedger(100);
    ledger.settle(ledger.reserve('fix', 80), { available: true, tokens: 80 });
    try {
      ledger.reserve('refute', 50);
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(BudgetExceededError);
      const e = err as BudgetExceededError;
      expect(e.capTokens).toBe(100);
      expect(e.committedTokens).toBe(80);
      expect(e.requestedTokens).toBe(50);
    }
  });

  it('rejects a non-positive cap and a non-positive estimate rather than defaulting one', () => {
    expect(() => new BudgetLedger(0)).toThrow(InvalidConfigError);
    expect(() => new BudgetLedger(Number.NaN)).toThrow(InvalidConfigError);
    expect(() => new BudgetLedger(100).reserve('fix', 0)).toThrow(InvalidConfigError);
  });

  it('refuses to settle the same reservation twice', () => {
    const ledger = new BudgetLedger(1000);
    const r = ledger.reserve('fix', 10);
    ledger.settle(r, { available: true, tokens: 10 });
    expect(() => ledger.settle(r, { available: true, tokens: 10 })).toThrow(InvalidConfigError);
  });
});

describe('an unavailable cost reading is not free', () => {
  const unavailable: CostReading = { available: false, reason: 'engine reported no usage' };

  it('charges the pre-authorised estimate, never zero', () => {
    const ledger = new BudgetLedger(1_000_000);
    ledger.settle(ledger.reserve('fix', 500_000), unavailable);
    expect(ledger.committedTokens).toBe(500_000);
    expect(ledger.unavailableCount).toBe(1);
  });

  it('marks the accounting degraded, so the total is not publishable as a measurement', () => {
    const ledger = new BudgetLedger(1_000_000);
    expect(ledger.accounting).toBe('exact');
    ledger.settle(ledger.reserve('triage', 30_000), { available: true, tokens: 12_345 });
    expect(ledger.accounting).toBe('exact');
    ledger.settle(ledger.reserve('refute', 300_000), unavailable);
    expect(ledger.accounting).toBe('degraded');
    expect(ledger.committedTokens).toBe(312_345);
  });

  it('still binds the cap: unmeasured calls escalate exactly like measured ones', () => {
    const ledger = new BudgetLedger(1_000_000);
    ledger.settle(ledger.reserve('fix', 500_000), unavailable);
    ledger.settle(ledger.reserve('fix', 500_000), unavailable);
    expect(ledger.committedTokens).toBe(1_000_000);
    // If unavailable were charged as zero, this third call would be affordable
    // forever — the alarm would be silent precisely when telemetry is broken.
    expect(() => ledger.reserve('fix', 500_000)).toThrow(BudgetExceededError);
  });

  it('treats an unusable number as unavailable rather than as knowledge', () => {
    const ledger = new BudgetLedger(1_000_000);
    ledger.settle(ledger.reserve('fix', 500_000), { available: true, tokens: Number.NaN });
    expect(ledger.committedTokens).toBe(500_000);
    expect(ledger.unavailableCount).toBe(1);
    expect(ledger.accounting).toBe('degraded');
  });

  it('accepts a genuine zero-cost call, which is a different claim from "unknown"', () => {
    const ledger = new BudgetLedger(1_000);
    ledger.settle(ledger.reserve('adjudicate', 60), { available: true, tokens: 0 });
    expect(ledger.committedTokens).toBe(0);
    expect(ledger.unavailableCount).toBe(0);
    expect(ledger.accounting).toBe('exact');
  });
});

describe('ledger snapshots survive a restart', () => {
  it('restores spend so a resume cannot reset the cap', () => {
    const ledger = new BudgetLedger(1_000);
    ledger.settle(ledger.reserve('fix', 400), { available: true, tokens: 400 });
    ledger.settle(ledger.reserve('fix', 400), { available: false, reason: 'no usage' });
    const snap = ledger.snapshot();
    expect(snap).toEqual({ capTokens: 1_000, committedTokens: 800, callCount: 2, unavailableCount: 1 });

    const resumed = new BudgetLedger(1_000, snap);
    expect(resumed.committedTokens).toBe(800);
    expect(resumed.accounting).toBe('degraded');
    expect(() => resumed.reserve('fix', 300)).toThrow(BudgetExceededError);
  });
});

describe('the default call estimates', () => {
  it('are the placeholder sizes this skeleton pre-authorises per seat', () => {
    expect(DEFAULT_CALL_ESTIMATES).toEqual({
      triage: 30_000,
      brief: 5_000,
      fix: 500_000,
      refute: 300_000,
      adjudicate: 60_000,
    });
  });
});
