import { describe, expect, it } from 'vitest';
import { BacklogFormatError, InvalidFieldError, MissingFieldError, RejectedFieldError, SelectionRefusedError } from '../src/errors.js';
import { parseBacklog, renderSelection, selectWindow } from '../src/select.js';

function ticket(key: string, difficulty: string, verdict = 'COVERED') {
  return {
    ticketKey: key,
    prediction: { classifyVerdict: verdict, difficulty, planes: ['ARIA'], fixLocation: `src/${key}.tsx` },
    measuredPrior: null,
  };
}

function backlog(tickets: unknown[]) {
  return parseBacklog(JSON.stringify({ tickets }));
}

describe('the backlog file', () => {
  it('reads a well-formed file', () => {
    expect(backlog([ticket('MOS-1', 'easy')])).toHaveLength(1);
  });

  it('refuses a shape it would have to guess at', () => {
    expect(() => parseBacklog('not json')).toThrow(BacklogFormatError);
    expect(() => parseBacklog('[]')).toThrow(BacklogFormatError);
    expect(() => parseBacklog('{"issues": []}')).toThrow(BacklogFormatError);
  });

  it('refuses a tier key on the ticket, naming where to move it', () => {
    expect(() => backlog([{ ...ticket('MOS-1', 'easy'), tier: 'easy' }])).toThrow(RejectedFieldError);
  });

  it('refuses an unrecognised key rather than ignoring it', () => {
    expect(() => backlog([{ ...ticket('MOS-1', 'easy'), notCovered: true }])).toThrow(InvalidFieldError);
  });

  it('refuses an omitted measuredPrior, because omitting one is not declaring none', () => {
    const { measuredPrior: _dropped, ...withoutPrior } = ticket('MOS-1', 'easy');
    expect(() => backlog([withoutPrior])).toThrow(MissingFieldError);
  });

  it('requires a prior to carry its own schedule id', () => {
    expect(() =>
      backlog([{ ...ticket('MOS-1', 'easy'), measuredPrior: { usd: 0.05, source: 'session 2026-08-20' } }]),
    ).toThrow(MissingFieldError);
  });

  it('carries a well-formed prior through to the predicted cost', () => {
    const tickets = backlog([
      { ...ticket('MOS-1', 'easy', 'NOT_COVERED'), measuredPrior: { usd: 0.0538, priceScheduleId: 'claude-intro-2026-08-01', source: 'session 2026-08-20' } },
    ]);
    const selection = selectWindow(tickets, 1);
    expect(selection.chosen[0]?.predictedCost.provenance).toBe('measured-prior');
    expect(selection.chosen[0]?.predictedCost.priceScheduleId).toBe('claude-intro-2026-08-01');
  });
});

describe('the window is ordered easy \u2192 medium \u2192 hard', () => {
  it('orders across difficulties and keeps input order inside one', () => {
    const tickets = backlog([
      ticket('MOS-H1', 'hard'),
      ticket('MOS-E1', 'easy', 'NOT_COVERED'),
      ticket('MOS-M1', 'medium'),
      ticket('MOS-E2', 'easy'),
    ]);
    const selection = selectWindow(tickets, 4);
    expect(selection.chosen.map((c) => c.ticket.ticketKey)).toEqual(['MOS-E1', 'MOS-E2', 'MOS-M1', 'MOS-H1']);
    expect(selection.byDifficulty).toEqual({ easy: 2, medium: 1, hard: 1 });
  });

  it('defers what does not fit', () => {
    const tickets = backlog([ticket('MOS-1', 'easy', 'NOT_COVERED'), ticket('MOS-2', 'easy'), ticket('MOS-3', 'hard')]);
    const selection = selectWindow(tickets, 2);
    expect(selection.chosen).toHaveLength(2);
    expect(selection.deferred.map((t) => t.ticketKey)).toEqual(['MOS-3']);
  });

  it('emits the predicted-dollar column the plan asks B5 to add', () => {
    const rendered = renderSelection(selectWindow(backlog([ticket('MOS-1', 'easy', 'NOT_COVERED')]), 1));
    expect(rendered).toContain('| Predicted $ |');
    expect(rendered).toContain('difficulty-default');
    expect(rendered).toContain('Ceilings on every predicted dollar');
  });
});

describe('the NOT_COVERED seat refusal says which of the two things went wrong', () => {
  it('tells an operator who marked nothing to mark a candidate', () => {
    const tickets = backlog([ticket('MOS-1', 'easy'), ticket('MOS-2', 'easy')]);
    try {
      selectWindow(tickets, 2);
      expect.unreachable('should have refused');
    } catch (err) {
      expect(err).toBeInstanceOf(SelectionRefusedError);
      const e = err as SelectionRefusedError;
      expect(e.refusalCause).toBe('no-candidate-marked');
      expect(e.message).toContain('Mark the deliberately-uncovered candidate');
    }
  });

  it('does NOT tell an operator who already marked one to mark one', () => {
    // Finding 13: the seat check ran after `slice(0, maxTickets)`, so ten easy
    // tickets with the NOT_COVERED one eleventh produced "mark a candidate with
    // notCovered: true" — the thing the operator had already done. It failed the
    // ordering, not the marking.
    const tickets = backlog([
      ...Array.from({ length: 10 }, (_, i) => ticket(`MOS-E${i}`, 'easy')),
      ticket('MOS-HARD-NC', 'hard', 'NOT_COVERED'),
    ]);
    try {
      selectWindow(tickets, 10);
      expect.unreachable('should have refused');
    } catch (err) {
      const e = err as SelectionRefusedError;
      expect(e.refusalCause).toBe('marked-candidate-outside-window');
      expect(e.message).toContain('the marking is not the problem');
      expect(e.message).toContain('MOS-HARD-NC at position 11');
      expect(e.message).toContain('Widen the window to 11');
      expect(e.message).toContain('Do not re-mark anything');
      expect(e.message).not.toContain('Mark the deliberately-uncovered candidate');
    }
  });

  it('accepts the same backlog once the window reaches the marked seat', () => {
    const tickets = backlog([
      ...Array.from({ length: 10 }, (_, i) => ticket(`MOS-E${i}`, 'easy')),
      ticket('MOS-HARD-NC', 'hard', 'NOT_COVERED'),
    ]);
    expect(selectWindow(tickets, 11).chosen).toHaveLength(11);
  });

  it('refuses an empty backlog as its own cause', () => {
    try {
      selectWindow([], 10);
      expect.unreachable('should have refused');
    } catch (err) {
      expect((err as SelectionRefusedError).refusalCause).toBe('empty-backlog');
    }
  });
});
