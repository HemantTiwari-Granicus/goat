import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { withSpecId, type AssertionSpec, type Assertion } from '@wcag-bot/assertion-spec';
import { PlaywrightSubstrate, createBehaviorGate, verify, type PageSession } from '../src/index.js';

/**
 * The five behaviour scenarios added in Phase 2, attacked in three directions.
 *
 * docs/completeness.md measured these as properties real closed tickets established
 * that the IR could not state. A gate that only proves it can *detect* breakage
 * is half-tested: the fix loop depends on it recognising a fix, and three
 * templates in this codebase are measured to detect but never confirm.
 *
 * So every scenario gets:
 *   detect  — broken markup FAILs
 *   confirm — fixed markup PASSes
 *   abstain — anything the gate cannot observe is INCONCLUSIVE, never a pass
 */

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, 'fixtures/composites.html')).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

function specFor(assertions: Assertion[], selector: string): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: { key: 'PH2-1', url: 'https://t.example.com/PH2-1', title: 'phase2', body: '' },
    criterion: { wcagSc: '2.1.1', level: 'A' },
    substrate: { kind: 'component', harnessUrl: FIXTURE, component: 'Composites', fixture: 'default' },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });
}

const run = (assertions: Assertion[], selector: string) => {
  const spec = specFor(assertions, selector);
  const reset = async () => {
    await session.page.goto(FIXTURE, { waitUntil: 'load' });
  };
  return verify({ spec, gates: [createBehaviorGate(session, { reset })] });
};

/** The single assertion's outcome — status alone hides which path produced it. */
const outcome = async (a: Assertion, selector = 'body') => {
  const r = await run([a], selector);
  const found = r.target.find((o) => o.assertionId === a.id);
  if (!found) throw new Error(`no outcome for ${a.id}; verdict=${r.verdict}`);
  return found;
};

const traverse = (composite: string): Assertion => ({
  kind: 'behavior',
  id: 'traverse',
  scenario: 'arrow-keys-traverse-composite',
  params: { composite },
});

const boundary = (composite: string): Assertion => ({
  kind: 'behavior',
  id: 'boundary',
  scenario: 'arrow-key-stays-within-composite',
  params: { composite },
});

const opens = (trigger: string, region: string): Assertion => ({
  kind: 'behavior',
  id: 'opens',
  scenario: 'focus-moves-into-region-on-open',
  params: { trigger, region },
});

const skip = (link: string, bypasses?: string): Assertion => ({
  kind: 'behavior',
  id: 'skip',
  scenario: 'activation-moves-focus-to-target',
  params: { link, ...(bypasses ? { bypasses } : {}) },
});

const pointer = (item: string): Assertion => ({
  kind: 'behavior',
  id: 'pointer',
  scenario: 'pointer-activation-reaches-target',
  params: { item },
});

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open(specFor([], 'body'));
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

describe('arrow-keys-traverse-composite (DMSMVR-5055, -5110)', () => {
  it('detects a composite whose arrow keys do nothing', async () => {
    const o = await outcome(traverse('#nav-dead'));
    expect(o.status).toBe('fail');
    expect(o.actual).toMatch(/stayed/);
  });

  it('confirms a roving-tabindex composite', async () => {
    expect((await outcome(traverse('#nav-roving'))).status).toBe('pass');
  });

  it('confirms an aria-activedescendant composite, where DOM focus never moves', async () => {
    // Sampling only document.activeElement reports this working widget broken.
    expect((await outcome(traverse('#nav-ad'))).status).toBe('pass');
  });

  it('detects one-way traversal — forward works, back does not', async () => {
    const o = await outcome(traverse('#nav-oneway'));
    expect(o.status).toBe('fail');
    expect(o.actual).toMatch(/not reversible|left the composite/);
  });

  it('abstains when the composite has too few items to demonstrate traversal', async () => {
    const o = await outcome(traverse('#nav-empty'));
    expect(o.status).toBe('inconclusive');
    expect(o.reason).toMatch(/at least 2|did not populate/);
  });

  it('abstains rather than failing when the selector matches nothing', async () => {
    expect((await outcome(traverse('#no-such-list'))).status).toBe('inconclusive');
  });
});

describe('arrow-key-stays-within-composite (DMSMVR-5192)', () => {
  it('detects focus escaping at the boundary', async () => {
    const o = await outcome(boundary('#bound-leaky'));
    expect(o.status).toBe('fail');
    expect(o.actual).toMatch(/escaped/);
  });

  it('confirms a boundary that holds', async () => {
    expect((await outcome(boundary('#bound-held'))).status).toBe('pass');
  });

  it('confirms a boundary that wraps — wrapping also keeps the user inside', async () => {
    expect((await outcome(boundary('#bound-wrap'))).status).toBe('pass');
  });

  /**
   * Regression: this returned PASS — "focus held at the boundary after 1
   * press" — on a composite with no arrow handling whatsoever. Focus had not
   * moved because the key does nothing, and no boundary was ever reached.
   *
   * The consequence is not academic: under the old behaviour a fixer could
   * "resolve" a DMSMVR-5192-class ticket by deleting the keyboard support
   * entirely and this gate would pass it green.
   */
  it('abstains on a composite that ignores the key, instead of calling it a held boundary', async () => {
    const o = await outcome(boundary('#nav-dead'));
    expect(o.status).toBe('inconclusive');
    expect(o.reason).toMatch(/never moved focus/);
  });

  it('is not satisfied by the composite that traverses but leaks', async () => {
    // The distinction the whole scenario exists for: #bound-leaky traverses
    // correctly, so an arrow-moves-focus check passes it.
    expect((await outcome(traverse('#bound-leaky'))).status).toBe('pass');
    expect((await outcome(boundary('#bound-leaky'))).status).toBe('fail');
  });
});

describe('focus-moves-into-region-on-open (DMSMVR-4195)', () => {
  it('detects a region that opens without taking focus', async () => {
    const o = await outcome(opens('#open-dead', '#region-dead'));
    expect(o.status).toBe('fail');
    expect(o.actual).toMatch(/opened but/);
  });

  it('confirms a region that opens and takes focus', async () => {
    expect((await outcome(opens('#open-live', '#region-live'))).status).toBe('pass');
  });

  it('fails when the trigger never opens the region at all', async () => {
    const o = await outcome(opens('#open-never', '#region-never'));
    expect(o.status).toBe('fail');
    expect(o.actual).toMatch(/did not become visible/);
  });

  it('abstains when the params are missing rather than passing vacuously', async () => {
    const o = await outcome({
      kind: 'behavior',
      id: 'opens',
      scenario: 'focus-moves-into-region-on-open',
      params: { trigger: '#open-live' },
    });
    expect(o.status).toBe('inconclusive');
  });
});

describe('activation-moves-focus-to-target (DMSMVR-4196)', () => {
  it('detects a skip link whose target cannot receive focus', async () => {
    const o = await outcome(skip('#skip-nofocus'));
    expect(o.status).toBe('fail');
    expect(o.actual).toMatch(/without moving focus/);
  });

  it('fails a dangling href rather than abstaining', async () => {
    const o = await outcome(skip('#skip-dangling'));
    expect(o.status).toBe('fail');
    expect(o.actual).toMatch(/no element matches/);
  });

  it('confirms a correct skip link', async () => {
    expect((await outcome(skip('#skip-good', '#good-nav'))).status).toBe('pass');
  });

  /**
   * The regression this scenario exists for. DMSMVR-4196's first fix shipped
   * `id + tabindex + role="main"` on a wrapper that still contained the nav.
   * Focus moved, so every structural check passed — and the next Tab went
   * straight back into the block the link exists to skip.
   */
  it('detects the wrapper bug that actually shipped, which focus-moved alone passes', async () => {
    // Without `bypasses` the gate can only see that focus moved: it passes,
    // and says so rather than implying it checked more than it did.
    const shallow = await outcome(skip('#skip-wrapper'));
    expect(shallow.status).toBe('pass');
    expect(shallow.actual).toMatch(/was not checked/);

    // With the block named, the real defect is caught.
    const deep = await outcome(skip('#skip-wrapper', '#wrap-nav'));
    expect(deep.status).toBe('fail');
    expect(deep.actual).toMatch(/returned into|positioned before/);
  });

  it('abstains when the named bypassed block does not exist', async () => {
    const o = await outcome(skip('#skip-good', '#no-such-nav'));
    expect(o.status).toBe('inconclusive');
    expect(o.reason).toMatch(/nothing was verified as bypassed/);
  });
});

describe('pointer-activation-reaches-target (DMSMVR-5071)', () => {
  it('confirms a link a real pointer sequence reaches', async () => {
    expect((await outcome(pointer('#ptr-ok'))).status).toBe('pass');
  });

  it('detects an item torn down between mousedown and mouseup', async () => {
    const o = await outcome(pointer('#ptr-eaten'));
    expect(o.status).toBe('fail');
    expect(o.actual).toMatch(/removed from the page|consumed the pointer/);
  });

  it('abstains when the item is not present', async () => {
    expect((await outcome(pointer('#no-such-item'))).status).toBe('inconclusive');
  });
});
