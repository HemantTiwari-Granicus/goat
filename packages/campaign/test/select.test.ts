import { describe, expect, it } from 'vitest';
import { buildCampaignScaffolding, type BacklogTicket } from '../src/select.js';

const basePrediction = {
  classifyVerdict: 'KEY act:97a4e1',
  difficulty: 'easy' as const,
  planes: ['ARIA'] as const,
  fixLocation: 'containers/react/src/components/Example.tsx',
};

function ticket(overrides: Partial<BacklogTicket>): BacklogTicket {
  return {
    ticketKey: 'MOS-0001',
    prediction: basePrediction,
    ...overrides,
  };
}

describe('tier selection and NOT_COVERED seat pick', () => {
  it('orders easy -> medium -> hard and marks one NOT_COVERED seat', () => {
    const tickets: BacklogTicket[] = [
      ticket({
        ticketKey: 'MOS-1003',
        tier: 'hard',
        prediction: { ...basePrediction, difficulty: 'hard' },
      }),
      ticket({
        ticketKey: 'MOS-1001',
        tier: 'easy',
        prediction: { ...basePrediction, difficulty: 'easy' },
      }),
      ticket({
        ticketKey: 'MOS-1002',
        tier: 'medium',
        prediction: { ...basePrediction, difficulty: 'medium', classifyVerdict: 'NOT_COVERED' },
      }),
    ];

    const result = buildCampaignScaffolding({
      tickets,
      ledgerDir: 'ledger/mosaic',
      scorecardPath: 'campaign/scorecard.json',
      maxTickets: 10,
      generatedAt: '2026-08-21T00:00:00.000Z',
    });

    expect(result.kind).toBe('ok');
    if (result.kind !== 'ok') throw new Error('expected ok result');
    expect(result.selectedTickets.map((row) => row.ticketKey)).toEqual([
      'MOS-1001',
      'MOS-1002',
      'MOS-1003',
    ]);
    expect(result.selectedTickets.map((row) => row.notCoveredSeat)).toEqual([false, true, false]);
    expect(result.scorecard.rows).toHaveLength(3);
  });

  it('refuses when no NOT_COVERED candidate exists in the selected window', () => {
    const tickets: BacklogTicket[] = [
      ticket({
        ticketKey: 'MOS-1001',
        tier: 'easy',
        prediction: { ...basePrediction, difficulty: 'easy', classifyVerdict: 'KEY act:97a4e1' },
      }),
    ];

    const result = buildCampaignScaffolding({
      tickets,
      ledgerDir: 'ledger/mosaic',
      scorecardPath: 'campaign/scorecard.json',
      maxTickets: 10,
    });

    expect(result).toEqual({
      kind: 'refused',
      refusal: {
        kind: 'missing-not-covered-seat',
        reason:
          'Selection requires at least one NOT_COVERED ticket in the chosen window. ' +
          'Mark a candidate with notCovered: true or classifyVerdict: "NOT_COVERED".',
      },
    });
  });
});
