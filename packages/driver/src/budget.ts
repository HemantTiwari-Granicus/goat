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

export interface BudgetSnapshot {
  readonly capTokens: number;
  readonly committedTokens: number;
  readonly callCount: number;
  readonly unavailableCount: number;
}

export interface Reservation {
  readonly id: number;
  readonly estimateTokens: number;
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
 */
export class BudgetLedger {
  readonly #capTokens: number;
  #committed: number;
  #callCount: number;
  #unavailableCount: number;
  #nextId = 1;
  readonly #open = new Map<number, Reservation>();

  constructor(capTokens: number, restore?: BudgetSnapshot) {
    if (!Number.isFinite(capTokens) || capTokens <= 0) {
      throw new InvalidConfigError(`budgetCapTokens must be a positive finite number, got ${String(capTokens)}`);
    }
    this.#capTokens = capTokens;
    this.#committed = restore?.committedTokens ?? 0;
    this.#callCount = restore?.callCount ?? 0;
    this.#unavailableCount = restore?.unavailableCount ?? 0;
  }

  get capTokens(): number {
    return this.#capTokens;
  }
  get committedTokens(): number {
    return this.#committed;
  }
  get callCount(): number {
    return this.#callCount;
  }
  get unavailableCount(): number {
    return this.#unavailableCount;
  }
  /** `degraded` once any call's cost could not be read. */
  get accounting(): 'exact' | 'degraded' {
    return this.#unavailableCount > 0 ? 'degraded' : 'exact';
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
  /** True once committed spend has crossed the cap; the driver escalates on it. */
  get overCap(): boolean {
    return this.#committed > this.#capTokens;
  }

  /**
   * Reserve budget for a call that has NOT been made yet. Throws if the call
   * cannot be afforded — before anything is invoked.
   *
   * Outstanding reservations count against the cap, so two calls in flight
   * cannot both slip through on the same headroom.
   */
  reserve(kind: string, estimateTokens: number): Reservation {
    if (!Number.isFinite(estimateTokens) || estimateTokens <= 0) {
      throw new InvalidConfigError(
        `call estimate for '${kind}' must be a positive finite number, got ${String(estimateTokens)}`,
      );
    }
    const reserved = this.reservedTokens;
    if (this.#committed + reserved + estimateTokens > this.#capTokens) {
      throw new BudgetExceededError(this.#capTokens, this.#committed, reserved, estimateTokens);
    }
    const r: Reservation = { id: this.#nextId++, estimateTokens, kind };
    this.#open.set(r.id, r);
    return r;
  }

  /** Settle a reservation against what the call actually cost. */
  settle(reservation: Reservation, reading: CostReading): void {
    if (!this.#open.delete(reservation.id)) {
      throw new InvalidConfigError(`reservation ${reservation.id} ('${reservation.kind}') was already settled`);
    }
    this.#callCount += 1;
    if (reading.available) {
      if (!Number.isFinite(reading.tokens) || reading.tokens < 0) {
        // An unusable number is not knowledge. Treat it exactly as unavailable.
        this.#unavailableCount += 1;
        this.#committed += reservation.estimateTokens;
        return;
      }
      this.#committed += reading.tokens;
      return;
    }
    this.#unavailableCount += 1;
    this.#committed += reservation.estimateTokens;
  }

  snapshot(): BudgetSnapshot {
    return {
      capTokens: this.#capTokens,
      committedTokens: this.#committed,
      callCount: this.#callCount,
      unavailableCount: this.#unavailableCount,
    };
  }
}
