import { describe, it, expect } from 'vitest';
import { parseJobReport, type JobReport } from '../src/index.js';

const validReport: JobReport = {
  schemaVersion: 1,
  ticketKey: 'MOS-1913',
  gates: [
    { status: 'passed', gate: 'build', command: 'pnpm build', exitCode: 0 },
    { status: 'passed', gate: 'typecheck', command: 'pnpm typecheck', exitCode: 0 },
    { status: 'skipped', gate: 'phase4', command: 'node eval/phase4/verify-transforms.mjs', reason: 'no ACT-corpus transform touched by this diff' },
  ],
  claims: ['added the missing accessible name to the Notes "+" button'],
  couldNotVerify: [],
  filesTouched: ['containers/react/src/Notes/AddButton.tsx'],
  leftOpen: [],
};

describe('parseJobReport — the round trip', () => {
  it('accepts a well-formed report and returns it unchanged', () => {
    const result = parseJobReport(validReport);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toEqual(validReport);
  });

  it('accepts the same report serialised to a JSON string — a job emits stdout, not an object', () => {
    const result = parseJobReport(JSON.stringify(validReport));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toEqual(validReport);
  });
});

describe('couldNotVerify — required, non-nullable, no default', () => {
  it('accepts an explicit empty array as the positive claim "I verified everything"', () => {
    const result = parseJobReport({ ...validReport, couldNotVerify: [] });
    expect(result.ok).toBe(true);
  });

  it('rejects a report with couldNotVerify simply omitted — never defaults to []', () => {
    const { couldNotVerify: _drop, ...withoutField } = validReport;
    const result = parseJobReport(withoutField);
    expect(result.ok).toBe(false);
    if (!result.ok) {
      expect(result.issues.some((i) => i.path === 'couldNotVerify')).toBe(true);
    }
  });

  it('rejects couldNotVerify: null — null is an answer of the wrong shape, not a missing one, and still must not become []', () => {
    const result = parseJobReport({ ...validReport, couldNotVerify: null });
    expect(result.ok).toBe(false);
  });

  it('rejects a blank-string entry — a whitespace-only "could not verify" item asserts nothing', () => {
    const result = parseJobReport({ ...validReport, couldNotVerify: ['   '] });
    expect(result.ok).toBe(false);
  });
});

describe('leftOpen — the "Fixed. / Left open:" tell, same required-non-nullable treatment', () => {
  it('accepts an explicit empty array', () => {
    const result = parseJobReport({ ...validReport, leftOpen: [] });
    expect(result.ok).toBe(true);
  });

  it('rejects leftOpen omitted', () => {
    const { leftOpen: _drop, ...withoutField } = validReport;
    const result = parseJobReport(withoutField);
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.some((i) => i.path === 'leftOpen')).toBe(true);
  });

  it('rejects leftOpen: undefined the same as omission', () => {
    const result = parseJobReport({ ...validReport, leftOpen: undefined });
    expect(result.ok).toBe(false);
  });
});

describe('filesTouched — required, present, but legitimately empty', () => {
  it('accepts an empty list (an analysis-only job that wrote nothing)', () => {
    const result = parseJobReport({ ...validReport, filesTouched: [] });
    expect(result.ok).toBe(true);
  });

  it('rejects filesTouched omitted', () => {
    const { filesTouched: _drop, ...withoutField } = validReport;
    expect(parseJobReport(withoutField).ok).toBe(false);
  });
});

describe('claims — at least one; a report asserting nothing is not a report', () => {
  it('rejects an empty claims array', () => {
    const result = parseJobReport({ ...validReport, claims: [] });
    expect(result.ok).toBe(false);
  });

  it('rejects claims omitted', () => {
    const { claims: _drop, ...withoutField } = validReport;
    expect(parseJobReport(withoutField).ok).toBe(false);
  });
});

describe('gates — exit code is the number, not a boolean or a word', () => {
  it('rejects a gate exitCode given as a boolean', () => {
    const result = parseJobReport({
      ...validReport,
      gates: [{ status: 'passed', gate: 'build', command: 'pnpm build', exitCode: true }],
    });
    expect(result.ok).toBe(false);
  });

  it('rejects a gate exitCode given as the word "ok"', () => {
    const result = parseJobReport({
      ...validReport,
      gates: [{ status: 'passed', gate: 'build', command: 'pnpm build', exitCode: 'ok' }],
    });
    expect(result.ok).toBe(false);
  });

  it('rejects a skipped gate with no stated reason', () => {
    const result = parseJobReport({
      ...validReport,
      gates: [{ status: 'skipped', gate: 'phase4', command: 'node eval/phase4/verify-transforms.mjs' }],
    });
    expect(result.ok).toBe(false);
  });

  it('accepts an EMPTY gates array — a job that escalated before any gate ran is still a valid report', () => {
    const result = parseJobReport({ ...validReport, gates: [] });
    expect(result.ok).toBe(true);
  });

  it('accepts a gate self-reporting "passed" alongside a non-zero exit code — the schema does not launder this; verdict.ts catches it', () => {
    const result = parseJobReport({
      ...validReport,
      gates: [{ status: 'passed', gate: 'test', command: 'pnpm test', exitCode: 1 }],
    });
    expect(result.ok).toBe(true);
  });
});

describe('malformed input — a typed failure, never a throw, never a coerced default', () => {
  const garbageInputs: readonly [string, unknown][] = [
    ['not valid JSON text', '{not json'],
    ['a bare number', 42],
    ['a bare string that is not JSON', 'hello'],
    ['null', null],
    ['undefined', undefined],
    ['an array instead of an object', [validReport]],
    ['an empty object', {}],
    ['wrong schemaVersion', { ...validReport, schemaVersion: 2 }],
    ['ticketKey as a number', { ...validReport, ticketKey: 42 }],
    ['ticketKey blank', { ...validReport, ticketKey: '   ' }],
    ['gates as a non-array', { ...validReport, gates: 'none' }],
    ['a boolean instead of an object', true],
    ['a gate entry missing the required "gate" field', { ...validReport, gates: [{ status: 'passed', command: 'pnpm build', exitCode: 0 }] }],
  ];

  for (const [label, input] of garbageInputs) {
    it(`does not throw and returns ok:false for: ${label}`, () => {
      expect(() => parseJobReport(input)).not.toThrow();
      const result = parseJobReport(input);
      expect(result.ok).toBe(false);
      if (!result.ok) {
        expect(result.issues.length).toBeGreaterThan(0);
        for (const issue of result.issues) {
          expect(typeof issue.message).toBe('string');
          expect(issue.message.length).toBeGreaterThan(0);
        }
      }
    });
  }
});
