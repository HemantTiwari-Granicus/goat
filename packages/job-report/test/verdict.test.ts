import { describe, it, expect } from 'vitest';
import { buildAdjudicationPacket, SEVERITY_FLOOR, SEVERITY_ORDER, type JobReport, type RefuteReport, type Severity } from '../src/index.js';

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

describe('BLOCKER 1 — a gate self-reporting "failed" with exitCode 0 must still route to judgment (the mirror case)', () => {
  // The exact shape from the repair brief: the previous failingGates() only
  // ever consulted exitCode, so a gate that HONESTLY says status:'failed' but
  // carries a (possibly guessed) exitCode:0 was silently dropped — the one
  // trigger that matters, silenced by the one field an author is most likely
  // to guess wrong when they only know "it failed".
  it('flags needsJudgment for status:"failed" + exitCode:0, even though every gate self-reports non-"passed" is the only signal', () => {
    const jobWithMislabeledZeroExit: JobReport = {
      ...cleanJob,
      gates: [
        { status: 'passed', gate: 'build', command: 'pnpm build', exitCode: 0 },
        { status: 'failed', gate: 'test', command: 'pnpm test', exitCode: 0 },
      ],
    };
    const packet = buildAdjudicationPacket(jobWithMislabeledZeroExit, cleanRefute);
    expect(packet.needsJudgment).toBe(true);
    expect(packet.failingGates).toEqual(['test']);
    expect(packet.reasons.some((r) => r.includes('test=0'))).toBe(true);
  });

  // The full status x exitCode table for a single gate (see verdict.ts's
  // failingGates doc comment for the same table). Only 'passed' and 'failed'
  // carry exitCode; 'skipped' is covered by the BLOCKER 2 block below.
  it.each([
    ['passed', 0, false], // both agree: success
    ['passed', 1, true], // exit code overrides a false "passed" (pre-existing, STABLE-5)
    ['failed', 0, true], // status overrides a falsely-clean exit code (the fix)
    ['failed', 1, true], // both agree: failure
  ] as const)('status=%s, exitCode=%i -> needsJudgment=%s', (status, exitCode, expectedNeedsJudgment) => {
    const job: JobReport = { ...cleanJob, gates: [{ status, gate: 'g', command: 'c', exitCode }] };
    const packet = buildAdjudicationPacket(job, cleanRefute);
    expect(packet.needsJudgment).toBe(expectedNeedsJudgment);
    expect(packet.failingGates).toEqual(expectedNeedsJudgment ? ['g'] : []);
  });
});

describe('BLOCKER 2 — zero gates, or every gate skipped, must still route to judgment', () => {
  // This repo's own recorded defect shape: "a job can pass having run zero
  // gates" is the schema-and-verdict-level version of the STABLE-5 shape —
  // silence read as clean, just with an empty list instead of a false claim.
  it('flags needsJudgment when job.gates is empty', () => {
    const jobWithNoGates: JobReport = { ...cleanJob, gates: [] };
    const packet = buildAdjudicationPacket(jobWithNoGates, cleanRefute);
    expect(packet.needsJudgment).toBe(true);
    expect(packet.reasons.some((r) => r.includes('gates is empty'))).toBe(true);
    // failingGates stays empty — this is a DIFFERENT reason, not a failing gate.
    expect(packet.failingGates).toEqual([]);
  });

  it('flags needsJudgment when every gate is skipped — the cheaper laundering path (a skip carries no exitCode)', () => {
    const jobAllSkipped: JobReport = {
      ...cleanJob,
      gates: [
        { status: 'skipped', gate: 'build', command: 'pnpm build', reason: 'flaky' },
        { status: 'skipped', gate: 'test', command: 'pnpm test', reason: 'flaky' },
      ],
    };
    const packet = buildAdjudicationPacket(jobAllSkipped, cleanRefute);
    expect(packet.needsJudgment).toBe(true);
    expect(packet.reasons.some((r) => r.includes('skipped') && r.includes('build') && r.includes('test'))).toBe(true);
    expect(packet.failingGates).toEqual([]);
  });

  it('a single skipped gate (the only gate) also counts as "all skipped"', () => {
    const packet = buildAdjudicationPacket(
      { ...cleanJob, gates: [{ status: 'skipped', gate: 'test', command: 'pnpm test', reason: 'flaky' }] },
      cleanRefute,
    );
    expect(packet.needsJudgment).toBe(true);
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

describe('ADVISORY 5 — severity ranking fails closed for a value that skipped SeveritySchema (defense against a caller who never validated)', () => {
  // `RefuteReport`'s type says `findings[].severity` is a `Severity`, but
  // TypeScript types are erased at runtime — a caller can hand
  // buildAdjudicationPacket an object that was never run through
  // parseRefuteReport. These casts simulate exactly that.
  it.each(['blocker', 'URGENT', 'Medium', ''])(
    'routes to judgment for the unrecognized severity %j instead of silently ranking it below "low"',
    (badSeverity) => {
      const refuteWithGarbageSeverity: RefuteReport = {
        ...cleanRefute,
        decision: 'upheld',
        findings: [
          {
            file: 'src/x.ts',
            line: 1,
            severity: badSeverity as unknown as Severity,
            scenario: 'a severity value that reached buildAdjudicationPacket without going through SeveritySchema.parse',
          },
        ],
      };
      const packet = buildAdjudicationPacket(cleanJob, refuteWithGarbageSeverity);
      expect(packet.needsJudgment).toBe(true);
      expect(packet.refutation.findingsAtOrAboveFloor).toHaveLength(1);
    },
  );

  it('a recognized low severity is still correctly NOT at/above the floor (fail-closed must not become fail-everything)', () => {
    const refuteWithLow: RefuteReport = {
      ...cleanRefute,
      decision: 'upheld',
      findings: [{ file: 'src/x.ts', line: 1, severity: 'low', scenario: 'a real, validated, low-severity finding' }],
    };
    const packet = buildAdjudicationPacket(cleanJob, refuteWithLow);
    expect(packet.needsJudgment).toBe(false);
  });
});

describe('ADVISORY 5 — SEVERITY_ORDER is frozen and cannot be mutated from outside schema.ts', () => {
  it('is frozen', () => {
    expect(Object.isFrozen(SEVERITY_ORDER)).toBe(true);
  });

  it('throws on an attempted push (strict-mode ESM makes this unconditional, not silently ignored)', () => {
    expect(() => {
      (SEVERITY_ORDER as Severity[]).push('critical');
    }).toThrow();
  });

  it('throws on an attempted element reassignment', () => {
    expect(() => {
      (SEVERITY_ORDER as Severity[])[0] = 'critical';
    }).toThrow();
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
