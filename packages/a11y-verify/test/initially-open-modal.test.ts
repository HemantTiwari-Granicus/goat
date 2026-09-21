import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { compileFromKey } from '@wcag-bot/gate0';
import { PlaywrightSubstrate, createBehaviorGate, verify, applySetup } from '../src/index.js';

let substrate: PlaywrightSubstrate;
beforeAll(() => { substrate = new PlaywrightSubstrate(); });
afterAll(async () => { await substrate.dispose(); });

async function run(mode: string) {
  const url = pathToFileURL(resolve('test/fixtures/initially-open-modal.html'));
  url.searchParams.set('mode', mode);
  const compiled = compileFromKey({
    key: 'pattern:dialog-focus-management', params: { within: '#dialog', dialog: '#dialog', invoker: '#open' },
    ticket: { key: 'T-1', url: 'https://example.com/T-1', title: 'Initial open state', body: '' },
    substrate: { kind: 'component', harnessUrl: url.href, component: 'Modal', fixture: mode, setup: [{ do: 'click', selector: '#open' }] },
    targetSelector: 'body',
  });
  if (!compiled.ok) throw new Error(JSON.stringify(compiled));
  const session = await substrate.open(compiled.spec);
  try {
    const reset = async () => {
      await session.page.goto(url.href);
      await applySetup(session.page, compiled.spec.substrate.setup);
    };
    const result = await verify({ spec: compiled.spec, gates: [createBehaviorGate(session, { reset })] });
    return result.target.find(o => o.assertionId === 'restore');
  } finally { await session.close(); }
}

describe('focus restoration when shared setup opens a modal', () => {
  it('passes a modal whose backdrop blocks its invoker while open', async () => {
    expect((await run('good'))?.status).toBe('pass');
  });
  it('rejects a close that strands focus', async () => {
    expect((await run('stranded'))?.status).toBe('fail');
  });
  it('reports failed dismissal rather than timing out clicking behind the modal', async () => {
    expect((await run('stuck'))?.status).toBe('fail');
  });
});
