import { describe, it, expect } from 'vitest';
import {
  CODEMOD_REFUSAL_KINDS,
  REFUSAL_CAUSES,
  codemodDispositionOf,
  dispositionOf,
  dispositionOfCause,
  dispositionOfRenderedRefusal,
  isAnyRefusalCause,
  isRefusalDisposition,
  parseCodemodRefusalKind,
  parseRefusalCause,
} from '../src/index.js';

/**
 * The refusal disposition table, attacked from the two directions that broke it.
 *
 * 1. **The parser accepted prototype keys.** `candidate in REFUSAL_DISPOSITION`
 *    walks the prototype chain and `constructor` matches `[a-z-]+`, so a refusal
 *    reason of `[constructor] …` returned `Object` from a function typed
 *    `… | null`. `JSON.stringify` drops function-valued keys, so the escalation's
 *    evidence block then carried **no** `disposition` key at all: byte-identical
 *    to a build with no disposition field.
 * 2. **Two vocabularies write into one string.** codemod's runner adapter renders
 *    `[kind] reason` and fix-agent's `renderRefusal` renders `[cause] prose` into
 *    the same `reason` field. The intersection is empty today and nothing pinned
 *    it, so the day one namespace grew a token the other already had, a refusal
 *    would be attributed to the wrong author.
 */

/**
 * Keys every object inherits.
 *
 * Measured: **`constructor` is the only one the bracket pattern can even reach**,
 * because `[a-z-]+` rejects the capital in `toString`, `valueOf` and the rest. So
 * `constructor` is the assertion that would have failed before the fix, and the
 * others are here to keep failing if the character class is ever widened.
 */
const PROTOTYPE_KEYS = [
  'constructor',
  'toString',
  'valueOf',
  'hasOwnProperty',
  'isPrototypeOf',
  'propertyIsEnumerable',
  'toLocaleString',
] as const;

const LEXICALLY_ELIGIBLE = PROTOTYPE_KEYS.filter((k) => /^[a-z-]+$/.test(k));

describe('the two namespaces', () => {
  it('are the sizes the two packages publish', () => {
    expect(REFUSAL_CAUSES.length).toBe(16);
    expect(CODEMOD_REFUSAL_KINDS.length).toBe(12);
  });

  it('are disjoint, so one bracketed token has exactly one author', () => {
    const shared = REFUSAL_CAUSES.filter((c) => (CODEMOD_REFUSAL_KINDS as readonly string[]).includes(c));
    expect(shared).toEqual([]);
    // The guard is only worth anything if it can see an overlap at all: the same
    // computation over a namespace that deliberately overlaps must report it.
    const overlapping = [...CODEMOD_REFUSAL_KINDS, 'patch-empty'].filter((k) =>
      (REFUSAL_CAUSES as readonly string[]).includes(k),
    );
    expect(overlapping).toEqual(['patch-empty']);
  });

  it('classify every member, both namespaces, no gaps', () => {
    for (const cause of REFUSAL_CAUSES) expect(isRefusalDisposition(dispositionOf(cause))).toBe(true);
    for (const kind of CODEMOD_REFUSAL_KINDS) {
      expect(isRefusalDisposition(codemodDispositionOf(kind))).toBe(true);
    }
  });

  it('splits the model causes the way the ticket/infrastructure distinction reads', () => {
    expect(dispositionOf('model-unavailable')).toBe('infrastructure');
    expect(dispositionOf('provider-unresolved')).toBe('infrastructure');
    expect(dispositionOf('model-timeout')).toBe('infrastructure');
    expect(dispositionOf('patch-empty')).toBe('ticket');
    expect(dispositionOf('patch-out-of-scope')).toBe('ticket');
  });

  it('splits codemod: a caller/host fault is infrastructure, a read-the-source no is the ticket', () => {
    expect(codemodDispositionOf('unknown-codemod')).toBe('infrastructure');
    expect(codemodDispositionOf('missing-param')).toBe('infrastructure');
    expect(codemodDispositionOf('spec-tampered')).toBe('infrastructure');
    expect(codemodDispositionOf('io-error')).toBe('infrastructure');
    expect(codemodDispositionOf('existing-behaviour')).toBe('ticket');
    expect(codemodDispositionOf('target-not-found')).toBe('ticket');
    expect(codemodDispositionOf('signal-missing')).toBe('ticket');
  });
});

describe('parsing a rendered refusal', () => {
  it('round-trips every token each namespace publishes', () => {
    for (const cause of REFUSAL_CAUSES) {
      expect(parseRefusalCause(`[${cause}] some prose`)).toBe(cause);
      expect(dispositionOfRenderedRefusal(`[${cause}] some prose`)).toBe(dispositionOf(cause));
    }
    for (const kind of CODEMOD_REFUSAL_KINDS) {
      expect(parseCodemodRefusalKind(`[${kind}] some prose\n  evidence`)).toBe(kind);
      expect(dispositionOfRenderedRefusal(`[${kind}] some prose`)).toBe(codemodDispositionOf(kind));
    }
  });

  it('keeps each parser inside its own namespace', () => {
    expect(parseRefusalCause('[existing-behaviour] already binds keydown')).toBeNull();
    expect(parseCodemodRefusalKind('[model-unavailable] not on PATH')).toBeNull();
  });

  it('tolerates the leading whitespace a composed reason carries', () => {
    expect(parseRefusalCause('  [patch-empty] the model declined')).toBe('patch-empty');
  });

  it('returns null for a string neither package wrote', () => {
    expect(parseRefusalCause('no codemod covers this rule')).toBeNull();
    expect(parseRefusalCause('[not-a-cause] something else')).toBeNull();
    expect(parseRefusalCause('codemod refused, then model:cursor-agent refused.')).toBeNull();
    expect(parseRefusalCause('')).toBeNull();
    // `eval/phase5/fixer.mjs` renders `kind: reason`, with no bracket. Nothing
    // classifies it, and claiming otherwise would attribute it by guess.
    expect(dispositionOfRenderedRefusal('existing-behaviour: #t5192-nav already binds keydown')).toBeNull();
  });

  it('never lets an inherited property become a cause or a disposition', () => {
    // Pinned so a widened character class shows up as a *new* live key here
    // rather than as a silently re-opened defect.
    expect(LEXICALLY_ELIGIBLE).toEqual(['constructor']);
    for (const key of PROTOTYPE_KEYS) {
      const rendered = `[${key}] a refusal whose bracket is an Object.prototype member`;
      expect(parseRefusalCause(rendered)).toBeNull();
      expect(parseCodemodRefusalKind(rendered)).toBeNull();

      const disposition = dispositionOfRenderedRefusal(rendered);
      expect(disposition).toBeNull();
      // The reproduction was a *function* in this position, which survives every
      // `!== 'infrastructure'` test and then vanishes from JSON.
      expect(typeof disposition).not.toBe('function');
      expect(JSON.stringify({ disposition })).toBe('{"disposition":null}');
    }
    // `__proto__` does not match `[a-z-]+` (underscores), so it cannot reach the
    // lookup at all. Asserted so a widened character class shows up here.
    expect(parseRefusalCause('[__proto__] a refusal naming the prototype itself')).toBeNull();
    expect(dispositionOfRenderedRefusal('[__proto__] a refusal naming the prototype itself')).toBeNull();
  });

  it('rejects a non-member for isRefusalDisposition, including the old Object', () => {
    expect(isRefusalDisposition('infrastructure')).toBe(true);
    expect(isRefusalDisposition('ticket')).toBe(true);
    expect(isRefusalDisposition(null)).toBe(false);
    expect(isRefusalDisposition(undefined)).toBe(false);
    expect(isRefusalDisposition(Object)).toBe(false);
    expect(isRefusalDisposition('Ticket')).toBe(false);
  });
});

describe('dispositionOfCause — the structured-field route, Bug 1 (2026-08-15)', () => {
  it('classifies a bare token from either namespace, no brackets involved', () => {
    for (const cause of REFUSAL_CAUSES) expect(dispositionOfCause(cause)).toBe(dispositionOf(cause));
    for (const kind of CODEMOD_REFUSAL_KINDS) expect(dispositionOfCause(kind)).toBe(codemodDispositionOf(kind));
  });

  it('agrees with the rendered-string route for every real token', () => {
    // The two routes read the same underlying map; this pins that they cannot
    // drift into disagreeing about a real member.
    for (const cause of REFUSAL_CAUSES) {
      expect(dispositionOfCause(cause)).toBe(dispositionOfRenderedRefusal(`[${cause}] prose`));
    }
  });

  it('returns null rather than guessing for a token neither map publishes', () => {
    expect(dispositionOfCause('not-a-real-cause')).toBeNull();
    expect(dispositionOfCause('')).toBeNull();
    expect(dispositionOfCause('constructor')).toBeNull();
  });

  it('is exactly what changed: a colon-joined, unbracketed reason now classifies via the field', () => {
    // The DMSMVR-5192 shape `eval/phase5/fixer.mjs` renders: the prose route
    // finds no bracket and returns null (pinned above), but a producer that
    // also attaches the token as a value gets a real disposition.
    const rendered = 'existing-behaviour: #t5192-nav already binds keydown';
    expect(dispositionOfRenderedRefusal(rendered)).toBeNull();
    expect(dispositionOfCause('existing-behaviour')).toBe('ticket');
  });
});

describe('isAnyRefusalCause', () => {
  it('accepts every member of both namespaces', () => {
    for (const cause of REFUSAL_CAUSES) expect(isAnyRefusalCause(cause)).toBe(true);
    for (const kind of CODEMOD_REFUSAL_KINDS) expect(isAnyRefusalCause(kind)).toBe(true);
  });

  it('rejects anything else, including an inherited key', () => {
    expect(isAnyRefusalCause('not-a-real-cause')).toBe(false);
    expect(isAnyRefusalCause('constructor')).toBe(false);
    expect(isAnyRefusalCause(undefined)).toBe(false);
    expect(isAnyRefusalCause(null)).toBe(false);
    expect(isAnyRefusalCause(42)).toBe(false);
  });
});
