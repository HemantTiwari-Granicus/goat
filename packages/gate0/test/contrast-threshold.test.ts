import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { withSpecId, type AssertionSpec } from '@wcag-bot/assertion-spec';
import { compileFromKey } from '../src/index.js';
import {
  PlaywrightSubstrate,
  createStandardGates,
  verify,
  type PageSession,
} from '../../a11y-verify/src/index.js';

const fixture = pathToFileURL(
  join(dirname(fileURLToPath(import.meta.url)), 'fixtures/contrast-threshold.html'),
).href;
const ticket = { key: 'R5-1', url: 'https://t.example.com/R5-1', title: 'contrast threshold', body: '' };
const substrate = {
  kind: 'component' as const,
  harnessUrl: fixture,
  component: 'ContrastThreshold',
  fixture: 'default',
};

let browser: PlaywrightSubstrate;
let session: PageSession;

function compiled(selector: string) {
  const result = compileFromKey({
    key: 'act:afw4f7',
    ticket,
    substrate,
    targetSelector: selector,
  });
  expect(result.ok, result.ok ? '' : result.reason).toBe(true);
  if (!result.ok) throw new Error(result.reason);
  return result.spec;
}

function stricter(spec: AssertionSpec): AssertionSpec {
  return withSpecId({
    ...spec,
    assertions: spec.assertions.map((assertion) =>
      assertion.kind === 'contrast' ? { ...assertion, minRatio: 4.5 } : assertion,
    ),
  });
}

async function verifySpec(spec: AssertionSpec) {
  const reset = async () => {
    await session.page.goto(fixture, { waitUntil: 'load' });
  };
  return verify({
    spec,
    run: 'unpatched',
    gates: createStandardGates(session, { reset }),
  });
}

beforeAll(async () => {
  browser = new PlaywrightSubstrate();
  session = await browser.open(compiled('#large'));
}, 60_000);

afterAll(async () => {
  await session?.close();
  await browser?.dispose();
});

describe('compiled WCAG contrast threshold', () => {
  it('emits the adaptive WCAG floor through the real compile key', async () => {
    const spec = compiled('#large');
    const contrast = spec.assertions.find((assertion) => assertion.kind === 'contrast');
    expect(contrast?.minRatio).toBe(3);
    const result = await verifySpec(spec);
    expect(result.verdict, JSON.stringify(result, null, 2)).toBe('PASS');
    expect(result.target[0]?.actual).toMatch(/3\.54:1.*24px/);
  });

  it('fails ordinary-size text at the same 3.54:1 ratio', async () => {
    const result = await verifySpec(compiled('#normal'));
    expect(result.verdict).toBe('FAIL');
    expect(result.target[0]?.expected).toMatch(/^contrast ratio >= 4\.5/);
    expect(result.target[0]?.actual).toMatch(/3\.54:1.*16px/);
  });

  it('still fails large text when a caller explicitly asks for 4.5', async () => {
    const result = await verifySpec(stricter(compiled('#large')));
    expect(result.verdict).toBe('FAIL');
    expect(result.target[0]?.expected).toBe('contrast ratio >= 4.5');
    expect(result.target[0]?.actual).toMatch(/3\.54:1.*24px/);
  });

  it('passes the normal-size high-contrast control', async () => {
    const result = await verifySpec(compiled('#high-contrast'));
    expect(result.verdict, JSON.stringify(result, null, 2)).toBe('PASS');
  });

  it('uses the exact 14pt bold boundary rather than a rounded 18.66px cutoff', async () => {
    const below = await verifySpec(compiled('#bold-below'));
    const exact = await verifySpec(compiled('#bold-exact'));
    const above = await verifySpec(compiled('#bold-above'));
    expect(below.verdict, JSON.stringify(below, null, 2)).toBe('FAIL');
    expect(exact.verdict, JSON.stringify(exact, null, 2)).toBe('PASS');
    expect(above.verdict, JSON.stringify(above, null, 2)).toBe('PASS');
    expect(below.target[0]?.actual).toMatch(/3\.54:1.*18\.66px bold/);
    expect(exact.target[0]?.actual).toMatch(/3\.54:1.*18\.6667px bold/);
    expect(above.target[0]?.actual).toMatch(/3\.54:1.*18\.67px bold/);
  });
});
