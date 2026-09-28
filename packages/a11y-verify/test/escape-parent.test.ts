import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { withSpecId, type AssertionSpec } from '@wcag-bot/assertion-spec';
import { PlaywrightSubstrate, createBehaviorGate, verify, type EngineName, type PageSession } from '../src/index.js';

const fixture = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), 'fixtures/escape-parent.html')).href;
const params = (invoker: string) => ({ invoker, childInvoker: '#child', panel: '#panel', parentMarker: '#parent-marker', childMarker: '#parent-marker', destination: '#child', parentText: 'Sitemap', childText: 'Primary', destinationText: 'Primary' });
function specFor(invoker: string): AssertionSpec { return withSpecId({ specVersion: 1, ticket: { key: 'MOS-1940', url: 'https://example.test/MOS-1940', title: 'Escape parent', body: '' }, criterion: { wcagSc: '2.4.3', level: 'A' }, substrate: { kind: 'component', harnessUrl: fixture, component: 'MainMenu', fixture: 'escape-parent' }, target: { selector: '#panel' }, assertions: [{ kind: 'behavior', id: 'escape-parent', scenario: 'escape-navigates-parent', params: params(invoker) }], scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 } }); }

describe.each(['chromium', 'webkit'] as const)('%s escape parent navigation', (engine: EngineName) => {
  let substrate: PlaywrightSubstrate; let session: PageSession;
  beforeAll(async () => { substrate = new PlaywrightSubstrate(); session = await substrate.open(specFor('#open-good'), { engine }); }, 60_000);
  afterAll(async () => { await session?.close(); await substrate?.dispose(); });
  async function run(invoker: string, overrides: Record<string, string> = {}) { const spec = specFor(invoker); const assertion = spec.assertions[0]; if (!assertion || assertion.kind !== 'behavior') throw new Error('fixture assertion must be behavior'); spec.assertions[0] = { ...assertion, params: { ...params(invoker), ...overrides } }; return verify({ spec, run: 'unpatched', gates: [createBehaviorGate(session, { reset: () => session.page.goto(fixture).then(() => undefined) })] }); }
  it('passes a repeated exact parent return', async () => { const result = await run('#open-good'); expect(result.verdict, JSON.stringify(result, null, 2)).toBe('PASS'); });
  it.each(['#open-dismiss', '#open-noop', '#open-wrong'])('fails dismissal, no-op, and wrong parent: %s', async invoker => expect((await run(invoker)).verdict).toBe('FAIL'));
  it('is inconclusive when the required child marker is ambiguous', async () => { const result = await run('#missing'); expect(result.verdict).toBe('INCONCLUSIVE'); });
  it('is inconclusive when an apparent parent marker is outside the declared flyout', async () => expect((await run('#open-good', { parentMarker: '#outside-parent' })).verdict).toBe('INCONCLUSIVE'));
  it('is inconclusive when a different visible panel is supplied', async () => expect((await run('#open-good', { panel: '#other-panel' })).verdict).toBe('INCONCLUSIVE'));
  it('is inconclusive when a required text identity is blank', async () => expect((await run('#open-good', { parentText: '   ' })).verdict).toBe('INCONCLUSIVE'));
});
