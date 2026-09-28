import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { compileFromKey } from '@wcag-bot/gate0';
import { PlaywrightSubstrate, createStandardGates, verify } from '../src/index.js';

let substrate: PlaywrightSubstrate;
beforeAll(() => { substrate = new PlaywrightSubstrate(); });
afterAll(async () => { await substrate.dispose(); });

async function run(mode: string, destination = '#heading') {
  const url = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), 'fixtures/open-destination.html'));
  url.searchParams.set('mode', mode);
  const compiled = compileFromKey({
    key: 'pattern:focus-moves-to-destination-on-open',
    params: { trigger: '#open', region: '#panel', ready: '#panel.ready', destination },
    ticket: { key: 'MOS-1908', url: 'https://jira.granicus.com/browse/MOS-1908', title: 'Opening focus', body: '' },
    substrate: { kind: 'component', harnessUrl: url.href, component: 'OpenDestination', fixture: mode },
  });
  if (!compiled.ok) throw new Error(JSON.stringify(compiled));
  const session = await substrate.open(compiled.spec);
  try {
    const reset = async () => { await session.page.goto(url.href); };
    const result = await verify({ spec: compiled.spec, gates: createStandardGates(session, { reset }) });
    return result.target.find(o => o.assertionId === 'opens');
  } finally { await session.close(); }
}

describe('MOS-1908 exact destination through the compiled standard gates', () => {
  it('waits past the opening animation and accepts exact heading focus', async () => {
    expect((await run('good'))?.status).toBe('pass');
  });
  it.each(['container', 'wrong', 'outside'])('rejects %s focus despite an open region', async mode => {
    expect((await run(mode))?.status).toBe('fail');
  });
  it('does not certify focus when content never becomes ready', async () => {
    expect((await run('never-ready'))?.status).toBe('inconclusive');
  }, 10_000);
  it.each(['#outside', 'h1', '#missing'])('refuses an invalid destination %s', async destination => {
    expect((await run('good', destination))?.status).toBe('inconclusive');
  });
});
