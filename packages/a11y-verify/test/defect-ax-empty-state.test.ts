import { describe, it, expect } from 'vitest';
import {
  evaluateExpectation,
  ARIA_SNAPSHOT_CAPABILITIES,
  CDP_CAPABILITIES,
  type AccessibleNode,
} from '../src/index.js';

/**
 * Measured 2026-09-09, by running the built package directly against
 * `evaluateExpectation` (bypassing `parseSpec`, exactly as `verify()`'s own
 * regression test for the D-round guard does — see
 * `round3-regressions.test.ts`'s "evaluateExpectation abstains directly").
 *
 * `ax/node.ts` compared a `state` value with `String(got ?? '') !== String(want)`
 * and a `value` with `String(node.value ?? '') !== String(expect.value)`. An
 * ABSENT state/value (`got`/`node.value` is `undefined`) and an EMPTY-STRING
 * expectation (`want`/`expect.value` is `''`) both stringify to `''`, so they
 * compared equal — a vacuous PASS on an assertion that checked nothing.
 *
 * `needsCdp` did not save this: for a key already inside `ARIA_SNAPSHOT_STATES`
 * whose `want` is not `false`/`'false'`, it returns `false`, so
 * `state: { checked: '' }` was decided on the aria-snapshot path shown here,
 * never routed to CDP where a second look might have caught it.
 *
 * The docblock at `ax/node.ts:41` already named this shape for a key OUTSIDE
 * `ARIA_SNAPSHOT_STATES` (`haspopup`); this was the same hole for a key INSIDE
 * it (`checked`), which the earlier fix did not cover.
 *
 * The fix has two layers:
 *  - `AxExpectationSchema` (`@wcag-bot/assertion-spec/src/schema.ts`) now
 *    rejects `state: { <key>: '' }` and `value: ''` at parse time — the same
 *    treatment `namePattern` already gets for matching the empty string.
 *  - `ax/node.ts`'s comparer no longer treats "absent" and "empty string" as
 *    the same string: `normaliseForCompare` maps `undefined` to a private
 *    sentinel that cannot equal any stringified value, so even a hand-built
 *    expectation that bypasses the schema cannot pass vacuously here.
 */

function statelessCheckbox(): AccessibleNode {
  return {
    role: 'checkbox',
    name: 'Subscribe',
    states: {}, // no `checked` key at all — the state was never observed
    source: 'aria-snapshot',
    capabilities: ARIA_SNAPSHOT_CAPABILITIES,
  };
}

function checkedCheckbox(checked: boolean): AccessibleNode {
  // Sourced from CDP, not the aria-snapshot: the snapshot renders a state
  // only when it is true and so cannot distinguish `false` from absent (by
  // design — see ax/node.ts's `want === false || want === 'false'` branch),
  // which would make a "real mismatch" test here collide with that unrelated,
  // intentional abstention instead of exercising the comparer this change
  // touched.
  return {
    role: 'checkbox',
    name: 'Subscribe',
    states: { checked },
    source: 'cdp-ax-tree',
    capabilities: CDP_CAPABILITIES,
  };
}

function valuelessSlider(): AccessibleNode {
  return {
    role: 'slider',
    name: 'Volume',
    states: {},
    source: 'cdp-ax-tree',
    capabilities: CDP_CAPABILITIES,
  };
}

describe('the comparer no longer passes an empty-string expectation vacuously', () => {
  it('state: { checked: "" } against a checkbox with no checked state at all no longer PASSES', () => {
    // Constructed with `as never` on purpose: the schema now refuses this
    // shape, so the only way to reach the comparer with it is to bypass
    // validation the way the eval harness and this package's own tests
    // sometimes do (see round3-regressions.test.ts). Defence in depth must
    // hold even then.
    const result = evaluateExpectation(
      { role: 'checkbox', state: { checked: '' } } as never,
      statelessCheckbox(),
    );
    expect(result.status).not.toBe('pass');
  });

  it('value: "" against a node with no value at all no longer PASSES', () => {
    const result = evaluateExpectation({ role: 'slider', value: '' } as never, valuelessSlider());
    expect(result.status).not.toBe('pass');
  });

  it('a real state match still passes', () => {
    const result = evaluateExpectation(
      { role: 'checkbox', state: { checked: 'true' } },
      checkedCheckbox(true),
    );
    expect(result.status).toBe('pass');
  });

  it('a real state mismatch still fails', () => {
    const result = evaluateExpectation(
      { role: 'checkbox', state: { checked: 'false' } },
      checkedCheckbox(true),
    );
    expect(result.status).toBe('fail');
  });
});
