/**
 * Before/after proof that a dialog whose close path strands focus used to PASS
 * every emitted assertion (trap + Escape) and FAILs once the template emits
 * `focus-returns-to-invoker`.
 *
 * The "before" shape is the old Gate 0 emission, kept here as a permanent
 * witness: it is not deleted, so a future reader can re-run the gap.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { join, dirname } from 'node:path';
import {
  withSpecId,
  type Assertion,
  type AssertionSpec,
  type SetupStep,
} from '@wcag-bot/assertion-spec';
import { compileFromKey } from '@wcag-bot/gate0';
import {
  PlaywrightSubstrate,
  applySetup,
  createBehaviorGate,
  verify,
  type PageSession,
} from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, 'fixtures/focus-return.html')).href;

/** The assertions Gate 0 emitted for dialog-focus-management BEFORE this fix. */
const BEFORE_ASSERTIONS: Assertion[] = [
  { kind: 'behavior', id: 'trap', scenario: 'focus-trapped-in-dialog', params: { within: '#strand-dialog' } },
  { kind: 'behavior', id: 'esc', scenario: 'escape-closes', params: { target: '#strand-dialog' } },
];

const STRAND_OPEN: SetupStep[] = [{ do: 'click', selector: '#strand-open' }];
const CORRECT_OPEN: SetupStep[] = [{ do: 'click', selector: '#correct-open' }];

let substrate: PlaywrightSubstrate;
let session: PageSession;

function baseSpec(
  assertions: Assertion[],
  selector: string,
  setup?: SetupStep[],
): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: { key: 'FR-1', url: 'https://t.example.com/FR-1', title: 'focus return', body: '' },
    criterion: { wcagSc: '2.4.3', level: 'A' },
    substrate: {
      kind: 'component',
      harnessUrl: FIXTURE,
      component: 'FocusReturn',
      fixture: 'default',
      ...(setup ? { setup } : {}),
    },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });
}

async function run(assertions: Assertion[], selector: string, setup?: SetupStep[]) {
  const spec = baseSpec(assertions, selector, setup);
  const reset = async () => {
    await session.page.goto(FIXTURE, { waitUntil: 'load' });
    await applySetup(session.page, spec.substrate.setup);
  };
  return verify({
    spec,
    run: 'unpatched',
    gates: [createBehaviorGate(session, { reset })],
  });
}

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open(baseSpec([], 'body'));
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

describe('focus-return gap — before/after fixture proof', () => {
  it('BEFORE: trap+Escape alone PASSes the strand-focus dialog (the false-PASS)', async () => {
    const r = await run(BEFORE_ASSERTIONS, '#strand-dialog', STRAND_OPEN);
    expect(r.verdict).toBe('PASS');
  });

  it('AFTER: the compiled dialog template FAILs the same strand-focus dialog', async () => {
    const compiled = compileFromKey({
      key: 'pattern:dialog-focus-management',
      params: {
        within: '#strand-dialog',
        dialog: '#strand-dialog',
        invoker: '#strand-open',
      },
      ticket: { key: 'FR-1', url: 'https://t.example.com/FR-1', title: 'focus return', body: '' },
      substrate: {
        kind: 'component',
        harnessUrl: FIXTURE,
        component: 'FocusReturn',
        fixture: 'default',
        setup: STRAND_OPEN,
      },
    });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    expect(
      compiled.spec.assertions.some(
        (a) => a.kind === 'behavior' && a.scenario === 'focus-returns-to-invoker',
      ),
    ).toBe(true);

    const reset = async () => {
      await session.page.goto(FIXTURE, { waitUntil: 'load' });
      await applySetup(session.page, compiled.spec.substrate.setup);
    };
    const r = await verify({
      spec: compiled.spec,
      run: 'unpatched',
      gates: [createBehaviorGate(session, { reset })],
    });
    expect(r.verdict).toBe('FAIL');
    const restore = r.target.find((a) => a.assertionId === 'restore');
    expect(restore, JSON.stringify(r.target, null, 2)).toBeDefined();
    expect(restore?.status).toBe('fail');
    expect(restore?.actual).toMatch(/body/i);
  });

  it('AFTER: a correct dialog that restores focus to its invoker PASSes (false-positive guard)', async () => {
    const compiled = compileFromKey({
      key: 'pattern:dialog-focus-management',
      params: {
        within: '#correct-dialog',
        dialog: '#correct-dialog',
        invoker: '#correct-open',
      },
      ticket: { key: 'FR-2', url: 'https://t.example.com/FR-2', title: 'focus return ok', body: '' },
      substrate: {
        kind: 'component',
        harnessUrl: FIXTURE,
        component: 'FocusReturn',
        fixture: 'default',
        setup: CORRECT_OPEN,
      },
    });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;

    const reset = async () => {
      await session.page.goto(FIXTURE, { waitUntil: 'load' });
      await applySetup(session.page, compiled.spec.substrate.setup);
    };
    const r = await verify({
      spec: compiled.spec,
      run: 'unpatched',
      gates: [createBehaviorGate(session, { reset })],
    });
    expect(r.verdict, JSON.stringify(r.target, null, 2)).toBe('PASS');
  });
});
