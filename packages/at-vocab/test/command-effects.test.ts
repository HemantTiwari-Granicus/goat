import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { analyzeCommandEffects } from '../scripts/analyze-command-effects.mjs';

const row = (overrides = {}) => ({
  reader: 'nvda', atVersion: '2023.3', browser: 'Chrome', browserVersion: '120',
  capture: 'automation', plan: 'Link', planVersion: 'V1', test: 'Read link',
  commands: ['Insert+Tab (focus mode on)'], output: 'Example\nlink', n: 1, reports: ['1'],
  ...overrides,
});
const corpus = (rows: ReturnType<typeof row>[]) => ({ rows, reports: {
  '1': { reader: 'nvda', browser: 'Chrome', plan: 'Link', planVersion: 'V1' },
  '2': { reader: 'nvda', browser: 'Chrome', plan: 'Link', planVersion: 'V1' },
} });

describe('recorded command comparisons', () => {
  it('finds name/role reversal while retaining raw output, modes and source rows', () => {
    const result = analyzeCommandEffects(corpus([
      row(), row({ commands: ['Insert+Up Arrow (browse mode on)'], output: 'link\nExample' }),
    ]));
    expect(result.counts.nvda!.differentOutputGroups).toBe(1);
    expect(result.candidates[0]!).toMatchObject({ differentOutputs: true, sameCommandVariation: false });
    expect(result.candidates[0]!.observations).toEqual([
      { commands: ['Insert+Tab (focus mode on)'], outputs: [{ output: 'Example\nlink', rowIndexes: [0] }] },
      { commands: ['Insert+Up Arrow (browse mode on)'], outputs: [{ output: 'link\nExample', rowIndexes: [1] }] },
    ]);
  });

  it.each(['atVersion', 'browserVersion', 'test'])(
    'does not pool observations across %s', (field) => {
      const result = analyzeCommandEffects(corpus([row(), row({ [field]: 'different', commands: ['L'], output: 'different' })]));
      expect(result.candidates).toEqual([]);
    },
  );

  it('does not pool reports, even when their plan metadata matches', () => {
    expect(analyzeCommandEffects(corpus([row(), row({ reports: ['2'], commands: ['L'], output: 'different' })])).candidates).toEqual([]);
  });

  it.each(['browser', 'plan', 'planVersion'])('separates %s with its report metadata', (field) => {
    const input = corpus([row(), row({ [field]: 'different', reports: ['2'], commands: ['L'], output: 'different' })]);
    (input.reports['2'] as Record<string, string>)[field] = 'different';
    expect(analyzeCommandEffects(input).candidates).toEqual([]);
  });

  it('excludes human transcriptions and explicitly counts missing identity', () => {
    const result = analyzeCommandEffects(corpus([
      row(), row({ capture: 'human', commands: ['L'], output: 'different' }), row({ atVersion: null }),
    ]));
    expect(result.candidates).toEqual([]);
    expect(result.humanRowsExcluded).toBe(1);
    expect(result.exclusions).toEqual([{ rowIndex: 2, missing: ['atVersion'] }]);
  });

  it('retains variation within one command and never weights deduplicated repetitions', () => {
    const result = analyzeCommandEffects(corpus([row({ n: 200, reports: ['1', '1'] }), row({ output: 'Example link ' })]));
    expect(result.counts.nvda!.groups).toBe(1);
    expect(result.counts.nvda!.sameCommandVariationGroups).toBe(1);
    expect(result.candidates[0]!.differentOutputs).toBe(false);
    expect(result.candidates[0]!.observations[0]!.outputs).toHaveLength(2);
  });

  it('retains command sequence order and does not manufacture a difference for identical output', () => {
    const result = analyzeCommandEffects(corpus([row({ commands: ['Tab', 'L'] }), row({ commands: ['L', 'Tab'] })]));
    expect(result.counts.nvda.multipleCommandGroups).toBe(1);
    expect(result.candidates).toEqual([]);
  });

  it('rejects corrupt evidence rather than emitting an empty successful comparison', () => {
    expect(() => analyzeCommandEffects(corpus([]))).toThrow(/nonempty/);
    expect(() => analyzeCommandEffects(corpus([row({ output: '' })]))).toThrow(/Missing output/);
    expect(() => analyzeCommandEffects(corpus([row({ output: '\u001d\u001e\u200b\u2800' })]))).toThrow(/Missing output/);
    expect(() => analyzeCommandEffects(corpus([row({ capture: 'unknown' })]))).toThrow(/capture/);
    expect(() => analyzeCommandEffects(corpus([row({ reports: ['absent'] })]))).toThrow(/report/);
    expect(() => analyzeCommandEffects(corpus([row({ planVersion: 'V2' })]))).toThrow(/inconsistent/);
  });

  it('recovers the pinned NVDA link example without promoting a reader prediction', () => {
    const snapshot = JSON.parse(readFileSync(new URL('../src/data/aria-at-recordings.snapshot.json', import.meta.url), 'utf8'));
    const result = analyzeCommandEffects(snapshot);
    const example = result.candidates.find((c) => c.reader === 'nvda' && c.report === '230'
      && c.test === 'Request information about a link');
    expect(example?.differentOutputs).toBe(true);
    expect(example?.observations.flatMap((o) => o.outputs.map((v) => v.output))).toContain(' link\n W 3C website');
    expect(result).not.toHaveProperty('verdict');
  });
});
