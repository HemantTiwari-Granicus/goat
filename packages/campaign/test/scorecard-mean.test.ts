import { describe, expect, it } from 'vitest';
import {
  createIncompleteScorecardRow,
  meanMeasuredCostUsd,
  type CompleteScorecardRow,
} from '../src/scorecard.js';

function completeRow(ticketKey: string, measuredCostUsd: number): CompleteScorecardRow {
  return {
    ticketKey,
    prediction: {
      classifyVerdict: 'KEY act:97a4e1',
      difficulty: 'easy',
      planes: ['ARIA'],
      fixLocation: 'containers/react/src/components/HeaderAction.tsx',
    },
    predictedCostUsd: 0.1,
    predictedCostProvenance: 'tier-default',
    capEvents: [],
    priceScheduleId: 'claude-list-2026-08-21',
    accountingStatus: 'COMPLETE',
    measuredCostUsd,
    effectiveTokensByStage: {
      triage: 10,
      brief: 20,
      fix: 30,
      refute: 40,
      adjudicate: 50,
      sweep: 60,
    },
  };
}

describe('scorecard means', () => {
  it('returns unavailable when any row is INCOMPLETE, so incomplete rows cannot lower the mean', () => {
    const rows = [
      completeRow('MOS-1001', 2.0),
      createIncompleteScorecardRow({
        ticketKey: 'MOS-1002',
        prediction: {
          classifyVerdict: 'NOT_COVERED',
          difficulty: 'hard',
          planes: ['keyboard'],
          fixLocation: 'containers/react/src/components/Nav.tsx',
        },
        predictedCostUsd: 0.1,
        predictedCostProvenance: 'tier-default',
        incompleteReason: 'Classifier accounting not wired for this run.',
      }),
    ] as const;

    expect(meanMeasuredCostUsd(rows)).toEqual({
      status: 'unavailable',
      reason: 'Cannot compute mean while one or more rows are INCOMPLETE.',
      incompleteTicketKeys: ['MOS-1002'],
    });
  });

  it('returns the arithmetic mean when all rows are COMPLETE', () => {
    const rows = [completeRow('MOS-1001', 2.0), completeRow('MOS-1002', 4.0)];
    expect(meanMeasuredCostUsd(rows)).toEqual({
      status: 'available',
      value: 3.0,
    });
  });
});
