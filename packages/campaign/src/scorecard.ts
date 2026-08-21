import { ACTIVE_PRICE_SCHEDULE } from './price-schedule.js';
import type { PredictedCostProvenance, TicketTier } from './predicted-cost.js';

export type VerificationPlane = 'ARIA' | 'keyboard' | 'VoiceOver' | 'functionality';

export type StageName = 'triage' | 'brief' | 'fix' | 'refute' | 'adjudicate' | 'sweep';

export const STAGE_NAMES: readonly StageName[] = [
  'triage',
  'brief',
  'fix',
  'refute',
  'adjudicate',
  'sweep',
];

export interface FrozenPredictionBlock {
  readonly classifyVerdict: string;
  readonly difficulty: TicketTier;
  readonly planes: readonly VerificationPlane[];
  readonly fixLocation: string;
}

export interface CapEvent {
  readonly kind: 'call-cap' | 'ticket-cap';
  readonly detail: string;
}

export interface CompleteStageEffectiveTokens {
  readonly triage: number;
  readonly brief: number;
  readonly fix: number;
  readonly refute: number;
  readonly adjudicate: number;
  readonly sweep: number;
}

export interface IncompleteStageEffectiveTokens {
  readonly triage: number | null;
  readonly brief: number | null;
  readonly fix: number | null;
  readonly refute: number | null;
  readonly adjudicate: number | null;
  readonly sweep: number | null;
}

interface ScorecardRowBase {
  readonly ticketKey: string;
  readonly prediction: FrozenPredictionBlock;
  readonly predictedCostUsd: number;
  readonly predictedCostProvenance: PredictedCostProvenance;
  readonly capEvents: readonly CapEvent[];
  readonly priceScheduleId: string;
}

export interface CompleteScorecardRow extends ScorecardRowBase {
  readonly accountingStatus: 'COMPLETE';
  readonly measuredCostUsd: number;
  readonly effectiveTokensByStage: CompleteStageEffectiveTokens;
}

export interface IncompleteScorecardRow extends ScorecardRowBase {
  readonly accountingStatus: 'INCOMPLETE';
  readonly measuredCostUsd: null;
  readonly effectiveTokensByStage: IncompleteStageEffectiveTokens;
  readonly incompleteReason: string;
}

export type ScorecardRow = CompleteScorecardRow | IncompleteScorecardRow;

export interface CampaignScorecard {
  readonly schemaVersion: 1;
  readonly generatedAt: string;
  readonly rows: readonly ScorecardRow[];
}

export interface MeanMeasuredCostAvailable {
  readonly status: 'available';
  readonly value: number;
}

export interface MeanMeasuredCostUnavailable {
  readonly status: 'unavailable';
  readonly reason: string;
  readonly incompleteTicketKeys: readonly string[];
}

export type MeanMeasuredCostResult = MeanMeasuredCostAvailable | MeanMeasuredCostUnavailable;

function assertFiniteNonNegative(label: string, value: number): void {
  if (!Number.isFinite(value) || value < 0) {
    throw new Error(`${label} must be a non-negative finite number, got ${String(value)}`);
  }
}

function assertNonBlank(label: string, value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new Error(`${label} must be a non-empty string`);
  }
  return trimmed;
}

export function emptyStageEffectiveTokens(): IncompleteStageEffectiveTokens {
  return {
    triage: null,
    brief: null,
    fix: null,
    refute: null,
    adjudicate: null,
    sweep: null,
  };
}

export interface NewIncompleteScorecardRowInput {
  readonly ticketKey: string;
  readonly prediction: FrozenPredictionBlock;
  readonly predictedCostUsd: number;
  readonly predictedCostProvenance: PredictedCostProvenance;
  readonly incompleteReason: string;
  readonly capEvents?: readonly CapEvent[];
  readonly priceScheduleId?: string;
}

export function createIncompleteScorecardRow(input: NewIncompleteScorecardRowInput): IncompleteScorecardRow {
  assertNonBlank('ticketKey', input.ticketKey);
  assertFiniteNonNegative('predictedCostUsd', input.predictedCostUsd);
  return {
    ticketKey: input.ticketKey,
    prediction: input.prediction,
    predictedCostUsd: input.predictedCostUsd,
    predictedCostProvenance: input.predictedCostProvenance,
    capEvents: input.capEvents ?? [],
    priceScheduleId: input.priceScheduleId ?? ACTIVE_PRICE_SCHEDULE.id,
    accountingStatus: 'INCOMPLETE',
    measuredCostUsd: null,
    effectiveTokensByStage: emptyStageEffectiveTokens(),
    incompleteReason: assertNonBlank('incompleteReason', input.incompleteReason),
  };
}

export function meanMeasuredCostUsd(rows: readonly ScorecardRow[]): MeanMeasuredCostResult {
  const incompleteTicketKeys = rows
    .filter((row): row is IncompleteScorecardRow => row.accountingStatus === 'INCOMPLETE')
    .map((row) => row.ticketKey);

  if (incompleteTicketKeys.length > 0) {
    return {
      status: 'unavailable',
      reason: 'Cannot compute mean while one or more rows are INCOMPLETE.',
      incompleteTicketKeys,
    };
  }

  if (rows.length === 0) {
    return {
      status: 'unavailable',
      reason: 'Cannot compute mean for an empty scorecard.',
      incompleteTicketKeys: [],
    };
  }

  const completeRows = rows as readonly CompleteScorecardRow[];
  const total = completeRows.reduce((sum, row) => {
    assertFiniteNonNegative('measuredCostUsd', row.measuredCostUsd);
    return sum + row.measuredCostUsd;
  }, 0);
  return {
    status: 'available',
    value: total / completeRows.length,
  };
}
