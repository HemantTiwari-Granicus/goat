import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { withSpecId, parseSpec, type AssertionSpec } from '@wcag-bot/assertion-spec';
import { listPatterns, getAssertions } from '@wcag-bot/aria-at-data';
import {
  PlaywrightSubstrate,
  CDP_CAPABILITIES,
  createAriaAtGate,
  createAriaSnapshotGate,
  createCdpAxTreeGate,
  createContrastGate,
  evaluateExpectation,
  toExpectation,
  normaliseRole,
  announces,
  readAccessibleNode,
  verify,
  type PageSession,
} from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, 'fixtures/round3.html')).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

function spec(assertions: AssertionSpec['assertions'], selector: string, pattern?: string): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: { key: 'R3', url: 'https://t.example.com/R3', title: 'r3', body: '' },
    criterion: { wcagSc: '4.1.2', level: 'A', ...(pattern ? { apgPattern: pattern } : {}) },
    substrate: { kind: 'component', harnessUrl: FIXTURE, component: 'R3', fixture: 'default' },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });
}

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open(spec([{ kind: 'rule', id: 'x', engine: 'axe', ruleId: 'button-name' }], 'body'));
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

/**
 * The sweep the previous round said would have caught all 26 `toExpectation`
 * defects at once. Per this repo's rule, the numbers are asserted exactly.
 */
describe('toExpectation corpus sweep', () => {
  const p1 = listPatterns().flatMap((p) => getAssertions(p, { priority: 1 }));

  it('covers all 395 priority-1 assertions', () => {
    expect(p1).toHaveLength(395);
  });

  it('never inverts polarity on a negative assertion', () => {
    // "Numeric value '0' is not conveyed" means the value must be ABSENT. The
    // expectation model can only express equality, so producing {value:"0"} here
    // asserted the exact opposite and passed on the defect.
    const negatives = p1.filter((a) => /\bis not conveyed\b/i.test(a.statement));
    expect(negatives.length).toBeGreaterThan(0);
    for (const a of negatives) {
      expect(toExpectation(a), `${a.pattern}/${a.assertionId} must abstain`).toBeUndefined();
    }
  });

  it('maps prose negative state words to false', () => {
    // 'collapsed' previously mapped to expanded:true, so stateCollapsed and
    // stateExpanded produced identical expectations and both passed at once.
    // Only the at-rest state assertions; `stateChangeToCollapsed` is an
    // AX_DELTA transition and correctly abstains.
    const collapsed = p1.filter(
      (a) => a.kind === 'boolean/enum state' && /'collapsed'/.test(a.statement),
    );
    expect(collapsed.length).toBeGreaterThan(0);
    for (const a of collapsed) {
      expect(toExpectation(a)).toEqual({ state: { expanded: false } });
    }
  });

  it('never produces the same expectation for an opposite-state pair', () => {
    for (const pattern of listPatterns()) {
      const byKey = new Map<string, string[]>();
      for (const a of getAssertions(pattern, { priority: 1 })) {
        const e = toExpectation(a);
        if (!e?.['state']) continue;
        const key = JSON.stringify(e);
        byKey.set(key, [...(byKey.get(key) ?? []), a.assertionId]);
      }
      for (const [key, ids] of byKey) {
        expect(ids.length, `${pattern}: ${ids.join(' and ')} share ${key}`).toBe(1);
      }
    }
  });

  it('produces role tokens the accessibility tree can actually emit', () => {
    // Prose role names ("radio button", "spin button") never match ARIA tokens,
    // so 15 priority-1 assertions failed against correct markup.
    for (const a of p1.filter((x) => x.kind === 'role')) {
      const role = toExpectation(a)?.['role'];
      if (typeof role !== 'string') continue;
      expect(role, `${a.pattern}/${a.assertionId}`).not.toMatch(/\s/);
      expect(role).toBe(role.toLowerCase());
    }
  });

  it('normalises the documented prose roles', () => {
    expect(normaliseRole('radio button')).toBe('radio');
    expect(normaliseRole('spin button')).toBe('spinbutton');
    expect(normaliseRole('tab panel')).toBe('tabpanel');
    expect(normaliseRole('image')).toBe('img');
    expect(normaliseRole('Region')).toBe('region');
  });

  it('does not truncate a name containing an apostrophe', () => {
    const withApostrophe = p1.find((a) => /can't/.test(a.statement));
    expect(withApostrophe, 'corpus should contain an apostrophe case').toBeDefined();
    const name = toExpectation(withApostrophe!)?.['name'];
    expect(String(name)).toMatch(/can't find a space there\?$/);
  });
});

describe('G3 announcement matching', () => {
  it('does not let "checked" match an announcement of "not checked"', () => {
    // The defect in its purest form: a gate for verifying what a screen reader
    // says passed "the checkbox is checked" against one announcing the opposite.
    expect(announces('checkbox, Lettuce, not checked', 'checked')).toBe(false);
    expect(announces('checkbox, Lettuce, not checked', 'not checked')).toBe(true);
    expect(announces('checkbox, Lettuce, not checked', 'Lettuce')).toBe(true);
  });

  it('does not let a short name match a longer one', () => {
    expect(announces('button, Save changes', 'Save')).toBe(false);
    expect(announces('button, Save changes', 'Save changes')).toBe(true);
  });
});

describe('shared reader guards against descendant retargeting', () => {
  it('refuses to resolve a roleless wrapper to its child', async () => {
    // The regression: a new shared reader bypassed a guard a prior round added,
    // letting three ARIA-AT priority-1 assertions pass against a plain <div>.
    const node = await readAccessibleNode(session, '#wrapper');
    expect(node).toBeUndefined();
  });

  it('still resolves an element that carries its own role', async () => {
    const node = await readAccessibleNode(session, '#real-checkbox');
    expect(node?.role).toBe('checkbox');
  });

  it('makes G4 abstain instead of passing on a bare wrapper', async () => {
    const result = await verify({
      spec: spec(
        [{ kind: 'aria-at', id: 'a1', pattern: 'checkbox', assertionId: 'roleCheckbox', priority: 1 }],
        '#wrapper',
        'checkbox',
      ),
      gates: [createAriaAtGate(session)],
    });
    expect(result.verdict).not.toBe('PASS');
  });
});

describe('G7 refuses to model paint it cannot see', () => {
  const cases: [string, RegExp][] = [
    ['#c-opacity', /opacity/],
    ['#c-ancestor-opacity', /opacity/],
    ['#c-filter', /filter/],
    ['#c-blend', /mix-blend-mode/],
    ['#c-child-color', /descendant with a different colour/],
    ['#c-pseudo', /paints a background/],
  ];

  for (const [selector, reason] of cases) {
    it(`abstains on ${selector} rather than reporting 21:1`, async () => {
      const result = await verify({
        spec: spec([{ kind: 'contrast', id: 'c', selector, minRatio: 4.5 }], selector),
        gates: [createContrastGate(session)],
      });
      expect(result.verdict).toBe('INCONCLUSIVE');
      expect(result.target[0]?.reason).toMatch(reason);
    });
  }

  it('will not let a spec relax the WCAG floor below what the text requires', async () => {
    // 12px grey text at 3.03:1 previously PASSed because the spec asked for 3.
    const result = await verify({
      spec: spec([{ kind: 'contrast', id: 'c', selector: '#c-small-grey', minRatio: 3 }], '#c-small-grey'),
      gates: [createContrastGate(session)],
    });
    expect(result.verdict).toBe('FAIL');
    expect(String(result.target[0]?.expected)).toMatch(/WCAG floor/);
  });
});

describe('schema closes no-op assertions', () => {
  it('rejects a namePattern that matches the empty string', () => {
    const bad = withSpecId(
      spec([{ kind: 'ax-node', id: 'a', selector: 'button', expect: { namePattern: '.*' } }], 'body'),
    );
    expect(() => parseSpec(bad)).toThrow(/asserts nothing/);
  });

  it('rejects a catch-all write path', () => {
    const bad = withSpecId({
      ...spec([{ kind: 'ax-node', id: 'a', selector: 'button', expect: { role: 'button' } }], 'body'),
      scope: { allowedWritePaths: ['**'], maxFilesChanged: 1, maxLinesChanged: 1 },
    });
    expect(() => parseSpec(bad)).toThrow(/catch-all glob/);
  });
});

/**
 * The schema rejects vacuous expectations — but `verify()` never runs it. Only
 * Gate 0 calls `parseSpec`, so any hand-built spec (the eval harness, these
 * tests, a future MCP entry point) reached the gates unvalidated, and an
 * expectation asserting nothing came back PASS.
 *
 * Found while fixing DMSMVR-4204: `expect: { checked: true }` — a plausible
 * misspelling of `state: { checked: true }` — passed against an UNCHECKED
 * element. The gate now decides this itself rather than trusting a validator
 * that is not on the path.
 */
describe('the gate refuses an expectation it cannot interpret', () => {
  const vacuousSpec = (expect_: Record<string, unknown>) =>
    spec([{ kind: 'ax-node', id: 'vacuous', selector: '#real-checkbox', expect: expect_ } as never], 'body');

  // Layer 1 — `verify()` now validates, so these never reach a gate at all.
  for (const [label, expect_] of [
    ['an unrecognised key', { checked: true }],
    ['no keys at all', {}],
  ] as const) {
    it(`rejects ${label} at the front door`, async () => {
      await expect(
        verify({
          spec: vacuousSpec(expect_),
          gates: [createAriaSnapshotGate(session), createCdpAxTreeGate(session)],
        }),
        // `.strict()` now names the offending key rather than letting zod strip
        // it and a downstream key-count catch the remains. Both messages are a
        // rejection; the second is the better diagnosis, and the stripping was
        // itself a defect — `{role, checked}` validated as `{role}` and the
        // checked assertion silently vanished.
      ).rejects.toThrow(/invalid AssertionSpec.*(assert at least one property|[Uu]nrecognized key)/s);
    });
  }

  // Layer 2 — `state: {}` HAS a key, so the schema's key count is satisfied and
  // it passes validation. Only the gate can see that it asserts nothing. This is
  // why the guard belongs in both places: the schema counts keys, the gate
  // counts checkable properties, and these two vacuous forms differ in exactly
  // that respect.
  it('abstains on an empty state object, which the schema accepts', async () => {
    const result = await verify({
      spec: vacuousSpec({ state: {} }),
      gates: [createAriaSnapshotGate(session), createCdpAxTreeGate(session)],
    });
    expect(result.verdict).toBe('INCONCLUSIVE');
    expect(result.target[0]?.status).toBe('inconclusive');
    expect(result.target[0]?.reason).toMatch(/asserts nothing this gate can check/);
  });

  // The gate guard must hold even if validation is ever bypassed — the whole
  // defect was a guard that existed and was not on the path.
  it('evaluateExpectation abstains directly, without relying on the validator', () => {
    const node = {
      role: 'checkbox',
      name: 'Lettuce',
      states: {},
      source: 'cdp' as const,
      capabilities: CDP_CAPABILITIES,
    };
    const result = evaluateExpectation({ checked: true } as never, node as never);
    expect(result.status).toBe('inconclusive');
    expect(result.reason).toMatch(/asserts nothing this gate can check/);
  });

  it('still decides a well-formed state expectation', async () => {
    const result = await verify({
      spec: spec(
        [{ kind: 'ax-node', id: 'real', selector: '#real-checkbox', expect: { state: { checked: true } } }],
        'body',
      ),
      gates: [createAriaSnapshotGate(session), createCdpAxTreeGate(session)],
    });
    // The guard must not turn every state assertion into an abstention.
    expect(result.verdict).not.toBe('INCONCLUSIVE');
  });
});
