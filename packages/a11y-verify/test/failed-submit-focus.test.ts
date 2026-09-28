import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import type { SetupStep } from '@wcag-bot/assertion-spec';
import { compileFromKey } from '@wcag-bot/gate0';
import {
  PlaywrightSubstrate,
  applySetup,
  createStandardGates,
  verify,
  type PageSession,
} from '../src/index.js';

const fixture = pathToFileURL(
  join(dirname(fileURLToPath(import.meta.url)), 'fixtures/failed-submit-focus.html'),
).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

async function run(
  id: string,
  errorTarget = `#${id}-first`,
  setup: readonly SetupStep[] = [],
  orderedFields = `#${id} input`,
) {
  const compiled = compileFromKey({
    key: 'pattern:failed-submit-focuses-first-error',
    params: {
      form: `#${id}`,
      submit: `#${id}-submit`,
      errorTarget,
      orderedFields,
    },
    ticket: { key: 'MOS-1910', url: 'https://t.example.com/MOS-1910', title: 'failed submit focus', body: '' },
    substrate: { kind: 'component', harnessUrl: fixture, component: 'FailedSubmitFocus', fixture: 'default', setup: [...setup] },
  });
  if (!compiled.ok) throw new Error(JSON.stringify(compiled));
  const reset = async () => {
    await session.page.goto(fixture, { waitUntil: 'load' });
    await applySetup(session.page, compiled.spec.substrate.setup);
  };
  const result = await verify({
    spec: compiled.spec,
    run: 'unpatched',
    // Exercise the compiled pattern through the product gate composition, not
    // a hand-picked G6 array. Other standard gates skip this behavior-only spec.
    gates: createStandardGates(session, { reset }),
  });
  const outcome = result.target.find((item) => item.assertionId === 'failed-submit-focus');
  if (!outcome) throw new Error(`missing focus outcome: ${JSON.stringify(result)}`);
  return { result, outcome };
}

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  const seed = await compileFromKey({
    key: 'pattern:failed-submit-focuses-first-error',
    params: { form: '#good', submit: '#good-submit', errorTarget: '#good-first', orderedFields: '#good input' },
    ticket: { key: 'MOS-1910', url: 'https://t.example.com/MOS-1910', title: 'failed submit focus', body: '' },
    substrate: { kind: 'component', harnessUrl: fixture, component: 'FailedSubmitFocus', fixture: 'default' },
  });
  if (!seed.ok) throw new Error(JSON.stringify(seed));
  session = await substrate.open(seed.spec);
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

describe('failed-submit-focuses-first-error', () => {
  it('passes the requestAnimationFrame first-error focus control on the compiled standard path', async () => {
    const { result, outcome } = await run('good');
    expect(result.verdict, JSON.stringify(result, null, 2)).toBe('PASS');
    expect(outcome.status).toBe('pass');
  });

  it('fails when validation exposes errors but focus stays on Save', async () => {
    const { result, outcome } = await run('no-move');
    expect(result.verdict).toBe('FAIL');
    expect(outcome.status).toBe('fail');
    expect(outcome.actual).toMatch(/focus did not remain/i);
  });

  it('fails when focus lands on a later invalid field', async () => {
    const { result, outcome } = await run('later');
    expect(result.verdict).toBe('FAIL');
    expect(outcome.actual).toMatch(/focus did not remain/i);
  });

  it('fails when a wrapper rather than the exact invalid field receives focus', async () => {
    const { result, outcome } = await run('wrapper');
    expect(result.verdict).toBe('FAIL');
    expect(outcome.actual).toMatch(/exact focus/i);
  });

  it('waits for delayed validation and focus instead of sampling once', async () => {
    const { result, outcome } = await run('delayed');
    expect(result.verdict, JSON.stringify(result, null, 2)).toBe('PASS');
    expect(outcome.status).toBe('pass');
  });

  it('uses deterministic fill setup to prove a later field is first invalid', async () => {
    const { result, outcome } = await run('second-error', '#second-error-second', [
      { do: 'fill', selector: '#second-error-first', value: 'ok' },
      { do: 'fill', selector: '#second-error-second', value: 'bad' },
      { do: 'focus', selector: '#second-error-submit' },
    ]);
    expect(result.verdict, JSON.stringify(result, null, 2)).toBe('PASS');
    expect(outcome.status).toBe('pass');
  });

  it('fails when focus only visits the first error briefly and escapes', async () => {
    const { result, outcome } = await run('brief');
    expect(result.verdict).toBe('FAIL');
    expect(outcome.actual).toMatch(/focus did not remain/i);
  });

  it('fails rather than passing a no-error submit arm', async () => {
    const { result, outcome } = await run('no-error');
    expect(result.verdict).toBe('FAIL');
    expect(outcome.actual).toMatch(/no visible eligible aria-invalid/i);
  });

  it('abstains when the error-target selector is duplicated', async () => {
    const { result, outcome } = await run('duplicate', '.duplicate-target');
    expect(result.verdict).toBe('INCONCLUSIVE');
    expect(outcome.status).toBe('inconclusive');
    expect(outcome.reason).toMatch(/matched 2 elements/i);
  });

  it('fails when the nominated target is hidden and therefore not eligible', async () => {
    const { result, outcome } = await run('hidden');
    expect(result.verdict).toBe('FAIL');
    expect(outcome.actual).toMatch(/hidden, suppressed, or disabled/i);
  });

  it('abstains when stale setup already focused the requested target', async () => {
    const { result, outcome } = await run('stale');
    expect(result.verdict).toBe('INCONCLUSIVE');
    expect(outcome.status).toBe('inconclusive');
    expect(outcome.reason).toMatch(/already focused/i);
  });

  it('is inconclusive when orderedFields omits an earlier visible invalid field', async () => {
    const { result, outcome } = await run(
      'omitted-earlier',
      '#omitted-earlier-second',
      [],
      '#omitted-earlier-second',
    );
    expect(result.verdict).toBe('INCONCLUSIVE');
    expect(outcome.status).toBe('inconclusive');
    expect(outcome.reason).toMatch(/supplied ordering is insufficient/i);
  });

  it('passes when an invalid composite wrapper omitted from orderedFields is later than the target', async () => {
    const { result, outcome } = await run(
      'omitted-later-wrapper',
      '#omitted-later-wrapper-first',
      [],
      '#omitted-later-wrapper-first',
    );
    expect(result.verdict, JSON.stringify(result, null, 2)).toBe('PASS');
    expect(outcome.status).toBe('pass');
  });

  it('fails when Enter moves focus over stale invalid state without activating Save', async () => {
    const { result, outcome } = await run('stale-no-activation');
    expect(result.verdict).toBe('FAIL');
    expect(outcome.actual).toMatch(/did not produce a trusted activation/i);
  });

  it('accepts repeated invalid state only with exact trusted Save activation', async () => {
    const { result, outcome } = await run('repeated-invalid');
    expect(result.verdict, JSON.stringify(result, null, 2)).toBe('PASS');
    expect(outcome.status).toBe('pass');
    expect(outcome.actual).toMatch(/already marked invalid before activation/i);
    expect(outcome.actual).toMatch(/trusted activation/i);
  });
});
