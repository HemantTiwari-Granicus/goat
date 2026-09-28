import { describe, it, expect } from 'vitest';
import { listTemplates, listPatterns } from '@wcag-bot/gate0';
import {
  CATALOGUE,
  NO_KEY_DEFECTS,
  ABSTENTION_KEYS,
  getEntry,
  isCatalogueKey,
  isAbstentionKey,
  requiredParams,
} from '../src/catalogue.js';

/**
 * Numbers are asserted EXACTLY, per the repo's standing rule. If one moves that
 * is a finding to investigate, not a test to relax — a key silently added to the
 * namespace is a key the prompt advertises and the validator accepts.
 */
describe('the namespace', () => {
  it('is 23 act + 19 pattern + 3 abstain = 45', () => {
    const by = (f: string) => CATALOGUE.filter((e) => e.family === f).length;
    expect(by('act')).toBe(23);
    expect(by('pattern')).toBe(19);
    expect(by('abstain')).toBe(3);
    expect(CATALOGUE).toHaveLength(45);
  });

  it('has no duplicate keys', () => {
    const keys = CATALOGUE.map((e) => e.key);
    expect(new Set(keys).size).toBe(keys.length);
  });

  it('covers exactly the Gate 0 templates — no more, no fewer', () => {
    // A catalogue key with no template compiles to nothing; a template with no
    // key is coverage the classifier can never reach.
    const templateKeys = listTemplates().map((t) => `act:${t.actRuleId}`).sort();
    const catalogueKeys = CATALOGUE.filter((e) => e.family === 'act').map((e) => e.key).sort();
    expect(catalogueKeys).toEqual(templateKeys);
  });

  it('agrees with each template on the WCAG criterion', () => {
    for (const t of listTemplates()) {
      const entry = getEntry(`act:${t.actRuleId}`);
      expect(entry, `act:${t.actRuleId} missing`).toBeDefined();
      expect(entry!.wcagSc, `act:${t.actRuleId}`).toBe(t.wcagSc);
    }
  });

  it('agrees with Gate 0 on every conformance level', () => {
    // This used to pin one deliberate disagreement: `engineRule()` hardcoded
    // `level: 'A'`, which was right for 22 of the 23 templates and wrong for
    // b4f0c3, since SC 1.4.4 Resize Text is level AA. Gate 0 takes a level
    // parameter now and b4f0c3 passes 'AA', so the list is empty.
    //
    // Keep it as a list rather than a per-template assertion: `level` is copied
    // into `criterion.level` in every spec Gate 0 compiles, so a drift here is a
    // conformance level misreported to anything downstream that filters by it,
    // and the message should name which rule drifted.
    const disagreements = listTemplates()
      .filter((t) => getEntry(`act:${t.actRuleId}`)!.level !== t.level)
      .map((t) => `${t.actRuleId}: template=${t.level} catalogue=${getEntry(`act:${t.actRuleId}`)!.level}`);
    expect(disagreements).toEqual([]);
  });

  it('carries exactly the nineteen public pattern keys', () => {
    expect(CATALOGUE.filter((e) => e.family === 'pattern').map((e) => e.key).sort()).toEqual(
      [
        'pattern:table-column-header-scope',
        'pattern:checkbox-visible-label-hidden',
        'pattern:bypass-block-skip-link',
        'pattern:composite-arrow-boundary',
        'pattern:composite-arrow-traversal',
        'pattern:declared-decorative-icon-hidden',
        'pattern:navigation-landmark-name',
        'pattern:dialog-focus-management',
        'pattern:dialog-cancellation-preserves-state',
        'pattern:escape-navigates-parent',
        'pattern:focus-moves-into-region-on-open',
        'pattern:focus-moves-to-destination-on-open',
        'pattern:failed-submit-focuses-first-error',
        'pattern:generic-wrapper-has-no-aria-label',
        'pattern:keyboard-focus-exposes-tooltip',
        'pattern:pointer-activation-reaches-target',
        'pattern:section-navigation-collapsed',
        'pattern:section-navigation-expanded',
        'pattern:section-navigation-static',
      ].sort(),
    );
  });

  it('matches Gate 0\'s pattern templates on name, criterion, level and slots', () => {
    // The catalogue advertises what Gate 0 compiles. If these drift, the
    // classifier emits keys or slots the compiler refuses, and the failure
    // surfaces three layers away as an unexplained refusal.
    //
    // ONE THING DELIBERATELY DOES NOT MATCH: the VALUE type. Gate 0's params are
    // `kind: 'selector'` and it validates them as CSS selector strings; this
    // layer emits prose phrases, because a real ticket contains no selector
    // (PHASE3 §3). Resolving a phrase against a live substrate is Phase 5, and
    // that seam is unbuilt. Names and requiredness are pinned here so the seam
    // stays exactly one conversion wide.
    const patterns = listPatterns();
    expect(patterns).toHaveLength(19);
    for (const p of patterns) {
      const entry = getEntry(`pattern:${p.name}`);
      expect(entry, `pattern:${p.name} missing from the catalogue`).toBeDefined();
      expect(entry!.wcagSc, `pattern:${p.name} wcagSc`).toBe(p.wcagSc);
      expect(entry!.level, `pattern:${p.name} level`).toBe(p.level);
      expect(entry!.params.map((x) => x.name).sort(), `pattern:${p.name} slots`).toEqual(
        p.params.map((x) => x.name).sort(),
      );
      // Gate 0: "Every param is required. There are no optional params by
      // design" — an under-specified key silently compiles to a whole-page scan.
      for (const slot of entry!.params) {
        expect(slot.required, `pattern:${p.name}.${slot.name} must be required`).toBe(true);
      }
    }
  });

  it('gives the pattern keys the param slots PHASE3 §1 names', () => {
    const slots = (k: string) => (getEntry(k)?.params ?? []).map((p) => p.name).sort();
    expect(slots('pattern:composite-arrow-traversal')).toEqual(['composite']);
    expect(slots('pattern:composite-arrow-boundary')).toEqual(['composite']);
    expect(slots('pattern:focus-moves-into-region-on-open')).toEqual(['region', 'trigger']);
    expect(slots('pattern:failed-submit-focuses-first-error')).toEqual(['errorTarget', 'form', 'orderedFields', 'submit']);
    expect(slots('pattern:bypass-block-skip-link')).toEqual(['bypasses', 'link']);
    expect(slots('pattern:generic-wrapper-has-no-aria-label')).toEqual(['count', 'selector']);
    expect(slots('pattern:table-column-header-scope')).toEqual(['count', 'headers']);
    expect(slots('pattern:checkbox-visible-label-hidden')).toEqual(['name', 'root']);
    expect(slots('pattern:pointer-activation-reaches-target')).toEqual(['item']);
    expect(slots('pattern:dialog-focus-management')).toEqual(['dialog', 'invoker', 'within']);
    expect(slots('pattern:keyboard-focus-exposes-tooltip')).toEqual(['actions']);
    expect(slots('pattern:dialog-cancellation-preserves-state')).toEqual(['data', 'dialog', 'invoker', 'navigation']);
    expect(slots('pattern:section-navigation-collapsed')).toEqual(['collapse', 'destination', 'firstField', 'navControl', 'panel', 'section']);
    expect(slots('pattern:section-navigation-expanded')).toEqual(['collapse', 'destination', 'firstField', 'navControl', 'panel', 'section']);
    expect(slots('pattern:section-navigation-static')).toEqual(['destination', 'firstField', 'navControl', 'panel', 'section']);
    expect(slots('pattern:escape-navigates-parent')).toEqual(['childInvoker', 'childMarker', 'childText', 'destination', 'destinationText', 'invoker', 'panel', 'parentMarker', 'parentText']);
  });

  it('pins the tooltip key as detect-only (HUMAN fix) against the two near-miss keys', () => {
    const entry = getEntry('pattern:keyboard-focus-exposes-tooltip')!;
    expect(entry.discriminators.map((d) => d.against).sort()).toEqual(
      ['act:97a4e1', 'act:oj04fd'].sort(),
    );
    expect(entry.caveat).toMatch(/HUMAN/i);
    expect(entry.caveat).toMatch(/FIX-REFUSED|no codemod/i);
    expect(entry.wcagSc).toBe('1.4.13');
  });
});

describe('abstention is in the namespace, not beside it', () => {
  it('exposes all three abstention keys and they are catalogue members', () => {
    expect([...ABSTENTION_KEYS].sort()).toEqual([
      'abstain:ambiguous',
      'abstain:no-key',
      'abstain:too-vague',
    ]);
    for (const k of ABSTENTION_KEYS) {
      expect(isCatalogueKey(k)).toBe(true);
      expect(isAbstentionKey(k)).toBe(true);
    }
  });

  it('names an escalation target for each — they go to three different people', () => {
    const targets = ABSTENTION_KEYS.map((k) => getEntry(k)!.escalatesTo);
    expect(targets.every((t) => typeof t === 'string' && t.length > 20)).toBe(true);
    expect(new Set(targets).size).toBe(3);
  });

  it('takes no params: an abstention names nothing', () => {
    for (const k of ABSTENTION_KEYS) expect(getEntry(k)!.params).toHaveLength(0);
  });

  it('rejects anything outside the namespace', () => {
    for (const bad of ['act:6a7281', 'act:ff89c9', 'pattern:focus-returns-to-invoker', 'abstain:maybe', '97a4e1', '', 'null']) {
      expect(isCatalogueKey(bad), bad).toBe(false);
    }
  });
});

describe('discriminators', () => {
  it('every non-abstention key has at least one', () => {
    for (const e of CATALOGUE) {
      if (e.family === 'abstain') continue;
      expect(e.discriminators.length, e.key).toBeGreaterThan(0);
    }
  });

  it('every discriminator points at a real key or a declared no-key class', () => {
    const noKeyLabels = new Set(NO_KEY_DEFECTS.map((d) => d.label));
    for (const e of CATALOGUE) {
      for (const d of e.discriminators) {
        if (d.against.startsWith('no-key:')) {
          // The label after `no-key:` is prose for the reader; what matters is
          // that it is not silently pointing at a key we actually have.
          expect(isCatalogueKey(d.against), `${e.key} -> ${d.against}`).toBe(false);
          continue;
        }
        expect(isCatalogueKey(d.against), `${e.key} -> ${d.against}`).toBe(true);
        expect(d.against).not.toBe(e.key);
      }
      expect(new Set(e.discriminators.map((d) => d.against)).size).toBe(e.discriminators.length);
    }
    expect(noKeyLabels.size).toBe(NO_KEY_DEFECTS.length);
  });

  it('records the pairs the schema itself warns about, in both directions', () => {
    // Each of these is named in `BehaviorScenarioSchema`'s doc comments or in
    // G6's own source as a place a classifier gets the DIRECTION backwards.
    const pairs: [string, string][] = [
      ['pattern:composite-arrow-traversal', 'pattern:composite-arrow-boundary'],
      ['act:80af7b', 'pattern:dialog-focus-management'],
      ['pattern:focus-moves-into-region-on-open', 'pattern:dialog-focus-management'],
      ['act:97a4e1', 'pattern:generic-wrapper-has-no-aria-label'],
      ['act:5c01ea', 'act:4e8ab6'],
    ];
    for (const [a, b] of pairs) {
      expect(getEntry(a)!.discriminators.some((d) => d.against === b), `${a} -> ${b}`).toBe(true);
      expect(getEntry(b)!.discriminators.some((d) => d.against === a), `${b} -> ${a}`).toBe(true);
    }
  });

  it('names the near-misses the schema comments call out, now that return is on the dialog key', () => {
    const traversal = getEntry('pattern:composite-arrow-traversal')!;
    expect(traversal.discriminators.map((d) => d.against)).toContain('no-key:single-tabbable-in-composite');
    const intoRegion = getEntry('pattern:focus-moves-into-region-on-open')!;
    expect(intoRegion.discriminators.map((d) => d.against)).toContain('pattern:dialog-focus-management');
    expect(intoRegion.discriminators.map((d) => d.against)).not.toContain('no-key:focus-returns-to-invoker');
    const boundary = getEntry('pattern:composite-arrow-boundary')!;
    expect(boundary.discriminators.some((d) => /over-reach/i.test(d.decidedBy))).toBe(true);
  });
});

describe('entry shape', () => {
  it('states a property for every key', () => {
    for (const e of CATALOGUE) expect(e.asserts.length, e.key).toBeGreaterThan(30);
  });

  it('gives every non-abstention key a WCAG criterion in SC form', () => {
    for (const e of CATALOGUE) {
      if (e.family === 'abstain') {
        expect(e.wcagSc).toBeNull();
        continue;
      }
      expect(e.wcagSc, e.key).toMatch(/^\d+\.\d+\.\d+$/);
    }
  });

  it('has unique, non-empty param slot names with a description', () => {
    for (const e of CATALOGUE) {
      const names = e.params.map((p) => p.name);
      expect(new Set(names).size, e.key).toBe(names.length);
      for (const p of e.params) {
        expect(p.name.length, e.key).toBeGreaterThan(0);
        expect(p.names.length, `${e.key}.${p.name}`).toBeGreaterThan(10);
      }
    }
  });

  it('requires a param only where compilation genuinely cannot proceed without it', () => {
    // All seven behaviour/DOM patterns need a target; the ACT templates fall
    // back to the rule's own applicability selector, so none of them do.
    for (const e of CATALOGUE.filter((x) => x.family === 'act')) {
      expect(requiredParams(e.key), e.key).toEqual([]);
    }
    for (const e of CATALOGUE.filter((x) => x.family === 'pattern')) {
      expect(requiredParams(e.key).length, e.key).toBeGreaterThan(0);
    }
  });

  it('never says "selector" in a param description without disowning it', () => {
    // PHASE3 §3: params are prose phrases. A slot description that reads like a
    // request for CSS is how the model starts guessing fixture ids.
    for (const e of CATALOGUE) {
      for (const p of e.params) {
        if (/selector/i.test(p.names)) {
          expect(p.names, `${e.key}.${p.name}`).toMatch(/NOT a CSS selector|not a css selector/i);
        }
      }
    }
  });
});

describe('the no-key list', () => {
  it('records the four G6 scenarios that still have a gate and no key', () => {
    const gated = NO_KEY_DEFECTS.filter((d) => d.gateExists).map((d) => d.label).sort();
    expect(gated).toEqual([
      'escape-closes-standalone',
      'expanded-state-flips',
      'single-tabbable-in-composite',
      'tab-order-matches-dom',
    ]);
  });

  it('records every rule in Gate 0\'s KNOWN_ENGINE_GAPS', () => {
    for (const id of ['6a7281', 'ff89c9', 'e6952f', '3ea0c8', '307n5z', 'd0f69e']) {
      expect(NO_KEY_DEFECTS.some((d) => d.label.includes(id)), id).toBe(true);
    }
  });
});

/**
 * Parity between who FILLS a slot and who is ASKED for it.
 *
 * DMSMVR-4996 was lost in the gap: `runner/src/resolve.ts` probes every Gate 0
 * param of kind `count` against the live page, while the catalogue declared the
 * same slot plainly `required`, so `validateAnswer` refused the answer before
 * step 2 could ever probe it. Both sides were individually correct and the
 * disagreement was invisible — the same shape as the gate-parity defect.
 *
 * These tests make the two sides agree by construction rather than by memory.
 */
describe('substrate-probed params', () => {
  const probedKinds = new Set(['count']);

  it('marks every Gate 0 `count` param as probed in the catalogue', () => {
    for (const pattern of listPatterns()) {
      const entry = getEntry(`pattern:${pattern.name}`);
      if (!entry) continue;
      for (const declared of pattern.params) {
        if (!probedKinds.has(declared.kind)) continue;
        const catalogued = entry.params.find((p) => p.name === declared.name);
        expect(catalogued, `${entry.key}.${declared.name} is declared by Gate 0 but not catalogued`)
          .toBeDefined();
        expect(
          catalogued?.probedFromSubstrate,
          `${entry.key}.${declared.name} is kind '${declared.kind}', which step 2 fills from the ` +
            `page — leaving it plainly required refuses a correct answer (DMSMVR-4996)`,
        ).toBe(true);
      }
    }
  });

  it('probes only slots the runner can actually fill', () => {
    // The converse, and the one that catches a probe flag added to a slot
    // nothing resolves: a probed slot with no Gate 0 param of a probeable kind
    // would silently reach compile empty.
    for (const entry of CATALOGUE) {
      const probed = entry.params.filter((p) => p.probedFromSubstrate);
      if (probed.length === 0) continue;
      const pattern = listPatterns().find((p) => `pattern:${p.name}` === entry.key);
      expect(pattern, `${entry.key} marks a probed param but is not a Gate 0 pattern`).toBeDefined();
      for (const p of probed) {
        const declared = pattern?.params.find((d) => d.name === p.name);
        expect(
          declared && probedKinds.has(declared.kind),
          `${entry.key}.${p.name} is marked probed but Gate 0 declares no probeable param for it`,
        ).toBe(true);
      }
    }
  });

  it('never asks the model for a probed slot', () => {
    for (const entry of CATALOGUE) {
      for (const p of entry.params.filter((x) => x.probedFromSubstrate)) {
        expect(requiredParams(entry.key)).not.toContain(p.name);
      }
    }
  });

  it('keeps the probed slot required for COMPILATION — the floor is unchanged', () => {
    // `probedFromSubstrate` says who supplies the value, never that it is
    // optional. Gate 0 must still refuse to compile without it, which is what
    // stops the assertion passing vacuously when nothing matches at all.
    const count = getEntry('pattern:generic-wrapper-has-no-aria-label')?.params.find(
      (p) => p.name === 'count',
    );
    expect(count?.required).toBe(true);
    expect(count?.probedFromSubstrate).toBe(true);
  });
});
