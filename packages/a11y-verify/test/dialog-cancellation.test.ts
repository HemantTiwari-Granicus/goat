import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { withReadinessSetup, withSpecId, type AssertionSpec } from '@wcag-bot/assertion-spec';
import { compileFromKey } from '@wcag-bot/gate0';
import { PlaywrightSubstrate, createBehaviorGate, verify, type EngineName, type PageSession } from '../src/index.js';

const fixture = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), 'fixtures/dialog-cancellation.html')).href;
const ticket = { key: 'CANCEL-1', url: 'https://t.example.com/CANCEL-1', title: 'dialog cancellation', body: '' };
const ENGINES: readonly EngineName[] = ['chromium', 'webkit'];

function spec(params: Record<string, string>): AssertionSpec {
  return withSpecId({
    specVersion: 1, ticket, criterion: { wcagSc: '2.4.3', level: 'A' },
    substrate: { kind: 'component', harnessUrl: fixture, component: 'DialogCancellation', fixture: 'default' },
    target: { selector: '#safe-dialog' },
    assertions: [{ kind: 'behavior', id: 'cancel', scenario: 'escape-cancels-dialog-preserving-state', params }],
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });
}

describe.each(ENGINES)('%s dialog cancellation effects', (engine) => {
  let substrate: PlaywrightSubstrate;
  let session: PageSession;

  async function run(params: Record<string, string>) {
    const value = spec(params);
    const reset = () => session.page.goto(fixture, { waitUntil: 'load' }).then(() => undefined);
    return verify({ spec: value, run: 'unpatched', gates: [createBehaviorGate(session, { reset })] });
  }

  beforeAll(async () => {
    substrate = new PlaywrightSubstrate();
    session = await substrate.open(spec({ invoker: '#open-safe', dialog: '#safe-dialog', data: '#draft', navigation: '#current-page' }), { engine });
  }, 60_000);
  afterAll(async () => { await session?.close(); await substrate?.dispose(); });
  it('passes only after Escape preserves state, restores focus and permits reopening', async () => {
    const result = await run({ invoker: '#open-safe', dialog: '#safe-dialog', data: '#draft', navigation: '#current-page' });
    expect(result.verdict, JSON.stringify(result, null, 2)).toBe('PASS');
  });

  it('fails a close path that discards the edited data', async () => {
    const result = await run({ invoker: '#open-lossy', dialog: '#lossy-dialog', data: '#lossy-draft', navigation: '#lossy-page' });
    expect(result.verdict).toBe('FAIL');
    expect(result.target[0]?.actual).toMatch(/data state changed/i);
  });

  it('fails a close path that changes navigation', async () => {
    const result = await run({ invoker: '#open-nav-loss', dialog: '#nav-loss-dialog', data: '#nav-draft', navigation: '#nav-page' });
    expect(result.verdict).toBe('FAIL');
    expect(result.target[0]?.actual).toMatch(/URL changed/i);
  });

  it('fails a cancellation that changes declared navigation state without changing URL', async () => {
    const result = await run({
      invoker: '#open-state-nav-loss', dialog: '#state-nav-loss-dialog', data: '#state-nav-draft', navigation: '#state-nav',
    });
    expect(result.verdict).toBe('FAIL');
    expect(result.target[0]?.actual).toMatch(/navigation state changed/i);
  });

  it('fails a cancellation that drops only one selected option from a multiple select', async () => {
    const result = await run({
      invoker: '#open-multiple-select-loss', dialog: '#multiple-select-loss-dialog', data: '#multiple-select-data', navigation: '#multiple-select-page',
    });
    expect(result.verdict).toBe('FAIL');
    expect(result.target[0]?.actual).toMatch(/data state changed/i);
  });

  it('fails a handler that becomes destructive only when the reopened dialog is cancelled', async () => {
    const result = await run({
      invoker: '#open-second-cancel', dialog: '#second-cancel-dialog', data: '#second-cancel-draft', navigation: '#second-cancel-page',
    });
    expect(result.verdict).toBe('FAIL');
    expect(result.target[0]?.actual).toMatch(/second Escape|URL changed/i);
  });

  it('passes a conditionally mounted dialog and snapshots nested edited controls', async () => {
    const result = await run({
      invoker: '#open-mounted', dialog: '#mounted-dialog', data: '#mounted-data', navigation: '#mounted-page',
    });
    expect(result.verdict, JSON.stringify(result, null, 2)).toBe('PASS');
  });

  it('fails when an unmounted dialog cancellation destructively changes a nested edited control', async () => {
    const result = await run({
      invoker: '#open-mounted-lossy', dialog: '#mounted-lossy-dialog', data: '#mounted-lossy-data', navigation: '#mounted-lossy-page',
    });
    expect(result.verdict).toBe('FAIL');
    expect(result.target[0]?.actual).toMatch(/data state changed/i);
  });

  it('keeps the explicit destructive confirmation distinct from Escape cancellation', async () => {
    await session.page.goto(fixture, { waitUntil: 'load' });
    await session.page.locator('#open-safe').click();
    await session.page.locator('#safe-confirm').click();
    expect(await session.page.locator('#draft').inputValue()).toBe('');
    expect(session.page.url()).toMatch(/#discarded$/);
  });

  it('compiles the state-preserving cancellation pattern through Gate 0', () => {
    const result = compileFromKey({
      key: 'pattern:dialog-cancellation-preserves-state',
      params: { invoker: '#open-safe', dialog: '#safe-dialog', data: '#draft', navigation: '#current-page' },
      ticket,
      substrate: { kind: 'component', harnessUrl: fixture, component: 'DialogCancellation', fixture: 'default' },
    });
    expect(result.ok).toBe(true);
    if (result.ok) expect(result.spec.assertions[0]).toMatchObject({ scenario: 'escape-cancels-dialog-preserving-state' });
  });

  it('opens a public compiled recipe after readiness setup while its dialog is conditionally absent', async () => {
    const compiled = compileFromKey({
      key: 'pattern:dialog-cancellation-preserves-state',
      params: { invoker: '#open-mounted', dialog: '#mounted-dialog', data: '#mounted-data', navigation: '#mounted-page' },
      ticket,
      substrate: { kind: 'component', harnessUrl: fixture, component: 'DialogCancellation', fixture: 'default' },
    });
    expect(compiled.ok).toBe(true);
    if (!compiled.ok) return;
    expect(compiled.spec.target.selector).toBe('#open-mounted');
    const ready = withReadinessSetup(compiled.spec);
    const readySession = await substrate.open(ready, { engine });
    try {
      expect(await readySession.page.locator('#open-mounted').count()).toBe(1);
      expect(await readySession.page.locator('#mounted-dialog').count()).toBe(0);
    } finally {
      await readySession.close();
    }
  });
});
