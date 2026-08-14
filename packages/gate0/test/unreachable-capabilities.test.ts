/**
 * Unreachable-capability audit.
 *
 * An implemented G6 scenario (or assertion kind) that no Gate 0 template emits
 * is invisible dead code with a false-PASS shape: the gate can decide it, but
 * no compiled ticket ever asks. This file fails when a new decidable capability
 * lands without either an emitting template or an explicit acknowledged entry.
 */
import { describe, it, expect } from 'vitest';
import {
  BehaviorScenarioSchema,
  type AssertionKind,
  type BehaviorScenario,
} from '@wcag-bot/assertion-spec';
import { listPatterns, listTemplates } from '../src/index.js';

/**
 * G6 scenarios that remain intentionally unemitted by Gate 0.
 *
 * Each entry must say why (wire later / delete / pipeline-only). Adding a
 * scenario to `BehaviorScenarioSchema` without a template OR an entry here
 * fails the test below.
 */
export const ACKNOWLEDGED_UNREACHABLE_SCENARIOS: Readonly<
  Record<
    string,
    {
      readonly verdict: 'wire-later' | 'delete' | 'pipeline-only';
      readonly note: string;
    }
  >
> = {
  'tab-order-matches-dom': {
    verdict: 'wire-later',
    note:
      'G6 decides it; no ACT rule or honest pattern key owns it yet. Keep as hand-spec / no-key until a ticket forces a key.',
  },
  'expanded-state-flips': {
    verdict: 'wire-later',
    note:
      'Disclosure/accordion state. G6 decides it; catalogue still lists no-key:expanded-state-flips. Wire when a ticket needs it.',
  },
  'single-tabbable-in-composite': {
    verdict: 'wire-later',
    note:
      'Roving tabindex count. Not a substitute for arrow traversal (already emitted). Catalogue no-key; wire as its own pattern or fold carefully into composite keys.',
  },
};

/**
 * Assertion kinds that Gate 0 never emits. They are decided by gates that are
 * driven by the ARIA-AT / announcement corpus or by the pipeline, not by
 * ticket→key compilation.
 */
export const ACKNOWLEDGED_PIPELINE_ONLY_KINDS: Readonly<
  Record<
    AssertionKind,
    { readonly verdict: 'pipeline-only' | 'emitted'; readonly note: string } | undefined
  >
> = {
  rule: undefined,
  'ax-node': undefined,
  behavior: undefined,
  contrast: undefined,
  dom: undefined,
  announcement: {
    verdict: 'pipeline-only',
    note: 'G3. Driven by ARIA-AT / announcement fixtures, not by act:/pattern: templates.',
  },
  'aria-at': {
    verdict: 'pipeline-only',
    note: 'G4. Corpus-driven; Gate 0 has no aria-at templates by design.',
  },
};

function emittedScenarios(): Set<BehaviorScenario> {
  const out = new Set<BehaviorScenario>();
  for (const t of listTemplates()) {
    for (const a of t.build('body')) {
      if (a.kind === 'behavior') out.add(a.scenario);
    }
  }
  for (const p of listPatterns()) {
    const params = Object.fromEntries(
      p.params.map((x) => [x.name, x.kind === 'count' ? 1 : `#${x.name}`]),
    );
    for (const a of p.build(params)) {
      if (a.kind === 'behavior') out.add(a.scenario);
    }
  }
  return out;
}

function emittedKinds(): Set<AssertionKind> {
  const out = new Set<AssertionKind>();
  for (const t of listTemplates()) {
    for (const a of t.build('body')) out.add(a.kind);
  }
  for (const p of listPatterns()) {
    const params = Object.fromEntries(
      p.params.map((x) => [x.name, x.kind === 'count' ? 1 : `#${x.name}`]),
    );
    for (const a of p.build(params)) out.add(a.kind);
  }
  return out;
}

describe('unreachable capabilities', () => {
  it('emits focus-returns-to-invoker from dialog-focus-management (the gap this branch closes)', () => {
    const emitted = emittedScenarios();
    expect(emitted.has('focus-returns-to-invoker')).toBe(true);
    expect(ACKNOWLEDGED_UNREACHABLE_SCENARIOS['focus-returns-to-invoker']).toBeUndefined();
  });

  it('every BehaviorScenario is either emitted by a template or acknowledged unreachable', () => {
    const emitted = emittedScenarios();
    const all = BehaviorScenarioSchema.options as BehaviorScenario[];
    const orphans: string[] = [];
    for (const scenario of all) {
      if (emitted.has(scenario)) continue;
      if (ACKNOWLEDGED_UNREACHABLE_SCENARIOS[scenario]) continue;
      orphans.push(scenario);
    }
    expect(orphans).toEqual([]);
  });

  it('every acknowledged unreachable scenario is still a real BehaviorScenario and still unemitted', () => {
    const emitted = emittedScenarios();
    const all = new Set(BehaviorScenarioSchema.options as BehaviorScenario[]);
    for (const [scenario, meta] of Object.entries(ACKNOWLEDGED_UNREACHABLE_SCENARIOS)) {
      expect(all.has(scenario as BehaviorScenario), scenario).toBe(true);
      expect(emitted.has(scenario as BehaviorScenario), `${scenario} is emitted — remove from ACKNOWLEDGED`).toBe(
        false,
      );
      expect(meta.note.length).toBeGreaterThan(20);
    }
  });

  it('every AssertionKind is either emitted by a template or acknowledged pipeline-only', () => {
    const emitted = emittedKinds();
    const kinds: AssertionKind[] = [
      'rule',
      'ax-node',
      'announcement',
      'aria-at',
      'behavior',
      'contrast',
      'dom',
    ];
    const orphans: string[] = [];
    for (const kind of kinds) {
      if (emitted.has(kind)) continue;
      const ack = ACKNOWLEDGED_PIPELINE_ONLY_KINDS[kind];
      if (ack?.verdict === 'pipeline-only') continue;
      orphans.push(kind);
    }
    expect(orphans).toEqual([]);
  });
});
