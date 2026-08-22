import { readdirSync, readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { CLAUDE_MODEL_LADDER } from '@wcag-bot/fix-agent';
import { UnpricedModelError } from '../src/errors.js';
import {
  ACTIVE_PRICE_SCHEDULE,
  priceTokenMix,
  rateFor,
  resolvePricedModel,
  type TokenMix,
} from '../src/price-schedule.js';

/**
 * The pin test, written before the predictor existed.
 *
 * On the rejected branch `priceTokenMix` had exactly one caller and it hardcoded
 * `output: 0, cacheRead: 0, cacheWrite: 0`, so the output rate and both cache
 * multipliers never executed. All three of the wrong values the brief warned
 * about — cache write 1.25×, cache read 0.5×, Sonnet at the introductory rate —
 * were planted and all nine tests still passed. Every rate below therefore has
 * at least one assertion that dies when that one number moves.
 */

const EVIDENCE_DIR = fileURLToPath(
  new URL('../../../docs/history/evidence/2026-08-21-b2-dollar-authority/B2/', import.meta.url),
);

interface ModelUsageRow {
  readonly inputTokens: number;
  readonly outputTokens: number;
  readonly cacheReadInputTokens: number;
  readonly cacheCreationInputTokens: number;
  readonly costUSD: number;
}

interface Envelope {
  readonly total_cost_usd: number;
  readonly modelUsage: Readonly<Record<string, ModelUsageRow>>;
}

function readEnvelopes(): ReadonlyArray<{ file: string; envelope: Envelope }> {
  return readdirSync(EVIDENCE_DIR)
    .filter((name) => name.endsWith('.json'))
    .sort()
    .map((file) => ({ file, envelope: JSON.parse(readFileSync(EVIDENCE_DIR + file, 'utf8')) as Envelope }));
}

function mixOf(row: ModelUsageRow): TokenMix {
  return {
    input: row.inputTokens,
    output: row.outputTokens,
    cacheRead: row.cacheReadInputTokens,
    cacheWrite: row.cacheCreationInputTokens,
  };
}

const ONE_MILLION = 1_000_000;
const NO_TOKENS: TokenMix = { input: 0, output: 0, cacheRead: 0, cacheWrite: 0 };

describe('the price schedule, against the recorded envelopes', () => {
  const envelopes = readEnvelopes();

  it('found the eleven recorded envelopes — a fixture directory that went missing must not read as a pass', () => {
    expect(envelopes.map((e) => e.file)).toEqual([
      'cap-ample-large.json',
      'cap-mid-large.json',
      'cap-tiny-large.json',
      'cap-tiny-small.json',
      'haiku-large-1.json',
      'haiku-large-2.json',
      'haiku-small-1.json',
      'haiku-small-2.json',
      'haiku-small-3.json',
      'sonnet-large-1.json',
      'sonnet-small-1.json',
    ]);
  });

  it('reproduces every model row\u2019s own costUSD, in all thirteen rows', () => {
    let rows = 0;
    for (const { file, envelope } of envelopes) {
      for (const [model, row] of Object.entries(envelope.modelUsage)) {
        rows += 1;
        expect(priceTokenMix(model, mixOf(row)), `${file} / ${model}`).toBeCloseTo(row.costUSD, 10);
      }
    }
    // Two of the eleven runs bill two models (the auxiliary Haiku call lands
    // under its own key when Sonnet is the requested model), so thirteen rows.
    expect(rows).toBe(13);
  });

  it('reproduces total_cost_usd as the sum over modelUsage, which is ADR 0005 \u00a7A.3\u2019s identity', () => {
    for (const { file, envelope } of envelopes) {
      const summed = Object.entries(envelope.modelUsage).reduce(
        (acc, [model, row]) => acc + priceTokenMix(model, mixOf(row)),
        0,
      );
      expect(summed, file).toBeCloseTo(envelope.total_cost_usd, 10);
    }
  });

  it('exercises a cache-read row and a cache-write row, so neither multiplier is dead code', () => {
    const withCacheRead = envelopes.filter(({ envelope }) =>
      Object.values(envelope.modelUsage).some((r) => r.cacheReadInputTokens > 0),
    );
    const withCacheWrite = envelopes.filter(({ envelope }) =>
      Object.values(envelope.modelUsage).some((r) => r.cacheCreationInputTokens > 0),
    );
    expect(withCacheRead.length).toBe(2);
    expect(withCacheWrite.length).toBe(6);
  });
});

describe('every rate and every multiplier, pinned one at a time', () => {
  it('prices Haiku input at $1.00/M', () => {
    expect(priceTokenMix('claude-haiku-4-5', { ...NO_TOKENS, input: ONE_MILLION })).toBeCloseTo(1.0, 10);
  });

  it('prices Haiku output at $5.00/M', () => {
    expect(priceTokenMix('claude-haiku-4-5', { ...NO_TOKENS, output: ONE_MILLION })).toBeCloseTo(5.0, 10);
  });

  it('prices a Haiku cache read at 0.1\u00d7 input = $0.10/M, not 0.5\u00d7', () => {
    expect(priceTokenMix('claude-haiku-4-5', { ...NO_TOKENS, cacheRead: ONE_MILLION })).toBeCloseTo(0.1, 10);
  });

  it('prices a Haiku cache write at 2.0\u00d7 input = $2.00/M \u2014 the 1-hour rate, not the 1.25\u00d7 five-minute one', () => {
    expect(priceTokenMix('claude-haiku-4-5', { ...NO_TOKENS, cacheWrite: ONE_MILLION })).toBeCloseTo(2.0, 10);
  });

  it('prices Sonnet input at list $3.00/M, not the introductory $2.00/M', () => {
    expect(priceTokenMix('claude-sonnet-5', { ...NO_TOKENS, input: ONE_MILLION })).toBeCloseTo(3.0, 10);
  });

  it('prices Sonnet output at list $15.00/M, not the introductory $10.00/M', () => {
    expect(priceTokenMix('claude-sonnet-5', { ...NO_TOKENS, output: ONE_MILLION })).toBeCloseTo(15.0, 10);
  });

  it('prices a Sonnet cache read at $0.30/M', () => {
    expect(priceTokenMix('claude-sonnet-5', { ...NO_TOKENS, cacheRead: ONE_MILLION })).toBeCloseTo(0.3, 10);
  });

  it('prices a Sonnet cache write at $6.00/M', () => {
    expect(priceTokenMix('claude-sonnet-5', { ...NO_TOKENS, cacheWrite: ONE_MILLION })).toBeCloseTo(6.0, 10);
  });

  it('prices Opus input at $5.00/M', () => {
    expect(priceTokenMix('claude-opus-5', { ...NO_TOKENS, input: ONE_MILLION })).toBeCloseTo(5.0, 10);
  });

  it('prices Opus output at $25.00/M', () => {
    expect(priceTokenMix('claude-opus-5', { ...NO_TOKENS, output: ONE_MILLION })).toBeCloseTo(25.0, 10);
  });

  it('prices an Opus cache read at $0.50/M', () => {
    expect(priceTokenMix('claude-opus-5', { ...NO_TOKENS, cacheRead: ONE_MILLION })).toBeCloseTo(0.5, 10);
  });

  it('prices an Opus cache write at $10.00/M', () => {
    expect(priceTokenMix('claude-opus-5', { ...NO_TOKENS, cacheWrite: ONE_MILLION })).toBeCloseTo(10.0, 10);
  });

  it('charges all four counters together \u2014 a mix is not the sum of four separate calls by accident', () => {
    const mix: TokenMix = { input: 1_000, output: 2_000, cacheRead: 4_000, cacheWrite: 8_000 };
    // 1000·$3 + 2000·$15 + 4000·$0.30 + 8000·$6.00, per million.
    expect(priceTokenMix('claude-sonnet-5', mix)).toBeCloseTo(0.003 + 0.03 + 0.0012 + 0.048, 10);
  });
});

describe('provenance, and which rows may claim to be measured', () => {
  it('marks Haiku and Sonnet measured and Opus derived-by-ratio', () => {
    expect(rateFor('claude-haiku-4-5').provenance).toBe('measured');
    expect(rateFor('claude-sonnet-5').provenance).toBe('measured');
    expect(rateFor('claude-opus-5').provenance).toBe('derived-by-ratio');
  });

  it('cites ADR 0005 \u00a7A.4 only on the two rows that appendix contains', () => {
    expect(rateFor('claude-haiku-4-5').source).toContain('0005-effective-tokens.md \u00a7A.4');
    expect(rateFor('claude-sonnet-5').source).toContain('0005-effective-tokens.md \u00a7A.4');
    // §A.4 has no Opus row. Citing it there was finding 7.
    expect(rateFor('claude-opus-5').source).not.toContain('0005-effective-tokens.md');
    expect(rateFor('claude-opus-5').source).toContain('2026-08-21-ten-ticket-dollar-budget.md:81');
  });

  it('every rate carries a provenance and a source \u2014 there is no unlabelled row to hide in', () => {
    for (const [model, rate] of Object.entries(ACTIVE_PRICE_SCHEDULE.rates)) {
      expect(['measured', 'derived-by-ratio'], model).toContain(rate.provenance);
      expect(rate.source.length, model).toBeGreaterThan(0);
    }
  });
});

describe('model id resolution', () => {
  it('prices every rung of the escalation ladder \u2014 a rung with no rate is an unaccounted escalation', () => {
    for (const rung of CLAUDE_MODEL_LADDER) {
      expect(() => rateFor(rung), rung).not.toThrow();
    }
  });

  it('resolves the envelope\u2019s dated id onto the canonical rate', () => {
    expect(resolvePricedModel('claude-haiku-4-5-20251001')).toBe('claude-haiku-4-5');
  });

  it('refuses an unpriced model rather than charging a neighbour\u2019s rate', () => {
    expect(() => priceTokenMix('claude-fable-9', NO_TOKENS)).toThrow(UnpricedModelError);
    expect(() => priceTokenMix('gpt-5', NO_TOKENS)).toThrow(UnpricedModelError);
  });
});
