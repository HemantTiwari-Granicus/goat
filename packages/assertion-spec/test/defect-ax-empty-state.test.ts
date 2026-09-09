import { describe, it, expect } from 'vitest';
import {
  parseSpec,
  withSpecId,
  SpecValidationError,
  type AssertionSpec,
  type AxExpectation,
} from '../src/index.js';

/**
 * Measured 2026-09-09: the comparer in `@wcag-bot/a11y-verify`'s `ax/node.ts`
 * stringified an ABSENT state/value and an EMPTY-STRING expectation to the
 * same `''`, so `state: { checked: '' }` against a node with no `checked`
 * state at all — and `value: ''` against a node with no value at all — both
 * PASSED vacuously. `needsCdp` does not route the state case to a second
 * look: a key already inside `ARIA_SNAPSHOT_STATES` with a non-`false` `want`
 * stays on the aria-snapshot path.
 *
 * This is the same shape `namePattern` matching `''` already gets rejected
 * for, just for `state` and `value`. Rejecting it here, at the schema
 * boundary, is the primary fix; `ax/node.ts`'s comparer is additionally
 * hardened as defence in depth (see `packages/a11y-verify/test/defect-ax-empty-state.test.ts`).
 */

const base: Omit<AssertionSpec, 'specId'> = {
  specVersion: 1,
  ticket: {
    key: 'EMPTY-1',
    url: 'https://tracker.example.com/EMPTY-1',
    title: 'checkbox state',
    body: '',
  },
  criterion: { wcagSc: '4.1.2', level: 'A' },
  substrate: {
    kind: 'component',
    harnessUrl: 'http://localhost:6006/iframe.html?id=checkbox--default',
    component: 'Checkbox',
    fixture: 'default',
  },
  target: { selector: 'input[type=checkbox]' },
  assertions: [{ kind: 'ax-node', id: 'a1', selector: 'input', expect: { role: 'checkbox', state: { checked: 'true' } } }],
  scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 60 },
};

const withExpect = (expect: AxExpectation) =>
  withSpecId({
    ...base,
    assertions: [{ kind: 'ax-node', id: 'a1', selector: 'input', expect }],
  });

describe('state/value expectations must not carry an empty string', () => {
  it('accepts a real state value', () => {
    expect(() => parseSpec(withExpect({ role: 'checkbox', state: { checked: 'true' } }))).not.toThrow();
  });

  it('accepts a real value', () => {
    expect(() => parseSpec(withExpect({ role: 'slider', value: '50' }))).not.toThrow();
  });

  it('rejects an empty-string state value — it stringifies the same as "absent"', () => {
    expect(() => parseSpec(withExpect({ role: 'checkbox', state: { checked: '' } }))).toThrow(
      SpecValidationError,
    );
    expect(() => parseSpec(withExpect({ role: 'checkbox', state: { checked: '' } }))).toThrow(
      /empty string/,
    );
  });

  it('rejects an empty-string state value on a key outside ARIA_SNAPSHOT_STATES too', () => {
    // The shape the docblock at ax/node.ts:41 already named (`haspopup`) —
    // confirming the schema guard is not keyed to any particular state name.
    expect(() => parseSpec(withExpect({ role: 'button', state: { haspopup: '' } }))).toThrow(
      /empty string/,
    );
  });

  it('rejects an empty-string value', () => {
    expect(() => parseSpec(withExpect({ role: 'slider', value: '' }))).toThrow(SpecValidationError);
    expect(() => parseSpec(withExpect({ role: 'slider', value: '' }))).toThrow(/empty string/);
  });

  it('still accepts an empty state OBJECT ({}) — that vacuous shape is caught elsewhere, at the gate', () => {
    // See round3-regressions.test.ts: "abstains on an empty state object,
    // which the schema accepts" — this guard is about an empty-string VALUE
    // for a present key, a different hole from an empty state object.
    expect(() => parseSpec(withExpect({ role: 'checkbox', state: {} }))).not.toThrow();
  });
});
