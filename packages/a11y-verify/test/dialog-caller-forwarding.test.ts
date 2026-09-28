import { describe, expect, it } from 'vitest';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { dirname, join } from 'node:path';
import { compileFromKey } from '@wcag-bot/gate0';
import { PlaywrightSubstrate, createBehaviorGate, verify, type EngineName } from '../src/index.js';

const fixture = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), 'fixtures/dialog-caller-forwarding.html'));
const ticket = { key: 'MOS-1929', url: 'https://jira.granicus.com/browse/MOS-1929', title: 'Dialog caller forwarding', body: '' };
const callers = ['generic', 'form', 'address', 'coordinates'] as const;
const ENGINES: readonly EngineName[] = ['chromium', 'webkit'];

async function check(caller: typeof callers[number], mode: 'broken' | 'corrected', engine: EngineName) {
  const url = new URL(fixture.href);
  url.searchParams.set('caller', caller);
  url.searchParams.set('mode', mode);
  const compiled = compileFromKey({
    key: 'pattern:dialog-cancellation-preserves-state',
    params: { invoker: '#invoker', dialog: '#dialog', data: '#data', navigation: '#navigation' },
    ticket,
    substrate: { kind: 'component', harnessUrl: url.href, component: caller, fixture: mode },
  });
  if (!compiled.ok) throw new Error(JSON.stringify(compiled));
  const substrate = new PlaywrightSubstrate();
  const session = await substrate.open(compiled.spec, { engine });
  try {
    const reset = async () => { await session.page.goto(url.href, { waitUntil: 'load' }); };
    const result = await verify({ spec: compiled.spec, run: 'unpatched', gates: [createBehaviorGate(session, { reset })] });
    // The verifier correctly stops at the first broken cancellation. Drive an
    // independent fresh state through both cycles so the fixture records the
    // caller callback's retained data, route and exact focus effects twice.
    await reset();
    const initialData = await session.page.locator('#data').textContent();
    const initialRoute = await session.page.locator('#navigation').textContent();
    for (let cycle = 0; cycle < 2; cycle++) {
      await session.page.locator('#invoker').click();
      await session.page.keyboard.press('Escape');
      expect(await session.page.locator('#dialog').isHidden()).toBe(true);
      expect(await session.page.locator('#invoker').evaluate(node => document.activeElement === node)).toBe(true);
    }
    const effects = await session.page.locator('#effects').evaluate(node => ({
      calls: node.getAttribute('data-close-calls'), data: node.getAttribute('data'), route: node.getAttribute('data-route'), observation: node.getAttribute('data-observation'),
    }));
    return { status: result.target[0]?.status, initialData, initialRoute,
      data: await session.page.locator('#data').textContent(), route: await session.page.locator('#navigation').textContent(), effects };
  } finally { await session.close(); await substrate.dispose(); }
}

describe.each(ENGINES)('%s self-contained Dialog caller forwarding', engine => {
  it('shows a generic Dialog PASS cannot conceal destructive Form, Address and Coordinates callbacks', async () => {
    for (const caller of callers) {
      const broken = await check(caller, 'broken', engine);
      expect(broken.status, `${caller} broken`).toBe(caller === 'generic' ? 'pass' : 'fail');
      expect(broken.effects.calls).toBe('2');
      if (caller === 'generic') {
        expect(broken).toMatchObject({ data: broken.initialData, route: broken.initialRoute });
      } else {
        expect(broken.data).toBe(`${caller}-discarded`);
        expect(broken.route).toBe(`${caller}-departed`);
        expect(broken.effects.observation).toBe('forwarded-event-caused-destructive-callback');
      }

      const corrected = await check(caller, 'corrected', engine);
      expect(corrected.status, `${caller} corrected`).toBe('pass');
      expect(corrected).toMatchObject({ data: corrected.initialData, route: corrected.initialRoute });
      expect(corrected.effects).toMatchObject({ calls: '2', observation: 'cancel-preserved-caller-state' });
    }
  }, 45_000);
});
