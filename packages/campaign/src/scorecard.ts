import { CALL_KINDS } from '@wcag-bot/driver';
import { InvalidFieldError, MissingFieldError } from './errors.js';
import type { FrozenPrediction } from './prediction.js';
import type { PredictedCost } from './predicted-cost.js';
import { requireVisibleText } from './text.js';

/**
 * The stages a ticket's spend is decomposed into (batch-two §6).
 *
 * `CALL_KINDS` is imported rather than restated, and `sweep` is appended here
 * because `CallKind` has none — the driver has no sweep seat, the campaign
 * reports one. Finding 6: on the rejected branch that mismatch left the scorecard
 * with a `sweep` column the predicted cost never paid for. It is paid for now, in
 * `predicted-cost.ts`, and the append is the one place the two lists differ.
 */
export const CAMPAIGN_SWEEP_STAGE = 'sweep' as const;

export const STAGE_NAMES = [...CALL_KINDS, CAMPAIGN_SWEEP_STAGE] as const;

export type StageName = (typeof STAGE_NAMES)[number];

/**
 * Effective tokens per stage. `null` is *"nobody measured this stage"* and is a
 * different claim from `0`, which is *"this stage ran and cost nothing"* — the
 * brief renderer is a template today, so zero is a real reading.
 *
 * Every stage key is required. An absent key would make the two claims share a
 * representation, which is the defect shape this repository has now paid for
 * eleven times.
 */
export type StageTokens = Readonly<Record<StageName, number | null>>;

/** A cap that fired. Both caps are hard aborts, never logged warnings (plan §3). */
export interface CapEvent {
  readonly cap: 'per-call-dollar' | 'per-ticket-dollar' | 'per-ticket-tokens';
  readonly stage: StageName;
  readonly detail: string;
}

interface ScorecardRowCommon {
  readonly ticketKey: string;
  /** Frozen before any fix work (batch-two §5 step 3). */
  readonly prediction: FrozenPrediction;
  /**
   * The whole predicted-cost record, not a bare dollar. A number on its own has
   * no provenance, no schedule and no ceilings, and the refuter's note on the
   * rejected branch was exactly that: `predictedCostUsd` was a plain required
   * number with no way to be unavailable and no way to say where it came from.
   */
  readonly predictedCost: PredictedCost;
  /**
   * The schedule in force **for this run's measured dollar**.
   *
   * Required, with no default. Finding 8: it was `priceScheduleId?: string` with
   * `?? ACTIVE_PRICE_SCHEDULE.id`, so a row built without it came back stamped
   * with today's schedule — and old rows then re-stamp as current after a price
   * change, which makes a run-vs-run comparison report a price change as a cost
   * regression. That is the exact trap this field exists to prevent.
   */
  readonly priceScheduleId: string;
  /**
   * Required, with no default. `capEvents ?? []` makes "no caps were hit" and
   * "nobody recorded caps" the same value.
   */
  readonly capEvents: readonly CapEvent[];
  readonly effectiveTokensByStage: StageTokens;
}

/**
 * One ticket's row.
 *
 * The union is the mechanism, not the convention: `measuredCostUsd` is typed
 * `null` on the INCOMPLETE arm, so summing an INCOMPLETE row into a mean is a
 * **type error** rather than a rule someone has to remember. This is the one
 * piece of the rejected branch that survived the refuter's mutation testing and
 * it is kept unchanged.
 */
export type ScorecardRow =
  | (ScorecardRowCommon & { readonly accounting: 'COMPLETE'; readonly measuredCostUsd: number })
  | (ScorecardRowCommon & {
      readonly accounting: 'INCOMPLETE';
      readonly measuredCostUsd: null;
      readonly incompleteReason: string;
    });

export type CompleteRowInput = Omit<ScorecardRowCommon, 'ticketKey'> & {
  readonly ticketKey: string;
  readonly measuredCostUsd: number;
};

export type IncompleteRowInput = Omit<ScorecardRowCommon, 'ticketKey'> & {
  readonly ticketKey: string;
  readonly incompleteReason: string;
};

export function createCompleteScorecardRow(input: CompleteRowInput): ScorecardRow {
  const common = validateCommon(input);
  if (!Number.isFinite(input.measuredCostUsd) || input.measuredCostUsd <= 0) {
    throw new InvalidFieldError(
      'measuredCostUsd',
      input.measuredCostUsd,
      'a run that happened cannot have cost nothing. A declared zero is the not-logged-in envelope ' +
        '(plan §7 trap 2), so it is refused rather than averaged in as a cheap ticket.',
    );
  }
  const unmeasured = STAGE_NAMES.filter((s) => common.effectiveTokensByStage[s] === null);
  if (unmeasured.length > 0) {
    throw new InvalidFieldError(
      'accounting',
      'COMPLETE',
      `stage(s) ${unmeasured.join(', ')} carry no token measurement. A row with an unmeasured stage ` +
        `is INCOMPLETE; calling it COMPLETE is what makes a batch mean citable that should not be.`,
    );
  }
  return { ...common, accounting: 'COMPLETE', measuredCostUsd: input.measuredCostUsd };
}

export function createIncompleteScorecardRow(input: IncompleteRowInput): ScorecardRow {
  const common = validateCommon(input);
  return {
    ...common,
    accounting: 'INCOMPLETE',
    measuredCostUsd: null,
    incompleteReason: requireVisibleText('incompleteReason', input.incompleteReason),
  };
}

function validateCommon(input: ScorecardRowCommon): ScorecardRowCommon {
  // The returned value is used. Finding 12: the rejected branch called the blank
  // check and threw its result away, storing the untrimmed input, so
  // `"MOS-1850 "` and `"MOS-1850"` became two rows written to two files.
  const ticketKey = requireVisibleText('ticketKey', input.ticketKey);
  const priceScheduleId = requireVisibleText('priceScheduleId', input.priceScheduleId);
  if (!Array.isArray(input.capEvents)) {
    throw new MissingFieldError(
      'capEvents',
      'pass [] to say no cap fired. There is no default, because an absent list and an empty list ' +
        'would otherwise both read as "nothing was capped".',
    );
  }
  return {
    ticketKey,
    prediction: input.prediction,
    predictedCost: input.predictedCost,
    priceScheduleId,
    capEvents: input.capEvents,
    effectiveTokensByStage: validateStageTokens(input.effectiveTokensByStage),
  };
}

function validateStageTokens(raw: StageTokens): StageTokens {
  if (raw === undefined || raw === null) {
    throw new MissingFieldError('effectiveTokensByStage', `expected every stage of ${STAGE_NAMES.join(', ')}`);
  }
  const out: Partial<Record<StageName, number | null>> = {};
  for (const stage of STAGE_NAMES) {
    if (!Object.hasOwn(raw, stage)) {
      throw new MissingFieldError(
        `effectiveTokensByStage.${stage}`,
        'pass null to say the stage was not measured. An absent key and an unmeasured stage are the same ' +
          'fact only by accident, and a missing key reads as a zero downstream.',
      );
    }
    const value = raw[stage];
    if (value === null) {
      out[stage] = null;
      continue;
    }
    if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
      throw new InvalidFieldError(
        `effectiveTokensByStage.${stage}`,
        value,
        'expected a non-negative finite token count, or null for "not measured"',
      );
    }
    out[stage] = value;
  }
  return out as StageTokens;
}

/**
 * The batch mean, or a typed refusal. `@wcag-bot/driver`'s `CostReading` is the
 * model: *"we do not know"* is a value the caller has to handle, not a zero.
 */
export type MeanMeasuredCost =
  | { readonly available: true; readonly meanUsd: number; readonly completeRows: number; readonly totalRows: number }
  | { readonly available: false; readonly reason: string };

/**
 * Mean measured dollars per ticket, over COMPLETE rows only.
 *
 * An empty set returns unavailable rather than 0: a mean of nothing is not a
 * measurement of zero, and `aggregateMetrics([])` returning a confident zero is
 * on this repository's own list of defects it has already paid for.
 */
export function meanMeasuredCostUsd(rows: readonly ScorecardRow[]): MeanMeasuredCost {
  const complete = rows.filter((r): r is Extract<ScorecardRow, { accounting: 'COMPLETE' }> => r.accounting === 'COMPLETE');
  if (complete.length === 0) {
    return {
      available: false,
      reason:
        `no COMPLETE-accounting row among ${rows.length}. A dollar figure is citable only from a run whose ` +
        `accounting is COMPLETE (plan §3), so there is no mean to report — not a mean of zero.`,
    };
  }
  const sum = complete.reduce((acc, row) => acc + row.measuredCostUsd, 0);
  return {
    available: true,
    meanUsd: sum / complete.length,
    completeRows: complete.length,
    totalRows: rows.length,
  };
}

const USD = (n: number): string => `$${n.toFixed(4)}`;

/**
 * The scorecard, as markdown.
 *
 * **There is no predicted-versus-actual difficulty column, and that is the
 * point.** Difficulty and tier are one concept (Shri, 2026-08-22), so the
 * operator supplies the difficulty that the prediction is made from. You cannot
 * grade a prediction against an outcome when one person supplied both; a column
 * doing it would report the operator's self-consistency as the bot's accuracy.
 * The header below says so, because a deleted column leaves no trace.
 */
export function renderScorecard(rows: readonly ScorecardRow[]): string {
  const mean = meanMeasuredCostUsd(rows);
  const lines: string[] = [
    '# Campaign scorecard — batch two',
    '',
    'One row per ticket. Every dollar here is a **list-price-equivalent** dollar over `modelUsage`',
    '(ADR 0005 §A.4); nothing in the provider envelope reveals what this host is invoiced.',
    '',
    '**No difficulty-prediction accuracy is reported.** Difficulty and tier are one concept',
    '(Shri, 2026-08-22), so the operator supplies the difficulty the prediction is derived from.',
    'Grading it against the outcome would grade the operator against themselves and read as accuracy.',
    '',
    mean.available
      ? `**Mean measured cost:** ${USD(mean.meanUsd)} over ${mean.completeRows} COMPLETE of ${mean.totalRows} rows.`
      : `**Mean measured cost:** not available — ${mean.reason}`,
    '',
    // Two schedule columns, not one. A measured prior is a historical dollar
    // priced under whatever schedule was in force when it was measured, so the
    // prediction and the measurement can honestly be denominated differently —
    // and a single column would have to pick one and silently mislabel the other.
    '| Ticket | Accounting | Verdict (frozen) | Difficulty | Planes | Fix location | Predicted $ | Provenance | Predicted under | Measured $ | Measured under | Cap events |',
    '|---|---|---|---|---|---|---:|---|---|---:|---|---:|',
  ];
  for (const row of rows) {
    const cells = [
      row.ticketKey,
      row.accounting,
      row.prediction.classifyVerdict,
      row.prediction.difficulty,
      row.prediction.planes.join(' + '),
      `\`${row.prediction.fixLocation}\``,
      USD(row.predictedCost.usd),
      row.predictedCost.provenance,
      row.predictedCost.priceScheduleId,
      row.measuredCostUsd === null ? 'NOT RECORDED' : USD(row.measuredCostUsd),
      row.priceScheduleId,
      String(row.capEvents.length),
    ];
    lines.push(`| ${cells.join(' | ')} |`);
  }
  lines.push('', '## Effective tokens by stage', '', `| Ticket | ${STAGE_NAMES.join(' | ')} |`);
  lines.push(`|---|${STAGE_NAMES.map(() => '---:').join('|')}|`);
  for (const row of rows) {
    const cells = STAGE_NAMES.map((s) => {
      const v = row.effectiveTokensByStage[s];
      return v === null ? 'NOT RECORDED' : v.toLocaleString('en-US');
    });
    lines.push(`| ${row.ticketKey} | ${cells.join(' | ')} |`);
  }
  for (const row of rows) {
    if (row.accounting === 'INCOMPLETE') {
      lines.push('', `**${row.ticketKey} is INCOMPLETE:** ${row.incompleteReason}`);
    }
    if (row.capEvents.length > 0) {
      lines.push('', `**${row.ticketKey} cap events:**`);
      for (const e of row.capEvents) lines.push(`- \`${e.cap}\` at stage \`${e.stage}\` — ${e.detail}`);
    }
  }
  const ceilings = new Set(rows.flatMap((r) => r.predictedCost.ceilings));
  if (ceilings.size > 0) {
    lines.push('', '## Ceilings carried by the predicted dollars', '');
    for (const c of [...ceilings]) lines.push(`- ${c}`);
  }
  return lines.join('\n') + '\n';
}
