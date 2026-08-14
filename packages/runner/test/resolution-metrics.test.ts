import { describe, it, expect } from 'vitest';
import {
  ZERO_ATTEMPTS_BANNER,
  classifySlotOutcome,
  collectAttempts,
  formatResolutionReport,
  keyFamilyOf,
  summarizeAttempts,
  type ResolutionAttempt,
} from '../src/resolution-metrics.js';
import type { ParamResolutionFailure, ResolvedParam } from '../src/types.js';

describe('keyFamilyOf', () => {
  it('carves name-absence keys out of the act family', () => {
    expect(keyFamilyOf('act:97a4e1')).toBe('name-absence');
    expect(keyFamilyOf('act:c487ae')).toBe('name-absence');
    expect(keyFamilyOf('act:afw4f7')).toBe('act');
    expect(keyFamilyOf('pattern:composite-arrow-traversal')).toBe('pattern');
    expect(keyFamilyOf('abstain:needs-human')).toBe('abstain');
  });
});

describe('classifySlotOutcome', () => {
  const ok: ResolvedParam = {
    slot: 'target',
    kind: 'selector',
    value: '#x',
    source: 'substrate',
    phrase: 'the button',
  };

  it('maps a unique substrate hit to resolved-uniquely', () => {
    expect(classifySlotOutcome('pattern:composite-arrow-traversal', ok)).toBe(
      'resolved-uniquely',
    );
  });

  it('maps raw causes without inventing ones resolve.ts cannot emit', () => {
    const fail = (cause: ParamResolutionFailure['cause']): ParamResolutionFailure =>
      ({
        slot: 'target',
        cause,
        phrase: 'the button',
        detail: 'x',
      }) as ParamResolutionFailure;

    expect(classifySlotOutcome('act:afw4f7', fail('no-match'))).toBe('target-not-found');
    expect(classifySlotOutcome('act:afw4f7', fail('ambiguous'))).toBe(
      'ambiguous-multiple-matches',
    );
    expect(classifySlotOutcome('act:afw4f7', fail('unstable-selector'))).toBe(
      'unresolvable-selector',
    );
    expect(classifySlotOutcome('act:afw4f7', fail('no-role-in-phrase'))).toBe(
      'no-role-in-phrase',
    );
  });

  it('derives name-absence only for naming keys with the HANDOFF §4 signature', () => {
    const noMatch: ParamResolutionFailure = {
      slot: 'target',
      cause: 'no-match',
      phrase: 'the Notes + button',
      role: 'button',
      name: 'notes',
      candidates: [],
      detail: 'none',
    };
    const ambiguous: ParamResolutionFailure = {
      slot: 'target',
      cause: 'ambiguous',
      phrase: 'the button',
      role: 'button',
      name: null,
      matches: [],
      detail: 'many',
    };
    const other: ParamResolutionFailure = {
      slot: 'target',
      cause: 'no-role-in-phrase',
      phrase: 'the thing',
      detail: 'x',
    };

    expect(classifySlotOutcome('act:97a4e1', noMatch)).toBe('name-absence');
    expect(classifySlotOutcome('act:97a4e1', ambiguous)).toBe('name-absence');
    expect(classifySlotOutcome('act:97a4e1', other)).toBe('no-role-in-phrase');
    expect(classifySlotOutcome('pattern:composite-arrow-traversal', noMatch)).toBe(
      'target-not-found',
    );
  });
});

describe('collectAttempts', () => {
  it('drops caller-supplied slots so the bypass cannot inflate the rate', () => {
    const params = {
      composite: {
        slot: 'composite',
        kind: 'selector' as const,
        value: '#nav',
        source: 'caller' as const,
      },
      counted: {
        slot: 'count',
        kind: 'count' as const,
        value: 2,
        source: 'substrate' as const,
        evidence: 'counted 2',
      },
    };
    const attempts = collectAttempts('T', 'pattern:generic-wrapper-has-no-aria-label', params, []);
    expect(attempts).toHaveLength(1);
    expect(attempts[0]!.slot).toBe('count');
    expect(attempts[0]!.cause).toBe('resolved-uniquely');
  });
});

describe('formatResolutionReport — loud zero', () => {
  it('reports zero attempts prominently rather than as 0/0 or 100%', () => {
    const summary = summarizeAttempts([]);
    expect(summary.attempted).toBe(0);
    expect(summary.rate).toBeNull();

    const report = formatResolutionReport(summary);
    expect(report).toContain(ZERO_ATTEMPTS_BANNER);
    expect(report).toContain('*** ZERO RESOLUTION ATTEMPTS ***');
    expect(report).toContain('rate: undefined (no attempts)');
    // The banner may mention "0/0" only to refuse it; the reported rate line
    // must not be a fabricated fraction or percentage.
    expect(report).toMatch(/rate: undefined \(no attempts\)/);
    expect(report).not.toMatch(/rate: 0(\.0)?%/);
    expect(report).not.toMatch(/rate: 100%/);
  });

  it('prints a real rate only when at least one attempt was recorded', () => {
    const attempts: ResolutionAttempt[] = [
      {
        ticket: 'T1',
        compileKey: 'pattern:composite-arrow-traversal',
        keyFamily: 'pattern',
        slot: 'composite',
        cause: 'resolved-uniquely',
        phrase: 'the main navigation',
        rawCause: null,
      },
      {
        ticket: 'T2',
        compileKey: 'act:97a4e1',
        keyFamily: 'name-absence',
        slot: 'target',
        cause: 'name-absence',
        phrase: 'the + button',
        rawCause: 'no-match',
      },
    ];
    const report = formatResolutionReport(summarizeAttempts(attempts));
    expect(report).toContain('attempted: 2');
    expect(report).toContain('resolved-uniquely: 1');
    expect(report).toContain('rate: 50.0%');
    expect(report).toContain('name-absence: 1');
    expect(report).toContain('By key family:');
    expect(report).toMatch(/name-absence: 0\/1/);
    expect(report).toMatch(/pattern: 1\/1/);
    expect(report).not.toContain('ZERO RESOLUTION ATTEMPTS');
  });
});
