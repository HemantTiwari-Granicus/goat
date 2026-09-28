import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { withSpecId, type Assertion, type AssertionSpec } from '@wcag-bot/assertion-spec';
import {
  PlaywrightSubstrate,
  createAriaSnapshotGate,
  createBehaviorGate,
  createCdpAxTreeGate,
  createContrastGate,
  createDomGate,
  createRegressionGate,
  createRulesGate,
  createSimulatorGate,
  verify,
  type Gate,
  type GateContext,
  type PageSession,
  type GateId,
} from '../src/index.js';

/**
 * Round 12 — the seams between six independently-built defect fixes.
 *
 * D1..D8 were built in six isolated worktrees and merged with no conflicts,
 * which means nothing verified their *interactions*. These are the interactions,
 * attacked from outside each author's own test.
 */

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, 'fixtures/round12.html')).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

function specFor(assertions: Assertion[], selector = 'body'): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: { key: 'R12-1', url: 'https://t.example.com/R12-1', title: 'r12', body: '' },
    criterion: { wcagSc: '4.1.2', level: 'A' },
    substrate: { kind: 'component', harnessUrl: FIXTURE, component: 'R12', fixture: 'default' },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });
}

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open(specFor([]));
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

/* ------------------------------------------------------------------------- *
 * Seam 6 — D3 changed the ordering code while D1, D2 and D4 changed gate
 * bodies. Nobody checked that a gate still runs where its author assumed.
 * ------------------------------------------------------------------------- */

/** Wrap a gate so the order it actually ran in is observable. */
function observed(gate: Gate, log: GateId[]): Gate {
  return {
    ...gate,
    run: async (ctx: GateContext) => {
      log.push(gate.id);
      return gate.run(ctx);
    },
  };
}

describe('gate order is what the declarations imply — by observation, not by reading them', () => {
  const reset = async (): Promise<void> => {
    await session.page.goto(FIXTURE, { waitUntil: 'load' });
  };

  /** Every shipped gate, in the most hostile order a caller could pass them. */
  const allGates = (): Gate[] => [
    createBehaviorGate(session, { reset }), // mutating
    createSimulatorGate(session, { reset }), // mutating
    createRegressionGate(session, { intendedScope: '#one' }), // mutating
    createRulesGate(session),
    createAriaSnapshotGate(session),
    createCdpAxTreeGate(session),
    createContrastGate(session),
    createDomGate(session),
    createAriaAtLike(),
  ];

  // G4 needs an apgPattern on the spec, which this spec deliberately does not
  // carry; a stand-in with G4's real declaration keeps the partition honest
  // without dragging the ARIA-AT corpus into an ordering test.
  function createAriaAtLike(): Gate {
    return {
      id: 'G4',
      mutatesPage: false,
      appliesTo: () => true,
      run: async () => ({
        gate: 'G4' as const,
        status: 'pass' as const,
        assertions: [],
        durationMs: 0,
      }),
    };
  }

  it('runs every read-only gate before every mutating one, whatever order it is given', async () => {
    const log: GateId[] = [];
    const gates = allGates().map((g) => observed(g, log));
    const readOnly = new Set(gates.filter((g) => g.mutatesPage === false).map((g) => g.id));
    const mutating = new Set(gates.filter((g) => g.mutatesPage === true).map((g) => g.id));

    // A spec every gate applies to would need every assertion kind; what matters
    // for ordering is the sequence of the gates that DID run, so a spec touching
    // several kinds is enough — the rest report `skipped` without running.
    await verify({
      spec: specFor([
        { id: 'a1', kind: 'ax-node', selector: '#one', expect: { role: 'button' } },
        { id: 'a2', kind: 'dom', selector: '#one', expect: { attributePresent: { id: 'one' } } },
        { id: 'a3', kind: 'behavior', scenario: 'focus-visible-at-every-stop' },
      ]),
      gates,
      run: 'unpatched',
    });

    // The declarations, checked against reality rather than trusted.
    expect(readOnly).toEqual(new Set(['G1', 'G2a', 'G2b', 'G4', 'G7', 'G8']));
    expect(mutating).toEqual(new Set(['G3', 'G5', 'G6']));

    const lastReadOnly = log.reduce((acc, id, i) => (readOnly.has(id) ? i : acc), -1);
    const firstMutating = log.findIndex((id) => mutating.has(id));
    expect(log.length).toBeGreaterThan(1);
    if (firstMutating !== -1 && lastReadOnly !== -1) {
      expect(firstMutating).toBeGreaterThan(lastReadOnly);
    }
    // And within a group the caller's order is preserved, which is what makes
    // the sequence predictable rather than merely partitioned.
    expect(log.filter((id) => readOnly.has(id))).toEqual(
      allGates()
        .filter((g) => g.mutatesPage === false && log.includes(g.id))
        .map((g) => g.id),
    );
  }, 120_000);

  it('a gate that declares read-only leaves the page byte-identical', async () => {
    // D3's whole premise is that `mutatesPage: false` is TRUE of the gate, not
    // just declared by it. Nothing had ever checked the declaration against the
    // page, and three of the six read-only gates were edited this round.
    const snapshot = async (): Promise<string> =>
      session.page.evaluate(() => {
        const active = document.activeElement;
        return JSON.stringify({
          html: document.documentElement.outerHTML,
          active: active ? `${active.tagName}#${active.id}` : null,
          scroll: [window.scrollX, window.scrollY],
        });
      });

    const spec = specFor([
      { id: 'a1', kind: 'ax-node', selector: '#one', expect: { role: 'button' } },
      { id: 'a2', kind: 'ax-node', selector: '#one', expect: { state: { expanded: false } } },
      { id: 'a3', kind: 'dom', selector: '#one', expect: { attributePresent: { id: 'one' } } },
      { id: 'a4', kind: 'rule', engine: 'axe', ruleId: 'button-name' },
      { id: 'a5', kind: 'contrast', selector: '#one', minRatio: 4.5 },
    ]);

    for (const gate of [
      createRulesGate(session),
      createAriaSnapshotGate(session),
      createCdpAxTreeGate(session),
      createContrastGate(session),
      createDomGate(session),
    ]) {
      await session.page.goto(FIXTURE, { waitUntil: 'load' });
      const before = await snapshot();
      await gate.run({ spec });
      const after = await snapshot();
      expect(after, `${gate.id} declares mutatesPage: false and changed the page`).toBe(before);
    }
  }, 180_000);
});

/* ------------------------------------------------------------------------- *
 * Seam 2 — G2b returns gate-level `pass` while every assertion abstains, and
 * `mergeOutcomes` prefers a pass over an abstention. If any other gate can
 * report `pass` for the same assertion id, the abstention is erased.
 * ------------------------------------------------------------------------- */

describe('an assertion only CDP can decide never passes on the snapshot route', () => {
  /** A session that reports a non-Chromium engine, so G2b takes its early exit. */
  const noCdp = (): PageSession => ({
    page: session.page,
    engine: 'firefox',
    supportsCdp: false,
    close: async () => {},
  });

  it('does not PASS when G2b abstains and G2a reports on the same assertion', async () => {
    // `#one` really is collapsed, so a gate that could not tell "aria-expanded
    // is absent" from "aria-expanded=false" would happily call this a pass —
    // and G2b's own early exit returns gate-level `status: 'pass'` alongside an
    // inconclusive outcome, so the gate status cannot be relied on either.
    const spec = specFor([
      { id: 'collapsed', kind: 'ax-node', selector: '#one', expect: { state: { expanded: false } } },
    ]);
    const result = await verify({
      spec,
      gates: [createAriaSnapshotGate(noCdp()), createCdpAxTreeGate(noCdp())],
      run: 'unpatched',
    });

    expect(result.verdict).toBe('INCONCLUSIVE');
    // Both gates reported, and the merge kept the abstention.
    expect(result.gates.G2a?.assertions).toHaveLength(1);
    expect(result.gates.G2b?.assertions).toHaveLength(1);
    expect(result.target.find((a) => a.assertionId === 'collapsed')?.status).toBe('inconclusive');
  }, 60_000);

  it('a definite FAIL from either gate still stands — abstention must not suppress evidence', async () => {
    // The other direction of the same merge. `#one` is a button, not a tab, so
    // the snapshot route can and must fail it even while the state half of the
    // spec is undecidable without CDP.
    const spec = specFor([
      { id: 'wrong-role', kind: 'ax-node', selector: '#one', expect: { role: 'tab', state: { expanded: false } } },
    ]);
    const result = await verify({
      spec,
      gates: [createAriaSnapshotGate(noCdp()), createCdpAxTreeGate(noCdp())],
      run: 'unpatched',
    });
    expect(result.verdict).toBe('FAIL');
  }, 60_000);

  it('the spec schema refuses two assertions sharing an id, which is what makes the merge safe', async () => {
    // `mergeOutcomes` groups by assertion id alone. Two assertions of DIFFERENT
    // kinds sharing one id would put an unrelated gate's `pass` in the same
    // group as this gate's abstention, and pass wins. The guard is upstream, in
    // the schema, and `verify()` calls `parseSpec` — so this pins the pairing
    // rather than either half.
    await expect(
      verify({
        spec: specFor([
          { id: 'same', kind: 'ax-node', selector: '#one', expect: { role: 'button' } },
          { id: 'same', kind: 'dom', selector: '#one', expect: { attributePresent: { id: 'one' } } },
        ]),
        gates: [],
        run: 'unpatched',
      }),
    ).rejects.toThrow(/duplicate assertion ids/);
  });

  it('keeps a role failure that an unparseable namePattern would otherwise have eaten', async () => {
    // The third instance of the same shape, swept with the other two.
    // `parseSpec` does NOT reject an uncompilable pattern (verified by
    // execution), so a hand-built spec reaches the gate with one — and the gate
    // abstained, discarding a role mismatch it had already established.
    const spec = specFor([
      {
        id: 'role-and-pattern',
        kind: 'ax-node',
        selector: '#one',
        expect: { role: 'tab', namePattern: '([' },
      },
    ]);
    const result = await verify({
      spec,
      gates: [createAriaSnapshotGate(session)],
      run: 'unpatched',
    });
    const outcome = result.target.find((a) => a.assertionId === 'role-and-pattern');
    expect(outcome?.status).toBe('fail');
    expect(outcome?.reason).toContain('role: expected "tab"');
    expect(outcome?.reason).toContain('not a valid regular expression');
  }, 60_000);

  it('keeps a role failure that a state abstention would otherwise have eaten', async () => {
    // Round 12's own find, and the reason the test above it is not enough.
    // `evaluateExpectation` guards this for a state key the snapshot cannot
    // render at all, and did NOT guard it six lines later for a state whose
    // FALSE value the snapshot cannot express — so a definite role mismatch was
    // discarded by the abstention and the run reported "I could not look" about
    // an element it had already seen was wrong.
    const spec = specFor([
      {
        id: 'role-and-state',
        kind: 'ax-node',
        selector: '#one',
        expect: { role: 'tab', state: { expanded: false } },
      },
    ]);
    const result = await verify({
      spec,
      gates: [createAriaSnapshotGate(noCdp())],
      run: 'unpatched',
    });
    const outcome = result.target.find((a) => a.assertionId === 'role-and-state');
    expect(outcome?.status).toBe('fail');
    expect(outcome?.reason).toContain('role: expected "tab"');
    // …and it still says what it could not check, so the abstention is reported
    // rather than traded away for the failure.
    expect(outcome?.reason).toContain('only when true');
  }, 60_000);
});

/* ------------------------------------------------------------------------- *
 * D1's shape on G3 — the decision D4's author left open.
 * ------------------------------------------------------------------------- */

describe('G3 reads every container the selector matches, not the first', () => {
  const reset = async (): Promise<void> => {
    await session.page.goto(FIXTURE, { waitUntil: 'load' });
  };

  it('FAILs when a later, decisively traversed region does not announce what the first one does', async () => {
    // Two `.region` landmarks: the first is `<nav aria-label="Primary">`, the
    // second is `<nav aria-label="Secondary">`. Reading only the first
    // certifies both — the same false-PASS D1 closed on G4, on a gate that
    // prints no count and so looked exempt. Landmark opening/closing events let
    // the public cursor establish a completed pass for each region.
    const spec = specFor(
      [
        {
          id: 'announced',
          kind: 'announcement',
          steps: [],
          expectPhrases: ['navigation, Primary'],
        },
      ],
      '.region',
    );
    const result = await verify({
      spec,
      gates: [createSimulatorGate(session, { reset })],
      run: 'unpatched',
    });

    expect(result.verdict).toBe('FAIL');
    const outcome = result.target.find((a) => a.assertionId === 'announced');
    expect(outcome?.status).toBe('fail');
    // The evidence names WHICH region, or a fixer has nowhere to start.
    expect(outcome?.nodes?.some((n) => n.selector?.includes('nth='))).toBe(true);
  }, 180_000);

  it('stays INCONCLUSIVE for the original single-event unnamed-section shape', async () => {
    // This is intentionally not a FAIL control. The cursor begins on the sole
    // link and repeats that public node/event before it has visibly departed;
    // without private VSR identity, treating it as wraparound would reopen R3.
    const spec = specFor(
      [
        {
          id: 'ambiguous-announced',
          kind: 'announcement',
          steps: [],
          expectPhrases: ['navigation, Primary'],
        },
      ],
      '.ambiguous-region',
    );
    const result = await verify({
      spec,
      gates: [createSimulatorGate(session, { reset })],
      run: 'unpatched',
    });

    expect(result.verdict).toBe('INCONCLUSIVE');
    expect(result.target.find((a) => a.assertionId === 'ambiguous-announced')?.reason).toMatch(
      /repeated its entry node before advancing/,
    );
  }, 180_000);

  it('still PASSes when every matching container announces it', async () => {
    // The other direction: conjunctive must not mean "impossible".
    const spec = specFor(
      [{ id: 'both', kind: 'announcement', steps: [], expectPhrases: ['listitem'] }],
      '.item-list',
    );
    const result = await verify({
      spec,
      gates: [createSimulatorGate(session, { reset })],
      run: 'unpatched',
    });
    expect(result.verdict).toBe('PASS');
  }, 180_000);
});

/* ------------------------------------------------------------------------- *
 * Found while auditing D7's file: the substrate cached ONE browser and kept
 * labelling every later session with the engine the caller asked for.
 * ------------------------------------------------------------------------- */

describe('the substrate runs the engine it says it ran', () => {
  it('does not hand back a firefox-labelled session running on chromium', async () => {
    // `#browser ??= ENGINES[engine].launch(…)` launched on the FIRST open and
    // reused it forever, while `PageSession.engine` and `supportsCdp` followed
    // the REQUESTED engine. The label is not decoration: G2b routes on
    // `supportsCdp`, and every cross-engine conclusion in CLAUDE.md ("WebKit
    // reaches neither buttons nor most controls…") is a statement about an
    // engine, measured through this field. A run that believes it measured
    // WebKit and measured Chromium is a wrong measurement no gate can catch,
    // because every gate is downstream of it.
    const s = new PlaywrightSubstrate();
    try {
      const first = await s.open(specFor([]), { engine: 'chromium' });
      const second = await s.open(specFor([]), { engine: 'firefox' });

      const engineOf = (ps: PageSession): string =>
        ps.page.context().browser()!.browserType().name();

      expect(engineOf(first)).toBe('chromium');
      expect(first.supportsCdp).toBe(true);
      // Pre-fix: 'chromium', while the session declared firefox/supportsCdp:false.
      expect(engineOf(second)).toBe('firefox');
      expect(second.supportsCdp).toBe(false);

      await first.close();
      await second.close();
    } finally {
      await s.dispose();
    }
  }, 180_000);
});
