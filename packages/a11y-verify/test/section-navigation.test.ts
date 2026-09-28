import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { pathToFileURL, fileURLToPath } from 'node:url';
import { dirname, join } from 'node:path';
import { withSpecId, type Assertion, type AssertionSpec } from '@wcag-bot/assertion-spec';
import { compileFromKey } from '@wcag-bot/gate0';
import {
  PlaywrightSubstrate,
  createAriaSnapshotGate,
  createBehaviorGate,
  verify,
  type EngineName,
  type PageSession,
} from '../src/index.js';

const fixture = pathToFileURL(join(dirname(fileURLToPath(import.meta.url)), 'fixtures/section-navigation.html')).href;
const ticket = { key: 'SECTION-1', url: 'https://t.example.com/SECTION-1', title: 'section navigation', body: '' };

const ENGINES: readonly EngineName[] = ['chromium', 'webkit'];

function specFor(assertion: Assertion): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket,
    criterion: { wcagSc: '2.4.3', level: 'A' },
    substrate: { kind: 'component', harnessUrl: fixture, component: 'SectionNavigation', fixture: 'default' },
    target: { selector: 'body' },
    assertions: [assertion],
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  });
}

function collapsible(
  params: Record<string, string>,
): Assertion {
  return { kind: 'behavior', id: 'section', scenario: 'section-navigation-to-collapsible-section', params };
}

describe.each(ENGINES)('%s complete section navigation', (engine) => {
  let substrate: PlaywrightSubstrate;
  let session: PageSession;

  async function run(assertion: Assertion) {
    const spec = specFor(assertion);
    const reset = () => session.page.goto(fixture, { waitUntil: 'load' }).then(() => undefined);
    return verify({ spec, run: 'unpatched', gates: [createBehaviorGate(session, { reset })] });
  }

  beforeAll(async () => {
    substrate = new PlaywrightSubstrate();
    session = await substrate.open(specFor({ kind: 'behavior', id: 'seed', scenario: 'section-navigation-to-static-section', params: {
      navControl: '#go-static', section: '#static-section', panel: '#static-panel', destination: '#static-heading', firstField: '#static-first',
    } }), { engine });
  }, 60_000);

  afterAll(async () => {
    await session?.close();
    await substrate?.dispose();
  });
  it('passes collapsed navigation with the collapse button as destination', async () => {
    const result = await run(collapsible({
      navControl: '#go-collapsed', section: '#collapsed-section', panel: '#collapsed-panel',
      destination: '#collapsed-collapse', firstField: '#collapsed-first', collapse: '#collapsed-collapse', initialState: 'collapsed',
    }));
    expect(result.verdict, JSON.stringify(result, null, 2)).toBe('PASS');
  });

  it('passes expanded navigation with an independent heading destination', async () => {
    const result = await run(collapsible({
      navControl: '#go-expanded', section: '#expanded-section', panel: '#expanded-panel',
      destination: '#expanded-heading', firstField: '#expanded-first', collapse: '#expanded-collapse', initialState: 'expanded',
    }));
    expect(result.verdict, JSON.stringify(result, null, 2)).toBe('PASS');
  });

  it('passes a non-collapsible section in a separate Form instance', async () => {
    const result = await run({
      kind: 'behavior', id: 'static', scenario: 'section-navigation-to-static-section',
      params: { navControl: '#go-static', section: '#static-section', panel: '#static-panel', destination: '#static-heading', firstField: '#static-first' },
    });
    expect(result.verdict, JSON.stringify(result, null, 2)).toBe('PASS');
  });

  it('fails the reviewed focusable heading nested inside a button', async () => {
    const result = await run(collapsible({
      navControl: '#go-bad-heading', section: '#bad-heading-section', panel: '#bad-heading-panel',
      destination: '#bad-heading', firstField: '#bad-heading-first', collapse: '#bad-heading-collapse', initialState: 'collapsed',
    }));
    expect(result.verdict).toBe('FAIL');
    expect(result.target[0]?.actual).toMatch(/heading.*button|destination/i);
  });

  it('fails when navigation reaches the other Form instance', async () => {
    const result = await run(collapsible({
      navControl: '#go-wrong-form', section: '#collapsed-section', panel: '#collapsed-panel',
      destination: '#collapsed-collapse', firstField: '#collapsed-first', collapse: '#collapsed-collapse', initialState: 'collapsed',
    }));
    expect(result.verdict).toBe('FAIL');
    expect(result.target[0]?.actual).toMatch(/not visible|focus did not land/i);
  });

  it('fails when the collapse control omits aria-expanded', async () => {
    const result = await run(collapsible({
      navControl: '#go-missing-state', section: '#missing-state-section', panel: '#missing-state-panel',
      destination: '#missing-state-collapse', firstField: '#missing-state-first', collapse: '#missing-state-collapse', initialState: 'collapsed',
    }));
    expect(result.verdict).toBe('FAIL');
    expect(result.target[0]?.actual).toMatch(/aria-expanded/i);
  });

  it('fails a collapsed target when navigation leaves its panel closed', async () => {
    const result = await run(collapsible({
      navControl: '#go-stays-closed', section: '#stays-closed-section', panel: '#stays-closed-panel',
      destination: '#stays-closed-collapse', firstField: '#stays-closed-first', collapse: '#stays-closed-collapse', initialState: 'collapsed',
    }));
    expect(result.verdict).toBe('FAIL');
    expect(result.target[0]?.actual).toMatch(/not visible after navigation/i);
  });

  it('fails a custom navigation control that implements click but not keyboard activation', async () => {
    const result = await run(collapsible({
      navControl: '#go-click-only', section: '#collapsed-section', panel: '#collapsed-panel',
      destination: '#collapsed-collapse', firstField: '#collapsed-first', collapse: '#collapsed-collapse', initialState: 'collapsed',
    }));
    expect(result.verdict).toBe('FAIL');
    expect(result.target[0]?.actual).toMatch(/not visible after navigation|focus did not land/i);
  });

  it('fails when a separately headed section uses a non-button collapse control', async () => {
    const result = await run(collapsible({
      navControl: '#go-non-button', section: '#non-button-section', panel: '#non-button-panel',
      destination: '#non-button-heading', firstField: '#non-button-first', collapse: '#non-button-collapse', initialState: 'collapsed',
    }));
    expect(result.verdict).toBe('FAIL');
    expect(result.target[0]?.actual).toMatch(/not exposed as a button/i);
  });

  it('fails a duplicate aria-controls target deterministically', async () => {
    const result = await run(collapsible({
      navControl: '#go-duplicate-id', section: '#duplicate-id-section', panel: '[data-declared-panel]',
      destination: '#duplicate-id-collapse', firstField: '#duplicate-id-first', collapse: '#duplicate-id-collapse', initialState: 'collapsed',
    }));
    expect(result.verdict).toBe('FAIL');
    expect(result.target[0]?.actual).toMatch(/resolved to 2 elements|not one scoped panel/i);
  });

  it('allows non-field help controls before the declared first field', async () => {
    const result = await run(collapsible({
      navControl: '#go-help-first', section: '#help-first-section', panel: '#help-first-panel',
      destination: '#help-first-collapse', firstField: '#help-first-field', collapse: '#help-first-collapse', initialState: 'collapsed',
    }));
    expect(result.verdict, JSON.stringify(result, null, 2)).toBe('PASS');
  });

  it('fails when the declared field skips an earlier eligible field in the panel', async () => {
    const result = await run(collapsible({
      navControl: '#go-skipped-earlier', section: '#skipped-earlier-section', panel: '#skipped-earlier-panel',
      destination: '#skipped-earlier-collapse', firstField: '#declared-later-field', collapse: '#skipped-earlier-collapse', initialState: 'collapsed',
    }));
    expect(result.verdict).toBe('FAIL');
    expect(result.target[0]?.actual).toMatch(/eligible field before declared first field/i);
  });

  it('waits for an asynchronously rendered section destination', async () => {
    const result = await run(collapsible({
      navControl: '#go-delayed', section: '#delayed-section', panel: '#delayed-panel',
      destination: '#delayed-heading', firstField: '#delayed-first', collapse: '#delayed-collapse', initialState: 'collapsed',
    }));
    expect(result.verdict, JSON.stringify(result, null, 2)).toBe('PASS');
  }, 15_000);

  it('allows a sibling collapse button after an independent heading before panel fields', async () => {
    const result = await run(collapsible({
      navControl: '#go-heading-before-button', section: '#heading-before-button-section', panel: '#heading-before-button-panel',
      destination: '#heading-before-button-heading', firstField: '#heading-before-button-first', collapse: '#heading-before-button-collapse', initialState: 'collapsed',
    }));
    expect(result.verdict, JSON.stringify(result, null, 2)).toBe('PASS');
  });

  it('keeps the reviewed row-selection mapping as a valid independent control', async () => {
    const { specId: _seedSpecId, ...base } = specFor({ kind: 'behavior', id: 'seed-row', scenario: 'section-navigation-to-static-section', params: {
      navControl: '#go-static', section: '#static-section', panel: '#static-panel', destination: '#static-heading', firstField: '#static-first',
    } });
    const rowSpec = withSpecId({
      ...base,
      assertions: [{ kind: 'ax-node' as const, id: 'row-selected', selector: '#selected-row', expect: { role: 'row', state: { selected: true } } }],
    });
    await session.page.goto(fixture, { waitUntil: 'load' });
    const result = await verify({ spec: rowSpec, run: 'unpatched', gates: [createAriaSnapshotGate(session)] });
    expect(result.verdict, JSON.stringify(result, null, 2)).toBe('PASS');
  });

  it('fails when the row-selection state is omitted, without requiring checkbox speech', async () => {
    const { specId: _seedSpecId, ...base } = specFor({ kind: 'behavior', id: 'seed-row-omitted', scenario: 'section-navigation-to-static-section', params: {
      navControl: '#go-static', section: '#static-section', panel: '#static-panel', destination: '#static-heading', firstField: '#static-first',
    } });
    const rowSpec = withSpecId({
      ...base,
      assertions: [{ kind: 'ax-node' as const, id: 'row-selected', selector: '#selected-row-omitted', expect: { role: 'row', state: { selected: true } } }],
    });
    await session.page.goto(fixture, { waitUntil: 'load' });
    const result = await verify({ spec: rowSpec, run: 'unpatched', gates: [createAriaSnapshotGate(session)] });
    expect(result.verdict, JSON.stringify(result, null, 2)).toBe('FAIL');
  });

  it('compiles separate public keys for collapsed, expanded and static paths', () => {
    const cases = [
      ['pattern:section-navigation-collapsed', { navControl: '#n', section: '#s', panel: '#p', destination: '#d', firstField: '#f', collapse: '#c' }],
      ['pattern:section-navigation-expanded', { navControl: '#n', section: '#s', panel: '#p', destination: '#d', firstField: '#f', collapse: '#c' }],
      ['pattern:section-navigation-static', { navControl: '#n', section: '#s', panel: '#p', destination: '#d', firstField: '#f' }],
    ] as const;
    for (const [key, params] of cases) {
      const compiled = compileFromKey({ key, params, ticket, substrate: { kind: 'component', harnessUrl: fixture, component: 'SectionNavigation', fixture: 'default' } });
      expect(compiled.ok, key).toBe(true);
    }
  });
});
