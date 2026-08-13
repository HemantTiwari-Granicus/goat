/**
 * Fixture calibration for live-regions-announcements testableClaims.
 * Markup presence via G8; announcement timing stays lore.
 */
import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { withSpecId, type Assertion, type AssertionSpec } from '@wcag-bot/assertion-spec';
import {
  PlaywrightSubstrate,
  createDomGate,
  verify,
  type PageSession,
} from '@wcag-bot/a11y-verify';
import { loadSkillCatalog, defaultSkillsDir } from '../src/index.js';

const here = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(here, 'fixtures/live-regions-announcements.html')).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

function specFor(assertions: Assertion[], selector: string): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: {
      key: 'SKILL-LIVE',
      url: 'https://t.example.com/SKILL-LIVE',
      title: 'live regions skill calibration',
      body: '',
    },
    criterion: { wcagSc: '4.1.3', level: 'AA' },
    substrate: {
      kind: 'component',
      harnessUrl: FIXTURE,
      component: 'LiveRegionsSkill',
      fixture: 'default',
    },
    target: { selector },
    assertions,
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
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

describe('live-regions-announcements testableClaims', () => {
  it('skill declares the calibrated claim ids', () => {
    const skill = loadSkillCatalog(defaultSkillsDir()).skills.find(
      (s) => s.id === 'live-regions-announcements',
    );
    expect(skill?.testableClaims.map((c) => c.id).sort()).toEqual([
      'status-region-preexists',
      'status-role-or-live',
    ]);
    expect(skill?.lore.some((c) => c.id === 'same-tick-silent')).toBe(true);
  });

  it('status-role-or-live: PASS when the sink exposes status + aria-live', async () => {
    const assertions: Assertion[] = [
      {
        kind: 'dom',
        id: 'role',
        selector: '#status-sink',
        expect: { attributePresent: { role: 'status', 'aria-live': 'polite' } },
      },
    ];
    const spec = specFor(assertions, '#status-sink');
    await session.page.goto(FIXTURE, { waitUntil: 'load' });
    const r = await verify({
      spec,
      run: 'unpatched',
      gates: [createDomGate(session)],
    });
    expect(r.verdict).toBe('PASS');
  });

  it('status-region-preexists: empty sink is in the DOM before inject', async () => {
    await session.page.goto(FIXTURE, { waitUntil: 'load' });
    const before = await session.page.locator('#status-sink').textContent();
    expect(before).toBe('');
    const assertions: Assertion[] = [
      {
        kind: 'dom',
        id: 'pre',
        selector: '#status-sink',
        expect: { attributePresent: { role: 'status' }, count: 1 },
      },
    ];
    const spec = specFor(assertions, '#status-sink');
    const r = await verify({
      spec,
      run: 'unpatched',
      gates: [createDomGate(session)],
    });
    expect(r.verdict).toBe('PASS');
    await session.page.locator('#announce').click();
    const after = await session.page.locator('#status-sink').textContent();
    expect(after).toMatch(/Saved/);
  });
});
