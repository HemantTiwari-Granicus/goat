/**
 * Fixture calibration for event-timing-teardown testableClaims.
 * Oracle imported by this test only (skill-blind invariant).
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
import { loadSkillCatalog, defaultSkillsDir } from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, 'fixtures/event-timing-teardown.html')).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

function specFor(assertions: Assertion[], selector: string): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: {
      key: 'SKILL-TIMING',
      url: 'https://t.example.com/SKILL-TIMING',
      title: 'event timing skill calibration',
      body: '',
    },
    criterion: { wcagSc: '2.1.1', level: 'A' },
    substrate: {
      kind: 'component',
      harnessUrl: FIXTURE,
      component: 'EventTimingSkill',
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

describe('event-timing-teardown testableClaims', () => {
  it('skill declares the calibrated claim ids', () => {
    const skill = loadSkillCatalog(defaultSkillsDir()).skills.find(
      (s) => s.id === 'event-timing-teardown',
    );
    expect(skill?.testableClaims.map((c) => c.id).sort()).toEqual([
      'pointer-reaches-stable-target',
      'teardown-mid-gesture-fails',
    ]);
  });

  it('pointer-reaches-stable-target: PASS when the item survives the gesture', async () => {
    const r = await runBehavior(
      [
        {
          kind: 'behavior',
          id: 'ok',
          scenario: 'pointer-activation-reaches-target',
          params: { item: '#stable-item' },
        },
      ],
      '#stable-item',
    );
    expect(r.verdict).toBe('PASS');
  });

  it('teardown-mid-gesture-fails: FAIL on the 5071 mousedown teardown shape', async () => {
    const r = await runBehavior(
      [
        {
          kind: 'behavior',
          id: 'torn',
          scenario: 'pointer-activation-reaches-target',
          params: { item: '#torn-item' },
        },
      ],
      '#torn-item',
    );
    expect(r.verdict).toBe('FAIL');
  });
});
