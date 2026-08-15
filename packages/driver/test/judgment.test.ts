import { describe, expect, it } from 'vitest';
import {
  AdjudicationLog,
  ConstantRationaleError,
  VacuousJudgmentError,
  validateJudgmentVerdict,
  type AdjudicationPacket,
  type JudgmentVerdict,
  type RefuterFinding,
} from '../src/index.js';

const finding = (id: string, scenario: string): RefuterFinding => ({
  id,
  file: 'packages/x/src/Tooltip.tsx',
  line: 42,
  severity: 'major',
  scenario,
  claimsDefectAlive: false,
});

const packet = (findings: RefuterFinding[], diffStat = ' Tooltip.tsx | 4 +++-'): AdjudicationPacket => ({
  refutation: { findings, raw: `refuter output for ${findings.map((f) => f.id).join(',')}` },
  diffStat,
  gateExitCodes: [
    { gate: 'build', exitCode: 0 },
    { gate: 'test', exitCode: 0 },
  ],
});

const goodDecision = (id: string, decision: 'uphold' | 'overrule', cite: string) => ({
  findingId: id,
  decision,
  rationale: `Checked ${id} against the APG pattern and the ticket's own prescription; the ${decision} follows.`,
  citedEvidence: cite,
});

describe('the judgment seat rejects a verdict that did not engage the packet', () => {
  it('accepts a per-finding verdict that cites the packet', () => {
    const p = packet([finding('F1', 'tooltip stays open at rest')]);
    const v: JudgmentVerdict = {
      abstained: false,
      decisions: [goodDecision('F1', 'overrule', 'tooltip stays open at rest')],
    };
    expect(() => validateJudgmentVerdict(p, v)).not.toThrow();
  });

  it('rejects a blanket auto-accept: the citation cannot be invented', () => {
    // This is the five-line consumer that would defeat a weaker design.
    const p = packet([finding('F1', 'tooltip stays open at rest'), finding('F2', 'aria-describedby dangles')]);
    const autoAccept: JudgmentVerdict = {
      abstained: false,
      decisions: p.refutation.findings.map((f) => ({
        findingId: f.id,
        decision: 'uphold' as const,
        rationale: 'Accepted the refuter finding as stated, per policy.',
        citedEvidence: 'the refuter is probably right',
      })),
    };
    expect(() => validateJudgmentVerdict(p, autoAccept)).toThrow(VacuousJudgmentError);
  });

  it('rejects one rationale stamped across several findings', () => {
    const p = packet([finding('F1', 'tooltip stays open at rest'), finding('F2', 'aria-describedby dangles')]);
    const v: JudgmentVerdict = {
      abstained: false,
      decisions: [
        {
          findingId: 'F1',
          decision: 'uphold',
          rationale: 'This finding is correct and the fix must change.',
          citedEvidence: 'tooltip stays open at rest',
        },
        {
          findingId: 'F2',
          decision: 'uphold',
          rationale: 'This finding is correct and the fix must change.',
          citedEvidence: 'aria-describedby dangles',
        },
      ],
    };
    expect(() => validateJudgmentVerdict(p, v)).toThrow(VacuousJudgmentError);
  });

  it('rejects partial coverage — the "Fixed. / Left open:" shape as a schema field', () => {
    const p = packet([finding('F1', 'tooltip stays open at rest'), finding('F2', 'aria-describedby dangles')]);
    const v: JudgmentVerdict = {
      abstained: false,
      decisions: [goodDecision('F1', 'overrule', 'tooltip stays open at rest')],
    };
    try {
      validateJudgmentVerdict(p, v);
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(VacuousJudgmentError);
      expect((err as VacuousJudgmentError).message).toContain('full coverage or abstain');
      expect((err as VacuousJudgmentError).message).toContain('F2');
    }
  });

  it('rejects a packet whose finding ids are not identities — one decision cannot cover two findings', () => {
    // The bypass: two DISTINCT findings sharing an id. `expected` and `got` then
    // agree as sets while one finding — here the blocker claiming the defect is
    // still alive — is never judged at all. Full coverage becomes satisfiable by
    // a rationale written about the harmless one.
    const p = packet([finding('F1', 'a cosmetic nit about import order'), finding('F1', 'the defect is still live at rest')]);
    const oneDecisionForTwo: JudgmentVerdict = {
      abstained: false,
      decisions: [goodDecision('F1', 'overrule', 'a cosmetic nit about import order')],
    };
    expect(() => validateJudgmentVerdict(p, oneDecisionForTwo)).toThrow(VacuousJudgmentError);
    expect(() => validateJudgmentVerdict(p, oneDecisionForTwo)).toThrow(/not unique and non-empty/);
  });

  it('rejects a packet with an id-less finding, which collides with every other id-less one', () => {
    const p = packet([finding('', 'the defect is still live at rest')]);
    expect(() =>
      validateJudgmentVerdict(p, {
        abstained: false,
        decisions: [goodDecision('', 'overrule', 'the defect is still live at rest')],
      }),
    ).toThrow(VacuousJudgmentError);
  });

  it('rejects a decision on a finding the refuter never raised', () => {
    const p = packet([finding('F1', 'tooltip stays open at rest')]);
    const v: JudgmentVerdict = {
      abstained: false,
      decisions: [
        goodDecision('F1', 'overrule', 'tooltip stays open at rest'),
        goodDecision('F9', 'uphold', 'tooltip stays open at rest'),
      ],
    };
    expect(() => validateJudgmentVerdict(p, v)).toThrow(VacuousJudgmentError);
  });

  it('rejects a one-word rationale', () => {
    const p = packet([finding('F1', 'tooltip stays open at rest')]);
    const v: JudgmentVerdict = {
      abstained: false,
      decisions: [
        { findingId: 'F1', decision: 'uphold', rationale: 'yes', citedEvidence: 'tooltip stays open at rest' },
      ],
    };
    expect(() => validateJudgmentVerdict(p, v)).toThrow(VacuousJudgmentError);
  });

  it('rejects a citation too short to be more than a coincidence', () => {
    const p = packet([finding('F1', 'tooltip stays open at rest')]);
    const v: JudgmentVerdict = {
      abstained: false,
      decisions: [{ ...goodDecision('F1', 'uphold', 'tooltip'), citedEvidence: 'tooltip' }],
    };
    expect(() => validateJudgmentVerdict(p, v)).toThrow(VacuousJudgmentError);
  });

  it('allows an abstention, but requires it to say what could not be decided', () => {
    const p = packet([finding('F1', 'tooltip stays open at rest')]);
    expect(() =>
      validateJudgmentVerdict(p, { abstained: true, reason: 'no' } as JudgmentVerdict),
    ).toThrow(VacuousJudgmentError);
    expect(() =>
      validateJudgmentVerdict(p, {
        abstained: true,
        reason: 'The refutation turns on a VoiceOver nuance the virtual plane cannot observe.',
      }),
    ).not.toThrow();
  });

  it('lets a decision cite a gate exit code or the diff-stat, not only the prose', () => {
    const p = packet([finding('F1', 'tooltip stays open at rest')]);
    expect(() =>
      validateJudgmentVerdict(p, {
        abstained: false,
        decisions: [goodDecision('F1', 'overrule', ' Tooltip.tsx | 4 +++-')],
      }),
    ).not.toThrow();
  });
});

describe('the adjudication log catches a caller that is not reading packets', () => {
  it('accepts the same rationale for the same packet (an idempotent re-decision)', () => {
    const log = new AdjudicationLog();
    const p = packet([finding('F1', 'tooltip stays open at rest')]);
    const v: JudgmentVerdict = { abstained: false, decisions: [goodDecision('F1', 'overrule', 'tooltip stays open at rest')] };
    log.record(p, v);
    expect(() => log.record(p, v)).not.toThrow();
  });

  it('refuses a byte-identical rationale across two structurally different packets', () => {
    const log = new AdjudicationLog();
    const p1 = packet([finding('F1', 'tooltip stays open at rest')]);
    const p2 = packet([finding('F1', 'the accessible name is empty')], ' Button.tsx | 9 +++++++--');
    const rationale = 'The refuter is right; the fix leaves the described relationship unresolved at rest.';
    log.record(p1, {
      abstained: false,
      decisions: [{ findingId: 'F1', decision: 'uphold', rationale, citedEvidence: 'tooltip stays open at rest' }],
    });
    expect(() =>
      log.record(p2, {
        abstained: false,
        decisions: [{ findingId: 'F1', decision: 'uphold', rationale, citedEvidence: 'the accessible name is empty' }],
      }),
    ).toThrow(ConstantRationaleError);
  });

  it('ignores abstentions — an abstention is not a decision to be compared', () => {
    const log = new AdjudicationLog();
    const p1 = packet([finding('F1', 'a')]);
    const p2 = packet([finding('F2', 'b')]);
    const reason = 'Both turn on a plane the verifier does not claim to cover.';
    log.record(p1, { abstained: true, reason });
    expect(() => log.record(p2, { abstained: true, reason })).not.toThrow();
  });
});
