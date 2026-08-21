import { renderTicketChecklist } from './checklist.js';
import {
  createIncompleteScorecardRow,
  type CampaignScorecard,
  type FrozenPredictionBlock,
  type VerificationPlane,
} from './scorecard.js';
import {
  predictCost,
  type PredictedCostProvenance,
  type PredictedCostResult,
  type TicketTier,
} from './predicted-cost.js';

export interface BacklogPredictionBlock {
  readonly classifyVerdict: string;
  readonly difficulty: TicketTier;
  readonly planes: readonly VerificationPlane[];
  readonly fixLocation: string;
}

export interface BacklogTicket {
  readonly ticketKey: string;
  readonly tier?: TicketTier;
  readonly tierReason?: string;
  readonly measuredPriorUsd?: number;
  readonly notCovered?: boolean;
  readonly prediction: BacklogPredictionBlock;
}

export interface BuildScaffoldingInput {
  readonly tickets: readonly BacklogTicket[];
  readonly ledgerDir: string;
  readonly scorecardPath: string;
  readonly maxTickets?: number;
  readonly generatedAt?: string;
}

export interface SelectedTicket {
  readonly ticketKey: string;
  readonly tier: TicketTier;
  readonly tierReason: string | null;
  readonly predictedCostUsd: number;
  readonly predictedCostProvenance: PredictedCostProvenance;
  readonly notCoveredSeat: boolean;
}

export interface BuildScaffoldingSuccess {
  readonly kind: 'ok';
  readonly scorecard: CampaignScorecard;
  readonly selectedTickets: readonly SelectedTicket[];
  readonly checklistByTicket: Readonly<Record<string, string>>;
}

export type BuildScaffoldingRefusal =
  | {
      readonly kind: 'predict-cost-refused';
      readonly ticketKey: string;
      readonly reason: string;
    }
  | {
      readonly kind: 'missing-not-covered-seat';
      readonly reason: string;
    };

export interface BuildScaffoldingFailure {
  readonly kind: 'refused';
  readonly refusal: BuildScaffoldingRefusal;
}

export type BuildScaffoldingResult = BuildScaffoldingSuccess | BuildScaffoldingFailure;

interface PredictedTicket {
  readonly ticket: BacklogTicket;
  readonly tier: TicketTier;
  readonly predictedCostUsd: number;
  readonly predictedCostProvenance: PredictedCostProvenance;
  readonly scheduleId: string;
}

const TIER_ORDER: readonly TicketTier[] = ['easy', 'medium', 'hard'];

function assertNonBlank(label: string, value: string): string {
  const trimmed = value.trim();
  if (trimmed.length === 0) {
    throw new Error(`${label} must be a non-empty string`);
  }
  return trimmed;
}

function assertPositiveInteger(label: string, value: number): void {
  if (!Number.isInteger(value) || value <= 0) {
    throw new Error(`${label} must be a positive integer, got ${String(value)}`);
  }
}

function resolveTier(ticket: BacklogTicket): TicketTier | undefined {
  return ticket.tier ?? ticket.prediction.difficulty;
}

function assertPredictionBlock(ticket: BacklogTicket): FrozenPredictionBlock {
  const classifyVerdict = assertNonBlank('prediction.classifyVerdict', ticket.prediction.classifyVerdict);
  const difficulty = ticket.prediction.difficulty;
  const fixLocation = assertNonBlank('prediction.fixLocation', ticket.prediction.fixLocation);
  const planes = ticket.prediction.planes;
  if (planes.length === 0) {
    throw new Error(`${ticket.ticketKey}: prediction.planes must contain at least one plane`);
  }
  return {
    classifyVerdict,
    difficulty,
    planes,
    fixLocation,
  };
}

function mapPredictedTickets(tickets: readonly BacklogTicket[]): PredictedTicket[] | BuildScaffoldingFailure {
  const predicted: PredictedTicket[] = [];
  for (const ticket of tickets) {
    const tier = resolveTier(ticket);
    const predictInput: {
      tier?: TicketTier;
      measuredPriorUsd?: number;
    } = {};
    if (tier !== undefined) predictInput.tier = tier;
    if (ticket.measuredPriorUsd !== undefined) predictInput.measuredPriorUsd = ticket.measuredPriorUsd;
    const predictedCost: PredictedCostResult = predictCost(predictInput);
    if (predictedCost.kind !== 'predicted') {
      return {
        kind: 'refused',
        refusal: {
          kind: 'predict-cost-refused',
          ticketKey: ticket.ticketKey,
          reason: predictedCost.refusal.reason,
        },
      };
    }
    predicted.push({
      ticket,
      tier: tier ?? ticket.prediction.difficulty,
      predictedCostUsd: predictedCost.value.usd,
      predictedCostProvenance: predictedCost.value.provenance,
      scheduleId: predictedCost.value.scheduleId,
    });
  }
  return predicted;
}

function orderByTier(tickets: readonly PredictedTicket[]): PredictedTicket[] {
  const buckets: Record<TicketTier, PredictedTicket[]> = {
    easy: [],
    medium: [],
    hard: [],
  };
  for (const ticket of tickets) {
    buckets[ticket.tier].push(ticket);
  }
  return TIER_ORDER.flatMap((tier) => buckets[tier]);
}

function isNotCoveredCandidate(ticket: PredictedTicket): boolean {
  if (ticket.ticket.notCovered === true) return true;
  return ticket.ticket.prediction.classifyVerdict.trim() === 'NOT_COVERED';
}

export function buildCampaignScaffolding(input: BuildScaffoldingInput): BuildScaffoldingResult {
  const maxTickets = input.maxTickets ?? 10;
  assertPositiveInteger('maxTickets', maxTickets);
  const ledgerDir = assertNonBlank('ledgerDir', input.ledgerDir);
  const scorecardPath = assertNonBlank('scorecardPath', input.scorecardPath);

  const predicted = mapPredictedTickets(input.tickets);
  if (!Array.isArray(predicted)) return predicted;

  const ordered = orderByTier(predicted);
  const selected = ordered.slice(0, maxTickets);

  const notCoveredSeatIndex = selected.findIndex((ticket) => isNotCoveredCandidate(ticket));
  if (notCoveredSeatIndex < 0) {
    return {
      kind: 'refused',
      refusal: {
        kind: 'missing-not-covered-seat',
        reason:
          'Selection requires at least one NOT_COVERED ticket in the chosen window. ' +
          'Mark a candidate with notCovered: true or classifyVerdict: "NOT_COVERED".',
      },
    };
  }

  const selectedTickets: SelectedTicket[] = [];
  const checklistByTicket: Record<string, string> = {};
  const scorecardRows = selected.map((entry, idx) => {
    const prediction = assertPredictionBlock(entry.ticket);
    selectedTickets.push({
      ticketKey: entry.ticket.ticketKey,
      tier: entry.tier,
      tierReason: entry.ticket.tierReason ?? null,
      predictedCostUsd: entry.predictedCostUsd,
      predictedCostProvenance: entry.predictedCostProvenance,
      notCoveredSeat: idx === notCoveredSeatIndex,
    });
    checklistByTicket[entry.ticket.ticketKey] = renderTicketChecklist({
      ticketKey: entry.ticket.ticketKey,
      ledgerDir,
      scorecardPath,
    });
    return createIncompleteScorecardRow({
      ticketKey: entry.ticket.ticketKey,
      prediction,
      predictedCostUsd: entry.predictedCostUsd,
      predictedCostProvenance: entry.predictedCostProvenance,
      incompleteReason: 'Run not executed yet.',
      priceScheduleId: entry.scheduleId,
    });
  });

  return {
    kind: 'ok',
    scorecard: {
      schemaVersion: 1,
      generatedAt: input.generatedAt ?? new Date().toISOString(),
      rows: scorecardRows,
    },
    selectedTickets,
    checklistByTicket,
  };
}
