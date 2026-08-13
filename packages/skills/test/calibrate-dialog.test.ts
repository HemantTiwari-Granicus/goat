/**
 * Fixture calibration for dialog-modal-focus testableClaims.
 *
 * Each testable claim gets a fixture the oracle can decide. Lore is labeled in
 * the skill file and deliberately has no fixture here.
 *
 * The oracle package is imported by this test only — a11y-verify never imports
 * @wcag-bot/skills (skill-blind invariant).
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { withSpecId, type Assertion, type AssertionSpec, type SetupStep } from '@wcag-bot/assertion-spec';
import {
  PlaywrightSubstrate,
  applySetup,
  createBehaviorGate,
  createRulesGate,
  verify,
  type PageSession,
} from '@wcag-bot/a11y-verify';
import { getRequiredAssertions } from '@wcag-bot/aria-at-data';
import { loadSkillCatalog, defaultSkillsDir } from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, 'fixtures/dialog-modal-focus.html')).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

function specFor(
  assertions: Assertion[],
  selector: string,
  setup?: SetupStep[],
): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: {
      key: 'SKILL-DIALOG',
      url: 'https://t.example.com/SKILL-DIALOG',
      title: 'dialog skill calibration',
      body: '',
    },
    criterion: { wcagSc: '2.4.3', level: 'A' },
    substrate: {
      kind: 'component',
      harnessUrl: FIXTURE,
      component: 'DialogSkill',
      fixture: 'default',
      ...(setup ? { setup } : {}),
    },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });
}

const OPEN: SetupStep[] = [{ do: 'click', selector: '#open-good' }];

async function runBehavior(assertions: Assertion[], selector: string, setup?: SetupStep[]) {
  const spec = specFor(assertions, selector, setup);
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
  session = await substrate.open(specFor([], 'body'));
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

describe('dialog-modal-focus testableClaims (oracle can decide)', () => {
  it('skill declares the four calibrated claim ids', () => {
    const skill = loadSkillCatalog(defaultSkillsDir()).skills.find(
      (s) => s.id === 'dialog-modal-focus',
    );
    expect(skill?.testableClaims.map((c) => c.id).sort()).toEqual([
      'aria-hidden-focusable',
      'escape-dismisses',
      'focus-on-open',
      'focus-returns-to-invoker',
      'trap-while-open',
    ]);
  });

  it('imports ARIA-AT modal-dialog rather than restating it', () => {
    const p1 = getRequiredAssertions('modal-dialog');
    expect(p1.length).toBeGreaterThan(0);
    expect(p1.some((a) => /dialog/i.test(a.statement))).toBe(true);
  });

  it('trap-while-open: PASS on a cycling modal', async () => {
    const r = await runBehavior(
      [
        {
          kind: 'behavior',
          id: 'trap',
          scenario: 'focus-trapped-in-dialog',
          params: { within: '#good-dialog' },
        },
      ],
      '#good-dialog',
      OPEN,
    );
    expect(r.verdict).toBe('PASS');
  });

  it('escape-dismisses: PASS on Escape', async () => {
    const r = await runBehavior(
      [
        {
          kind: 'behavior',
          id: 'esc',
          scenario: 'escape-closes',
          params: { target: '#good-dialog' },
        },
      ],
      '#good-dialog',
      OPEN,
    );
    expect(r.verdict).toBe('PASS');
  });

  it('focus-on-open: PASS when opener moves focus in', async () => {
    const r = await runBehavior(
      [
        {
          kind: 'behavior',
          id: 'opens',
          scenario: 'focus-moves-into-region-on-open',
          params: { trigger: '#open-good', region: '#good-dialog' },
        },
      ],
      '#good-dialog',
    );
    expect(r.verdict).toBe('PASS');
  });

  it('aria-hidden-focusable: FAIL when a button sits under aria-hidden', async () => {
    const spec = specFor(
      [{ kind: 'rule', id: 'hidden-focus', engine: 'axe', ruleId: 'aria-hidden-focus' }],
      '#hidden-focusable',
    );
    await session.page.goto(FIXTURE, { waitUntil: 'load' });
    const r = await verify({
      spec,
      run: 'unpatched',
      gates: [createRulesGate(session)],
    });
    expect(r.verdict).toBe('FAIL');
  });

  // Promoted from lore in S1: fixture can decide via G6 focus-returns-to-invoker.
  it('focus-returns-to-invoker: PASS when Escape restores the opener', async () => {
    const r = await runBehavior(
      [
        {
          kind: 'behavior',
          id: 'restore',
          scenario: 'focus-returns-to-invoker',
          params: { invoker: '#open-good', target: '#good-dialog' },
        },
      ],
      '#good-dialog',
    );
    expect(r.verdict).toBe('PASS');
  });
});
