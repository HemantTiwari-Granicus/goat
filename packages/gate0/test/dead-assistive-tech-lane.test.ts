/**
 * Dead assistive-tech lane pin (ticket B2).
 *
 * G3 (`announcement`) and G4 (`aria-at`) are implemented and tested against the
 * ARIA-AT corpus, but Gate 0's ticket→key compiler is the only path that turns
 * a classified backlog item into an `AssertionSpec`. If those two assertion
 * kinds never appear on that path, the gates are unreachable from production —
 * alive in the test suite, dead in the product.
 *
 * This file measures the compiler's full output and pins the counts exactly.
 * A future template that starts emitting `aria-at` or `announcement` must move
 * these numbers deliberately, not silently.
 *
 * The failure mode that would make this file worthless forever is measuring
 * over zero inputs: if `listKeys()` returned `[]`, or every compile threw and
 * was swallowed, "0 aria-at assertions" would pass trivially. The input-count
 * and refusal-count pins exist to make that impossible.
 */
import { describe, it, expect } from 'vitest';
import type { AssertionKind, Substrate } from '@wcag-bot/assertion-spec';
import {
  compileFromKey,
  compileFromRule,
  getPattern,
  listKeys,
  listTemplates,
  type PatternParams,
} from '../src/index.js';

/** Measured 2026-09-28 after adding table-column-header-scope and the bounded Checkbox text-surface contract. */
const MEASURED_KEY_COUNT = 42;
const MEASURED_ACT_TEMPLATE_COUNT = 23;
const MEASURED_COMPILE_REFUSALS_FROM_KEYS = 0;
const MEASURED_ARIA_AT_FROM_KEYS = 0;
const MEASURED_ANNOUNCEMENT_FROM_KEYS = 0;
const MEASURED_ARIA_AT_FROM_RULES = 0;
const MEASURED_ANNOUNCEMENT_FROM_RULES = 0;
const MEASURED_COMPILE_REFUSALS_FROM_RULES = 0;

/**
 * Every kind Gate 0 DOES emit, counted on the same pass as the zeros above.
 * `aria-at` and `announcement` are absent from both — that absence is the
 * finding, and these tables are what make it a measurement.
 */
const MEASURED_KINDS_FROM_KEYS = {
  'ax-node': 11,
  rule: 13,
  contrast: 1,
  behavior: 18,
  dom: 9,
} as const;
const MEASURED_KINDS_FROM_RULES = {
  'ax-node': 7,
  rule: 13,
  contrast: 1,
  behavior: 2,
} as const;

const ticket = { key: 'T-1', url: 'https://t.example.com/T-1', title: 't', body: '' };
const substrate: Substrate = {
  kind: 'component',
  harnessUrl: 'http://localhost:6006/iframe.html?id=x',
  component: 'X',
  fixture: 'default',
};

/** Valid params for a pattern key, synthesised from its declared param list. */
function validParams(patternName: string): PatternParams {
  const t = getPattern(patternName);
  if (!t) throw new Error(`no pattern ${patternName}`);
  return Object.fromEntries(
    t.params.map((p) => [p.name, p.kind === 'count' ? 1 : `#${p.name}-probe`]),
  );
}

type KindCounts = Partial<Record<AssertionKind, number>>;

function countKinds(assertions: readonly { kind: AssertionKind }[]): KindCounts {
  const out: KindCounts = {};
  for (const a of assertions) {
    out[a.kind] = (out[a.kind] ?? 0) + 1;
  }
  return out;
}

function mergeCounts(into: KindCounts, from: KindCounts): void {
  for (const [kind, n] of Object.entries(from) as [AssertionKind, number][]) {
    into[kind] = (into[kind] ?? 0) + n;
  }
}

describe('dead assistive-tech lane (aria-at / announcement)', () => {
  it('emits zero aria-at and announcement assertions across every compile key', () => {
    const keys = listKeys();
    // A pin over zero inputs can never fail — this line is the guard.
    expect(keys.length).toBe(MEASURED_KEY_COUNT);
    expect(keys.length).toBeGreaterThan(0);

    const totals: KindCounts = {};
    const refusals: { key: string; reason: string }[] = [];

    for (const entry of keys) {
      const params = entry.key.startsWith('pattern:')
        ? validParams(entry.key.slice('pattern:'.length))
        : undefined;
      const compiled = compileFromKey({
        key: entry.key,
        ...(params ? { params } : {}),
        ticket,
        substrate,
      });
      if (!compiled.ok) {
        refusals.push({ key: entry.key, reason: compiled.reason });
        continue;
      }
      mergeCounts(totals, countKinds(compiled.spec.assertions));
    }

    // Refusals are counted and pinned — never swallowed. A thrown compile would
    // fail the test; a refused compile must be visible here.
    expect(refusals).toHaveLength(MEASURED_COMPILE_REFUSALS_FROM_KEYS);

    // POSITIVE CONTROL — the other half of the anti-vacuity guard.
    //
    // Pinning the inputs proves the loop had something to iterate; it does NOT
    // prove the counter can see an assertion. If `countKinds` returned `{}` for
    // everything, or the compiler emitted nothing at all, "0 aria-at" would
    // still pass and this file would be dead while looking alive. Pinning the
    // kinds that ARE emitted makes the zero above a measurement rather than a
    // side effect of counting nothing.
    expect(totals).toEqual(MEASURED_KINDS_FROM_KEYS);
    expect(totals['aria-at'] ?? 0).toBe(MEASURED_ARIA_AT_FROM_KEYS);
    expect(totals.announcement ?? 0).toBe(MEASURED_ANNOUNCEMENT_FROM_KEYS);
  });

  it('emits zero aria-at and announcement assertions across every act rule template', () => {
    const templates = listTemplates();
    expect(templates.length).toBe(MEASURED_ACT_TEMPLATE_COUNT);
    expect(templates.length).toBeGreaterThan(0);

    const totals: KindCounts = {};
    const refusals: { actRuleId: string; reason: string }[] = [];

    for (const template of templates) {
      const compiled = compileFromRule({
        actRuleId: template.actRuleId,
        ticket,
        substrate,
      });
      if (!compiled.ok) {
        refusals.push({ actRuleId: template.actRuleId, reason: compiled.reason });
        continue;
      }
      mergeCounts(totals, countKinds(compiled.spec.assertions));
    }

    expect(refusals).toHaveLength(MEASURED_COMPILE_REFUSALS_FROM_RULES);
    // Positive control, as above: the counter demonstrably sees assertions.
    expect(totals).toEqual(MEASURED_KINDS_FROM_RULES);
    expect(totals['aria-at'] ?? 0).toBe(MEASURED_ARIA_AT_FROM_RULES);
    expect(totals.announcement ?? 0).toBe(MEASURED_ANNOUNCEMENT_FROM_RULES);
  });
});
