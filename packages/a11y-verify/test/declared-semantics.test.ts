import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL } from 'node:url';
import { resolve } from 'node:path';
import { compileFromKey } from '@wcag-bot/gate0';
import { PlaywrightSubstrate, createStandardGates, verify } from '../src/index.js';

let substrate: PlaywrightSubstrate;
beforeAll(() => { substrate = new PlaywrightSubstrate(); });
afterAll(async () => { await substrate.dispose(); });

async function run(kind: 'navigation' | 'icon', mode: string) {
  const url = pathToFileURL(resolve('test/fixtures/declared-semantics.html'));
  url.searchParams.set('mode', mode);
  const compiled = compileFromKey({
    key: kind === 'navigation' ? 'pattern:navigation-landmark-name' : 'pattern:declared-decorative-icon-hidden',
    params: kind === 'navigation' ? { navigation: '#nav', name: 'Form sections' } : { icon: '#icon', control: '#check', name: 'Green' },
    ticket: { key: 'T-1', url: 'https://example.com/T-1', title: 'Declared semantics', body: '' },
    substrate: { kind: 'component', harnessUrl: url.href, component: 'DeclaredSemantics', fixture: mode, setup: [{ do: 'waitFor', selector: 'main' }] },
    targetSelector: 'main',
  });
  if (!compiled.ok) throw new Error(JSON.stringify(compiled));
  const session = await substrate.open(compiled.spec);
  try {
    const result = await verify({ spec: compiled.spec, gates: createStandardGates(session, { reset: async () => { await session.page.goto(url.href); } }) });
    expect(result.target).toEqual(JSON.parse(JSON.stringify(result.target)));
    return result.target;
  } finally { await session.close(); }
}

describe('declared naming and decorative contracts', () => {
  it.each(['navigation', 'icon'] as const)('accepts the good %s contract', async kind => {
    const outcomes = await run(kind, 'good');
    expect(outcomes.length).toBeGreaterThan(0);
    expect(outcomes.every(o => o.status === 'pass')).toBe(true);
  });
  it.each(['unnamed', 'wrong-name', 'duplicate'])('rejects navigation %s', async mode => {
    expect((await run('navigation', mode)).some(o => o.status === 'fail')).toBe(true);
  });
  it.each(['icon-exposed', 'whole-control-hidden', 'missing-icon', 'missing-control'])('does not certify icon %s', async mode => {
    expect((await run('icon', mode)).some(o => o.status !== 'pass')).toBe(true);
  });
});
