import { DEFAULT_CALL_ESTIMATES } from '@wcag-bot/driver';
import { CLAUDE_MODEL_LADDER, type ClaudeModel } from '@wcag-bot/fix-agent';
import { ACTIVE_PRICE_SCHEDULE, type PriceSchedule, priceInputTokenEquivalent } from './price-schedule.js';

export type TicketTier = 'easy' | 'medium' | 'hard';

export type PredictedCostProvenance = 'measured-prior' | 'tier-default';

export interface PredictedCost {
  readonly usd: number;
  readonly provenance: PredictedCostProvenance;
  readonly scheduleId: string;
}

export interface PredictedCostRefusal {
  readonly kind: 'missing-tier';
  readonly reason: string;
}

export type PredictedCostResult =
  | { readonly kind: 'predicted'; readonly value: PredictedCost }
  | { readonly kind: 'refused'; readonly refusal: PredictedCostRefusal };

export interface PredictCostInput {
  readonly tier?: TicketTier;
  readonly measuredPriorUsd?: number;
  readonly schedule?: PriceSchedule;
}

const CALL_ESTIMATE_TOTAL_TOKENS = Object.values(DEFAULT_CALL_ESTIMATES).reduce(
  (sum, value) => sum + value,
  0,
);

const HAIKU_RUNG: ClaudeModel | undefined = CLAUDE_MODEL_LADDER[0];

function assertFiniteNonNegative(label: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${label} must be a non-negative finite number, got ${String(value)}`);
  }
}

function tierDefaultUsd(schedule: PriceSchedule): number {
  if (HAIKU_RUNG === undefined) {
    throw new Error('CLAUDE_MODEL_LADDER is empty; no Haiku rung exists for tier-default pricing');
  }
  /**
   * ponytail: B8 recalibration is explicitly deferred. Until that lands,
   * DEFAULT_CALL_ESTIMATES are one untiered estimate bucket. The ceiling is that
   * easy/medium/hard get the same dollar default. Upgrade path: replace this
   * input-token-equivalent pricing with per-tier measured stage envelopes.
   */
  return priceInputTokenEquivalent(HAIKU_RUNG, CALL_ESTIMATE_TOTAL_TOKENS, schedule);
}

export function predictCost(input: PredictCostInput): PredictedCostResult {
  const schedule = input.schedule ?? ACTIVE_PRICE_SCHEDULE;
  if (input.measuredPriorUsd !== undefined) {
    assertFiniteNonNegative('measuredPriorUsd', input.measuredPriorUsd);
    return {
      kind: 'predicted',
      value: {
        usd: input.measuredPriorUsd,
        provenance: 'measured-prior',
        scheduleId: schedule.id,
      },
    };
  }

  if (input.tier === undefined) {
    return {
      kind: 'refused',
      refusal: {
        kind: 'missing-tier',
        reason: 'No measured prior is available and ticket tier was not provided.',
      },
    };
  }

  return {
    kind: 'predicted',
    value: {
      usd: tierDefaultUsd(schedule),
      provenance: 'tier-default',
      scheduleId: schedule.id,
    },
  };
}
