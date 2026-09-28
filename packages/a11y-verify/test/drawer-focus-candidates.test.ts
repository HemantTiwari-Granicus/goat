import { describe, expect, it } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { compileFromKey } from '@wcag-bot/gate0';
import { PlaywrightSubstrate, createRegressionGate, createStandardGates, scanForRegression, verify, type EngineName } from '../src/index.js';

const fixture = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), 'fixtures/drawer-focus-candidates.html'));
const ticket = { key: 'MOS-1908', url: 'https://jira.granicus.com/browse/MOS-1908', title: 'Drawer candidate focus', body: '' };
const defectModes = ['disabled-fieldset', 'disabled-tabindex', 'hidden-focus'] as const;
const correctedModes = ['disabled-fieldset-corrected', 'disabled-tabindex-corrected', 'hidden-focus-corrected'] as const;
const ENGINES: readonly EngineName[] = ['chromium', 'webkit'];

async function observe(mode: string, engine: EngineName) {
  const url = new URL(fixture.href);
  url.searchParams.set('mode', mode);
  const compiled = compileFromKey({
    key: 'pattern:focus-moves-to-destination-on-open',
    params: { trigger: '#open', region: '#drawer', ready: '#drawer.ready', destination: '#visible-destination' },
    ticket,
    substrate: { kind: 'component', harnessUrl: url.href, component: 'Drawers', fixture: mode },
  });
  if (!compiled.ok) throw new Error(JSON.stringify(compiled));
  const substrate = new PlaywrightSubstrate();
  const session = await substrate.open(compiled.spec, { engine });
  try {
    const reset = async () => { await session.page.goto(url.href, { waitUntil: 'load' }); };
    const result = await verify({ spec: compiled.spec, run: 'unpatched', gates: createStandardGates(session, { reset }) });
    const state = await session.page.locator('#drawer-state').evaluate(node => ({
      initial: node.getAttribute('data-initial'), action: node.getAttribute('data-action'), observation: node.getAttribute('data-observation'),
    }));
    return { status: result.target.find(outcome => outcome.assertionId === 'opens')?.status, state };
  } finally { await session.close(); await substrate.dispose(); }
}

async function scanScope(mode: 'good' | 'unavailable-scan', engine: EngineName) {
  const url = new URL(fixture.href);
  url.searchParams.set('mode', mode);
  const compiled = compileFromKey({
    key: 'pattern:focus-moves-to-destination-on-open',
    params: { trigger: '#open', region: '#drawer', ready: '#drawer.ready', destination: '#visible-destination' },
    ticket,
    substrate: { kind: 'component', harnessUrl: url.href, component: 'Drawers', fixture: `${mode}-scope` },
  });
  if (!compiled.ok) throw new Error(JSON.stringify(compiled));
  const substrate = new PlaywrightSubstrate();
  const session = await substrate.open(compiled.spec, { engine });
  try {
    await session.page.goto(url.href, { waitUntil: 'load' });
    const baseline = await scanForRegression(session, '#drawer');
    await session.page.locator('#open').click();
    const result = await verify({
      spec: compiled.spec,
      run: 'unpatched',
      gates: [createRegressionGate(session, { baseline, intendedScope: '#drawer' })],
    });
    const state = await session.page.locator('#drawer-state').evaluate(node => ({
      initial: node.getAttribute('data-initial'), action: node.getAttribute('data-action'), observation: node.getAttribute('data-observation'),
    }));
    return { gate: result.gates.G5?.status, detail: result.gates.G5?.detail, state };
  } finally { await session.close(); await substrate.dispose(); }
}

describe('MOS-1908 drawer focus candidates use the compiled opening-focus gate', () => {
  it.each(ENGINES)('%s rejects disabled and hidden candidates while recording the initial/action/observation states', async engine => {
    for (const mode of defectModes) {
      const result = await observe(mode, engine);
      expect(result.status, mode).toBe('fail');
      expect(result.state.initial).toBe('drawer-closed');
      expect(result.state.action).toBe('open-drawer');
      expect(result.state.observation).toContain((mode as string) === 'disappearing-drawer' ? 'disappeared' : 'candidate');
    }
  }, 30_000);

  it.each(ENGINES)('%s reports an unavailable opening observation as inconclusive, never as a passing candidate defect', async engine => {
    const result = await observe('unavailable-scan', engine);
    expect(result.status).toBe('inconclusive');
    expect(result.state).toMatchObject({ initial: 'drawer-closed', action: 'open-drawer', observation: 'drawer-unavailable-before-readiness' });
  }, 15_000);

  it.each(ENGINES)('%s reports a drawer that disappears during the opening observation as inconclusive', async engine => {
    const result = await observe('disappearing-drawer', engine);
    expect(result.status).toBe('inconclusive');
    expect(result.state).toMatchObject({ initial: 'drawer-closed', action: 'open-drawer', observation: 'drawer-disappeared-after-readiness' });
  }, 15_000);

  it.each(ENGINES)('%s accepts the corrected eligible focus choice for each candidate filter', async engine => {
    for (const mode of correctedModes) {
      const result = await observe(mode, engine);
      expect(result.status, mode).toBe('pass');
      expect(result.state.observation).toBe(`${mode}-visible-destination-focused`);
    }
  }, 20_000);

  it.each(ENGINES)('%s distinguishes a stable drawer regression scope from a drawer that disappears before the scan', async engine => {
    const stable = await scanScope('good', engine);
    expect(stable.gate, JSON.stringify(stable)).toBe('pass');
    expect(stable.state).toMatchObject({ initial: 'drawer-closed', action: 'open-drawer', observation: 'visible-destination-focused' });
    const unavailable = await scanScope('unavailable-scan', engine);
    expect(unavailable.gate).toBe('inconclusive');
    expect(String(unavailable.detail?.error)).toMatch(/scope.*matched no element/i);
    expect(unavailable.state).toMatchObject({ initial: 'drawer-closed', action: 'open-drawer', observation: 'drawer-unavailable-before-readiness' });
  }, 30_000);

  it('resets every scenario and produces the same results in reverse order', async () => {
    const forward = new Map<string, string | undefined>();
    for (const mode of [...defectModes, 'unavailable-scan']) forward.set(mode, (await observe(mode, 'chromium')).status);
    const reverse = new Map<string, string | undefined>();
    for (const mode of [...defectModes, 'unavailable-scan'].reverse()) reverse.set(mode, (await observe(mode, 'chromium')).status);
    expect([...reverse.entries()].sort()).toEqual([...forward.entries()].sort());
    expect([...forward.values()]).not.toContain('pass');
  }, 45_000);
});
