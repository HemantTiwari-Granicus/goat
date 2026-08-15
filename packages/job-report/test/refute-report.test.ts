import { describe, it, expect } from 'vitest';
import { parseRefuteReport, type RefuteReport } from '../src/index.js';

const upheldReport: RefuteReport = {
  schemaVersion: 1,
  ticketKey: 'MOS-1913',
  reviewer: 'gpt-5.3-codex-xhigh',
  decision: 'upheld',
  findings: [],
};

const refutedReport: RefuteReport = {
  schemaVersion: 1,
  ticketKey: 'MOS-1913',
  reviewer: 'cursor-grok-4.6-xhigh',
  decision: 'refuted',
  findings: [
    {
      file: 'packages/codemod/src/aria-expanded.ts',
      line: 42,
      severity: 'critical',
      scenario: 'a self-closing <span aria-hidden="true" /> removes a visible sibling button from the tab order',
    },
  ],
};

describe('parseRefuteReport — round trip', () => {
  it('accepts an upheld report with zero findings', () => {
    const result = parseRefuteReport(upheldReport);
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toEqual(upheldReport);
  });

  it('accepts a refuted report with at least one finding, from a JSON string', () => {
    const result = parseRefuteReport(JSON.stringify(refutedReport));
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.value).toEqual(refutedReport);
  });
});

describe('a "refuted" decision requires at least one finding — a refutation is not an opinion', () => {
  it('rejects decision: refuted with an empty findings array', () => {
    const result = parseRefuteReport({ ...refutedReport, findings: [] });
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.issues.some((i) => i.path === 'findings')).toBe(true);
  });

  it('accepts decision: upheld with an empty findings array', () => {
    expect(parseRefuteReport(upheldReport).ok).toBe(true);
  });
});

describe('a finding without a concrete failing scenario is an opinion (CURSOR-PLAYBOOK §3)', () => {
  it('rejects a finding missing "scenario"', () => {
    const { scenario: _drop, ...findingWithoutScenario } = refutedReport.findings[0]!;
    const result = parseRefuteReport({ ...refutedReport, findings: [findingWithoutScenario] });
    expect(result.ok).toBe(false);
  });

  it('rejects a finding with a blank scenario', () => {
    const result = parseRefuteReport({
      ...refutedReport,
      findings: [{ ...refutedReport.findings[0]!, scenario: '   ' }],
    });
    expect(result.ok).toBe(false);
  });

  it('rejects a finding with no line number', () => {
    const { line: _drop, ...findingWithoutLine } = refutedReport.findings[0]!;
    const result = parseRefuteReport({ ...refutedReport, findings: [findingWithoutLine] });
    expect(result.ok).toBe(false);
  });

  it('rejects a finding with an invalid severity word', () => {
    const result = parseRefuteReport({
      ...refutedReport,
      findings: [{ ...refutedReport.findings[0]!, severity: 'urgent' }],
    });
    expect(result.ok).toBe(false);
  });
});

describe('reviewer — the model/family identity, required so the different-family constraint is checkable', () => {
  it('rejects a report with reviewer omitted', () => {
    const { reviewer: _drop, ...withoutReviewer } = upheldReport;
    expect(parseRefuteReport(withoutReviewer).ok).toBe(false);
  });

  it('rejects a blank reviewer', () => {
    expect(parseRefuteReport({ ...upheldReport, reviewer: '' }).ok).toBe(false);
  });
});

describe('malformed input — typed failure, never a throw', () => {
  const garbageInputs: readonly [string, unknown][] = [
    ['not valid JSON text', '{"decision": '],
    ['a bare number', 7],
    ['null', null],
    ['undefined', undefined],
    ['an invalid decision word', { ...upheldReport, decision: 'maybe' }],
    ['findings as a non-array', { ...upheldReport, findings: 'none' }],
    ['schemaVersion missing', (() => { const { schemaVersion: _d, ...rest } = upheldReport; return rest; })()],
  ];

  for (const [label, input] of garbageInputs) {
    it(`does not throw and returns ok:false for: ${label}`, () => {
      expect(() => parseRefuteReport(input)).not.toThrow();
      const result = parseRefuteReport(input);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.issues.length).toBeGreaterThan(0);
    });
  }
});
