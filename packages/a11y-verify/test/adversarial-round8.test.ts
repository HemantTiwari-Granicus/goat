import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { withSpecId, type AssertionSpec, type Assertion } from '@wcag-bot/assertion-spec';
import { PlaywrightSubstrate, createBehaviorGate, verify, parseAriaSnapshotNode, type PageSession } from '../src/index.js';

/**
 * Round 8 — G6's eight ORIGINAL scenarios and G2a's parser.
 *
 * Rounds 6 and 7 only ever attacked G6's five newest scenarios. The eight it
 * shipped with had never been reviewed, and held four false-PASSes.
 */

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, 'fixtures/round8.html')).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

const specFor = (assertions: Assertion[], selector = 'body'): AssertionSpec =>
  withSpecId({
    specVersion: 1,
    ticket: { key: 'R8', url: 'https://t.example.com/R8', title: 'r8', body: '' },
    criterion: { wcagSc: '2.1.1', level: 'A' },
    substrate: { kind: 'component', harnessUrl: FIXTURE, component: 'C', fixture: 'default' },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });

const reset = async () => {
  await session.page.goto(FIXTURE, { waitUntil: 'load' });
};

const run = async (a: Assertion, selector = 'body') => {
  await reset();
  const r = await verify({ spec: specFor([a], selector), gates: [createBehaviorGate(session, { reset })] });
  const o = r.target.find((x) => x.assertionId === a.id);
  if (!o) throw new Error(`no outcome for ${a.id}`);
  return o;
};

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open(specFor([]));
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

describe('the walk helpers cross shadow boundaries', () => {
  /**
   * `document.activeElement` RETARGETS to the shadow host, so every tab stop
   * inside a shadow root was the same node and the SECOND one read as a closed
   * cycle — `trapped` — a PASS for a dialog with no trap whatsoever.
   * `collectTabStops` had the guard; `tabOutOfScope` never got it, and
   * `focus-trapped-in-dialog` is the one scenario that does not run
   * `collectTabStops` first, so the false-PASS was unprotected.
   */
  it('detects that focus escapes a dialog containing a web component', async () => {
    const o = await run(
      { kind: 'behavior', id: 't', scenario: 'focus-trapped-in-dialog', params: { dialog: '#dlg' } },
      '#dlg',
    );
    expect(o.status).toBe('fail');
    expect(o.actual).toMatch(/left the dialog/);
  });

  /**
   * `root.querySelectorAll('*')` stops at the shadow boundary, so a composite
   * with 3 tab stops reported "exactly one" and certified a roving tabindex
   * that was entirely absent.
   */
  it('counts tab stops that live inside a shadow root', async () => {
    const o = await run(
      { kind: 'behavior', id: 't', scenario: 'single-tabbable-in-composite', params: { composite: '#composite' } },
      '#composite',
    );
    expect(o.status).toBe('fail');
    expect(o.actual).toMatch(/3 found/);
  });
});

describe('expanded-state-flips correlates the attribute with what expanded', () => {
  /**
   * Any change between two valid tokens used to pass. So a disclosure that
   * OPENS while announcing `true -> false` was certified — the same inversion
   * `announces()` exists to prevent, in another gate — and so was a stub that
   * flips the attribute and expands nothing, which is a one-line change the
   * oracle would have signed off.
   */
  it('fails a control whose attribute flips the wrong way', async () => {
    const o = await run(
      { kind: 'behavior', id: 't', scenario: 'expanded-state-flips', params: { trigger: '#inverted' } },
      '#inverted',
    );
    expect(o.status).toBe('fail');
    expect(o.actual).toMatch(/visible but aria-expanded says "false"/);
  });

  it('fails a control that flips the attribute and expands nothing', async () => {
    const o = await run(
      { kind: 'behavior', id: 't', scenario: 'expanded-state-flips', params: { trigger: '#theatre' } },
      '#theatre',
    );
    expect(o.status).toBe('fail');
    expect(o.actual).toMatch(/not visible but aria-expanded says "true"/);
  });

  it('still passes a correct disclosure', async () => {
    const o = await run(
      { kind: 'behavior', id: 't', scenario: 'expanded-state-flips', params: { trigger: '#honest' } },
      '#honest',
    );
    expect(o.status).toBe('pass');
  });
});

describe('the ARIA snapshot parser', () => {
  /**
   * Playwright quotes the WHOLE node key when the key itself needs quoting —
   * `: `, ` #`, `{`, `}`, a backtick. The line then starts with `'`, a regex
   * anchored on `^([a-zA-Z]+)` never matched, and the gate reported FAIL,
   * "not present in the accessibility tree", for an element plainly in it.
   *
   * This is `cae760`'s shape on the majority route: the fixer writes a correct
   * label, the oracle rejects it, and it re-fixes correct code until the budget
   * is gone. "Sort by: Name" and "Row #3" are ordinary product strings.
   */
  it('reads a name that forced Playwright to quote the whole key', () => {
    const n = parseAriaSnapshotNode(`- 'button "Sort by: Name"': S`);
    expect(n?.role).toBe('button');
    expect(n?.name).toBe('Sort by: Name');
  });

  /**
   * The old `(.*)$` capture ran to end of line, so the state scan mined tokens
   * out of the node's rendered TEXT: an element with `aria-checked="false"`
   * whose text contained "[checked]" satisfied `state: { checked: true }`.
   */
  it('does not harvest state tokens out of the node text', () => {
    const n = parseAriaSnapshotNode('- button "Bold": B [checked]');
    expect(n?.states).toEqual({});
  });

  it('still reads states from the key itself', () => {
    expect(parseAriaSnapshotNode('- button "Bold" [checked]')?.states).toEqual({ checked: true });
    expect(parseAriaSnapshotNode('- checkbox "L" [checked=mixed]')?.states).toEqual({ checked: 'mixed' });
  });

  it('still handles an escaped quote inside a name', () => {
    expect(parseAriaSnapshotNode('- button "Say \\"hi\\""')?.name).toBe('Say "hi"');
  });
});
