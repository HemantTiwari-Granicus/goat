import { describe, it, expect } from 'vitest';
import { buildAdjudicationPacket, SEVERITY_FLOOR, type JobReport, type RefuteReport } from '../src/index.js';

const cleanJob: JobReport = {
  schemaVersion: 1,
  ticketKey: 'MOS-1913',
  gates: [
    { status: 'passed', gate: 'build', command: 'pnpm build', exitCode: 0 },
    { status: 'passed', gate: 'typecheck', command: 'pnpm typecheck', exitCode: 0 },
    { status: 'passed', gate: 'test', command: 'pnpm test', exitCode: 0 },
  ],
  claims: ['fixed the missing accessible name on the Notes "+" button'],
  couldNotVerify: [],
  filesTouched: ['containers/react/src/Notes/AddButton.tsx'],
  leftOpen: [],
};

const cleanRefute: RefuteReport = {
  schemaVersion: 1,
  ticketKey: 'MOS-1913',
  reviewer: 'gpt-5.3-codex-xhigh',
  decision: 'upheld',
  findings: [],
};

describe('buildAdjudicationPacket — the clean case needs no judgment seat', () => {
  it('needsJudgment is false and reasons is empty when everything is clean', () => {
    const packet = buildAdjudicationPacket(cleanJob, cleanRefute);
    expect(packet.needsJudgment).toBe(false);
    expect(packet.reasons).toEqual([]);
    expect(packet.failingGates).toEqual([]);
  });
});

describe('THE IMPORTANT ONE — a report claiming all-green while a gate exit code is non-zero routes to judgment', () => {
  // The exact STABLE-5 shape: five builders self-reported green while carrying
  // 2/6/4 real defects each. The gate's own status word says "passed"; the
  // exit code — the number a shell actually returned — says otherwise.
  it('flags needsJudgment even though every gate self-reports status "passed"', () => {
    const jobWithHiddenFailure: JobReport = {
      ...cleanJob,
      gates: [
        { status: 'passed', gate: 'build', command: 'pnpm build', exitCode: 0 },
        { status: 'passed', gate: 'test', command: 'pnpm test', exitCode: 1 }, // self-reported green, real exit 1
      ],
      claims: ['all gates green'],
    };
    const packet = buildAdjudicationPacket(jobWithHiddenFailure, cleanRefute);
    expect(packet.needsJudgment).toBe(true);
    expect(packet.failingGates).toEqual(['test']);
    expect(packet.reasons.some((r) => r.includes('test=1'))).toBe(true);
  });

  it('does the same for multiple hidden failures (the measured 2/6/4 shape)', () => {
    const jobWithSeveralHiddenFailures: JobReport = {
      ...cleanJob,
      gates: [
        { status: 'passed', gate: 'build', command: 'pnpm build', exitCode: 0 },
        { status: 'passed', gate: 'typecheck', command: 'pnpm typecheck', exitCode: 2 },
        { status: 'passed', gate: 'test', command: 'pnpm test', exitCode: 1 },
      ],
    };
    const packet = buildAdjudicationPacket(jobWithSeveralHiddenFailures, cleanRefute);
    expect(packet.needsJudgment).toBe(true);
    expect(packet.failingGates).toEqual(['typecheck', 'test']);
  });

  it('does NOT flag a gate that is skipped (no exit code to be non-zero)', () => {
    const jobWithSkip: JobReport = {
      ...cleanJob,
      gates: [
        { status: 'passed', gate: 'build', command: 'pnpm build', exitCode: 0 },
        { status: 'skipped', gate: 'phase4', command: 'node eval/phase4/verify-transforms.mjs', reason: 'no ACT-corpus transform touched' },
      ],
    };
    const packet = buildAdjudicationPacket(jobWithSkip, cleanRefute);
    expect(packet.needsJudgment).toBe(false);
  });
});

describe('leftOpen non-empty routes to judgment', () => {
  it('flags needsJudgment when leftOpen carries an item, gates and refute otherwise clean', () => {
    const jobWithLeftOpen: JobReport = { ...cleanJob, leftOpen: ['the ARIA_ROLES table for the 3 DPUB roles was not updated'] };
    const packet = buildAdjudicationPacket(jobWithLeftOpen, cleanRefute);
    expect(packet.needsJudgment).toBe(true);
    expect(packet.reasons.some((r) => r.includes('leftOpen'))).toBe(true);
    expect(packet.leftOpen).toEqual(['the ARIA_ROLES table for the 3 DPUB roles was not updated']);
  });
});

describe('couldNotVerify non-empty routes to judgment', () => {
  it('flags needsJudgment', () => {
    const jobWithGap: JobReport = { ...cleanJob, couldNotVerify: ['whether this reproduces on Firefox headless'] };
    const packet = buildAdjudicationPacket(jobWithGap, cleanRefute);
    expect(packet.needsJudgment).toBe(true);
    expect(packet.reasons.some((r) => r.includes('couldNotVerify'))).toBe(true);
  });
});

describe('a finding at/above the severity floor routes to judgment', () => {
  it(`flags needsJudgment for a "${SEVERITY_FLOOR}"-severity finding`, () => {
    const refuteWithFinding: RefuteReport = {
      ...cleanRefute,
      decision: 'refuted',
      findings: [{ file: 'src/x.ts', line: 10, severity: SEVERITY_FLOOR, scenario: 'a counter that sees zero inputs still returns pass' }],
    };
    const packet = buildAdjudicationPacket(cleanJob, refuteWithFinding);
    expect(packet.needsJudgment).toBe(true);
    expect(packet.refutation.findingsAtOrAboveFloor).toHaveLength(1);
  });

  it('does NOT flag needsJudgment for a below-floor finding alone, when the decision is upheld', () => {
    const refuteWithLowFinding: RefuteReport = {
      ...cleanRefute,
      decision: 'upheld',
      findings: [{ file: 'src/x.ts', line: 10, severity: 'low', scenario: 'a comment could be clearer' }],
    };
    const packet = buildAdjudicationPacket(cleanJob, refuteWithLowFinding);
    expect(packet.needsJudgment).toBe(false);
    expect(packet.refutation.findingsAtOrAboveFloor).toHaveLength(0);
  });
});

describe('a "refuted" decision routes to judgment even with only below-floor findings attached', () => {
  it('flags needsJudgment — a refutation is not silence, regardless of the floor', () => {
    const refuteLowButRefuted: RefuteReport = {
      ...cleanRefute,
      decision: 'refuted',
      findings: [{ file: 'src/x.ts', line: 3, severity: 'low', scenario: 'a stray console.log left in, but nothing load-bearing is wrong' }],
    };
    const packet = buildAdjudicationPacket(cleanJob, refuteLowButRefuted);
    expect(packet.needsJudgment).toBe(true);
    expect(packet.reasons.some((r) => r.includes('refuted'))).toBe(true);
  });
});

describe('a ticketKey mismatch between the two reports routes to judgment', () => {
  it('flags needsJudgment when the pair cannot be paired', () => {
    const mismatchedRefute: RefuteReport = { ...cleanRefute, ticketKey: 'MOS-1929' };
    const packet = buildAdjudicationPacket(cleanJob, mismatchedRefute);
    expect(packet.needsJudgment).toBe(true);
    expect(packet.reasons.some((r) => r.includes('mismatch'))).toBe(true);
  });
});

describe('the packet decides nothing — it only routes', () => {
  it('exposes no accept/merge/approve field of any kind', () => {
    const packet = buildAdjudicationPacket(cleanJob, cleanRefute);
    const keys = Object.keys(packet);
    for (const forbidden of ['accept', 'merge', 'approve', 'autoAccept']) {
      expect(keys).not.toContain(forbidden);
    }
  });
});
