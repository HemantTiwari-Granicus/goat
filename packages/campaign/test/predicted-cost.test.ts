import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import { DEFAULT_CALL_ESTIMATES, ITERATION_CAP } from '@wcag-bot/driver';
import { InadmissiblePriorError, InvalidFieldError, MissingFieldError } from '../src/errors.js';
import {
  AUXILIARY_HAIKU_CALL_MIX,
  CAMPAIGN_SWEEP_ESTIMATE_TOKENS,
  CEILINGS,
  MEASURED_MAIN_TURN_MIX,
  predictCost,
} from '../src/predicted-cost.js';
import { priceTokenMix } from '../src/price-schedule.js';

const ENVELOPE = JSON.parse(
  readFileSync(
    fileURLToPath(
      new URL('../../../docs/history/evidence/2026-08-21-b2-dollar-authority/B2/haiku-large-1.json', import.meta.url),
    ),
    'utf8',
  ),
) as {
  total_cost_usd: number;
  usage: {
    input_tokens: number;
    output_tokens: number;
    cache_read_input_tokens: number;
    cache_creation_input_tokens: number;
  };
};

const NO_PRIOR = { measuredPrior: null } as const;

/**
 * The rejected branch's number, for direction. It summed `DEFAULT_CALL_ESTIMATES`
 * to 895,000 and priced them as 100% input at Haiku's $1.00/M, giving $0.895 —
 * below every measured value in ADR 0005 §A.6, while the same tokens in the
 * measured mix cost about twice that. Every one of its four errors pointed the
 * same way, and cheap is the direction that costs money on a budget instrument.
 */
const REJECTED_BRANCH_FLAT_INPUT_USD = 0.895;

describe('the reference mix and the auxiliary call come from the envelopes, not from typing', () => {
  it('is haiku-large-1\u2019s own main-turn shape, verbatim', () => {
    expect(MEASURED_MAIN_TURN_MIX).toEqual({
      input: ENVELOPE.usage.input_tokens,
      output: ENVELOPE.usage.output_tokens,
      cacheRead: ENVELOPE.usage.cache_read_input_tokens,
      cacheWrite: ENVELOPE.usage.cache_creation_input_tokens,
    });
  });

  it('is cache-write dominated, which is the expensive end of the schedule', () => {
    expect(MEASURED_MAIN_TURN_MIX.cacheWrite).toBeGreaterThan(MEASURED_MAIN_TURN_MIX.input * 1_000);
  });

  it('prices the auxiliary Haiku call at \u00a7A.3\u2019s 40 KB figure, uncached and all input', () => {
    expect(AUXILIARY_HAIKU_CALL_MIX.input).toBe(9_310);
    expect(AUXILIARY_HAIKU_CALL_MIX.cacheRead).toBe(0);
    expect(AUXILIARY_HAIKU_CALL_MIX.cacheWrite).toBe(0);
  });

  it('reproduces a whole measured envelope as main turn plus one auxiliary call, slightly above it', () => {
    // This is the check that the usage-vs-modelUsage gap is handled by pricing
    // the auxiliary call rather than by an uplift factor: §A.3 measures the gap
    // on this envelope as +9,322 and identifies the auxiliary call as its whole
    // cause, so adding both would double-count.
    const modelled =
      priceTokenMix('claude-haiku-4-5', MEASURED_MAIN_TURN_MIX) +
      priceTokenMix('claude-haiku-4-5', AUXILIARY_HAIKU_CALL_MIX);
    expect(modelled).toBeGreaterThanOrEqual(ENVELOPE.total_cost_usd);
    expect(modelled / ENVELOPE.total_cost_usd).toBeLessThan(1.001);
  });
});

describe('the predicted dollar', () => {
  it('pays for all six stages, sweep included', () => {
    // Finding 6: the scorecard had a `sweep` column the prediction never paid
    // for, because `CallKind` has no sweep seat.
    const easy = predictCost({ difficulty: 'easy', ...NO_PRIOR });
    expect(easy.basis?.mainTurnTokens).toBe(
      DEFAULT_CALL_ESTIMATES.triage +
        DEFAULT_CALL_ESTIMATES.brief +
        DEFAULT_CALL_ESTIMATES.fix +
        DEFAULT_CALL_ESTIMATES.refute +
        DEFAULT_CALL_ESTIMATES.adjudicate +
        CAMPAIGN_SWEEP_ESTIMATE_TOKENS,
    );
    expect(easy.basis?.stageCalls).toBe(6);
  });

  it('scales with difficulty, so the difficulty-default label is a true claim', () => {
    const easy = predictCost({ difficulty: 'easy', ...NO_PRIOR });
    const medium = predictCost({ difficulty: 'medium', ...NO_PRIOR });
    const hard = predictCost({ difficulty: 'hard', ...NO_PRIOR });
    expect(easy.usd).toBeCloseTo(1.9809040938, 8);
    expect(medium.usd).toBeCloseTo(2.9979406875, 8);
    expect(hard.usd).toBeCloseTo(4.0149772811, 8);
    expect(easy.usd).toBeLessThan(medium.usd);
    expect(medium.usd).toBeLessThan(hard.usd);
    expect(hard.basis?.stageCalls).toBe(5 + ITERATION_CAP);
  });

  it('is above every measured Haiku rate in \u00a7A.6, on the modelUsage basis that authorises a dollar', () => {
    for (const difficulty of ['easy', 'medium', 'hard'] as const) {
      const rate = predictCost({ difficulty, ...NO_PRIOR }).basis?.blendedUsdPerMillionModelUsage ?? 0;
      // §A.6 modelUsage column, Haiku: 1.045 to 1.580.
      expect(rate, difficulty).toBeGreaterThan(1.58);
    }
  });

  it('is more than double the flat-input number the rejected branch produced', () => {
    expect(predictCost({ difficulty: 'easy', ...NO_PRIOR }).usd).toBeGreaterThan(
      REJECTED_BRANCH_FLAT_INPUT_USD * 2,
    );
  });

  it('carries its ceilings on the value itself, not only in a report', () => {
    const p = predictCost({ difficulty: 'easy', ...NO_PRIOR });
    expect(p.ceilings.length).toBeGreaterThan(0);
    expect(p.ceilings.join(' ')).toContain('sweep');
    expect(p.ceilings.join(' ')).toContain('list-price-equivalent');
  });
});

describe('a difficulty outside the closed set never produces a dollar', () => {
  // Finding 3: each of these came back as $0.895 labelled `provenance:
  // 'tier-default'` — a claim the number was derived from a difficulty it never
  // read.
  it.each([
    ['catastrophic', InvalidFieldError],
    ['', InvalidFieldError],
    ['EASY', InvalidFieldError],
    [0, InvalidFieldError],
    [{}, InvalidFieldError],
    [[], InvalidFieldError],
    [null, MissingFieldError],
    [undefined, MissingFieldError],
  ])('refuses %j', (difficulty, expected) => {
    expect(() =>
      // Deliberately bypassing the compiler: the guard has to hold against JSON,
      // and JSON does not typecheck.
      predictCost({ difficulty: difficulty as never, ...NO_PRIOR }),
    ).toThrow(expected as never);
  });

  it('names the field and the admissible set in the refusal', () => {
    try {
      predictCost({ difficulty: 'catastrophic' as never, ...NO_PRIOR });
      expect.unreachable('should have refused');
    } catch (err) {
      expect((err as Error).message).toContain('prediction.difficulty');
      expect((err as Error).message).toContain('easy, medium, hard');
    }
  });
});

describe('a measured prior', () => {
  const prior = { usd: 1.23, priceScheduleId: 'claude-intro-2026-08-01', source: 'session 2026-08-20' };

  it('keeps its own schedule id, never the active one', () => {
    // Finding 9: this came back stamped `claude-list-2026-08-21` unconditionally,
    // which asserts a pairing that never happened.
    const p = predictCost({ difficulty: 'easy', measuredPrior: prior });
    expect(p.usd).toBe(1.23);
    expect(p.provenance).toBe('measured-prior');
    expect(p.priceScheduleId).toBe('claude-intro-2026-08-01');
    expect(p.basis).toBeNull();
  });

  it('refuses zero \u2014 a run that happened cannot have cost nothing', () => {
    // Finding 11: `assertFiniteNonNegative` permitted 0, so an unpopulated prior
    // became a free ticket carrying the strongest provenance label available.
    expect(() => predictCost({ difficulty: 'easy', measuredPrior: { ...prior, usd: 0 } })).toThrow(
      InadmissiblePriorError,
    );
  });

  it.each([-1, Number.NaN, Number.POSITIVE_INFINITY, '1.23' as never])('refuses %j', (usd) => {
    expect(() => predictCost({ difficulty: 'easy', measuredPrior: { ...prior, usd: usd as number } })).toThrow(
      InadmissiblePriorError,
    );
  });

  it('refuses a prior with no schedule id \u2014 an unlabelled historical dollar is not admissible', () => {
    expect(() =>
      predictCost({ difficulty: 'easy', measuredPrior: { ...prior, priceScheduleId: '   ' } }),
    ).toThrow();
    expect(() =>
      predictCost({ difficulty: 'easy', measuredPrior: { ...prior, priceScheduleId: undefined as never } }),
    ).toThrow();
  });

  it('refuses an omitted prior, because omitting one is not the same claim as having none', () => {
    expect(() => predictCost({ difficulty: 'easy' } as never)).toThrow(InadmissiblePriorError);
  });
});

describe('the cache-read ceiling, made executable instead of only written down', () => {
  /*
   * Intra-family refutation, 2026-08-22, finding 1. `cacheReadMultiplier` is
   * correct and pinned by its own test in `price-schedule.test.ts`, and it moves
   * **no predicted dollar**, because both priced mixes carry `cacheRead: 0`.
   *
   * That zero is the measured reality, not an oversight: cross-invocation
   * caching is broken on the Haiku seat, and `cache_read` was 0 in all five
   * measured conditions. So the right response is to disclose it rather than
   * "fix" it — and to make the disclosure fail when it stops being true.
   *
   * If someone later gives a mix a non-zero `cacheRead`, this test goes red and
   * forces the ceiling text to be revisited, instead of the row quietly
   * disclosing something that is no longer the case.
   */
  it('prices no cache reads at all, and says so in CEILINGS', () => {
    expect(MEASURED_MAIN_TURN_MIX.cacheRead).toBe(0);
    expect(AUXILIARY_HAIKU_CALL_MIX.cacheRead).toBe(0);
    expect(CEILINGS.join(' ')).toContain('Cache-READ tokens are priced at zero');
  });
});
