import { describe, expect, it } from 'vitest';
import { renderTicketChecklist } from '../src/checklist.js';

describe('campaign checklist scaffolding', () => {
  it('renders a per-ticket command with explicit --ledger ON', () => {
    const checklist = renderTicketChecklist({
      ticketKey: 'MOS-1909',
      ledgerDir: 'ledger/mosaic',
      scorecardPath: 'campaign/scorecard.json',
    });
    expect(checklist).toContain('--ledger "ledger/mosaic"');
    expect(checklist).toContain('pnpm exec wcag drive --ticket MOS-1909 --ledger "ledger/mosaic"');
  });
});
