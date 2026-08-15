import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { withSpecId, type AssertionSpec, type Assertion } from '@wcag-bot/assertion-spec';
import {
  PlaywrightSubstrate,
  createSimulatorGate,
  verify,
  announces,
  type PageSession,
} from '../src/index.js';

/**
 * docs/defects.md **D4** — G3 accepted a whitespace phrase, and turned "not found"
 * into FAIL.
 *
 * Two defects in one gate, both executed here rather than argued:
 *
 *  1. `expectPhrases: [' ']` — `z.string().min(1)` accepted it, the gate
 *     normalised it to `''`, and an empty needle matched an empty announcement
 *     segment. **An assertion that cannot fail.** The same validator-vs-consumer
 *     disagreement round 7 fixed for selectors.
 *  2. G3 was the **only** gate that turned "no element matched the selector"
 *     into `fail`, on a `document.querySelector` that does not pierce shadow
 *     roots. Every other gate abstains — a stale selector is "I could not look",
 *     not a defect — and on a web component this was a confident false-FAIL
 *     sending a fixer to rewrite correct code.
 *
 * The guard lives in the gate as well as in the schema. `parseSpec` exists, but
 * hand-built specs have historically skipped it, so the gate is driven directly
 * below with a spec that never went near the validator.
 */

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, 'fixtures/d4-simulator.html')).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

function specFor(assertions: Assertion[], selector: string): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: { key: 'D4-1', url: 'https://t.example.com/D4-1', title: 'd4', body: '' },
    criterion: { wcagSc: '4.1.2', level: 'A' },
    substrate: { kind: 'component', harnessUrl: FIXTURE, component: 'D4', fixture: 'default' },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });
}

const reset = async () => {
  await session.page.goto(FIXTURE, { waitUntil: 'load' });
};

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open(specFor([], 'body'));
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

const runSimulator = (assertions: Assertion[], selector: string) =>
  verify({
    spec: specFor(assertions, selector),
    run: 'unpatched',
    gates: [createSimulatorGate(session, { reset })],
  });

describe('D4a — a phrase that is empty after normalisation', () => {
  it('is rejected by verify(), which validates before any gate runs', async () => {
    await expect(
      runSimulator(
        [{ kind: 'announcement', id: 'blank', steps: [], expectPhrases: [' '] }],
        '#sim-names',
      ),
    ).rejects.toThrow(/whitespace/);
  });

  it('abstains in the GATE, for the hand-built spec that skipped parseSpec', async () => {
    // The whole point of the second layer. `verify()` calls `parseSpec`, but the
    // repo's own record is that hand-built specs reach gates unvalidated — which
    // is how `expect: { checked: true }` passed against an unchecked element.
    // So drive the gate directly, exactly as an unvalidated caller would.
    //
    // BEFORE the fix this returned `pass`: an executed false-PASS, on the
    // announcement "link, Ada, , Lovelace", whose middle segment is empty and
    // which the empty needle therefore matched.
    const spec = specFor(
      [{ kind: 'announcement', id: 'blank', steps: [], expectPhrases: ['Ada'] }],
      '#sim-names',
    );
    const unvalidated = {
      ...spec,
      assertions: [{ kind: 'announcement', id: 'blank', steps: [], expectPhrases: [' '] }],
    } as unknown as AssertionSpec;

    const result = await createSimulatorGate(session, { reset }).run({ spec: unvalidated });
    expect(result.assertions[0]?.status).toBe('inconclusive');
    expect(result.assertions[0]?.reason).toMatch(/empty|whitespace/i);
  });

  it('rejects a phrase whose middle segment is blank, not only a wholly blank one', async () => {
    // `'Ada, , Lovelace'` splits into ['ada', '', 'lovelace']. The empty segment
    // is matched by whatever happens to be empty in the announcement, so it
    // asserts less than it appears to. The consumer compares SEGMENTS, so the
    // validator has to as well — that is the round-7 lesson stated in the
    // vocabulary the gate actually uses.
    await expect(
      runSimulator(
        [{ kind: 'announcement', id: 'mid', steps: [], expectPhrases: ['Ada, , Lovelace'] }],
        '#sim-names',
      ),
    ).rejects.toThrow(/whitespace/);
  });

  it('leaves whole-segment matching intact — announces() still decides the same way', () => {
    // The fix must not weaken the guard it sits next to. `"checked"` matching
    // "…, not checked" is the false-PASS `announces()` exists to prevent.
    expect(announces('checkbox, Lettuce, not checked', 'checked')).toBe(false);
    expect(announces('checkbox, Lettuce, not checked', 'not checked')).toBe(true);
    expect(announces('link, Smith, John, current page', 'Smith, John')).toBe(true);
    // …and an empty needle no longer matches an empty segment.
    expect(announces('link, Ada, , Lovelace', 'Ada')).toBe(true);
    expect(announces('link, Ada, , Lovelace', ' ')).toBe(false);
    expect(announces('link, Ada, , Lovelace', '')).toBe(false);
    expect(announces('link, Ada, , Lovelace', 'Ada, , Lovelace')).toBe(false);
  });
});

describe('D4b — "no element matched" is not evidence of a defect', () => {
  it('reads a correct landmark inside a shadow root instead of FAILing it', async () => {
    // `document.querySelector('#sim-shadow-nav')` is null here and the markup is
    // entirely correct. Before the fix this was a confident FAIL on a web
    // component — the first adopter's surface.
    const r = await runSimulator(
      [{ kind: 'announcement', id: 'shadow', steps: [], expectPhrases: ['navigation', 'Delta'] }],
      '#sim-shadow-nav',
    );
    expect(r.verdict).toBe('PASS');
  });

  it('still FAILs a phrase that is genuinely not announced inside the shadow root', async () => {
    // Piercing must not turn the gate into one that cannot fail. Same container,
    // a phrase the component never says.
    const r = await runSimulator(
      [{ kind: 'announcement', id: 'shadow-bad', steps: [], expectPhrases: ['Zeta'] }],
      '#sim-shadow-nav',
    );
    expect(r.verdict).toBe('FAIL');
    expect(r.target[0]?.reason).toMatch(/not announced/);
  });

  it('abstains, naming the cause, when the container matches nothing anywhere', async () => {
    const r = await runSimulator(
      [{ kind: 'announcement', id: 'gone', steps: [], expectPhrases: ['anything'] }],
      '#not-here',
    );
    expect(r.verdict).toBe('INCONCLUSIVE');
    expect(r.target[0]?.status).toBe('inconclusive');
    expect(r.target[0]?.reason).toMatch(/matched no element/);
  });

  it('abstains rather than FAILing when the container selector is unusable', async () => {
    // A selector the engine cannot parse is also "I could not look".
    const r = await runSimulator(
      [{ kind: 'announcement', id: 'bad-sel', steps: [], expectPhrases: ['anything'] }],
      '#sim-names:::nope',
    );
    expect(r.verdict).toBe('INCONCLUSIVE');
    expect(r.target[0]?.status).toBe('inconclusive');
  });
});
