import { describe, expect, it } from 'vitest';
import {
  BudgetExceededError,
  BudgetLedger,
  DEFAULT_CALL_ESTIMATES,
  type CallCostReading,
  InvalidConfigError,
} from '../src/index.js';

const measured = (tokens: number, usd: number): CallCostReading => ({
  tokens: { available: true, tokens },
  dollars: { available: true, usd },
});

const unavailable = (reason: string): CallCostReading => ({
  tokens: { available: false, reason },
  dollars: { available: false, reason },
});

const unavailableTokensMeasuredDollars = (reason: string, usd: number): CallCostReading => ({
  tokens: { available: false, reason },
  dollars: { available: true, usd },
});

const measuredTokensUnavailableDollars = (tokens: number, reason: string): CallCostReading => ({
  tokens: { available: true, tokens },
  dollars: { available: false, reason },
});

describe('the per-ticket budget ledger', () => {
  it('refuses a call it cannot afford, before the call happens', () => {
    const ledger = new BudgetLedger(100, 10);
    ledger.settle(ledger.reserve('fix', 90), measured(90, 9));
    expect(() => ledger.reserve('fix', 20)).toThrow(BudgetExceededError);
    expect(ledger.committedTokens).toBe(90);
    expect(ledger.committedDollars).toBe(9);
    expect(ledger.callCount).toBe(1);
  });

  it('counts outstanding reservations, so two calls in flight cannot share the same headroom', () => {
    const ledger = new BudgetLedger(100, 10);
    const a = ledger.reserve('fix', 60);
    expect(ledger.openReservations).toBe(1);
    expect(() => ledger.reserve('refute', 60)).toThrow(BudgetExceededError);
    ledger.settle(a, measured(10, 1));
    expect(ledger.openReservations).toBe(0);
    // With the first call settled cheaply, the second now fits.
    expect(() => ledger.reserve('refute', 60)).not.toThrow();
  });

  it('carries the evidence a human needs in the refusal', () => {
    const ledger = new BudgetLedger(100, 10);
    ledger.settle(ledger.reserve('fix', 80), measured(80, 8));
    try {
      ledger.reserve('refute', 50);
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(BudgetExceededError);
      const e = err as BudgetExceededError;
      expect(e.dimension).toBe('tokens');
      expect(e.capTokens).toBe(100);
      expect(e.committedTokens).toBe(80);
      expect(e.requestedTokens).toBe(50);
      expect(e.capUsd).toBe(10);
      expect(e.committedUsd).toBe(8);
    }
  });

  it('rejects a non-positive cap and a non-positive estimate rather than defaulting one', () => {
    expect(() => new BudgetLedger(0, 10)).toThrow(InvalidConfigError);
    expect(() => new BudgetLedger(Number.NaN, 10)).toThrow(InvalidConfigError);
    expect(() => new BudgetLedger(100, 0)).toThrow(InvalidConfigError);
    expect(() => new BudgetLedger(100, 10).reserve('fix', 0)).toThrow(InvalidConfigError);
  });

  it('refuses to settle the same reservation twice', () => {
    const ledger = new BudgetLedger(1000, 10);
    const r = ledger.reserve('fix', 10);
    ledger.settle(r, measured(10, 0.1));
    expect(() => ledger.settle(r, measured(10, 0.1))).toThrow(InvalidConfigError);
  });
});

describe('an unavailable cost reading is not free', () => {
  it('charges the pre-authorised estimate, never zero', () => {
    const ledger = new BudgetLedger(1_000_000, 10);
    ledger.settle(ledger.reserve('fix', 500_000), unavailable('engine reported no usage'));
    expect(ledger.committedTokens).toBe(500_000);
    expect(ledger.committedDollars).toBe(5);
    expect(ledger.unavailableTokenCount).toBe(1);
    expect(ledger.unavailableDollarCount).toBe(1);
  });

  it('marks the accounting degraded, so the total is not publishable as a measurement', () => {
    const ledger = new BudgetLedger(1_000_000, 10);
    expect(ledger.accounting).toBe('exact');
    ledger.settle(ledger.reserve('triage', 30_000), measured(12_345, 0.4));
    expect(ledger.accounting).toBe('exact');
    ledger.settle(ledger.reserve('refute', 300_000), unavailable('engine reported no usage'));
    expect(ledger.accounting).toBe('degraded');
    expect(ledger.committedTokens).toBe(312_345);
    expect(ledger.unavailableDollarCount).toBe(1);
  });

  it('still binds the token cap: unmeasured calls escalate exactly like measured ones', () => {
    const ledger = new BudgetLedger(1_000_000, 10);
    ledger.settle(ledger.reserve('fix', 500_000), unavailable('engine reported no usage'));
    ledger.settle(ledger.reserve('fix', 500_000), unavailable('engine reported no usage'));
    expect(ledger.committedTokens).toBe(1_000_000);
    // If unavailable were charged as zero, this third call would be affordable
    // forever — the alarm would be silent precisely when telemetry is broken.
    expect(() => ledger.reserve('fix', 500_000)).toThrow(BudgetExceededError);
  });

  it('still binds the dollar cap when dollars are unmeasured', () => {
    const ledger = new BudgetLedger(1_000_000, 1);
    ledger.settle(ledger.reserve('fix', 500_000), measuredTokensUnavailableDollars(100, 'missing total_cost_usd'));
    ledger.settle(ledger.reserve('fix', 500_000), measuredTokensUnavailableDollars(100, 'missing total_cost_usd'));
    expect(ledger.committedDollars).toBe(1);
    expect(() => ledger.reserve('fix', 100_000)).toThrow(BudgetExceededError);
  });

  it('counts a failed turn with measured dollars as measured spend', () => {
    const ledger = new BudgetLedger(1_000_000, 10);
    ledger.settle(
      ledger.reserve('fix', 500_000),
      unavailableTokensMeasuredDollars('usage unavailable on capped abort', 0.037164),
    );
    expect(ledger.committedTokens).toBe(500_000);
    expect(ledger.committedDollars).toBeCloseTo(0.037164, 9);
    expect(ledger.unavailableTokenCount).toBe(1);
    expect(ledger.unavailableDollarCount).toBe(0);
    expect(ledger.accounting).toBe('degraded');
  });

  it('treats an unusable number as unavailable rather than as knowledge', () => {
    const ledger = new BudgetLedger(1_000_000, 10);
    ledger.settle(
      ledger.reserve('fix', 500_000),
      measured(Number.NaN, Number.NaN),
    );
    expect(ledger.committedTokens).toBe(500_000);
    expect(ledger.committedDollars).toBe(5);
    expect(ledger.unavailableTokenCount).toBe(1);
    expect(ledger.unavailableDollarCount).toBe(1);
    expect(ledger.accounting).toBe('degraded');
  });

  it('accepts a genuine zero-cost call, which is a different claim from "unknown"', () => {
    const ledger = new BudgetLedger(1_000, 10);
    ledger.settle(ledger.reserve('adjudicate', 60), measured(0, 0));
    expect(ledger.committedTokens).toBe(0);
    expect(ledger.committedDollars).toBe(0);
    expect(ledger.unavailableTokenCount).toBe(0);
    expect(ledger.unavailableDollarCount).toBe(0);
    expect(ledger.accounting).toBe('exact');
  });
});

describe('ledger snapshots survive a restart', () => {
  it('restores spend so a resume cannot reset the cap', () => {
    const ledger = new BudgetLedger(1_000, 10);
    ledger.settle(ledger.reserve('fix', 400), measured(400, 3.2));
    ledger.settle(ledger.reserve('fix', 400), unavailable('no usage'));
    const snap = ledger.snapshot();
    expect(snap).toEqual({
      capTokens: 1_000,
      capUsd: 10,
      committedTokens: 800,
      committedDollars: 7.2,
      callCount: 2,
      unavailableTokenCount: 1,
      unavailableDollarCount: 1,
      stageDollars: {
        fix: { committedUsd: 7.2, unavailableCount: 1 },
      },
    });

    const resumed = new BudgetLedger(1_000, 10, snap);
    expect(resumed.committedTokens).toBe(800);
    expect(resumed.committedDollars).toBe(7.2);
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
