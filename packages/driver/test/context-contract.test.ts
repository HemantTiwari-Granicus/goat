import { describe, expect, it } from 'vitest';
import {
  NonSerializableSlotError,
  STAGE_CONTRACTS,
  SlotNotReadyError,
  projectStageView,
  putSlot,
  type SlotStore,
} from '../src/index.js';

/**
 * These tests demonstrate the *failure* case: a caller who tries to reach
 * outside a stage's contract, and cannot. A contract enforced by a comment above
 * a function that still receives the whole state object would pass a code review
 * and defend nothing — so every assertion here is an attempted bypass.
 */

function fullStore(): SlotStore {
  const store: SlotStore = {};
  putSlot(store, 'ticket', { key: 'MOS-1917' });
  putSlot(store, 'catalogue', { rules: ['97a4e1'] });
  putSlot(store, 'triageOutcome', { classified: true });
  putSlot(store, 'brief', { markdown: '# brief' });
  putSlot(store, 'spec', { specId: 'abc' });
  putSlot(store, 'failingAssertions', [{ assertionId: 'nameNotEmpty' }]);
  putSlot(store, 'diff', '--- a\n+++ b\n');
  putSlot(store, 'charter', 'refute, do not assess');
  putSlot(store, 'refutation', { findings: [], raw: '' });
  putSlot(store, 'diffStat', ' 1 file changed');
  putSlot(store, 'gateExitCodes', [{ gate: 'build', exitCode: 0 }]);
  putSlot(store, 'batchHistory', { secret: 'NOBODY-SEES-THE-BATCH-HISTORY', tickets: ['MOS-1850'] });
  return store;
}

describe('stage contracts — the per-role reads of TICKET-CALIBRATION §9', () => {
  it('gives each role exactly the slots the document names', () => {
    expect(STAGE_CONTRACTS.triage).toEqual(['ticket', 'catalogue']);
    expect(STAGE_CONTRACTS.fixer).toEqual(['brief', 'spec', 'failingAssertions']);
    expect(STAGE_CONTRACTS.refuter).toEqual(['diff', 'charter']);
    expect(STAGE_CONTRACTS.adjudicator).toEqual(['refutation', 'diffStat', 'gateExitCodes']);
  });

  it('lists batchHistory in no contract — nobody sees the batch history', () => {
    for (const [role, slots] of Object.entries(STAGE_CONTRACTS)) {
      expect((slots as readonly string[]).includes('batchHistory'), role).toBe(false);
    }
  });
});

describe('a stage cannot reach data outside its contract', () => {
  it('the view simply does not contain the other slots — by any reflection route', () => {
    const store = fullStore();
    const view = projectStageView('fixer', store);
    const asAny = view as unknown as Record<string, unknown>;

    // The obvious attempt.
    expect(asAny['batchHistory']).toBeUndefined();
    expect(asAny['ticket']).toBeUndefined();
    expect(asAny['diff']).toBeUndefined();

    // Reflection: there is nothing hidden behind a guard, because there is
    // nothing there at all.
    expect(Object.keys(view).sort()).toEqual(['brief', 'failingAssertions', 'spec']);
    expect(Object.getOwnPropertyNames(view).sort()).toEqual(['brief', 'failingAssertions', 'spec']);
    expect(Reflect.ownKeys(view)).toHaveLength(3);
    expect(Object.getOwnPropertySymbols(view)).toHaveLength(0);
    expect(JSON.stringify(view)).not.toContain('NOBODY-SEES-THE-BATCH-HISTORY');
  });

  it('has a null prototype, so there is no chain to climb and no __proto__ to ride', () => {
    const view = projectStageView('refuter', fullStore());
    expect(Object.getPrototypeOf(view)).toBeNull();
    expect((view as unknown as Record<string, unknown>)['__proto__']).toBeUndefined();
    expect('toString' in (view as object)).toBe(false);
  });

  it('is frozen: a caller cannot widen the view by writing to it', () => {
    const view = projectStageView('refuter', fullStore());
    expect(() => {
      (view as unknown as Record<string, unknown>)['batchHistory'] = 'smuggled';
    }).toThrow(TypeError);
    expect(() => Object.defineProperty(view, 'batchHistory', { value: 'smuggled' })).toThrow(TypeError);
    expect((view as unknown as Record<string, unknown>)['batchHistory']).toBeUndefined();
  });

  it('is frozen all the way down — nested data cannot be edited either', () => {
    const store = fullStore();
    const view = projectStageView('fixer', store);
    const failing = view.failingAssertions as unknown as Record<string, unknown>[];
    expect(Object.isFrozen(failing)).toBe(true);
    expect(() => {
      failing.push({ smuggled: true });
    }).toThrow(TypeError);
  });

  it('shares no object identity with the store — a stage holds a copy, not a handle', () => {
    const store = fullStore();
    const view = projectStageView('fixer', store);
    expect(view.spec).not.toBe(store.spec);
    expect(view.failingAssertions).not.toBe(store.failingAssertions);
    expect(view.spec).toEqual(store.spec);

    // Mutating the store afterwards does not change a view already handed out,
    // and there is no path from the view back to the store.
    putSlot(store, 'spec', { specId: 'changed' });
    expect((view.spec as Record<string, unknown>)['specId']).toBe('abc');
  });

  it('refuses to carry a live reference through a slot — the only smuggling route', () => {
    // The interesting bypass: put something in a slot that closes over the whole
    // run. `cloneJson` rejects it at the point it is written.
    const store = fullStore();
    const secret = { everything: 'the entire run state' };
    expect(() => putSlot(store, 'brief', { leak: () => secret })).toThrow(NonSerializableSlotError);
    expect(() => putSlot(store, 'brief', { leak: new Map([['k', 'v']]) })).toThrow(NonSerializableSlotError);
    expect(() =>
      putSlot(store, 'brief', Object.defineProperty({}, 'leak', { get: () => secret, enumerable: true })),
    ).toThrow(NonSerializableSlotError);
    // …and the slot is unchanged, so a failed smuggle is not a partial one.
    expect((store.brief as Record<string, unknown>)['markdown']).toBe('# brief');
  });

  it('names the path of the offending value, so the leak is locatable', () => {
    const store: SlotStore = {};
    try {
      putSlot(store, 'spec', { a: { b: [1, () => 0] } });
      expect.unreachable('should have thrown');
    } catch (err) {
      expect(err).toBeInstanceOf(NonSerializableSlotError);
      expect((err as NonSerializableSlotError).path).toBe('slot.spec.a.b[1]');
      expect((err as NonSerializableSlotError).typeName).toBe('function');
    }
  });

  it('refuses to project a stage whose inputs do not exist yet', () => {
    const store: SlotStore = {};
    putSlot(store, 'ticket', { key: 'X' });
    expect(() => projectStageView('triage', store)).toThrow(SlotNotReadyError);
    expect(() => projectStageView('fixer', store)).toThrow(SlotNotReadyError);
  });

  it('the adjudicator sees the packet’s three slots and nothing else — not the diff', () => {
    const view = projectStageView('adjudicator', fullStore());
    expect(Object.keys(view).sort()).toEqual(['diffStat', 'gateExitCodes', 'refutation']);
    // CURSOR-PLAYBOOK §6: adjudicate by reading the refutation and the diff-stat,
    // never the diff.
    expect((view as unknown as Record<string, unknown>)['diff']).toBeUndefined();
  });
});
