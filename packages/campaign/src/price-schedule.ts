import { UnpricedModelError } from './errors.js';

/**
 * Where a rate came from. Required on every row.
 *
 * Finding 7 of the 2026-08-21 refutation: the Opus row sat beside two measured
 * ones under a JSDoc reading *"Source: ADR 0005 Appendix A.4. Measured
 * multipliers on this host"*, and the record carried no field that could tell
 * the two apart — so nothing downstream could either. A measured rate and a
 * rate obtained by multiplying a measured one are different claims and this
 * field is where they stop looking the same.
 */
export type RateProvenance = 'measured' | 'derived-by-ratio';

export interface ModelRate {
  readonly inputUsdPerMillion: number;
  readonly outputUsdPerMillion: number;
  /** Cache **read** as a multiple of the input rate. Measured 0.1×; see A.4. */
  readonly cacheReadMultiplier: number;
  /**
   * Cache **write** as a multiple of the input rate.
   *
   * Measured **2.0×**, not the 1.25× a reader expects: in 7 of 7 runs
   * `usage.cache_creation.ephemeral_5m_input_tokens` is 0 and every cached token
   * sits in `ephemeral_1h_input_tokens`, so the 1-hour multiplier applies. The
   * 5-minute rate is 1.25×; using it under-prices every cache-write token by
   * 1.6×.
   */
  readonly cacheWriteMultiplier: number;
  readonly provenance: RateProvenance;
  /** The document and line the rate is read off. Checked by a reviewer, not by code. */
  readonly source: string;
}

export interface PriceSchedule {
  readonly id: string;
  /**
   * Rates keyed by canonical model id. Dated ids (`claude-haiku-4-5-20251001`)
   * resolve onto these — see `resolvePricedModel`.
   */
  readonly rates: Readonly<Record<string, ModelRate>>;
}

/**
 * Token counts for one model row. Every field is required.
 *
 * The four counters are ADR 0005's, and they are disjoint (§A.1), which is what
 * makes summing them correct. No field is optional: an absent `cacheWrite` and a
 * measured zero are different claims, and on this provider the cache-write
 * counter is the one that dominates the bill.
 */
export interface TokenMix {
  readonly input: number;
  readonly output: number;
  readonly cacheRead: number;
  readonly cacheWrite: number;
}

const USD_PER_TOKEN_DIVISOR = 1_000_000;

const A4 = 'docs/decisions/0005-effective-tokens.md §A.4 — fitted on 7 measured `claude -p` runs, 2026-08-21';

/**
 * The schedule `total_cost_usd` reproduced on this host on 2026-08-21.
 *
 * **What this number is, exactly:** the *list-price equivalent* of the tokens
 * `modelUsage` reports (§A.4). Whether this host's login is invoiced that amount
 * depends on a subscription the envelope does not reveal, so every dollar this
 * package emits carries that qualifier.
 *
 * Two of the three rows are measured. Opus is not, and says so.
 */
export const CLAUDE_LIST_2026_08_21: PriceSchedule = {
  id: 'claude-list-2026-08-21',
  rates: {
    'claude-haiku-4-5': {
      inputUsdPerMillion: 1.0,
      outputUsdPerMillion: 5.0,
      cacheReadMultiplier: 0.1,
      cacheWriteMultiplier: 2.0,
      provenance: 'measured',
      source: A4,
    },
    'claude-sonnet-5': {
      // List, not the introductory $2.00/$10.00. Measured: `total_cost_usd`
      // reproduces Sonnet at list, so there is no 2× regime to plan around.
      inputUsdPerMillion: 3.0,
      outputUsdPerMillion: 15.0,
      cacheReadMultiplier: 0.1,
      cacheWriteMultiplier: 2.0,
      provenance: 'measured',
      source: A4,
    },
    'claude-opus-5': {
      // NOT in ADR 0005 §A.4 — that appendix has no Opus row, because no Opus
      // call was measured. This is the 5× price ratio applied to Haiku, and the
      // plan line it comes from labels it unmeasured in as many words.
      inputUsdPerMillion: 5.0,
      outputUsdPerMillion: 25.0,
      cacheReadMultiplier: 0.1,
      cacheWriteMultiplier: 2.0,
      provenance: 'derived-by-ratio',
      source: 'docs/plans/2026-08-21-ten-ticket-dollar-budget.md:81 — "by price ratio — unmeasured"',
    },
  },
};

export const ACTIVE_PRICE_SCHEDULE: PriceSchedule = CLAUDE_LIST_2026_08_21;

/** `claude-haiku-4-5-20251001` → `claude-haiku-4-5`. Any other id is left alone. */
const DATED_SUFFIX = /-\d{8}$/;

/**
 * The canonical id this schedule prices `model` under, or a refusal.
 *
 * The envelope keys `modelUsage` by dated id and carries the canonical id in a
 * sibling field; the ladder in `@wcag-bot/fix-agent` uses the dated id for
 * Haiku and undated ids for the other two rungs. Both have to land on the same
 * rate, and an id that lands on neither is refused rather than priced at a
 * neighbour's rate.
 */
export function resolvePricedModel(model: string, schedule: PriceSchedule = ACTIVE_PRICE_SCHEDULE): string {
  if (Object.hasOwn(schedule.rates, model)) return model;
  const undated = model.replace(DATED_SUFFIX, '');
  if (Object.hasOwn(schedule.rates, undated)) return undated;
  throw new UnpricedModelError(model, schedule.id, Object.keys(schedule.rates).sort());
}

export function rateFor(model: string, schedule: PriceSchedule = ACTIVE_PRICE_SCHEDULE): ModelRate {
  const rate = schedule.rates[resolvePricedModel(model, schedule)];
  // Unreachable while `resolvePricedModel` only returns keys it found, but the
  // index signature cannot say so and a silent `undefined` here would price a
  // whole ticket at NaN.
  if (rate === undefined) throw new UnpricedModelError(model, schedule.id, Object.keys(schedule.rates).sort());
  return rate;
}

/**
 * The dollar cost of one model row's four counters. **The only place in this
 * package where a token becomes a dollar.**
 *
 * Every one of the four terms is exercised by `test/price-schedule.test.ts`
 * against the eleven recorded envelopes plus a per-rate assertion, because on
 * the rejected branch the sole caller passed `output: 0, cacheRead: 0,
 * cacheWrite: 0` and three rates therefore never executed anywhere — the suite
 * stayed green with all three of the warned-about wrong values planted.
 */
export function priceTokenMix(
  model: string,
  mix: TokenMix,
  schedule: PriceSchedule = ACTIVE_PRICE_SCHEDULE,
): number {
  const rate = rateFor(model, schedule);
  const inputUsd = (mix.input * rate.inputUsdPerMillion) / USD_PER_TOKEN_DIVISOR;
  const outputUsd = (mix.output * rate.outputUsdPerMillion) / USD_PER_TOKEN_DIVISOR;
  const cacheReadUsd =
    (mix.cacheRead * rate.inputUsdPerMillion * rate.cacheReadMultiplier) / USD_PER_TOKEN_DIVISOR;
  const cacheWriteUsd =
    (mix.cacheWrite * rate.inputUsdPerMillion * rate.cacheWriteMultiplier) / USD_PER_TOKEN_DIVISOR;
  return inputUsd + outputUsd + cacheReadUsd + cacheWriteUsd;
}

export function totalTokens(mix: TokenMix): number {
  return mix.input + mix.output + mix.cacheRead + mix.cacheWrite;
}

/**
 * Scale a mix's *shape* to a token total, keeping the proportions.
 *
 * A blended $/M is a property of the call shape, not of the model (§A.6), so a
 * predicted dollar needs a shape as well as a count. This is how a measured
 * envelope's shape gets applied to an estimated token count.
 */
export function scaleMixTo(shape: TokenMix, tokens: number): TokenMix {
  const total = totalTokens(shape);
  const f = tokens / total;
  return {
    input: shape.input * f,
    output: shape.output * f,
    cacheRead: shape.cacheRead * f,
    cacheWrite: shape.cacheWrite * f,
  };
}
