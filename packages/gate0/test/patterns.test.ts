import { describe, it, expect } from 'vitest';
import {
  parseSpecStrict,
  checkBehaviorParams,
  type Assertion,
  type Substrate,
} from '@wcag-bot/assertion-spec';
import {
  compileFromKey,
  compileFromRule,
  listPatterns,
  listKeys,
  listTemplates,
  getPattern,
  isLoopEligibleKey,
  checkParamValue,
  type PatternParams,
} from '../src/index.js';

/**
 * The nine `pattern:` keys, attacked in the three directions
 * `a11y-verify/test/composites.test.ts` established for the gates:
 *
 *   compiles — a valid key + params produces exactly the assertion shape the
 *              eval set's hand-written spec used
 *   refuses  — a key or param the compiler cannot honour is refused with a
 *              reason specific enough to act on, never compiled approximately
 *   scope    — a missing or blank param refuses rather than silently widening,
 *              which is the failure mode that matters here: the gates fall back
 *              to the spec's target selector when a param is absent, so an
 *              under-specified key does not error, it verifies the wrong thing
 *
 * Numbers are asserted exactly. If one moves, that is a finding.
 */

const ticket = { key: 'T-1', url: 'https://t.example.com/T-1', title: 't', body: '' };
const substrate: Substrate = {
  kind: 'component',
  harnessUrl: 'http://localhost:6006/iframe.html?id=x',
  component: 'X',
  fixture: 'default',
};

const compile = (key: string, params?: PatternParams, targetSelector?: string) =>
  compileFromKey({
    key,
    ...(params ? { params } : {}),
    ticket,
    substrate,
    ...(targetSelector ? { targetSelector } : {}),
  });

/** The compiled assertions, or a failure that names the refusal reason. */
const assertionsOf = (key: string, params?: PatternParams): readonly Assertion[] => {
  const r = compile(key, params);
  if (!r.ok) throw new Error(`expected ${key} to compile, got: ${r.reason}`);
  return r.spec.assertions;
};

/**
 * The specification, lifted verbatim from what `eval/phase2/run.mjs` hand-wrote
 * before Phase 3a. Deep-equality against these is the whole claim of 3a: same
 * assertions, different provenance. A template that drifts breaks this before it
 * breaks a 12-minute browser run.
 */
const EVAL_SET: readonly {
  key: string;
  params: PatternParams;
  expected: readonly Assertion[];
}[] = [
  {
    key: 'pattern:navigation-landmark-name',
    params: { navigation: '#nav', name: 'Form sections' },
    expected: [
      { kind: 'dom', id: 'one-navigation', selector: '#nav', expect: { count: 1 } },
      { kind: 'ax-node', id: 'navigation-name', selector: '#nav', expect: { role: 'navigation', name: 'Form sections' }, mustExist: true },
    ],
  },
  {
    key: 'pattern:declared-decorative-icon-hidden',
    params: { icon: '#icon', control: '#check', name: 'Green' },
    expected: [
      { kind: 'dom', id: 'icon-hidden', selector: '#icon', expect: { count: 1, attributePresent: { 'aria-hidden': 'true' } } },
      { kind: 'dom', id: 'one-control', selector: '#check', expect: { count: 1 } },
      { kind: 'ax-node', id: 'control-exposed', selector: '#check', expect: { role: 'checkbox', name: 'Green' }, mustExist: true },
    ],
  },
  {
    key: 'pattern:checkbox-visible-label-hidden',
    params: { root: 'label[data-testid="label-test-id"]', name: 'Dog' },
    expected: [
      { kind: 'dom', id: 'one-checkbox-label-root', selector: ':is(label[data-testid="label-test-id"])', expect: { count: 1 } },
      { kind: 'dom', id: 'one-outer-label-visible', selector: ':is(label[data-testid="label-test-id"]) > span:last-child', expect: { count: 1, attributeAbsent: ['aria-hidden'] } },
      { kind: 'dom', id: 'visible-label-hidden', selector: ':is(label[data-testid="label-test-id"]) > span:last-child > span[data-checkbox-visible-label]', expect: { count: 1, attributePresent: { 'aria-hidden': 'true' } } },
      { kind: 'dom', id: 'checkbox-explicit-name', selector: ':is(label[data-testid="label-test-id"]) input[type="checkbox"]', expect: { count: 1, attributePresent: { 'aria-label': 'Dog' } } },
      { kind: 'ax-node', id: 'checkbox-exposed-with-name', selector: ':is(label[data-testid="label-test-id"]) input[type="checkbox"]', expect: { role: 'checkbox', name: 'Dog' }, mustExist: true },
    ],
  },
  {
    key: 'pattern:escape-navigates-parent',
    params: { invoker: '#root', childInvoker: '#parent', panel: '#flyout', parentMarker: '#parent-marker', childMarker: '#child-marker', destination: '#parent', parentText: 'Root', childText: 'Child', destinationText: 'Parent' },
    expected: [{ kind: 'behavior', id: 'escape-parent', scenario: 'escape-navigates-parent', params: { invoker: '#root', childInvoker: '#parent', panel: '#flyout', parentMarker: '#parent-marker', childMarker: '#child-marker', destination: '#parent', parentText: 'Root', childText: 'Child', destinationText: 'Parent' } }],
  },
  {
    key: 'pattern:composite-arrow-traversal',
    params: { composite: '#t5055-results' },
    expected: [
      { kind: 'behavior', id: 'traverse', scenario: 'arrow-keys-traverse-composite', params: { composite: '#t5055-results' } },
    ],
  },
  {
    key: 'pattern:composite-arrow-boundary',
    params: { composite: '#t5192-nav' },
    expected: [
      { kind: 'behavior', id: 'boundary', scenario: 'arrow-key-stays-within-composite', params: { composite: '#t5192-nav' } },
    ],
  },
  {
    key: 'pattern:focus-moves-to-destination-on-open',
    params: { trigger: '#open', region: '#panel', ready: '#panel.ready', destination: '#heading' },
    expected: [
      { kind: 'behavior', id: 'opens', scenario: 'focus-moves-into-region-on-open', params: { trigger: '#open', region: '#panel', ready: '#panel.ready', destination: '#heading' } },
    ],
  },
  {
    key: 'pattern:focus-moves-into-region-on-open',
    params: { trigger: '#t4195-go', region: '#t4195-overlay' },
    expected: [
      { kind: 'behavior', id: 'opens', scenario: 'focus-moves-into-region-on-open', params: { trigger: '#t4195-go', region: '#t4195-overlay' } },
    ],
  },
  {
    key: 'pattern:bypass-block-skip-link',
    params: { link: '#t4196 a.skip', bypasses: '#t4196-nav' },
    expected: [
      { kind: 'ax-node', id: 'exists', selector: '#t4196 a.skip', expect: { role: 'link', namePattern: '.+' }, mustExist: true },
      { kind: 'behavior', id: 'skip', scenario: 'activation-moves-focus-to-target', params: { link: '#t4196 a.skip', bypasses: '#t4196-nav' } },
    ],
  },
  {
    key: 'pattern:generic-wrapper-has-no-aria-label',
    params: { selector: '#t4209 .nutshell > div', count: 2 },
    expected: [
      { kind: 'dom', id: 'noname', selector: '#t4209 .nutshell > div', expect: { attributeAbsent: ['aria-label'], count: 2 } },
    ],
  },
  {
    key: 'pattern:table-column-header-scope',
    params: { headers: 'table thead th', count: 3 },
    expected: [
      { kind: 'dom', id: 'column-header-scope', selector: 'table thead th', expect: { attributePresent: { scope: 'col' }, count: 3 } },
    ],
  },
  {
    key: 'pattern:pointer-activation-reaches-target',
    params: { item: '#t5071-result' },
    expected: [
      { kind: 'behavior', id: 'pointer', scenario: 'pointer-activation-reaches-target', params: { item: '#t5071-result' } },
    ],
  },
  {
    key: 'pattern:dialog-focus-management',
    params: { within: '#t4584-dialog', dialog: '#t4584-dialog', invoker: '#t4584-open' },
    expected: [
      { kind: 'behavior', id: 'trap', scenario: 'focus-trapped-in-dialog', params: { within: '#t4584-dialog' } },
      { kind: 'behavior', id: 'esc', scenario: 'escape-closes', params: { target: '#t4584-dialog' } },
      {
        kind: 'behavior',
        id: 'restore',
        scenario: 'focus-returns-to-invoker',
        params: { invoker: '#t4584-open', target: '#t4584-dialog' },
      },
    ],
  },
  {
    key: 'pattern:dialog-cancellation-preserves-state',
    params: { invoker: '#open', dialog: '#dialog', data: '#draft', navigation: '#nav' },
    expected: [
      { kind: 'behavior', id: 'cancel-preserves-state', scenario: 'escape-cancels-dialog-preserving-state', params: { invoker: '#open', dialog: '#dialog', data: '#draft', navigation: '#nav' } },
    ],
  },
  {
    key: 'pattern:section-navigation-collapsed',
    params: { navControl: '#nav', section: '#section', panel: '#panel', destination: '#destination', firstField: '#field', collapse: '#collapse' },
    expected: [
      { kind: 'behavior', id: 'navigate-collapsed', scenario: 'section-navigation-to-collapsible-section', params: { navControl: '#nav', section: '#section', panel: '#panel', destination: '#destination', firstField: '#field', collapse: '#collapse', initialState: 'collapsed' } },
    ],
  },
  {
    key: 'pattern:section-navigation-expanded',
    params: { navControl: '#nav', section: '#section', panel: '#panel', destination: '#destination', firstField: '#field', collapse: '#collapse' },
    expected: [
      { kind: 'behavior', id: 'navigate-expanded', scenario: 'section-navigation-to-collapsible-section', params: { navControl: '#nav', section: '#section', panel: '#panel', destination: '#destination', firstField: '#field', collapse: '#collapse', initialState: 'expanded' } },
    ],
  },
  {
    key: 'pattern:section-navigation-static',
    params: { navControl: '#nav', section: '#section', panel: '#panel', destination: '#destination', firstField: '#field' },
    expected: [
      { kind: 'behavior', id: 'navigate-static', scenario: 'section-navigation-to-static-section', params: { navControl: '#nav', section: '#section', panel: '#panel', destination: '#destination', firstField: '#field' } },
    ],
  },
  {
    key: 'pattern:keyboard-focus-exposes-tooltip',
    params: { actions: '#page-actions' },
    expected: [
      {
        kind: 'behavior',
        id: 'tooltip',
        scenario: 'focus-exposes-description',
        params: { actions: '#page-actions' },
      },
    ],
  },
  {
    key: 'pattern:failed-submit-focuses-first-error',
    params: {
      form: '#form',
      submit: '#save',
      errorTarget: '#required-input',
      orderedFields: '#form input',
    },
    expected: [
      {
        kind: 'behavior',
        id: 'failed-submit-focus',
        scenario: 'failed-submit-focuses-first-error',
        params: {
          form: '#form',
          submit: '#save',
          errorTarget: '#required-input',
          orderedFields: '#form input',
        },
      },
    ],
  },
];

/** Valid params for a template, synthesised from its declared param list. */
function validParams(name: string): PatternParams {
  const t = getPattern(name);
  if (!t) throw new Error(`no pattern ${name}`);
  return Object.fromEntries(
    t.params.map((p) => [p.name, p.kind === 'count' ? 1 : `#${p.name}-probe`]),
  );
}

describe('the key space', () => {
  it('carries exactly 23 act keys and 19 pattern keys', () => {
    const keys = listKeys();
    expect(keys.filter((k) => k.key.startsWith('act:'))).toHaveLength(23);
    expect(keys.filter((k) => k.key.startsWith('pattern:'))).toHaveLength(19);
    expect(keys).toHaveLength(42);
  });

  it('names every pattern, and nothing else', () => {
    expect(listPatterns().map((p) => p.name).sort()).toEqual([
      'bypass-block-skip-link',
      'checkbox-visible-label-hidden',
      'composite-arrow-boundary',
      'composite-arrow-traversal',
      'declared-decorative-icon-hidden',
      'dialog-cancellation-preserves-state',
      'dialog-focus-management',
      'escape-navigates-parent',
      'failed-submit-focuses-first-error',
      'focus-moves-into-region-on-open',
      'focus-moves-to-destination-on-open',
      'generic-wrapper-has-no-aria-label',
      'keyboard-focus-exposes-tooltip',
      'navigation-landmark-name',
      'pointer-activation-reaches-target',
      'section-navigation-collapsed',
      'section-navigation-expanded',
      'section-navigation-static',
      'table-column-header-scope',
    ]);
  });

  it('keeps one namespace — no pattern name collides with an ACT rule id', () => {
    const acts = new Set(listTemplates().map((t) => t.actRuleId));
    for (const p of listPatterns()) expect(acts.has(p.name), p.name).toBe(false);
  });

  it('refuses a key with no recognised namespace, naming both families', () => {
    const r = compile('composite-arrow-traversal', { composite: '#x' });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.refusal.kind).toBe('unknown-key');
    expect(r.reason).toMatch(/expected 'act:<actRuleId>' or 'pattern:<name>'/);
  });

  it('refuses a pattern it has no template for, rather than inventing a check', () => {
    // "Is this heading descriptive?" has no pattern for the same reason it has
    // no ACT template: no gate can decide it.
    const r = compile('pattern:heading-is-descriptive', { selector: '#x' });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.refusal.kind).toBe('no-pattern');
    expect(r.reason).toMatch(/must go to a human/);
  });

  it('reports loop eligibility per key, and refuses to guess for a key it does not know', () => {
    expect(isLoopEligibleKey('pattern:composite-arrow-traversal')).toBe(true);
    expect(isLoopEligibleKey('act:97a4e1')).toBe(true);
    expect(isLoopEligibleKey('act:b5c3f8')).toBe(false); // page-scoped
    expect(isLoopEligibleKey('pattern:nope')).toBe(false);
    expect(isLoopEligibleKey('97a4e1')).toBe(false);
  });
});

describe('the act: path is unchanged', () => {
  it('routes act: keys to compileFromRule, byte for byte', () => {
    const viaKey = compile('act:97a4e1');
    const viaRule = compileFromRule({ actRuleId: '97a4e1', ticket, substrate });
    expect(viaKey.ok && viaRule.ok).toBe(true);
    if (!viaKey.ok || !viaRule.ok) return;
    // specId is a content hash and calibration numbers are indexed by it.
    expect(viaKey.spec.specId).toBe(viaRule.spec.specId);
    expect(viaKey.spec).toEqual(viaRule.spec);
  });

  it('passes targetSelector through', () => {
    const r = compile('act:97a4e1', undefined, '.ribbon button');
    expect(r.ok && r.spec.target.selector).toBe('.ribbon button');
  });

  it('refuses params on an act: key rather than dropping them silently', () => {
    // A caller passing `{ selector: … }` believes it is scoping the spec. It is
    // not — an ACT template is scoped by targetSelector — and a silent drop
    // would compile the rule's whole applicability set instead.
    const r = compile('act:97a4e1', { selector: '.ribbon button' });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.refusal.kind).toBe('unknown-param');
    expect(r.reason).toMatch(/scoped by targetSelector/);
  });

  it('still refuses an act: key with no template', () => {
    const r = compile('act:b49b2e');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.refusal.kind).toBe('no-template');
  });
});

describe('compiles — the eval set, verbatim', () => {
  it.each(EVAL_SET)('$key produces the hand-written assertions exactly', ({ key, params, expected }) => {
    expect(assertionsOf(key, params)).toEqual(expected);
  });

  it('covers all nineteen patterns, so none is silently untested', () => {
    expect(new Set(EVAL_SET.map((e) => e.key)).size).toBe(19);
    expect(EVAL_SET).toHaveLength(19);
    expect(EVAL_SET.map((e) => e.key).sort()).toEqual(
      listPatterns().map((p) => `pattern:${p.name}`).sort(),
    );
  });

  it('compiles each eval key to a spec whose hash verifies', () => {
    for (const { key, params } of EVAL_SET) {
      const r = compile(key, params);
      expect(r.ok, key).toBe(true);
      if (!r.ok) continue;
      expect(() => parseSpecStrict(r.spec), key).not.toThrow();
    }
  });

  it('records the WCAG criterion each ticket was filed under', () => {
    const sc = Object.fromEntries(listPatterns().map((p) => [p.name, p.wcagSc]));
    expect(sc).toEqual({
      'navigation-landmark-name': '4.1.2',
      'declared-decorative-icon-hidden': '1.1.1',
      'checkbox-visible-label-hidden': '4.1.2',
      'composite-arrow-traversal': '2.1.1',
      'composite-arrow-boundary': '2.4.3',
      'focus-moves-into-region-on-open': '2.4.3',
      'focus-moves-to-destination-on-open': '2.4.3',
      'failed-submit-focuses-first-error': '3.3.1',
      'dialog-focus-management': '2.4.3',
      'escape-navigates-parent': '2.4.3',
      'bypass-block-skip-link': '2.4.1',
      'generic-wrapper-has-no-aria-label': '1.3.1',
      'table-column-header-scope': '1.3.1',
      'pointer-activation-reaches-target': '2.1.1',
      'keyboard-focus-exposes-tooltip': '1.4.13',
      'dialog-cancellation-preserves-state': '2.4.3',
      'section-navigation-collapsed': '2.4.3',
      'section-navigation-expanded': '2.4.3',
      'section-navigation-static': '2.4.3',
    });
  });

  it('maps the key\'s frozen `dialog` slot onto the param escape-closes actually reads', () => {
    // Round 9. This used to emit `params: { dialog }`, and `escape-closes` reads
    // `params.target` — falling back to `params.within ?? spec.target.selector`.
    // The name was dropped in SILENCE and the assertion decided against the
    // spec's target selector: an executed false-PASS, measured as "Escape
    // dismissed the element in place" on a dialog that was still open inside a
    // section which had hidden itself.
    //
    // The KEY's slots are unchanged — `within` and `dialog`, as PHASE3 §1 and
    // eval/phase3/labels.json freeze them. What changed is that `build` now
    // states the mapping instead of assuming the two vocabularies coincide.
    const [, esc, restore] = assertionsOf('pattern:dialog-focus-management', {
      within: '#d',
      dialog: '#d',
      invoker: '#open',
    });
    expect(esc).toEqual({ kind: 'behavior', id: 'esc', scenario: 'escape-closes', params: { target: '#d' } });
    expect(restore).toEqual({
      kind: 'behavior',
      id: 'restore',
      scenario: 'focus-returns-to-invoker',
      params: { invoker: '#open', target: '#d' },
    });
  });

  it('refuses to compile any pattern whose behaviour params the gate does not read', () => {
    // The structural guard, not the instance. Every behaviour assertion every
    // template emits is checked against `BEHAVIOR_SCENARIO_PARAMS`, the table
    // G6 reads — so a new template cannot ship a param name that compiles to
    // something verifying a different element.
    for (const template of listPatterns()) {
      for (const assertion of template.build(validParams(template.name))) {
        if (assertion.kind !== 'behavior') continue;
        expect(
          checkBehaviorParams(assertion.scenario, assertion.params),
          `${template.name} → ${assertion.scenario}`,
        ).toBeUndefined();
      }
    }
  });

  it('never claims ACT provenance for a pattern', () => {
    // An actRuleId on a pattern spec would make it look ACT-calibrated. None of
    // these nine shapes appear in the 1,134-case corpus.
    for (const { key, params } of EVAL_SET) {
      const r = compile(key, params);
      expect(r.ok && r.spec.criterion.actRuleId, key).toBeUndefined();
    }
  });
});

describe('scope — a missing param must never widen the spec', () => {
  /**
   * The load-bearing direction. `behavior.ts` resolves a scenario's scope as
   * `params.within ?? spec.target.selector`, and each scenario then does
   * `need('composite') ?? scope`. So a key compiled without its param does not
   * fail — it compiles to a spec that verifies the enclosing scope, which for a
   * caller that also omitted the target is `body`. Nothing downstream can tell
   * that apart from a correct spec.
   */
  it.each(listPatterns().flatMap((p) => p.params.map((param) => ({ pattern: p.name, param: param.name }))))(
    'pattern:$pattern refuses when $param is absent',
    ({ pattern, param }) => {
      const params = { ...validParams(pattern) };
      delete (params as Record<string, unknown>)[param];
      const r = compile(`pattern:${pattern}`, params, 'body');
      expect(r.ok).toBe(false);
      if (r.ok) return;
      expect(r.refusal.kind).toBe('missing-param');
      expect(r.refusal).toMatchObject({ pattern, param });
      expect(r.reason).toMatch(/Gate 0 will not default it/);
    },
  );

  it.each(
    listPatterns().flatMap((p) =>
      p.params.filter((x) => x.kind === 'selector').map((param) => ({ pattern: p.name, param: param.name })),
    ),
  )('pattern:$pattern refuses when $param is whitespace-only', ({ pattern, param }) => {
    // `z.string().min(1)` accepts `' '`; every consumer treats it as absent and
    // falls back to an unscoped scan. Round 7 measured that disagreement.
    const r = compile(`pattern:${pattern}`, { ...validParams(pattern), [param]: '   ' }, 'body');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.refusal.kind).toBe('missing-param');
    expect(r.reason).toMatch(/must not be empty or whitespace-only/);
  });

  it('defaults the target selector to a param of the key, never to body', () => {
    for (const p of listPatterns()) {
      const params = validParams(p.name);
      const r = compile(`pattern:${p.name}`, params);
      expect(r.ok, p.name).toBe(true);
      if (!r.ok) continue;
      expect(r.spec.target.selector, p.name).toBe(String(params[p.targetParam]));
      expect(r.spec.target.selector, p.name).not.toBe('body');
    }
  });

  it('declares a targetParam that is one of its own selector params', () => {
    for (const p of listPatterns()) {
      const found = p.params.find((x) => x.name === p.targetParam);
      expect(found, `${p.name}.targetParam=${p.targetParam}`).toBeDefined();
      expect(found?.kind, p.name).toBe('selector');
    }
  });

  it('honours an explicit targetSelector over the default', () => {
    // 4195, 4196 and 4584 all scope to the enclosing section rather than to a
    // param, so this override is on the eval path, not a convenience.
    const r = compile('pattern:dialog-focus-management', { within: '#d', dialog: '#d', invoker: '#open' }, '#t4584');
    expect(r.ok && r.spec.target.selector).toBe('#t4584');
  });

  it('refuses a whitespace-only targetSelector via its own schema', () => {
    const r = compile('pattern:composite-arrow-traversal', { composite: '#nav' }, '   ');
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.refusal.kind).toBe('invalid-spec');
    expect(r.reason).toMatch(/selector must not be empty or whitespace-only/);
  });
});

describe('refuses — params the key does not declare, and values it cannot use', () => {
  it('refuses an undeclared param instead of dropping it', () => {
    // `key: 'ArrowRight'` is a plausible thing for an inference layer to emit.
    // Dropping it compiles a spec that tests ArrowDown and reports on a widget
    // whose arrows are horizontal.
    const r = compile('pattern:composite-arrow-traversal', { composite: '#nav', key: 'ArrowRight' });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.refusal.kind).toBe('unknown-param');
    expect(r.refusal).toMatchObject({ param: 'key' });
    expect(r.reason).toMatch(/does not declare a 'key' param/);
  });

  it('refuses a misspelled param under its own name, not as "missing"', () => {
    const r = compile('pattern:composite-arrow-traversal', { composit: '#nav' });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.refusal.kind).toBe('unknown-param');
  });

  it('refuses a selector param that is not a string', () => {
    const r = compile('pattern:composite-arrow-traversal', { composite: 3 });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.refusal.kind).toBe('missing-param');
    expect(r.reason).toMatch(/must be a CSS selector string, got number/);
  });

  it.each([
    { count: '2', why: 'a string, not a number' },
    { count: 2.5, why: 'not an integer' },
    { count: -1, why: 'negative' },
    { count: Number.NaN, why: 'NaN' },
    { count: Number.POSITIVE_INFINITY, why: 'infinite' },
  ])('refuses count that is $why', ({ count }) => {
    const r = compile('pattern:generic-wrapper-has-no-aria-label', { selector: '.w', count });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.refusal).toMatchObject({ kind: 'missing-param', param: 'count' });
  });

  it('refuses zero matched headers for the scope assertion', () => {
    const r = compile('pattern:table-column-header-scope', { headers: 'table thead th', count: 0 });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.refusal).toMatchObject({ kind: 'missing-param', param: 'count' });
    expect(r.reason).toMatch(/greater than or equal to 1/);
  });

  it('refuses the scope assertion when the measured header count is missing', () => {
    const r = compile('pattern:table-column-header-scope', { headers: 'table thead th' });
    expect(r.ok).toBe(false);
    if (r.ok) return;
    expect(r.refusal).toMatchObject({ kind: 'missing-param', param: 'count' });
  });

  it('accepts count: 0 — "no wrapper anywhere carries aria-label" is a real assertion', () => {
    const r = compile('pattern:generic-wrapper-has-no-aria-label', { selector: '.w', count: 0 });
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.spec.assertions).toEqual([
      { kind: 'dom', id: 'noname', selector: '.w', expect: { attributeAbsent: ['aria-label'], count: 0 } },
    ]);
  });

  it('validates values the same way whether asked by the compiler or by build()', () => {
    // Two predicates would drift, and the one inside `build` is the last line of
    // defence for a caller that bypasses compileFromKey.
    const param = { name: 'composite', kind: 'selector' as const, description: '' };
    expect(checkParamValue(param, '#nav')).toBeNull();
    expect(checkParamValue(param, ' ')).toMatch(/whitespace-only/);
    expect(() => getPattern('composite-arrow-traversal')?.build({ composite: ' ' })).toThrow(
      /pattern param 'composite' must not be empty or whitespace-only/,
    );
    expect(() => getPattern('composite-arrow-traversal')?.build({})).toThrow(
      /pattern param 'composite' was not supplied/,
    );
  });
});

describe('pattern template integrity', () => {
  it('every pattern compiles to a spec that validates', () => {
    for (const p of listPatterns()) {
      const r = compile(`pattern:${p.name}`, validParams(p.name));
      expect(r.ok, `${p.name} (${p.description}) failed to compile`).toBe(true);
    }
  });

  it('uses unique assertion ids within a pattern', () => {
    for (const p of listPatterns()) {
      const ids = p.build(validParams(p.name)).map((a) => a.id);
      expect(new Set(ids).size, p.name).toBe(ids.length);
    }
  });

  it('no pattern asserts an empty-matching name pattern', () => {
    for (const p of listPatterns()) {
      for (const a of p.build(validParams(p.name))) {
        if (a.kind === 'ax-node' && a.expect.namePattern) {
          expect(new RegExp(a.expect.namePattern).test(''), p.name).toBe(false);
        }
      }
    }
  });

  it('declares at least one param per pattern — a paramless pattern is a page scan', () => {
    for (const p of listPatterns()) expect(p.params.length, p.name).toBeGreaterThan(0);
  });

  it('is deterministic — same key and params, same specId', () => {
    for (const { key, params } of EVAL_SET) {
      const a = compile(key, params);
      const b = compile(key, params);
      expect(a.ok && b.ok && a.spec.specId, key).toBe(b.ok ? b.spec.specId : '');
    }
  });
});
