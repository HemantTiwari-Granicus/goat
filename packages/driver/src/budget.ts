import { BudgetExceededError, InvalidConfigError } from './errors.js';

/**
 * What a model call cost.
 *
 * `available: false` is the typed refusal a telemetry implementation returns
 * when the engine reported no usage. It exists so that "we do not know" is a
 * value the budget has to handle, rather than a zero it silently absorbs.
 */
export type CostReading =
  | { readonly available: true; readonly tokens: number }
  | { readonly available: false; readonly reason: string };

/**
 * What the same call cost in dollars.
 *
 * Mirrors `CostReading` exactly: this ledger tracks "we know" and "we do not
 * know" as explicit values, never as a silent zero.
 */
export type DollarReading =
  | { readonly available: true; readonly usd: number }
  | { readonly available: false; readonly reason: string };

/** One call's spend reading across both dimensions. */
export interface CallCostReading {
  readonly tokens: CostReading;
  readonly dollars: DollarReading;
}

export interface StageDollarSnapshot {
  readonly committedUsd: number;
  readonly unavailableCount: number;
}

export interface BudgetSnapshot {
  readonly capTokens: number;
  readonly capUsd: number;
  readonly committedTokens: number;
  readonly committedDollars: number;
  readonly callCount: number;
  readonly unavailableTokenCount: number;
  readonly unavailableDollarCount: number;
  readonly stageDollars: Readonly<Record<string, StageDollarSnapshot>>;
}

export interface Reservation {
  readonly id: number;
  readonly estimateTokens: number;
  readonly estimateUsd: number;
  readonly kind: string;
}

/**
 * Per-ticket budget cap (ARCHITECTURE §6: *"per-ticket token/dollar budget,
 * checked before each model call"*; cost-critique §2.10: a variance alarm, not
 * a mean-reducer — it stops one ticket quietly eating 9.4M).
 *
 * ### The unavailable-cost decision
 *
 * When telemetry answers `{available: false}`, this ledger **charges the
 * reservation's estimate** and marks the accounting `degraded`. It never
 * charges zero.
 *
 * Why not zero: an engine that reports no usage is the exact condition under
 * which unbounded spend is possible, so treating it as free disables the alarm
 * precisely when it is needed. The variance alarm would be strongest on healthy
 * runs and absent on broken ones.
 *
 * Why the estimate and not, say, the cap: the estimate is the amount that was
 * *pre-authorised* for that call — the largest spend we agreed to before making
 * it. Charging it is the conservative reading that is still bounded by a
 * decision someone made. If the estimate is systematically low, the ledger
 * under-counts, which is why a run containing any unavailable reading is marked
 * `degraded` and must not be published as a measured cost number
 * (TICKET-CALIBRATION §9 targets are *measurement* targets — a degraded ledger
 * cannot supply one).
 *
 * Why not escalate immediately on the first unavailable reading: that would let
 * a telemetry outage abort tickets whose work is fine, converting an accounting
 * fault into a fix-pipeline fault. The escalation still happens — at the cap,
 * on charged estimates — and it happens *sooner* than it would with exact
 * accounting whenever the estimate exceeds the true cost.
 *
 * ### The dollar-estimate fallback
 *
 * `CallKind` has token estimates only today. When a call has no explicit dollar
 * estimate, this ledger derives one by preserving the same fraction of the
 * ticket cap:
 *
 *   estimateUsd = capUsd * (estimateTokens / capTokens)
 *
 * This keeps both caps live without inventing a second per-call table.
 */
export class BudgetLedger {
  readonly #capTokens: number;
  readonly #capUsd: number;
  #committedTokens: number;
  #committedDollars: number;
  #callCount: number;
  #unavailableTokenCount: number;
  #unavailableDollarCount: number;
  #nextId = 1;
  readonly #open = new Map<number, Reservation>();
  readonly #stageDollars = new Map<string, StageDollarSnapshot>();

  constructor(capTokens: number, capUsd: number, restore?: BudgetSnapshot) {
    if (!Number.isFinite(capTokens) || capTokens <= 0) {
      throw new InvalidConfigError(`budgetCapTokens must be a positive finite number, got ${String(capTokens)}`);
    }
    if (!Number.isFinite(capUsd) || capUsd <= 0) {
      throw new InvalidConfigError(`maxBudgetUsd must be a positive finite number, got ${String(capUsd)}`);
    }
    this.#capTokens = capTokens;
    this.#capUsd = capUsd;
    this.#committedTokens = restore?.committedTokens ?? 0;
    this.#committedDollars = restore?.committedDollars ?? 0;
    this.#callCount = restore?.callCount ?? 0;
    this.#unavailableTokenCount = restore?.unavailableTokenCount ?? 0;
    this.#unavailableDollarCount = restore?.unavailableDollarCount ?? 0;
    for (const [kind, row] of Object.entries(restore?.stageDollars ?? {})) {
      this.#stageDollars.set(kind, {
        committedUsd: row.committedUsd,
        unavailableCount: row.unavailableCount,
      });
    }
  }

  get capTokens(): number {
    return this.#capTokens;
  }
  get capUsd(): number {
    return this.#capUsd;
  }
  get committedTokens(): number {
    return this.#committedTokens;
  }
  get committedDollars(): number {
    return this.#committedDollars;
  }
  get callCount(): number {
    return this.#callCount;
  }
  get unavailableTokenCount(): number {
    return this.#unavailableTokenCount;
  }
  get unavailableDollarCount(): number {
    return this.#unavailableDollarCount;
  }
  /** `degraded` once any call's cost could not be read. */
  get accounting(): 'exact' | 'degraded' {
    return this.#unavailableTokenCount > 0 || this.#unavailableDollarCount > 0 ? 'degraded' : 'exact';
  }
  /** Outstanding, unsettled reservations. Observable so ordering can be tested. */
  get openReservations(): number {
    return this.#open.size;
  }
  get reservedTokens(): number {
    let sum = 0;
    for (const r of this.#open.values()) sum += r.estimateTokens;
    return sum;
  }
  get reservedDollars(): number {
    let sum = 0;
    for (const r of this.#open.values()) sum += r.estimateUsd;
    return sum;
  }
  get stageDollars(): Readonly<Record<string, StageDollarSnapshot>> {
    const out: Record<string, StageDollarSnapshot> = {};
    for (const [kind, row] of this.#stageDollars.entries()) out[kind] = row;
    return out;
  }
  /** True once committed spend has crossed the cap; the driver escalates on it. */
  get overCap(): boolean {
    return this.#committedTokens > this.#capTokens || this.#committedDollars > this.#capUsd;
  }

  /**
   * Reserve budget for a call that has NOT been made yet. Throws if the call
   * cannot be afforded — before anything is invoked.
   *
   * Outstanding reservations count against the cap, so two calls in flight
   * cannot both slip through on the same headroom.
   */
  reserve(kind: string, estimateTokens: number, estimateUsd?: number): Reservation {
    if (!Number.isFinite(estimateTokens) || estimateTokens <= 0) {
      throw new InvalidConfigError(
        `call estimate for '${kind}' must be a positive finite number, got ${String(estimateTokens)}`,
      );
    }
    const resolvedUsd =
      estimateUsd ?? (this.#capUsd * estimateTokens) / this.#capTokens;
    if (!Number.isFinite(resolvedUsd) || resolvedUsd <= 0) {
      throw new InvalidConfigError(
        `dollar estimate for '${kind}' must be a positive finite number, got ${String(resolvedUsd)}`,
      );
    }
    const reserved = this.reservedTokens;
    const reservedUsd = this.reservedDollars;
    if (this.#committedTokens + reserved + estimateTokens > this.#capTokens) {
      throw new BudgetExceededError({
        dimension: 'tokens',
        capTokens: this.#capTokens,
        committedTokens: this.#committedTokens,
        reservedTokens: reserved,
        requestedTokens: estimateTokens,
        capUsd: this.#capUsd,
        committedUsd: this.#committedDollars,
        reservedUsd,
        requestedUsd: resolvedUsd,
      });
    }
    if (this.#committedDollars + reservedUsd + resolvedUsd > this.#capUsd) {
      throw new BudgetExceededError({
        dimension: 'usd',
        capTokens: this.#capTokens,
        committedTokens: this.#committedTokens,
        reservedTokens: reserved,
        requestedTokens: estimateTokens,
        capUsd: this.#capUsd,
        committedUsd: this.#committedDollars,
        reservedUsd,
        requestedUsd: resolvedUsd,
      });
    }
    const r: Reservation = { id: this.#nextId++, estimateTokens, estimateUsd: resolvedUsd, kind };
    this.#open.set(r.id, r);
    return r;
  }

  /** Settle a reservation against what the call actually cost. */
  settle(reservation: Reservation, reading: CallCostReading): void {
    if (!this.#open.delete(reservation.id)) {
      throw new InvalidConfigError(`reservation ${reservation.id} ('${reservation.kind}') was already settled`);
    }
    this.#callCount += 1;
    const tokenCharge = this.#tokenCharge(reservation, reading.tokens);
    const dollarCharge = this.#dollarCharge(reservation, reading.dollars);
    this.#committedTokens += tokenCharge;
    this.#committedDollars += dollarCharge;
    this.#recordStageDollars(reservation.kind, dollarCharge, reading.dollars.available);
  }

  snapshot(): BudgetSnapshot {
    return {
      capTokens: this.#capTokens,
      capUsd: this.#capUsd,
      committedTokens: this.#committedTokens,
      committedDollars: this.#committedDollars,
      callCount: this.#callCount,
      unavailableTokenCount: this.#unavailableTokenCount,
      unavailableDollarCount: this.#unavailableDollarCount,
      stageDollars: this.stageDollars,
    };
  }

  #tokenCharge(reservation: Reservation, reading: CostReading): number {
    if (reading.available) {
      if (!Number.isFinite(reading.tokens) || reading.tokens < 0) {
        // An unusable number is not knowledge. Treat it exactly as unavailable.
        this.#unavailableTokenCount += 1;
        return reservation.estimateTokens;
      }
      return reading.tokens;
    }
    this.#unavailableTokenCount += 1;
    return reservation.estimateTokens;
  }

  #dollarCharge(reservation: Reservation, reading: DollarReading): number {
    if (reading.available) {
      if (!Number.isFinite(reading.usd) || reading.usd < 0) {
        this.#unavailableDollarCount += 1;
        return reservation.estimateUsd;
      }
      return reading.usd;
    }
    this.#unavailableDollarCount += 1;
    return reservation.estimateUsd;
  }

  #recordStageDollars(kind: string, chargedUsd: number, wasMeasured: boolean): void {
    const current = this.#stageDollars.get(kind) ?? { committedUsd: 0, unavailableCount: 0 };
    this.#stageDollars.set(kind, {
      committedUsd: current.committedUsd + chargedUsd,
      unavailableCount: current.unavailableCount + (wasMeasured ? 0 : 1),
    });
  }
}
