import { describe, it, expect } from 'vitest';
import { readFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { listPatterns } from '@wcag-bot/gate0';
import { CATALOGUE, getEntry, knownParams } from '../src/catalogue.js';
import { validateAnswer } from '../src/validate.js';

/**
 * The instrument must speak the vocabulary the ground truth is written in.
 *
 * `eval/phase3/labels.json` is the frozen held-out set for Phase 3b, and
 * `score.mjs` reads a prediction's params **by the label's slot name**
 * (`score.mjs:227-229`: `predicted: pred[slot] ?? null`). So a slot the
 * catalogue calls `element` and the labels call `target` is not a cosmetic
 * disagreement: the scorer looks up a key that is not there, records the slot as
 * unfilled, and marks a **correct** answer wrong. That is defect D8 — measured
 * on DMSMVR-4569, where both the Phase-3 model arm and the Cursor arm returned
 * the catalogue's own name and were scored as having filled nothing.
 *
 * The failure is silent in exactly the way this repo keeps rediscovering: the
 * arms were right, the labels were right, and the number in between was wrong
 * with every test green. `catalogue.test.ts` already pins the catalogue against
 * Gate 0 in both directions — but nothing in the repo had ever compared either
 * of them against the file the measurement is actually scored with, which is
 * how the drift survived a whole phase.
 *
 * So this file is the missing edge of that triangle: catalogue ↔ labels, plus
 * labels ↔ Gate 0, so no two corners can agree while the third dissents.
 *
 * **Direction of repair.** If this file goes red, the catalogue is the side that
 * moves. `labels.json` is held out and frozen (`"frozen": true`); editing it to
 * match what the shipped code — or worse, what an arm — happened to say is how a
 * held-out set stops being held out. A label may only change on an argument from
 * the ticket text and the human diff.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const LABELS_PATH = join(HERE, '../../../eval/phase3/labels.json');

interface SlotSpec {
  readonly kind: string;
  readonly phrase: string;
}
interface TicketLabel {
  readonly inScope: boolean;
  readonly key: string | null;
  readonly params?: Readonly<Record<string, SlotSpec>>;
}
interface Labels {
  readonly frozen: boolean;
  readonly keySpace: {
    readonly act: Readonly<Record<string, string>>;
    readonly pattern: Readonly<Record<string, string>>;
  };
  readonly tickets: Readonly<Record<string, TicketLabel>>;
}

const labels = JSON.parse(readFileSync(LABELS_PATH, 'utf8')) as Labels;

/** Every in-scope ticket that carries a key — the rows `score.mjs` can score. */
const keyedTickets = Object.entries(labels.tickets).filter(
  (e): e is [string, TicketLabel & { key: string }] => e[1].inScope && typeof e[1].key === 'string',
);

const sorted = (xs: readonly string[]): string[] => [...xs].sort();

describe('the catalogue and the frozen ground truth agree on every param slot', () => {
  it('reads a labels file that is still marked frozen', () => {
    // If this flips, the assumptions below stop holding and the direction of
    // repair above has to be re-argued, not silently inverted.
    expect(labels.frozen).toBe(true);
    expect(keyedTickets.length).toBe(10);
  });

  it('declares exactly the slots each labelled ticket names — no more, no fewer', () => {
    // The bar for D8. One row per in-scope ticket, so the failure message names
    // which ticket and which slot rather than "an object did not match".
    const divergences: string[] = [];
    for (const [ticket, label] of keyedTickets) {
      const labelled = sorted(Object.keys(label.params ?? {}));
      const declared = getEntry(label.key) ? sorted(knownParams(label.key)) : null;
      if (declared === null) {
        divergences.push(`${ticket}: ${label.key} is labelled but absent from the catalogue`);
        continue;
      }
      if (JSON.stringify(labelled) !== JSON.stringify(declared)) {
        divergences.push(
          `${ticket} (${label.key}): labels=[${labelled.join(', ')}] catalogue=[${declared.join(', ')}]`,
        );
      }
    }
    expect(divergences).toEqual([]);
  });

  it('declares exactly the slots the labels\' own keySpace block names', () => {
    // `keySpace` is prose, and it is the half of `labels.json` a reader consults
    // when they want to know what a key takes. It named `target` for act:97a4e1
    // while the catalogue said `element`, so it is a second, independent witness
    // to the same intent — and it covers keys no ticket exercises.
    const declaredIn = (description: string): string[] | null => {
      const m = /Params?\s*(?:slots?)?\s*:\s*([^.]+)\./i.exec(description);
      return m ? sorted(m[1]!.split(',').map((s) => s.trim())) : null;
    };
    const divergences: string[] = [];
    for (const [key, description] of Object.entries({ ...labels.keySpace.act, ...labels.keySpace.pattern })) {
      const stated = declaredIn(description);
      expect(stated, `keySpace entry for ${key} states no params`).not.toBeNull();
      const declared = sorted(knownParams(key));
      if (JSON.stringify(stated) !== JSON.stringify(declared)) {
        divergences.push(`${key}: keySpace=[${stated!.join(', ')}] catalogue=[${declared.join(', ')}]`);
      }
    }
    expect(divergences).toEqual([]);
  });

  it('agrees with Gate 0 on which slots are COUNTS, which is the only kind score.mjs reads', () => {
    /**
     * The other half of the vocabulary, and it is inert only by luck.
     *
     * `labels.json` tags each slot with a `kind` from its own vocabulary
     * (`element` / `count`); Gate 0's is `selector` / `count`. `score.mjs`
     * never compares the two — it tests `slotSpec.kind === 'count'` and nothing
     * else — so `element` vs `selector` costs nothing today. What is NOT free is
     * the `count` half: a slot Gate 0 compiles as a number while the labels call
     * it an element would be scored by token F1 instead of numerically, and
     * `scoreSlot`'s own docstring says why that is not a measurement ("'2' and
     * 'two' agreeing by luck of tokenisation").
     *
     * Measured at the time of writing: one `count` slot
     * (`generic-wrapper-has-no-aria-label.count`), and both sides agree. This
     * pins the correspondence rather than the current spelling, so renaming
     * either vocabulary is free and *disagreeing* about a number is not.
     */
    const patternKinds = new Map(
      listPatterns().map((p) => [
        `pattern:${p.name}`,
        new Map(p.params.map((x) => [x.name, x.kind])),
      ]),
    );
    const divergences: string[] = [];
    let counts = 0;
    for (const [ticket, label] of keyedTickets) {
      const compiled = patternKinds.get(label.key);
      if (!compiled) continue; // `act:` keys declare no Gate 0 params at all.
      for (const [slot, spec] of Object.entries(label.params ?? {})) {
        const gate0 = compiled.get(slot);
        const labelIsCount = spec.kind === 'count';
        if (labelIsCount) counts++;
        if (labelIsCount !== (gate0 === 'count')) {
          divergences.push(
            `${ticket} (${label.key}.${slot}): labels kind=${spec.kind}, gate0 kind=${gate0}`,
          );
        }
      }
    }
    expect(divergences).toEqual([]);
    // A guard on the guard: if the corpus ever loses its only count slot this
    // test would pass vacuously, which is the shape `toBeGreaterThan(0)` was
    // replaced for in `corpus.test.ts`.
    expect(counts).toBe(1);
  });

  it('agrees with Gate 0 on the slots the labels name, so no two corners can outvote the third', () => {
    // catalogue↔gate0 is pinned in catalogue.test.ts and catalogue↔labels above.
    // Closing the triangle costs three lines and removes the case where the
    // catalogue is patched to match the labels and quietly leaves the compiler
    // behind.
    const patternSlots = new Map(listPatterns().map((p) => [`pattern:${p.name}`, sorted(p.params.map((x) => x.name))]));
    const divergences: string[] = [];
    for (const [ticket, label] of keyedTickets) {
      const compiled = patternSlots.get(label.key);
      // `act:` keys are deliberately absent: Gate 0 declares no params for them
      // and refuses any that are supplied — see the act-family test below.
      if (!compiled) continue;
      const labelled = sorted(Object.keys(label.params ?? {}));
      if (JSON.stringify(labelled) !== JSON.stringify(compiled)) {
        divergences.push(`${ticket} (${label.key}): labels=[${labelled.join(', ')}] gate0=[${compiled.join(', ')}]`);
      }
    }
    expect(divergences).toEqual([]);
  });
});

describe('the act: family has one slot and one name for it', () => {
  /**
   * Every `act:` template is parameterised by exactly one thing — the target
   * selector. Gate 0 declares no params for the family at all and *refuses* any
   * that are passed (`gate0/src/index.ts:213-228`: "an ACT rule template is
   * scoped by targetSelector"), and the runner turns whichever single slot the
   * classifier named into that selector without ever reading its name
   * (`runner/src/resolve.ts:311-360`).
   *
   * A name no consumer reads is a name that drifts, and it did: the catalogue
   * spelled this one slot three ways — `element` on 16 keys, `region` on two,
   * absent on five — so which spelling a correct answer needed depended on which
   * ACT rule it was for. `target` is the name every downstream hop already uses
   * (`AssertionSpec.target.selector`, `CompileKeyOptions.targetSelector`,
   * `PatternTemplate.targetParam`, `ResolveResult.targetSelector`), and it is
   * what `labels.json` froze before any arm ran.
   */
  const actEntries = CATALOGUE.filter((e) => e.family === 'act');

  it('uses `target` and nothing else, wherever it declares a slot at all', () => {
    const spellings = new Map<string, string[]>();
    for (const e of actEntries) {
      for (const p of e.params) spellings.set(p.name, [...(spellings.get(p.name) ?? []), e.key]);
    }
    expect(Object.fromEntries(spellings)).toEqual({
      target: actEntries.filter((e) => e.params.length > 0).map((e) => e.key),
    });
  });

  it('never declares more than one slot — the runner refuses a second one', () => {
    // `resolve.ts` fails with `multiple-target-slots` rather than picking: an
    // ACT key scoped by two selectors would be a guess about which element the
    // ticket is about.
    for (const e of actEntries) expect(e.params.length, e.key).toBeLessThanOrEqual(1);
  });

  it('keeps the slot optional, because Gate 0 falls back to the rule\'s applicability', () => {
    for (const e of actEntries) {
      for (const p of e.params) expect(p.required, `${e.key}.${p.name}`).toBe(false);
    }
  });

  it('accepts the ground truth\'s slot name through the real validator, and refuses the old one', () => {
    /**
     * The sharp end of D8, and the part that was never only about a metric.
     * `validateAnswer` refuses any slot the catalogue does not declare
     * (`validate.ts`: `${key} defines no param "${slot}"`), so while the
     * catalogue said `element` the shipped server would have REFUSED an answer
     * spelled the way the frozen labels demand — the validator and the ground
     * truth required opposite names for the same slot, and the only reason
     * nobody hit it is that the prompt is rendered from the catalogue, so every
     * arm was told the name the scorer would not accept.
     *
     * Asserting through `validateAnswer` rather than through `knownParams`
     * keeps the guard on the path a host model's answer actually travels.
     */
    for (const [ticket, label] of keyedTickets) {
      const params = Object.fromEntries(
        Object.entries(label.params ?? {}).map(([slot, spec]) => [
          slot,
          spec.kind === 'count' ? Number(spec.phrase) : spec.phrase,
        ]),
      );
      const r = validateAnswer({ key: label.key, params, requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false, reason: null });
      expect(r.ok, `${ticket} (${label.key}): ${r.ok ? '' : r.reason}`).toBe(true);
    }

    const stale = validateAnswer({
      key: 'act:97a4e1',
      params: { element: 'the Add button' },
      requirements: [{ quote: "fixture ticket outcome", covered: true }], abstained: false,
      reason: null,
    });
    expect(stale.ok).toBe(false);
    expect(stale.ok === false && stale.refusal.kind).toBe('unknown-param');
  });

  it('still says what the slot names, per key — the meaning lives in the prose, not the name', () => {
    // Unifying the slot name must not flatten the descriptions into one generic
    // line: `names` is what the prompt shows the model, and "the button the
    // ticket says is unnamed" is the part that discriminates.
    const descriptions = actEntries.flatMap((e) => e.params.map((p) => p.names));
    expect(descriptions.length).toBeGreaterThan(0);
    expect(new Set(descriptions).size).toBe(descriptions.length);
  });
});
