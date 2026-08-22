import { describe, expect, it } from 'vitest';
import { CALL_KINDS } from '@wcag-bot/driver';
import { InvalidFieldError, MissingFieldError } from '../src/errors.js';
import { predictCost } from '../src/predicted-cost.js';
import { parseFrozenPrediction } from '../src/prediction.js';
import {
  STAGE_NAMES,
  createCompleteScorecardRow,
  createIncompleteScorecardRow,
  meanMeasuredCostUsd,
  renderScorecard,
  type StageTokens,
} from '../src/scorecard.js';

const PREDICTION = parseFrozenPrediction('p', {
  classifyVerdict: 'COVERED',
  difficulty: 'easy',
  planes: ['ARIA'],
  fixLocation: 'src/A.tsx',
});

const PREDICTED = predictCost({ difficulty: 'easy', measuredPrior: null });

const MEASURED: StageTokens = {
  triage: 12_000,
  brief: 0,
  fix: 220_000,
  refute: 90_000,
  adjudicate: 31_000,
  sweep: 4_000,
};

const NOTHING_MEASURED = Object.fromEntries(STAGE_NAMES.map((s) => [s, null])) as StageTokens;

function complete(over: Partial<Parameters<typeof createCompleteScorecardRow>[0]> = {}) {
  return createCompleteScorecardRow({
    ticketKey: 'MOS-1850',
    prediction: PREDICTION,
    predictedCost: PREDICTED,
    priceScheduleId: 'claude-list-2026-08-21',
    capEvents: [],
    effectiveTokensByStage: MEASURED,
    measuredCostUsd: 0.42,
    ...over,
  });
}

describe('the stage list', () => {
  it('is the driver\u2019s CallKinds plus the campaign\u2019s sweep, and nothing else', () => {
    expect(STAGE_NAMES).toEqual([...CALL_KINDS, 'sweep']);
  });
});

describe('priceScheduleId and capEvents are required inputs with no default', () => {
  it('refuses a row with no schedule id rather than stamping today\u2019s', () => {
    // Finding 8: `priceScheduleId?: string` with `?? ACTIVE_PRICE_SCHEDULE.id` made
    // old rows re-stamp as current after a price change, so a run-vs-run
    // comparison reported a price change as a cost regression.
    expect(() => complete({ priceScheduleId: undefined as never })).toThrow(MissingFieldError);
    expect(() => complete({ priceScheduleId: '' as never })).toThrow();
  });

  it('does not silently adopt the active schedule id', () => {
    expect(complete({ priceScheduleId: 'claude-intro-2026-08-01' }).priceScheduleId).toBe('claude-intro-2026-08-01');
  });

  it('refuses a row with no capEvents rather than treating it as "none fired"', () => {
    // `capEvents ?? []` makes "no caps were hit" and "nobody recorded caps" one value.
    expect(() => complete({ capEvents: undefined as never })).toThrow(MissingFieldError);
    expect(complete({ capEvents: [] }).capEvents).toEqual([]);
  });

  it('carries a cap event through with its stage and detail', () => {
    const row = complete({
      capEvents: [{ cap: 'per-ticket-dollar', stage: 'fix', detail: 'aborted at $5.02 against a $5.00 ceiling' }],
    });
    expect(row.capEvents).toHaveLength(1);
    expect(renderScorecard([row])).toContain('per-ticket-dollar');
  });
});

describe('ticketKey, and the return value of the blank check', () => {
  it('refuses a key made of a zero-width space', () => {
    // Finding 12: `createIncompleteScorecardRow({ticketKey: '\u200b'})` was accepted.
    expect(() => complete({ ticketKey: '\u200b' })).toThrow();
    expect(() => complete({ ticketKey: '   ' })).toThrow();
  });

  it('stores the trimmed key, so "MOS-1850 " and "MOS-1850" are one row', () => {
    // Finding 12: the check ran and its return value was discarded, so the two
    // spellings became two rows written to two files.
    expect(complete({ ticketKey: 'MOS-1850 ' }).ticketKey).toBe('MOS-1850');
    expect(complete({ ticketKey: '\u200bMOS-1850' }).ticketKey).toBe('MOS-1850');
  });
});

describe('effectiveTokensByStage', () => {
  it('refuses a missing stage key rather than reading it as zero', () => {
    const { sweep: _dropped, ...missing } = MEASURED;
    expect(() => complete({ effectiveTokensByStage: missing as StageTokens })).toThrow(MissingFieldError);
  });

  it('keeps null and 0 as different claims', () => {
    const row = createIncompleteScorecardRow({
      ticketKey: 'MOS-1',
      prediction: PREDICTION,
      predictedCost: PREDICTED,
      priceScheduleId: 'claude-list-2026-08-21',
      capEvents: [],
      effectiveTokensByStage: { ...MEASURED, sweep: null },
      incompleteReason: 'the sweep seat was never instrumented',
    });
    expect(row.effectiveTokensByStage.brief).toBe(0);
    expect(row.effectiveTokensByStage.sweep).toBeNull();
    const rendered = renderScorecard([row]);
    expect(rendered).toContain('NOT RECORDED');
    expect(rendered).toContain('0');
  });

  it('refuses a negative or non-finite count', () => {
    expect(() => complete({ effectiveTokensByStage: { ...MEASURED, fix: -1 } })).toThrow(InvalidFieldError);
    expect(() => complete({ effectiveTokensByStage: { ...MEASURED, fix: Number.NaN } })).toThrow(InvalidFieldError);
  });
});

describe('COMPLETE means every stage was measured and the dollar is credible', () => {
  it('refuses COMPLETE beside an unmeasured stage', () => {
    expect(() => complete({ effectiveTokensByStage: { ...MEASURED, sweep: null } })).toThrow(InvalidFieldError);
  });

  it('refuses a measured cost of zero \u2014 plan \u00a77 trap 2, the not-logged-in envelope', () => {
    expect(() => complete({ measuredCostUsd: 0 })).toThrow(InvalidFieldError);
    expect(() => complete({ measuredCostUsd: -0.5 })).toThrow(InvalidFieldError);
    expect(() => complete({ measuredCostUsd: Number.NaN })).toThrow(InvalidFieldError);
  });
});

describe('the INCOMPLETE mean', () => {
  const incomplete = createIncompleteScorecardRow({
    ticketKey: 'MOS-2',
    prediction: PREDICTION,
    predictedCost: PREDICTED,
    priceScheduleId: 'claude-list-2026-08-21',
    capEvents: [],
    effectiveTokensByStage: NOTHING_MEASURED,
    incompleteReason: 'classify has no accounting field until B4',
  });

  it('types measuredCostUsd null on the INCOMPLETE arm, so summing it is a type error', () => {
    expect(incomplete.measuredCostUsd).toBeNull();
  });

  it('excludes INCOMPLETE rows from the mean', () => {
    const mean = meanMeasuredCostUsd([complete({ measuredCostUsd: 0.4 }), complete({ measuredCostUsd: 0.6 }), incomplete]);
    expect(mean.available).toBe(true);
    if (mean.available) {
      expect(mean.meanUsd).toBeCloseTo(0.5, 10);
      expect(mean.completeRows).toBe(2);
      expect(mean.totalRows).toBe(3);
    }
  });

  it('returns unavailable, not zero, when nothing is COMPLETE', () => {
    for (const rows of [[], [incomplete]]) {
      const mean = meanMeasuredCostUsd(rows);
      expect(mean.available).toBe(false);
      if (!mean.available) expect(mean.reason).toContain('COMPLETE');
    }
  });

  it('names the incomplete reason on the rendered scorecard', () => {
    expect(renderScorecard([incomplete])).toContain('classify has no accounting field until B4');
  });

  it('refuses a blank incomplete reason \u2014 "INCOMPLETE, no reason" is not an admitted gap', () => {
    expect(() =>
      createIncompleteScorecardRow({
        ticketKey: 'MOS-3',
        prediction: PREDICTION,
        predictedCost: PREDICTED,
        priceScheduleId: 'claude-list-2026-08-21',
        capEvents: [],
        effectiveTokensByStage: NOTHING_MEASURED,
        incompleteReason: ' \u200b ',
      }),
    ).toThrow();
  });
});

describe('the scorecard does not claim to grade a difficulty prediction', () => {
  it('says in the header why the comparison is absent', () => {
    // Requirement 6: difficulty and tier are one concept, so the operator supplies
    // both sides of any such comparison. A deleted column leaves no trace, so the
    // header carries the reason.
    const rendered = renderScorecard([complete()]);
    expect(rendered).toContain('No difficulty-prediction accuracy is reported');
    expect(rendered).toContain('one concept');
  });

  it('has no predicted-versus-actual difficulty column', () => {
    const header = renderScorecard([complete()]).split('\n').find((l) => l.startsWith('| Ticket |')) ?? '';
    expect(header.toLowerCase()).not.toContain('actual');
    expect(header.match(/difficulty/gi)).toHaveLength(1);
  });

  it('prints the predicted dollar with its provenance, never bare', () => {
    const rendered = renderScorecard([complete()]);
    expect(rendered).toContain('difficulty-default');
    expect(rendered).toContain('claude-list-2026-08-21');
  });

  it('shows the prediction\u2019s schedule beside the measurement\u2019s, so a prior\u2019s own id is visible', () => {
    // A measured prior keeps the schedule it was measured under (finding 9). One
    // schedule column would have to pick one of the two and mislabel the other.
    const row = complete({
      predictedCost: predictCost({
        difficulty: 'easy',
        measuredPrior: { usd: 0.0538, priceScheduleId: 'claude-intro-2026-08-01', source: 'session 2026-08-20' },
      }),
      priceScheduleId: 'claude-list-2026-08-21',
    });
    const rendered = renderScorecard([row]);
    expect(rendered).toContain('| Predicted under |');
    expect(rendered).toContain('| Measured under |');
    expect(rendered).toContain('claude-intro-2026-08-01');
    expect(rendered).toContain('claude-list-2026-08-21');
  });
});
