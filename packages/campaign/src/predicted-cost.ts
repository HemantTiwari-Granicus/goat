import { CLAUDE_MODEL_LADDER } from '@wcag-bot/fix-agent';
import { DEFAULT_CALL_ESTIMATES, ITERATION_CAP } from '@wcag-bot/driver';
import { requireDifficulty, type Difficulty } from './difficulty.js';
import { InadmissiblePriorError } from './errors.js';
import { requireVisibleText } from './text.js';
import {
  ACTIVE_PRICE_SCHEDULE,
  priceTokenMix,
  scaleMixTo,
  totalTokens,
  type PriceSchedule,
  type TokenMix,
} from './price-schedule.js';

/**
 * Where a predicted dollar came from. Two admissible values, and the label is a
 * claim about the derivation that has to be true of the number beside it.
 *
 * The plan's order (§2 step 3): the measured prior where one exists, otherwise
 * the default derived from `DEFAULT_CALL_ESTIMATES` at the ladder's prices.
 */
export type PredictionProvenance = 'measured-prior' | 'difficulty-default';

/**
 * A dollar measured on a real earlier run of this ticket.
 *
 * `priceScheduleId` is **required and is the prior's own**, not the active one.
 * Finding 9: `predictCost({measuredPriorUsd: 1.23})` came back stamped with
 * today's schedule id unconditionally, which asserts a pairing that never
 * happened and is guaranteed wrong after any price change. A prior is a
 * historical dollar; it carries the schedule it was measured under, or it is not
 * admissible as a prior.
 */
export interface MeasuredPrior {
  readonly usd: number;
  readonly priceScheduleId: string;
  /** Where the measurement is recorded, so a reviewer can go and read it. */
  readonly source: string;
}

export interface PredictCostInput {
  readonly difficulty: Difficulty;
  /**
   * The prior, or an explicit `null` meaning "there is none".
   *
   * Required, and not optional-with-a-default: an omitted prior and a prior of
   * zero would otherwise share a representation, and that shape has now cost
   * this repository eleven fields.
   */
  readonly measuredPrior: MeasuredPrior | null;
}

/** The token decomposition behind a predicted dollar, so the number is auditable. */
export interface PredictionBasis {
  readonly model: string;
  /** Main-turn tokens, the `usage`-shaped object `DEFAULT_CALL_ESTIMATES` describes. */
  readonly mainTurnTokens: number;
  /** How many stage calls, and therefore how many auxiliary Haiku calls. */
  readonly stageCalls: number;
  readonly auxiliaryTokens: number;
  readonly mainTurnUsd: number;
  readonly auxiliaryUsd: number;
  /** Dollars per million tokens on the `modelUsage` basis — §A.3's dollar authority. */
  readonly blendedUsdPerMillionModelUsage: number;
}

export interface PredictedCost {
  readonly usd: number;
  readonly provenance: PredictionProvenance;
  /** The schedule this dollar is denominated in. A prior keeps its own. */
  readonly priceScheduleId: string;
  /** Whatever the reviewer would go looking for: the plan line or the prior's source. */
  readonly source: string;
  /**
   * Named ceilings on this number, carried on the row and not only in a report.
   * Empty is not a possible value for a `difficulty-default`; see `CEILINGS`.
   */
  readonly ceilings: readonly string[];
  /** `null` for a measured prior — a historical dollar has no estimate behind it. */
  readonly basis: PredictionBasis | null;
}

/**
 * The shape of a main-turn call, measured.
 *
 * This is `usage` from `haiku-large-1.json`, verbatim, and it is the *expensive*
 * end of the measured range on purpose: cross-invocation prompt caching is broken
 * on the Haiku seat (plan §4), so every fresh `claude -p` call pays the
 * cache-write premium at 2.0×. The cheap end of the same schedule is a
 * cache-**read**-heavy long session at 0.1×, which is not the shape a
 * stage-per-call driver produces.
 *
 * A blended $/M is a property of the call shape, not of the model (§A.6), so a
 * predicted dollar needs a shape. The rejected branch had none: it priced
 * everything as 100% input at Haiku's $1.00/M, which is *below every measured
 * value in §A.6* and under-predicted by roughly 2×.
 *
 * Pinned against the envelope itself by `test/predicted-cost.test.ts`.
 */
export const MEASURED_MAIN_TURN_MIX: TokenMix = {
  input: 10,
  output: 66,
  cacheRead: 0,
  cacheWrite: 12_201,
};

/**
 * The auxiliary `claude-haiku-4-5` call the CLI makes beside every requested
 * call, present in 7 of 7 measured runs and **not** removed by `--safe-mode`
 * (§A.3). It receives the prompt text uncached, so it is all input.
 *
 * Taking the 40 KB figure (9,310) rather than the 41-character one (900), and the
 * top of the output range (14 rather than 9): a brief plus a dossier plus a
 * skill pack is a large prompt, and this is a budget instrument.
 *
 * This is also *why* `usage` undercounts `modelUsage` by 17%–76% — §A.3 measures
 * the gap and identifies this call as its whole cause, exactly: on
 * `haiku-large-1` the gap is +9,322 and this call is 9,310 + 12. So the
 * correction is to price this call explicitly, **not** to scale the main-turn
 * estimate up by the gap. Doing both would double-count it.
 */
export const AUXILIARY_HAIKU_CALL_MIX: TokenMix = {
  input: 9_310,
  output: 14,
  cacheRead: 0,
  cacheWrite: 0,
};

/** The auxiliary call is always Haiku, whatever model the stage requested (§A.3). */
const AUXILIARY_MODEL = 'claude-haiku-4-5';

/**
 * The sweep stage's estimate.
 *
 * `CallKind` in `packages/driver/src/config.ts` is
 * `triage|brief|fix|refute|adjudicate` — it has **no `sweep`** — while the
 * scorecard's stage list has one, per batch-two §6. Finding 6: that left the
 * scorecard with a column the predicted cost never paid for.
 *
 * `DEFAULT_CALL_ESTIMATES` is frozen for this window (B8), so the estimate lives
 * here instead of there. The value is `adjudicate`'s, by analogy: both are short
 * judgment-shaped calls over a packet. That analogy is a derivation, not a
 * measurement, and it is named in `CEILINGS`.
 */
export const CAMPAIGN_SWEEP_ESTIMATE_TOKENS = DEFAULT_CALL_ESTIMATES.adjudicate;

/**
 * How many times the fix stage runs, by difficulty.
 *
 * Derived from `ITERATION_CAP` (ARCHITECTURE §6, imported not restated): a hard
 * ticket is one that uses its whole iteration budget, an easy one converges
 * first pass. This is what makes `provenance: 'difficulty-default'` a true
 * label — on the rejected branch the same $0.895 came back for every difficulty
 * *and* for garbage, so the label claimed a derivation that had not happened.
 *
 * It is still a derivation. B8 recalibrates it from tickets 1–2's telemetry.
 */
export const FIX_ITERATIONS_BY_DIFFICULTY: Readonly<Record<Difficulty, number>> = {
  easy: 1,
  medium: ITERATION_CAP - 1,
  hard: ITERATION_CAP,
};

/** Stages that run exactly once, whatever the difficulty. */
const SINGLE_PASS_STAGE_TOKENS =
  DEFAULT_CALL_ESTIMATES.triage +
  DEFAULT_CALL_ESTIMATES.brief +
  DEFAULT_CALL_ESTIMATES.refute +
  DEFAULT_CALL_ESTIMATES.adjudicate +
  CAMPAIGN_SWEEP_ESTIMATE_TOKENS;

const SINGLE_PASS_STAGE_CALLS = 5;

const PLAN_SOURCE = 'docs/plans/2026-08-21-ten-ticket-dollar-budget.md §2 step 3, §4';

/**
 * Every residual this prediction still carries, in the order they bite.
 *
 * Requirement 7 asked for four pricing errors fixed or each residual named as a
 * ceiling on the row itself. These are the residuals that remain after the four
 * are fixed. A ceiling in a session report nobody rereads is not a ceiling.
 */
export const CEILINGS: readonly string[] = [
  'Priced at the first rung of CLAUDE_MODEL_LADDER. Escalation is gate-driven and is not ' +
    'predictable from the difficulty, so an escalated stage costs 3\u00d7 this on Sonnet and 5\u00d7 on Opus.',
  'One auxiliary Haiku call per stage call, at the 40 KB prompt size (9,310 input tokens). ' +
    'A stage that makes more than one model call pays more than one auxiliary call.',
  'The sweep stage estimate is adjudicate\u2019s, by analogy \u2014 both are short judgment calls over a ' +
    'packet. CallKind has no sweep and DEFAULT_CALL_ESTIMATES is frozen for this window (B8).',
  'Fix iterations by difficulty (easy 1, medium 2, hard 3) are derived from ITERATION_CAP, ' +
    'not measured. B8 recalibrates them from tickets 1\u20132.',
  'Cache-READ tokens are priced at zero, because both mixes carry cacheRead: 0 \u2014 the measured '
    + 'reality on this seat, where cross-invocation caching is broken (cache_read was 0 in all five '
    + 'measured conditions). So cacheReadMultiplier, though correct and pinned by a test, moves no '
    + 'predicted dollar. If cross-call caching starts working, this prediction is HIGH, not low.',
  'The main-turn shape is haiku-large-1\u2019s, the most cache-write-heavy measured shape. A ' +
    'cache-read-heavy agentic session is cheaper; this is the expensive end of the measured range.',
  'A list-price-equivalent dollar (ADR 0005 \u00a7A.4), not an invoiced one. Nothing in the ' +
    'envelope reveals the subscription this host is logged in under.',
  'DEFAULT_CALL_ESTIMATES are placeholders, not measurements \u2014 packages/driver/src/config.ts ' +
    'says so. Every number below inherits that.',
];

/**
 * What a ticket of this difficulty is predicted to cost, and why.
 *
 * Never returns dollars for a difficulty outside the closed set, never borrows a
 * value from a neighbouring field, and never stamps a measured prior with the
 * active schedule.
 */
export function predictCost(
  input: PredictCostInput,
  schedule: PriceSchedule = ACTIVE_PRICE_SCHEDULE,
): PredictedCost {
  const difficulty = requireDifficulty('prediction.difficulty', input.difficulty);

  if (input.measuredPrior === undefined) {
    // Not `?? null`: an omitted prior would then be indistinguishable from a
    // deliberate "there is no prior", and the caller would never learn that the
    // field they thought they passed did not arrive.
    throw new InadmissiblePriorError(
      'measuredPrior is required. Pass null to say there is no prior; omitting it is not the same claim.',
    );
  }

  if (input.measuredPrior !== null) {
    return fromPrior(input.measuredPrior);
  }

  const iterations = FIX_ITERATIONS_BY_DIFFICULTY[difficulty];
  const mainTurnTokens = SINGLE_PASS_STAGE_TOKENS + DEFAULT_CALL_ESTIMATES.fix * iterations;
  const stageCalls = SINGLE_PASS_STAGE_CALLS + iterations;

  const model = CLAUDE_MODEL_LADDER[0];
  const mainTurnUsd = priceTokenMix(model, scaleMixTo(MEASURED_MAIN_TURN_MIX, mainTurnTokens), schedule);
  const auxiliaryUsd = priceTokenMix(AUXILIARY_MODEL, AUXILIARY_HAIKU_CALL_MIX, schedule) * stageCalls;
  const auxiliaryTokens = totalTokens(AUXILIARY_HAIKU_CALL_MIX) * stageCalls;
  const usd = mainTurnUsd + auxiliaryUsd;

  return {
    usd,
    provenance: 'difficulty-default',
    priceScheduleId: schedule.id,
    source: PLAN_SOURCE,
    ceilings: CEILINGS,
    basis: {
      model,
      mainTurnTokens,
      stageCalls,
      auxiliaryTokens,
      mainTurnUsd,
      auxiliaryUsd,
      blendedUsdPerMillionModelUsage: (usd / (mainTurnTokens + auxiliaryTokens)) * 1_000_000,
    },
  };
}

function fromPrior(prior: MeasuredPrior): PredictedCost {
  // Finding 11: `assertFiniteNonNegative` permitted zero, so a never-populated
  // prior became a free ticket carrying the strongest provenance label the
  // function can issue. A run that happened cannot have cost nothing.
  if (typeof prior.usd !== 'number' || !Number.isFinite(prior.usd) || prior.usd <= 0) {
    throw new InadmissiblePriorError(
      `usd is ${JSON.stringify(prior.usd)}. A prior is a dollar a real run cost, so it is finite and ` +
        `strictly positive; zero means the prior was never populated, which is not a measurement.`,
    );
  }
  return {
    usd: prior.usd,
    provenance: 'measured-prior',
    priceScheduleId: requireVisibleText('measuredPrior.priceScheduleId', prior.priceScheduleId),
    source: requireVisibleText('measuredPrior.source', prior.source),
    ceilings: [
      'A historical dollar, priced under the schedule named on it. Comparing it to a dollar ' +
        'measured under a different schedule reports a price change as a cost change.',
    ],
    basis: null,
  };
}
