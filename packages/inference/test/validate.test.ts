import { describe, it, expect } from 'vitest';
import {
  ClassificationSession,
  MAX_ATTEMPTS,
  looksLikeSelector,
  refusalPrediction,
  validateAnswer,
} from '../src/validate.js';

const ok = (raw: unknown) => {
  const r = validateAnswer(raw);
  if (!r.ok) throw new Error(`expected ok, got refusal: ${r.reason}`);
  return r.prediction;
};
const refused = (raw: unknown) => {
  const r = validateAnswer(raw);
  if (r.ok) throw new Error('expected a refusal');
  return r;
};

describe('the membership test', () => {
  it('accepts a catalogue key with valid params', () => {
    const p = ok({
      key: 'pattern:composite-arrow-traversal',
      params: { composite: 'the main navigation' },
      requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false,
      reason: null,
    });
    expect(p.key).toBe('pattern:composite-arrow-traversal');
    expect(p.params).toEqual({ composite: 'the main navigation' });
    expect(p.abstained).toBe(false);
    expect(p.reason).toBeNull();
  });

  it('refuses a key outside the catalogue, and does NOT re-ask', () => {
    // The whole point. MCP tool input schemas are descriptive — nothing checks
    // the model's answer before it reaches here — and re-prompting until the key
    // lands inside the list is how abstention becomes compliance.
    const r = refused({ key: 'act:deadbeef', params: {}, requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false, reason: null });
    expect(r.refusal.kind).toBe('unknown-key');
    expect(r.retryable).toBe(false);
  });

  it('refuses a real ACT rule that has no template', () => {
    // 6a7281 exists in ACT and is in KNOWN_ENGINE_GAPS. A model that knows ACT
    // will reach for it; the honest answer was abstain:no-key.
    const r = refused({ key: 'act:6a7281', params: {}, requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false, reason: null });
    expect(r.refusal.kind).toBe('unknown-key');
  });

  it('refuses an invented pattern key even when it names a real G6 scenario', () => {
    const r = refused({ key: 'pattern:focus-returns-to-invoker', params: {}, requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false, reason: null });
    expect(r.refusal.kind).toBe('unknown-key');
    expect(r.retryable).toBe(false);
  });

  it('never converts an out-of-catalogue key into an abstention the model did not make', () => {
    const r = refused({ key: 'act:deadbeef', params: {}, requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false, reason: null });
    const p = refusalPrediction(r);
    expect(p.abstentionCode).toBe('refused');
    expect(p.abstainKey).toBeNull();
    expect(p.reason).toMatch(/^refused:/);
  });
});

describe('abstention keys are first-class answers', () => {
  it('accepts each one with a reason and prefixes the code', () => {
    for (const key of ['abstain:no-key', 'abstain:too-vague', 'abstain:ambiguous']) {
      const p = ok({ key, params: {}, requirements: [], abstained: true, reason: 'the ticket describes a live region' });
      expect(p.key).toBeNull();
      expect(p.abstained).toBe(true);
      expect(p.abstainKey).toBe(key);
      expect(p.reason).toMatch(new RegExp(`^${key.slice('abstain:'.length)}: `));
    }
  });

  it('refuses an abstention with no reason — an escalation nobody can act on', () => {
    const r = refused({ key: 'abstain:no-key', params: {}, requirements: [], abstained: true, reason: '' });
    expect(r.refusal.kind).toBe('missing-reason');
    expect(r.retryable).toBe(false);
  });

  it('refuses "abstained: true" with no abstention key — the three go to three people', () => {
    const r = refused({ key: null, params: {}, requirements: [], abstained: true, reason: 'not sure' });
    expect(r.reason).toMatch(/three different people/);
  });

  it('refuses a contradictory envelope in either direction', () => {
    expect(refused({ key: 'abstain:no-key', params: {}, requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false, reason: 'x' }).refusal.kind).toBe('malformed');
    expect(refused({ key: 'act:97a4e1', params: {}, requirements: [], abstained: true, reason: 'x' }).refusal.kind).toBe('malformed');
  });
});

describe('params are prose, not selectors', () => {
  it('detects selector shapes and leaves ordinary prose alone', () => {
    for (const sel of ['#t5110-nav', '.record-title', '[data-testid="add"]', '#t4569 button.add', 'nav > li', 'button:first-child', 'div.card']) {
      expect(looksLikeSelector(sel), sel).toBe(true);
    }
    for (const prose of ['the main navigation', 'the Add Activity button', 'the record title container', 'the skip to main content link', 'the search results list']) {
      expect(looksLikeSelector(prose), prose).toBe(false);
    }
  });

  // A combinator surrounded by English words is prose. This mattered on the
  // very first ticket: DMSMVR-4569 IS the "+" button ticket, the prompt tells
  // the model to use the ticket's own words, and `\s[>~+]\s` refused the result
  // terminally with no retry. The asymmetry is the reason the rule is written
  // to be reluctant — refusing valid prose ends the classification, whereas
  // letting a selector through only means the resolver fails to match it and
  // escalates at step 2.
  it('does not read a combinator between English words as a selector', () => {
    for (const prose of [
      'the + button on the Notes card',
      '+ button in the card header',
      'the Notes > Tasks breadcrumb',
      'the Restore + Archive toolbar actions',
    ]) {
      expect(looksLikeSelector(prose), prose).toBe(false);
    }
  });

  it('still catches a combinator between selector-shaped tokens', () => {
    // A sigil on either side, or a real tag name on both.
    for (const sel of ['ul.items > li', '#main + .side', 'div > span', 'nav > li', '> .item', 'section#main ~ aside']) {
      expect(looksLikeSelector(sel), sel).toBe(true);
    }
  });

  it('refuses a selector-shaped param but preserves the key for scoring', () => {
    // PHASE3 §3 scores key and params separately and calls the key the
    // load-bearing number, so a bad slot must not discard a correct key.
    const r = refused({
      key: 'pattern:composite-arrow-traversal',
      params: { composite: '#t5110-nav' },
      requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false,
      reason: null,
    });
    expect(r.refusal.kind).toBe('selector-shaped-param');
    expect(r.retryable).toBe(false);
    expect(r.classified?.key).toBe('pattern:composite-arrow-traversal');
  });

  it('refuses a slot the key does not define', () => {
    const r = refused({
      key: 'pattern:pointer-activation-reaches-target',
      params: { composite: 'the menu' },
      requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false,
      reason: null,
    });
    expect(r.refusal.kind).toBe('unknown-param');
  });

  it('refuses a missing required param, and says which slot and what it wanted', () => {
    const r = refused({
      key: 'pattern:focus-moves-into-region-on-open',
      params: { trigger: 'the Save button' },
      requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false,
      reason: null,
    });
    expect(r.refusal.kind).toBe('missing-required-param');
    expect(r.reason).toMatch(/region/);
    expect(r.classified?.params).toEqual({ trigger: 'the Save button' });
  });

  it('accepts a number for the one numeric slot rather than spending the retry on punctuation', () => {
    const p = ok({
      key: 'pattern:generic-wrapper-has-no-aria-label',
      params: { selector: 'the record title container', count: 4 },
      requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false,
      reason: null,
    });
    expect(p.params).toEqual({ selector: 'the record title container', count: '4' });
  });

  it('accepts a key whose optional slots are unfilled', () => {
    const p = ok({ key: 'act:97a4e1', params: {}, requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false, reason: null });
    expect(p.params).toEqual({});
  });

  /**
   * DMSMVR-4996. The classifier named the right key and left `count` empty —
   * which is what the catalogue tells it to do, because no reporter writes
   * "there are exactly two wrapper divs". This refusal turned that correct
   * answer into an abstention, and the ticket was never run.
   *
   * The value was always obtainable one step later: `runner/src/resolve.ts`
   * counts the resolved selector on the baseline page. The defect was that the
   * classify path refused before step 2 could ask — and it stayed invisible
   * because neither eval harness calls `validateAnswer`, so this key runs green
   * in phase 5 through the one route that skips the check.
   */
  it('accepts the DMSMVR-4996 shape: a required slot only the page can answer, left unfilled', () => {
    const p = ok({
      key: 'pattern:generic-wrapper-has-no-aria-label',
      params: { selector: 'the record title container' },
      requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false,
      reason: null,
    });
    expect(p.abstained).toBe(false);
    expect(p.params).toEqual({ selector: 'the record title container' });
  });

  it('still refuses when a slot the page CANNOT answer is unfilled', () => {
    // The floor this must not lower: `selector` is prose only the ticket can
    // supply, so an empty one is still an abstention, on the same key.
    const r = refused({
      key: 'pattern:generic-wrapper-has-no-aria-label',
      params: { count: '2' },
      requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false,
      reason: null,
    });
    expect(r.refusal.kind).toBe('missing-required-param');
    expect(r.reason).toMatch(/selector/);
  });
});

describe('envelope handling', () => {
  it('reads a JSON string and one code fence', () => {
    const raw = '```json\n{"key":"act:97a4e1","params":{},"requirements":[{"quote":"fixture ticket outcome","covered":true}], "abstained":false,"reason":null}\n```';
    expect(ok(raw).key).toBe('act:97a4e1');
  });

  it('does not hunt for an object inside prose', () => {
    // The point where a "helpful" parser starts inventing answers.
    const r = refused('Sure! Here is my answer: {"key":"act:97a4e1","params":{},"requirements":[{"quote":"fixture ticket outcome","covered":true}], "abstained":false,"reason":null}');
    expect(r.refusal.kind).toBe('malformed');
    expect(r.retryable).toBe(true);
  });

  it('refuses wrong types rather than coercing them', () => {
    expect(refused({ key: 'act:97a4e1', params: {}, abstained: 'false', reason: null }).refusal.kind).toBe('malformed');
    expect(refused({ key: ['act:97a4e1'], params: {}, requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false, reason: null }).refusal.kind).toBe('malformed');
    expect(refused({ key: 'act:97a4e1', params: [], requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false, reason: null }).refusal.kind).toBe('malformed');
    // A DECLARED slot carrying the wrong type, so the refusal isolates the type
    // check. An undeclared slot refuses too, but as `unknown-param` — see below.
    expect(refused({ key: 'act:97a4e1', params: { target: true }, requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false, reason: null }).refusal.kind).toBe('malformed');
    expect(refused({ key: 'act:97a4e1', params: { target: { a: 1 } }, requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false, reason: null }).refusal.kind).toBe('malformed');
  });
});

describe('the retry budget', () => {
  it('is two, and only an unreadable envelope buys the second', () => {
    expect(MAX_ATTEMPTS).toBe(2);
    const s = new ClassificationSession('T-1');
    const first = s.submit('not json at all');
    expect(first.status).toBe('retry');
    expect(first.retryInstruction).toMatch(/Do not reconsider the classification/);
    // The retry text must not restate the key list — that is the enum loop.
    expect(first.retryInstruction).not.toMatch(/act:|pattern:/);
    expect(first.retryInstruction).toMatch(/keep it/);
  });

  it('recovers the same answer through one reformat', () => {
    const s = new ClassificationSession('T-1');
    expect(s.submit('nonsense').status).toBe('retry');
    const second = s.submit({ key: 'abstain:no-key', params: {}, requirements: [], abstained: true, reason: 'live region, no key' });
    expect(second.status).toBe('accepted');
    expect(second.prediction!.abstainKey).toBe('abstain:no-key');
  });

  it('escalates rather than asking a third time', () => {
    const s = new ClassificationSession('T-1');
    s.submit('nonsense');
    const out = s.submit('still nonsense');
    expect(out.status).toBe('escalate');
    expect(out.refusal!.kind).toBe('retry-budget-exhausted');
    expect(out.prediction!.abstentionCode).toBe('refused');
    expect(s.closed).toBe(true);
  });

  it('never re-asks a rejected KEY — one refusal and the session closes', () => {
    const s = new ClassificationSession('T-1');
    const out = s.submit({ key: 'act:not-a-rule', params: {}, requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false, reason: null });
    expect(out.status).toBe('escalate');
    expect(s.attempts).toBe(1);
    expect(s.closed).toBe(true);
  });

  it('does not accept a late answer after the session closed', () => {
    const s = new ClassificationSession('T-1');
    s.submit({ key: 'act:not-a-rule', params: {}, requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false, reason: null });
    const late = s.submit({ key: 'act:97a4e1', params: {}, requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false, reason: null });
    expect(late.status).toBe('escalate');
    expect(late.prediction).toBeUndefined();
  });

  it('closes on success too, so one ticket cannot be classified twice', () => {
    const s = new ClassificationSession('T-1');
    expect(s.submit({ key: 'act:97a4e1', params: {}, requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false, reason: null }).status).toBe('accepted');
    expect(s.submit({ key: 'act:c487ae', params: {}, requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false, reason: null }).status).toBe('escalate');
  });
});

describe('the output contract', () => {
  it('carries the four contract fields with key null exactly when abstaining', () => {
    const emitted = ok({ key: 'act:97a4e1', params: {}, requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false, reason: null });
    expect(Object.keys(emitted)).toEqual(expect.arrayContaining(['key', 'params', 'abstained', 'reason']));
    expect(emitted.key).not.toBeNull();

    const abstained = ok({ key: 'abstain:ambiguous', params: {}, requirements: [], abstained: true, reason: 'two candidates' });
    expect(abstained.key).toBeNull();
    expect(abstained.abstained).toBe(true);
    expect(typeof abstained.reason).toBe('string');
  });

  it('serialises to JSON with no undefined holes', () => {
    const p = ok({ key: 'act:97a4e1', params: { target: 'the Add button' }, requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false, reason: null });
    expect(JSON.parse(JSON.stringify(p))).toMatchObject({
      key: 'act:97a4e1',
      params: { target: 'the Add button' },
      requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false,
      reason: null,
    });
  });
});

describe('ticket requirement scope is mandatory', () => {
  const answer = { key: 'act:97a4e1', params: {}, abstained: false, reason: null };
  it('rejects an omitted requirements array before accepting a valid key', () => {
    expect(validateAnswer(answer)).toMatchObject({ ok: false, refusal: { kind: 'malformed' } });
  });
  it('rejects empty coverage and a key covering no listed outcome', () => {
    expect(validateAnswer({ ...answer, requirements: [] })).toMatchObject({ ok: false, refusal: { kind: 'coverage-missing' }, retryable: false });
    expect(validateAnswer({ ...answer, requirements: [{ quote: 'other requested property', covered: false }] })).toMatchObject({ ok: false, refusal: { kind: 'coverage-contradiction' } });
  });
  it('preserves uncovered outcomes instead of treating coverage assessment as verification', () => {
    const result = validateAnswer({ ...answer, requirements: [{ quote: 'control has accessible name', covered: true }, { quote: 'cursor returns after Escape', covered: false }] });
    expect(result.ok && result.prediction.uncoveredRequirements).toEqual(['cursor returns after Escape']);
  });
});
