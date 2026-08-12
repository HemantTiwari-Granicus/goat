import { describe, it, expect } from 'vitest';
import { parseSpecStrict, type Substrate } from '@wcag-bot/assertion-spec';
import { compileFromRule, listTemplates, isLoopEligibleRule, getTemplate } from '../src/index.js';

const ticket = { key: 'T-1', url: 'https://t.example.com/T-1', title: 't', body: '' };
const substrate: Substrate = {
  kind: 'component',
  harnessUrl: 'http://localhost:6006/iframe.html?id=x',
  component: 'X',
  fixture: 'default',
};

describe('compilation', () => {
  it('produces a valid, hash-frozen spec for a known rule', () => {
    const r = compileFromRule({ actRuleId: '97a4e1', ticket, substrate });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(() => parseSpecStrict(r.spec)).not.toThrow();
    expect(r.spec.criterion.actRuleId).toBe('97a4e1');
    expect(r.spec.assertions).toHaveLength(1);
  });

  it('is deterministic — same inputs, same specId', () => {
    const a = compileFromRule({ actRuleId: '97a4e1', ticket, substrate });
    const b = compileFromRule({ actRuleId: '97a4e1', ticket, substrate });
    expect(a.ok && b.ok && a.spec.specId).toBe(b.ok ? b.spec.specId : '');
  });

  it('refuses a rule it has no template for, rather than inventing a check', () => {
    // b49b2e is "Heading is descriptive" — a judgment about meaning that no gate
    // can decide. Emitting a spec anyway would pass for the wrong reason.
    const r = compileFromRule({ actRuleId: 'b49b2e', ticket, substrate });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.refusal.kind).toBe('no-template');
    expect(r.reason).toMatch(/must go to a human/);
  });

  it('narrows to a caller-supplied selector when the ticket names one', () => {
    const r = compileFromRule({
      actRuleId: '97a4e1',
      ticket,
      substrate,
      targetSelector: '.ribbon button',
    });
    expect(r.ok && r.spec.target.selector).toBe('.ribbon button');
  });
});

describe('template integrity', () => {
  it('every template compiles to a spec that validates', () => {
    for (const t of listTemplates()) {
      const r = compileFromRule({ actRuleId: t.actRuleId, ticket, substrate });
      expect(r.ok, `${t.actRuleId} (${t.ruleName}) failed to compile`).toBe(true);
    }
  });

  it('no template asserts an empty-matching name pattern', () => {
    // `.*` matches "", so it would pass on an element with no accessible name —
    // a no-op assertion dressed up as a check.
    for (const t of listTemplates()) {
      for (const a of t.build(t.applicability)) {
        if (a.kind === 'ax-node' && a.expect.namePattern) {
          expect(new RegExp(a.expect.namePattern).test(''), t.actRuleId).toBe(false);
        }
      }
    }
  });

  it('marks page-scoped rules as ineligible for the fix loop', () => {
    expect(isLoopEligibleRule('97a4e1')).toBe(true);
    expect(isLoopEligibleRule('b5c3f8')).toBe(false);
    expect(getTemplate('b5c3f8')?.scope).toBe('page');
  });

  it('uses unique assertion ids within a template', () => {
    for (const t of listTemplates()) {
      const ids = t.build(t.applicability).map((a) => a.id);
      expect(new Set(ids).size, t.actRuleId).toBe(ids.length);
    }
  });
});
