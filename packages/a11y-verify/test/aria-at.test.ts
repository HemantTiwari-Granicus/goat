import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import { withSpecId, type AssertionSpec, type Assertion } from '@wcag-bot/assertion-spec';
import { getAssertions, listPatterns, getUnsatisfiable } from '@wcag-bot/aria-at-data';
import {
  PlaywrightSubstrate,
  createAriaAtGate,
  toExpectation,
  verify,
  type PageSession,
} from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, 'fixtures/aria-at.html')).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

function specFor(assertions: Assertion[], selector: string, pattern: string): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: { key: 'AT-1', url: 'https://t.example.com/AT-1', title: 'at', body: '' },
    criterion: { wcagSc: '4.1.2', level: 'A', apgPattern: pattern },
    substrate: { kind: 'component', harnessUrl: FIXTURE, component: 'At', fixture: 'default' },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });
}

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open(specFor([], 'body', 'checkbox'));
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

const run = (assertions: Assertion[], selector: string, pattern: string) =>
  // Fixture scans with no patch anywhere near them — declared, since an
  // undeclared run with an unmeasured regression can no longer PASS.
  verify({ spec: specFor(assertions, selector, pattern), run: 'unpatched', gates: [createAriaAtGate(session)] });

describe('resolving corpus assertions', () => {
  it('passes a role assertion satisfied by the markup', async () => {
    const r = await run(
      [{ kind: 'aria-at', id: 'a1', pattern: 'checkbox', assertionId: 'roleCheckbox', priority: 1 }],
      '#lettuce',
      'checkbox',
    );
    expect(r.verdict).toBe('PASS');
  });

  it('passes a name assertion satisfied by the markup', async () => {
    const r = await run(
      [{ kind: 'aria-at', id: 'a1', pattern: 'checkbox', assertionId: 'nameLettuce', priority: 1 }],
      '#lettuce',
      'checkbox',
    );
    expect(r.verdict).toBe('PASS');
  });

  it('fails when the markup does not convey the required role', async () => {
    const r = await run(
      [{ kind: 'aria-at', id: 'a1', pattern: 'checkbox', assertionId: 'roleCheckbox', priority: 1 }],
      '#not-a-checkbox',
      'checkbox',
    );
    expect(r.verdict).toBe('FAIL');
  });

  it('rejects a pattern that is not in the corpus', async () => {
    const r = await run(
      [{ kind: 'aria-at', id: 'a1', pattern: 'not-a-pattern', assertionId: 'x', priority: 1 }],
      '#lettuce',
      'not-a-pattern',
    );
    expect(r.verdict).toBe('FAIL');
    expect(r.target[0]?.reason).toMatch(/not an APG pattern/);
  });

  it('rejects an assertion id the pattern does not define', async () => {
    const r = await run(
      [{ kind: 'aria-at', id: 'a1', pattern: 'checkbox', assertionId: 'noSuchThing', priority: 1 }],
      '#lettuce',
      'checkbox',
    );
    expect(r.verdict).toBe('FAIL');
    expect(r.target[0]?.reason).toMatch(/no assertion "noSuchThing"/);
  });
});

describe('the two unsatisfiable assertions', () => {
  it('reports INCONCLUSIVE, never PASS, for an AT-internal-state assertion', async () => {
    // combobox-select-only/textFocusedOptionPopup asks whether the AT's reading
    // cursor auto-followed into newly expanded content — a product convention of
    // JAWS/NVDA/VoiceOver, not a property of the page.
    const r = await run(
      [
        {
          kind: 'aria-at',
          id: 'a1',
          pattern: 'combobox-select-only',
          assertionId: 'textFocusedOptionPopup',
          priority: 1,
        },
      ],
      '#lettuce',
      'combobox-select-only',
    );
    expect(r.verdict).toBe('INCONCLUSIVE');
    expect(r.target[0]?.reason).toMatch(/cannot be decided without a real AT/);
  });

  it('covers both known unsatisfiable assertions and no others', () => {
    const all = listPatterns().flatMap((p) =>
      getUnsatisfiable(p).map((a) => `${a.pattern}/${a.assertionId}`),
    );
    expect(all.sort()).toEqual([
      'combobox-select-only/textFocusedOptionPopup',
      'menubar-editor/changeModeFromReading',
    ]);
  });
});

describe('priority handling', () => {
  it('treats priority 2 as advisory rather than enforcing it', async () => {
    // Priority 2's unsatisfiable rate is 12.5% against priority 1's 0.5%;
    // enforcing it would import that noise as failures.
    const p2 = getAssertions('checkbox').find((a) => a.priority === 2);
    expect(p2, 'fixture assumes checkbox has a priority-2 assertion').toBeDefined();

    const r = await run(
      [
        {
          kind: 'aria-at',
          id: 'a1',
          pattern: 'checkbox',
          assertionId: p2!.assertionId,
          priority: 2,
        },
      ],
      '#lettuce',
      'checkbox',
    );
    // Advisory means "not verified", so it must not produce a PASS on its own.
    expect(r.verdict).toBe('INCONCLUSIVE');
    expect(r.reasons.join(' ')).toMatch(/not verified/);
  });
});

describe('expectation derivation', () => {
  it('extracts the asserted value from a role statement', () => {
    const record = getAssertions('checkbox').find((a) => a.assertionId === 'roleCheckbox')!;
    expect(toExpectation(record)).toEqual({ role: 'checkbox' });
  });

  it('extracts a negated state correctly', () => {
    const record = getAssertions('checkbox').find((a) => a.assertionId === 'stateNotChecked')!;
    expect(toExpectation(record)).toEqual({ state: { checked: false } });
  });

  it('abstains rather than inventing a check it cannot express', async () => {
    // An assertion whose kind has no derivable check must not silently become a
    // check that always passes.
    const undecidable = listPatterns()
      .flatMap((p) => getAssertions(p, { priority: 1 }))
      .find((a) => a.bucket !== 'UNSAT' && toExpectation(a) === undefined);

    if (!undecidable) return; // nothing in this class; the guard is still correct
    const r = await run(
      [
        {
          kind: 'aria-at',
          id: 'a1',
          pattern: undecidable.pattern,
          assertionId: undecidable.assertionId,
          priority: 1,
        },
      ],
      '#lettuce',
      undecidable.pattern,
    );
    expect(r.verdict).toBe('INCONCLUSIVE');
  });
});
