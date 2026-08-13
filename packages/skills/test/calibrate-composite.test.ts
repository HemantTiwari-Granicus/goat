/**
 * Fixture calibration for composite-widget-keyboard testableClaims.
 * Imports ARIA-AT rather than restating assertion CSV.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { withSpecId, type Assertion, type AssertionSpec } from '@wcag-bot/assertion-spec';
import {
  PlaywrightSubstrate,
  createBehaviorGate,
  verify,
  type PageSession,
} from '@wcag-bot/a11y-verify';
import { getRequiredAssertions } from '@wcag-bot/aria-at-data';
import { loadSkillCatalog, defaultSkillsDir } from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, 'fixtures/composite-widget-keyboard.html')).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

function specFor(assertions: Assertion[], selector: string): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: {
      key: 'SKILL-COMPOSITE',
      url: 'https://t.example.com/SKILL-COMPOSITE',
      title: 'composite keyboard skill calibration',
      body: '',
    },
    criterion: { wcagSc: '2.1.1', level: 'A' },
    substrate: {
      kind: 'component',
      harnessUrl: FIXTURE,
      component: 'CompositeKeyboardSkill',
      fixture: 'default',
    },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });
}

async function runBehavior(assertions: Assertion[], selector: string) {
  const spec = specFor(assertions, selector);
  const reset = async () => {
    await session.page.goto(FIXTURE, { waitUntil: 'load' });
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

describe('composite-widget-keyboard testableClaims', () => {
  it('skill declares the calibrated claim ids', () => {
    const skill = loadSkillCatalog(defaultSkillsDir()).skills.find(
      (s) => s.id === 'composite-widget-keyboard',
    );
    expect(skill?.testableClaims.map((c) => c.id).sort()).toEqual([
      'activedescendant-import',
      'arrows-stay-within',
      'arrows-traverse',
    ]);
  });

  it('imports ARIA-AT activedescendant menu-button rather than restating it', () => {
    const p1 = getRequiredAssertions('menu-button-actions-active-descendant');
    expect(p1.length).toBeGreaterThan(0);
    expect(p1.some((a) => /menu|button|action/i.test(a.statement))).toBe(true);
  });

  it('arrows-traverse: PASS on a roving menubar', async () => {
    const r = await runBehavior(
      [
        {
          kind: 'behavior',
          id: 'trav',
          scenario: 'arrow-keys-traverse-composite',
          params: { composite: '#nav-roving', key: 'ArrowDown' },
        },
      ],
      '#nav-roving',
    );
    expect(r.verdict).toBe('PASS');
  });

  it('arrows-traverse: PASS on aria-activedescendant listbox', async () => {
    const r = await runBehavior(
      [
        {
          kind: 'behavior',
          id: 'ad',
          scenario: 'arrow-keys-traverse-composite',
          params: { composite: '#nav-ad', key: 'ArrowDown' },
        },
      ],
      '#nav-ad',
    );
    expect(r.verdict).toBe('PASS');
  });

  it('arrows-stay-within: PASS when boundary holds', async () => {
    const r = await runBehavior(
      [
        {
          kind: 'behavior',
          id: 'bound',
          scenario: 'arrow-key-stays-within-composite',
          params: { composite: '#nav-roving', key: 'ArrowDown' },
        },
      ],
      '#nav-roving',
    );
    expect(r.verdict).toBe('PASS');
  });
});
