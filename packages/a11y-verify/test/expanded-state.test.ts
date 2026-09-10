import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { withSpecId, type Assertion, type AssertionSpec } from '@wcag-bot/assertion-spec';
import {
  PlaywrightSubstrate,
  createBehaviorGate,
  verify,
  type PageSession,
} from '../src/index.js';

const fixture = pathToFileURL(
  join(dirname(fileURLToPath(import.meta.url)), 'fixtures/expanded-state.html'),
).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

function specFor(assertion: Assertion, selector = 'body'): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: { key: 'R9-expanded', url: 'https://t.example.com/R9-expanded', title: 'expanded state', body: '' },
    criterion: { wcagSc: '4.1.2', level: 'A' },
    substrate: { kind: 'component', harnessUrl: fixture, component: 'ExpandedState', fixture: 'default' },
    target: { selector },
    assertions: [assertion],
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });
}

async function run(params: Record<string, string> | undefined, selector: string) {
  const assertion: Assertion = {
    kind: 'behavior',
    id: 'expanded',
    scenario: 'expanded-state-flips',
    ...(params ? { params } : {}),
  };
  const spec = specFor(assertion, selector);
  const reset = async () => {
    await session.page.goto(fixture, { waitUntil: 'load' });
  };
  const result = await verify({
    spec,
    run: 'unpatched',
    gates: [createBehaviorGate(session, { reset })],
  });
  const outcome = result.target.find((item) => item.assertionId === 'expanded');
  if (!outcome) throw new Error(`missing expanded outcome: ${JSON.stringify(result)}`);
  return { result, outcome };
}

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open(specFor({ kind: 'behavior', id: 'seed', scenario: 'expanded-state-flips' }));
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

describe('expanded-state-flips region correlation', () => {
  it('abstains when a phantom aria-expanded flip names no region', async () => {
    const { result, outcome } = await run({ trigger: '#phantom' }, '#phantom');
    expect(result.verdict).toBe('INCONCLUSIVE');
    expect(outcome.status).toBe('inconclusive');
    expect(outcome.reason).toMatch(/region|aria-controls/i);
  });

  it('passes a correct disclosure identified by an explicit region selector', async () => {
    const { result, outcome } = await run(
      { trigger: '#explicit', region: '#explicit-panel' },
      '#explicit',
    );
    expect(result.verdict, JSON.stringify(result, null, 2)).toBe('PASS');
    expect(outcome.status).toBe('pass');
  });

  it('fails when an explicit region stays hidden after aria-expanded becomes true', async () => {
    const { result, outcome } = await run(
      { trigger: '#contradiction', region: '#contradiction-panel' },
      '#contradiction',
    );
    expect(result.verdict).toBe('FAIL');
    expect(outcome.status).toBe('fail');
    expect(outcome.actual).toMatch(/not visible|hidden/i);
  });

  it('keeps controls-backed disclosures correlated', async () => {
    const { result, outcome } = await run({ trigger: '#controlled' }, '#controlled');
    expect(result.verdict, JSON.stringify(result, null, 2)).toBe('PASS');
    expect(outcome.status).toBe('pass');
  });

  it('passes a correct collapse', async () => {
    const { result, outcome } = await run({ trigger: '#collapse' }, '#collapse');
    expect(result.verdict, JSON.stringify(result, null, 2)).toBe('PASS');
    expect(outcome.status).toBe('pass');
  });

  it('fails when only one of multiple controlled regions follows the state', async () => {
    const { result, outcome } = await run({ trigger: '#multi-partial' }, '#multi-partial');
    expect(result.verdict).toBe('FAIL');
    expect(outcome.status).toBe('fail');
    expect(outcome.actual).toMatch(/partial-second.*not visible/i);
  });

  it('passes when every controlled region follows the state', async () => {
    const { result, outcome } = await run({ trigger: '#multi-all' }, '#multi-all');
    expect(result.verdict, JSON.stringify(result, null, 2)).toBe('PASS');
    expect(outcome.status).toBe('pass');
  });

  it('abstains when a declared controlled ID does not resolve', async () => {
    const { result, outcome } = await run({ trigger: '#missing-reference' }, '#missing-reference');
    expect(result.verdict).toBe('INCONCLUSIVE');
    expect(outcome.status).toBe('inconclusive');
    expect(outcome.reason).toMatch(/does-not-exist.*did not resolve/i);
  });

  it('abstains when a controlled ID resolves more than once in the trigger root', async () => {
    const { result, outcome } = await run({ trigger: '#duplicate-reference' }, '#duplicate-reference');
    expect(result.verdict).toBe('INCONCLUSIVE');
    expect(outcome.status).toBe('inconclusive');
    expect(outcome.reason).toMatch(/duplicate-panel.*2 elements/i);
  });

  it('does not let an explicit fallback override a declared relationship', async () => {
    const { result, outcome } = await run(
      { trigger: '#precedence', region: '#explicit-good' },
      '#precedence',
    );
    expect(result.verdict).toBe('FAIL');
    expect(outcome.status).toBe('fail');
    expect(outcome.actual).toMatch(/declared-bad.*not visible/i);
  });

  it('abstains when an explicit fallback selector is ambiguous', async () => {
    const { result, outcome } = await run(
      { trigger: '#ambiguous', region: '.ambiguous-panel' },
      '#ambiguous',
    );
    expect(result.verdict).toBe('INCONCLUSIVE');
    expect(outcome.status).toBe('inconclusive');
    expect(outcome.reason).toMatch(/\.ambiguous-panel.*2 regions/i);
  });

  it('waits for a valid delayed region update', async () => {
    const { result, outcome } = await run({ trigger: '#late' }, '#late');
    expect(result.verdict, JSON.stringify(result, null, 2)).toBe('PASS');
    expect(outcome.status).toBe('pass');
  });

  it('resolves aria-controls within the trigger shadow root', async () => {
    const { result, outcome } = await run({ trigger: '#shadow-trigger' }, '#shadow-trigger');
    expect(result.verdict, JSON.stringify(result, null, 2)).toBe('PASS');
    expect(outcome.status).toBe('pass');
  });

  it('does not borrow a same-ID target from another shadow root', async () => {
    const { result, outcome } = await run(
      { trigger: '#cross-root-trigger' },
      '#cross-root-trigger',
    );
    expect(result.verdict).toBe('INCONCLUSIVE');
    expect(outcome.status).toBe('inconclusive');
    expect(outcome.reason).toMatch(/cross-root-panel.*did not resolve.*trigger's root/i);
  });

  it('fails an invalid initial boolean state', async () => {
    const { result, outcome } = await run({ trigger: '#invalid-initial' }, '#invalid-initial');
    expect(result.verdict).toBe('FAIL');
    expect(outcome.status).toBe('fail');
    expect(outcome.actual).toMatch(/mixed.*not a valid token/i);
  });

  it('fails an invalid final boolean state', async () => {
    const { result, outcome } = await run({ trigger: '#invalid-final' }, '#invalid-final');
    expect(result.verdict).toBe('FAIL');
    expect(outcome.status).toBe('fail');
    expect(outcome.actual).toMatch(/mixed.*not a valid token/i);
  });

  it('fails when the boolean state does not change', async () => {
    const { result, outcome } = await run({ trigger: '#unchanged' }, '#unchanged');
    expect(result.verdict).toBe('FAIL');
    expect(outcome.status).toBe('fail');
    expect(outcome.actual).toMatch(/stayed "false"/i);
  });
});
