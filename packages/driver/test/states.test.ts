import { describe, expect, it } from 'vitest';
import {
  IllegalTransitionError,
  TERMINAL_STATES,
  TICKET_STATES,
  TRANSITIONS,
  isLegalTransition,
  isTerminal,
  legalTriggersFrom,
  transition,
  type TicketState,
} from '../src/index.js';

describe('the ARCHITECTURE §6 state machine', () => {
  it('carries exactly the eleven documented states', () => {
    expect([...TICKET_STATES]).toEqual([
      'INTAKE',
      'CLUSTERED',
      'COMPILING',
      'BASELINING',
      'FIXING',
      'VERIFYING',
      'REVIEWING',
      'PR_OPEN',
      'MERGED',
      'VERIFIED_CLOSED',
      'ESCALATED',
    ]);
  });

  it('reproduces the diagram’s forward spine', () => {
    expect(transition('INTAKE', 'intake-complete').to).toBe('CLUSTERED');
    expect(transition('CLUSTERED', 'cluster-assigned').to).toBe('COMPILING');
    expect(transition('COMPILING', 'spec-compiled').to).toBe('BASELINING');
    expect(transition('BASELINING', 'baseline-fails').to).toBe('FIXING');
    expect(transition('FIXING', 'fix-attempted').to).toBe('VERIFYING');
    expect(transition('VERIFYING', 'verify-all-green').to).toBe('REVIEWING');
    expect(transition('PR_OPEN', 'human-approves').to).toBe('MERGED');
    expect(transition('MERGED', 'qe-passes').to).toBe('VERIFIED_CLOSED');
  });

  it('fails BASELINING open: a passing baseline escalates and can never reach FIXING', () => {
    expect(transition('BASELINING', 'baseline-passes').to).toBe('ESCALATED');
    // There is exactly one edge out of BASELINING that reaches FIXING, and it is
    // the one that requires the defect to have been reproduced.
    const toFixing = TRANSITIONS.filter((e) => e.from === 'BASELINING' && e.to === 'FIXING');
    expect(toFixing.map((e) => e.trigger)).toEqual(['baseline-fails']);
  });

  it('routes every INCONCLUSIVE oracle verdict to a human, never to a retry', () => {
    expect(transition('BASELINING', 'baseline-inconclusive').to).toBe('ESCALATED');
    expect(transition('VERIFYING', 'verify-inconclusive').to).toBe('ESCALATED');
  });

  it('throws on an illegal (state, trigger) pair rather than silently staying put', () => {
    expect(() => transition('INTAKE', 'human-approves')).toThrow(IllegalTransitionError);
    expect(() => transition('BASELINING', 'fix-attempted')).toThrow(IllegalTransitionError);
    expect(() => transition('VERIFIED_CLOSED', 'qe-passes')).toThrow(IllegalTransitionError);
  });

  it('names the legal alternatives in the refusal, so a headless run is debuggable', () => {
    try {
      transition('INTAKE', 'human-approves');
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(IllegalTransitionError);
      expect((err as IllegalTransitionError).legalTriggers).toEqual(['intake-complete', 'budget-exhausted']);
    }
  });

  it('has no edges out of a terminal state', () => {
    for (const s of TERMINAL_STATES) {
      expect(legalTriggersFrom(s), s).toEqual([]);
      expect(isTerminal(s)).toBe(true);
    }
  });

  it('never lets a ticket leave REVIEWING for PR_OPEN except on an explicit authorization', () => {
    const outOfReviewing = TRANSITIONS.filter((e) => e.from === 'REVIEWING' && e.to === 'PR_OPEN');
    expect(outOfReviewing.map((e) => e.trigger)).toEqual(['pr-authorized']);
  });

  it('records the failure sink: every non-terminal state can reach ESCALATED', () => {
    const nonTerminal = TICKET_STATES.filter((s) => !isTerminal(s));
    for (const s of nonTerminal) {
      expect(isLegalTransition(s, 'ESCALATED'), `${s} has no route to ESCALATED`).toBe(true);
    }
  });

  it('cites a source document for every edge, so the table can be audited against the docs', () => {
    for (const e of TRANSITIONS) {
      expect(e.source.length, `${e.from} -${e.trigger}-> ${e.to}`).toBeGreaterThan(10);
      expect(e.meaning.length, `${e.from} -${e.trigger}-> ${e.to}`).toBeGreaterThan(10);
    }
  });

  it('routes both rework caps to ESCALATED, and not through the human-rejects edge', () => {
    expect(transition('PR_OPEN', 'pr-cap-hit').to).toBe('ESCALATED');
    expect(transition('MERGED', 'qe-cap-hit').to).toBe('ESCALATED');
    // A spent cap is the bot giving up on its own budget, not a human's verdict.
    // `human-rejects` carries the failure-mode label ARCHITECTURE §6 makes the
    // input to prompt work; a cap-hit must never be filed as a row in that table.
    for (const trigger of ['pr-cap-hit', 'qe-cap-hit'] as const) {
      expect(TRANSITIONS.find((e) => e.trigger === trigger)?.source).toContain('TICKET-CALIBRATION');
    }
  });

  it('routes a spent fixer-call cap to ESCALATED with its own safety reason', () => {
    expect(transition('FIXING', 'fix-call-cap-hit').to).toBe('ESCALATED');
    const edge = TRANSITIONS.find((e) => e.from === 'FIXING' && e.trigger === 'fix-call-cap-hit');
    expect(edge?.source).toContain('ARCHITECTURE §6');
    expect(edge?.meaning).toContain('configured fixer-call cap reached');
  });

  it('has no duplicate (from, trigger) pairs — the table is a function, not a lookup race', () => {
    const seen = new Set<string>();
    for (const e of TRANSITIONS) {
      const key = `${e.from} ${e.trigger}`;
      expect(seen.has(key), `duplicate edge ${key}`).toBe(false);
      seen.add(key);
    }
  });

  it('measures the table: 36 edges over 11 states', () => {
    // 35 includes the started-call fixer cap (`fix-call-cap-hit`), which is
    // distinct from the completed-iteration cap and fails closed after a
    // cancelled or failed provider invocation.
    expect(TRANSITIONS.length).toBe(36);
    const froms = new Set<TicketState>(TRANSITIONS.map((e) => e.from));
    expect(froms.size).toBe(9);
  });
});
