import { describe, expect, it } from 'vitest';
import { DEFAULT_CALL_ESTIMATES } from '@wcag-bot/driver';
import { CLAUDE_MODEL_LADDER } from '@wcag-bot/fix-agent';
import { predictCost } from '../src/predicted-cost.js';
import { ACTIVE_PRICE_SCHEDULE, priceInputTokenEquivalent } from '../src/price-schedule.js';

describe('predicted cost provenance', () => {
  it('uses the measured prior when present', () => {
    const prediction = predictCost({ tier: 'hard', measuredPriorUsd: 0.42 });
    expect(prediction).toEqual({
      kind: 'predicted',
      value: {
        usd: 0.42,
        provenance: 'measured-prior',
        scheduleId: ACTIVE_PRICE_SCHEDULE.id,
      },
    });
  });

  it('uses tier-default provenance when no measured prior exists', () => {
    const prediction = predictCost({ tier: 'medium' });
    expect(prediction.kind).toBe('predicted');
    if (prediction.kind !== 'predicted') {
      throw new Error('expected a predicted result');
    }
    const haiku = CLAUDE_MODEL_LADDER[0];
    if (haiku === undefined) {
      throw new Error('CLAUDE_MODEL_LADDER is unexpectedly empty');
    }
    const estimateTokens = Object.values(DEFAULT_CALL_ESTIMATES).reduce((sum, value) => sum + value, 0);
    const expectedUsd = priceInputTokenEquivalent(haiku, estimateTokens);
    expect(prediction.value.usd).toBe(expectedUsd);
    expect(prediction.value.provenance).toBe('tier-default');
  });

  it('refuses when there is neither measured prior nor tier (no silent fallback path)', () => {
    const prediction = predictCost({});
    expect(prediction).toEqual({
      kind: 'refused',
      refusal: {
        kind: 'missing-tier',
        reason: 'No measured prior is available and ticket tier was not provided.',
      },
    });
  });
});
