import { describe, it, expect, beforeEach } from 'vitest';
import { withSpecId, type AssertionSpec } from '@wcag-bot/assertion-spec';
import {
  verify,
  createAriaAtGate,
  createAriaSnapshotGate,
  createBehaviorGate,
  createCdpAxTreeGate,
  createContrastGate,
  createDomGate,
  createRegressionGate,
  createRulesGate,
  createSimulatorGate,
  type Gate,
  type GateId,
  type PageSession,
} from '../src/index.js';

/**
 * D3 — `mutatesPage` was optional, and `undefined` sorted to the dangerous side.
 *
 * `verify()` runs read-only gates before mutating ones so that a mutating gate
 * cannot create the state a later gate is then asked to verify. The ordering was
 * computed with `filter(g => !g.mutatesPage)`, so a gate that simply never
 * declared went into the READ-ONLY group and ran FIRST — the one position from
 * which it can manufacture the evidence every later gate reads.
 *
 * The invariant exists because it was already violated once: with gates ordered
 * [G6, G2a, G2b] an `aria-expanded: true` assertion passed only because G6 had
 * clicked the trigger, and reordering made the same spec correctly fail.
 * `mutatesPage?: boolean` reopened exactly that, silently, for any gate whose
 * author forgot the line — the `expectedAssertionIds`-defaulting-to-`[]` shape
 * this repo has already made required once for the same reason.
 *
 * **The fix is refusal, not a better default, because neither group is safe.**
 *  - Default read-only (what it did): an undeclared MUTATING gate runs first and
 *    fabricates the state the read-only gates report on. False-PASS.
 *  - Default mutating (the obvious "fail-safe"): an undeclared READ-ONLY gate is
 *    pushed behind G3/G5/G6, all of which leave the page in their last driven
 *    state — G6 and G3 reset *before* each assertion, never after, and G5 leaves
 *    its `data-g5-scope` attributes on the document. The read-only gate then
 *    observes manufactured state too. Same false-PASS, mirror image.
 *
 * There is no answer to "is this gate safe to run first?" that can be inferred
 * from silence, so silence is rejected: required in the type (a compile error
 * for any gate in `src/**`, which `pnpm build` typechecks) AND validated in
 * `verify()` before any gate runs, because the tsconfig `include` is `src/**`
 * only — every gate literal in this test directory type-checks against nothing.
 * A guard that is not on the path is not a guard.
 */

const spec: AssertionSpec = withSpecId({
  specVersion: 1,
  ticket: { key: 'D3-1', url: 'https://t.example.com/D3-1', title: 'mutatesPage', body: '' },
  criterion: { wcagSc: '4.1.2', level: 'A' },
  substrate: {
    kind: 'component',
    harnessUrl: 'http://localhost:6006/iframe.html?id=x',
    component: 'Disclosure',
    fixture: 'collapsed',
  },
  target: { selector: '.disclosure' },
  assertions: [
    { kind: 'ax-node', id: 'a1', selector: 'button', expect: { state: { expanded: true } } },
  ],
  scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 2, maxLinesChanged: 20 },
});

/**
 * The page, reduced to the one bit that matters: a disclosure that is collapsed
 * until something clicks it. `expanded` is the state the spec asserts, and the
 * question the whole invariant turns on is *who set it*.
 */
let expanded = false;
let ran: GateId[] = [];

beforeEach(() => {
  expanded = false;
  ran = [];
});

/** G6's shape: it clicks the trigger. Running it is what makes `expanded` true. */
const clicksTheTrigger: Gate = {
  id: 'G6',
  mutatesPage: true,
  appliesTo: () => true,
  run: async () => {
    ran.push('G6');
    expanded = true;
    return { gate: 'G6', status: 'pass', assertions: [], durationMs: 1 };
  },
};

/** G2a's shape: it reads the accessibility tree and reports what it finds. */
const readsExpanded: Gate = {
  id: 'G2a',
  mutatesPage: false,
  appliesTo: () => true,
  run: async () => {
    ran.push('G2a');
    return {
      gate: 'G2a',
      status: expanded ? 'pass' : 'fail',
      assertions: [
        {
          assertionId: 'a1',
          status: expanded ? ('pass' as const) : ('fail' as const),
          expected: { state: { expanded: true } },
          actual: { state: { expanded } },
        },
      ],
      durationMs: 1,
    };
  },
};

/**
 * Strip the declaration off an otherwise well-formed gate.
 *
 * Built by deletion rather than written as a literal so that this file states
 * the defect the same way whether or not it is ever added to the typechecked
 * project: the point is a gate that *omits the property*, which a hand-written
 * literal could only express by defeating the type it is testing.
 */
function undeclared(gate: Gate): Gate {
  const { mutatesPage: _dropped, ...rest } = gate;
  return rest as Gate;
}

describe('a gate that declares nothing is refused', () => {
  it('THE EXECUTED FALSE-PASS: an undeclared mutating gate used to run FIRST and manufacture the evidence', async () => {
    // Pre-fix this call resolved. `undefined` is falsy, so the undeclared G6 was
    // filtered into the read-only group and ran ahead of G2a; G2a then read the
    // `expanded: true` that G6 had just created and the run came back PASS — a
    // verdict about the verifier's own clicking, on a disclosure the spec says
    // starts collapsed.
    await expect(
      verify({ spec, run: 'unpatched', gates: [undeclared(clicksTheTrigger), readsExpanded] }),
    ).rejects.toThrow(/mutatesPage/);

    // And it is refused BEFORE anything runs: a gate whose ordering cannot be
    // decided must not get to touch the page first and be judged afterwards.
    expect(ran).toEqual([]);
    expect(expanded).toBe(false);
  });

  it('names the offending gate, so the message is actionable', async () => {
    await expect(
      verify({ spec, run: 'unpatched', gates: [undeclared(clicksTheTrigger), readsExpanded] }),
    ).rejects.toThrow(/G6/);
  });

  it('refuses an undeclared READ-ONLY gate too — the answer is unknowable, not guessable', async () => {
    // Not a false-PASS in this configuration, and refused anyway. "It happens to
    // be harmless here" is not a property of the gate, it is a property of which
    // other gates the caller passed; the declaration is what makes it a property
    // of the gate.
    await expect(
      verify({ spec, run: 'unpatched', gates: [undeclared(readsExpanded), clicksTheTrigger] }),
    ).rejects.toThrow(/mutatesPage/);
  });

  it('refuses an explicit `undefined`, which is a missing answer, not an answer', async () => {
    const explicit = { ...readsExpanded, mutatesPage: undefined } as unknown as Gate;
    await expect(verify({ spec, run: 'unpatched', gates: [explicit] })).rejects.toThrow(
      /mutatesPage/,
    );
  });

  it('refuses a non-boolean, which the old truthiness test silently accepted', async () => {
    // `filter(g => !g.mutatesPage)` decided by truthiness, so 'no' sorted into
    // the MUTATING group and 0 into the read-only one — both the opposite of
    // what they say. Untyped callers (the MCP host, a JS harness) can produce
    // either, and neither may be coerced into a verdict.
    for (const value of ['no', 0, 1, null]) {
      const bad = { ...clicksTheTrigger, mutatesPage: value } as unknown as Gate;
      await expect(verify({ spec, run: 'unpatched', gates: [bad] })).rejects.toThrow(
        /mutatesPage/,
      );
    }
  });

  it('reports every undeclared gate at once, not just the first', async () => {
    await expect(
      verify({
        spec,
        run: 'unpatched',
        gates: [undeclared(clicksTheTrigger), undeclared(readsExpanded)],
      }),
    ).rejects.toThrow(/G6.*G2a|G2a.*G6/);
  });
});

describe('the ordering the declaration exists to enforce', () => {
  it('with the declaration present, the read-only gate observes the page BEFORE the mutation', async () => {
    // The caller deliberately lists the mutating gate first. `verify()` reorders,
    // so G2a sees the disclosure as the fixture actually renders it — collapsed —
    // and the spec correctly FAILs. This is the same spec, the same gates and the
    // same caller order as the false-PASS above; the single differing bit is the
    // declaration.
    const r = await verify({
      spec,
      run: 'unpatched',
      gates: [clicksTheTrigger, readsExpanded],
    });

    expect(ran).toEqual(['G2a', 'G6']);
    expect(r.verdict).toBe('FAIL');
  });

  it('preserves caller order WITHIN each group', async () => {
    // The partition is a reorder, not a sort: two read-only gates must still run
    // in the order the caller listed them, or a caller's own sequencing (cheap
    // gate first, expensive one after) is silently rearranged.
    const seen: string[] = [];
    const stub = (id: GateId, mutatesPage: boolean): Gate => ({
      id,
      mutatesPage,
      appliesTo: () => true,
      run: async () => {
        seen.push(id);
        return { gate: id, status: 'pass', assertions: [], durationMs: 0 };
      },
    });

    await verify({
      spec,
      run: 'unpatched',
      gates: [
        stub('G5', true),
        stub('G7', false),
        stub('G3', true),
        stub('G1', false),
        stub('G2a', false),
      ],
    });

    expect(seen).toEqual(['G7', 'G1', 'G2a', 'G5', 'G3']);
  });
});

describe('every shipped gate declares its real value', () => {
  // Gate factories only build the object; nothing here touches a browser.
  const session = {
    page: {},
    engine: 'chromium',
    supportsCdp: true,
    close: async () => {},
  } as unknown as PageSession;
  const reset = async (): Promise<void> => {};

  /**
   * Pinned exactly, per gate, rather than asserted as "is a boolean".
   *
   * The value is a claim about what the gate does to the page, so flipping one
   * must be a deliberate edit with a test to change — `toBeTypeOf('boolean')`
   * would be satisfied by a gate that declares the wrong thing, which is the
   * failure mode with teeth now that absence is impossible.
   */
  const EXPECTED: Readonly<Record<GateId, boolean>> = {
    // Reads: axe injects itself and evaluates; no click, key press or focus move.
    G1: false,
    // Reads: locator.count() and ariaSnapshot().
    G2a: false,
    // Reads: CDP DOM/Accessibility queries and a Runtime.evaluate that only
    // collects matching elements.
    G2b: false,
    // Drives: starts the virtual cursor and replays the assertion's setup steps.
    G3: true,
    // Reads: the shared AX reader, plus a locator count.
    G4: false,
    // Writes: marks the intended scope with `data-g5-scope` on the root and
    // every descendant, and leaves the marks behind for the next scan to clear.
    G5: true,
    // Drives: Tab and arrow walks, clicks, Escape.
    G6: true,
    // Reads: one page.evaluate that samples computed styles.
    G7: false,
    // Reads: attributes via locator.evaluateAll.
    G8: false,
  };

  const gates: readonly Gate[] = [
    createRulesGate(session),
    createAriaSnapshotGate(session),
    createCdpAxTreeGate(session),
    createSimulatorGate(session, { reset }),
    createAriaAtGate(session),
    createRegressionGate(session),
    createBehaviorGate(session, { reset }),
    createContrastGate(session),
    createDomGate(session),
  ];

  it('covers all nine gates, so a new gate cannot be added without appearing here', () => {
    expect(gates.map((g) => g.id).sort()).toEqual(Object.keys(EXPECTED).sort());
  });

  for (const gate of gates) {
    it(`${gate.id} declares mutatesPage: ${EXPECTED[gate.id]}`, () => {
      expect(gate.mutatesPage).toBe(EXPECTED[gate.id]);
    });
  }
});
