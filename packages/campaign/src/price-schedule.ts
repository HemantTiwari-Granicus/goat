import type { ClaudeModel } from '@wcag-bot/fix-agent';

export interface ModelTokenRates {
  readonly inputUsdPerMillion: number;
  readonly outputUsdPerMillion: number;
}

export interface PriceSchedule {
  readonly id: string;
  readonly effectiveDate: string;
  readonly ratesByModel: Readonly<Record<ClaudeModel, ModelTokenRates>>;
  readonly cacheReadMultiplier: number;
  readonly cacheWriteMultiplier: number;
}

export interface TokenMix {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadTokens: number;
  readonly cacheWriteTokens: number;
}

export const PRICE_SCHEDULE_2026_08_21: PriceSchedule = {
  id: 'claude-list-2026-08-21',
  effectiveDate: '2026-08-21',
  ratesByModel: {
    'claude-haiku-4-5-20251001': {
      inputUsdPerMillion: 1.0,
      outputUsdPerMillion: 5.0,
    },
    'claude-sonnet-5': {
      inputUsdPerMillion: 3.0,
      outputUsdPerMillion: 15.0,
    },
    'claude-opus-5': {
      inputUsdPerMillion: 5.0,
      outputUsdPerMillion: 25.0,
    },
  },
  /**
   * Source: ADR 0005 Appendix A.4.
   * Measured multipliers on this host:
   * - cache read: 0.1x input rate
   * - cache write: 2.0x input rate (1-hour cache writes)
   */
  cacheReadMultiplier: 0.1,
  cacheWriteMultiplier: 2.0,
};

export const ACTIVE_PRICE_SCHEDULE = PRICE_SCHEDULE_2026_08_21;

const TOKENS_PER_MILLION = 1_000_000;

function assertFiniteNonNegative(label: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${label} must be a non-negative finite number, got ${String(value)}`);
  }
}

export function priceTokenMix(
  model: ClaudeModel,
  tokenMix: TokenMix,
  schedule: PriceSchedule = ACTIVE_PRICE_SCHEDULE,
): number {
  assertFiniteNonNegative('inputTokens', tokenMix.inputTokens);
  assertFiniteNonNegative('outputTokens', tokenMix.outputTokens);
  assertFiniteNonNegative('cacheReadTokens', tokenMix.cacheReadTokens);
  assertFiniteNonNegative('cacheWriteTokens', tokenMix.cacheWriteTokens);

  const rates = schedule.ratesByModel[model];
  if (rates === undefined) {
    throw new Error(`price schedule '${schedule.id}' has no rates for model '${model}'`);
  }

  const inputUsd = (tokenMix.inputTokens / TOKENS_PER_MILLION) * rates.inputUsdPerMillion;
  const outputUsd = (tokenMix.outputTokens / TOKENS_PER_MILLION) * rates.outputUsdPerMillion;
  const cacheReadUsd =
    (tokenMix.cacheReadTokens / TOKENS_PER_MILLION) *
    rates.inputUsdPerMillion *
    schedule.cacheReadMultiplier;
  const cacheWriteUsd =
    (tokenMix.cacheWriteTokens / TOKENS_PER_MILLION) *
    rates.inputUsdPerMillion *
    schedule.cacheWriteMultiplier;

  return inputUsd + outputUsd + cacheReadUsd + cacheWriteUsd;
}

export function priceInputTokenEquivalent(
  model: ClaudeModel,
  tokens: number,
  schedule: PriceSchedule = ACTIVE_PRICE_SCHEDULE,
): number {
  assertFiniteNonNegative('tokens', tokens);
  return priceTokenMix(
    model,
    {
      inputTokens: tokens,
      outputTokens: 0,
      cacheReadTokens: 0,
      cacheWriteTokens: 0,
    },
    schedule,
  );
}
