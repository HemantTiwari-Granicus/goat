import { describe, expect, it } from 'vitest';
import { compileSpec, type CompileSpecInput } from '@wcag-bot/mcp-server';
import type { Substrate } from '@wcag-bot/assertion-spec';
import { run, type Io } from '../src/commands.js';

/**
 * Release-facing catalogue compatibility fixture.
 *
 * Keep this list reviewed and explicit.  Deriving it from the implementation
 * would make a deleted entry invisible, and a count-only assertion would allow
 * one public key to be silently replaced by another.
 */
export const PUBLIC_CATALOGUE_KEYS = [
  'act:97a4e1', 'act:c487ae', 'act:e086e5', 'act:23a2a8', 'act:59796f',
  'act:cae760', 'act:m6b1q3', 'act:ffd0e9', 'act:5f99a7', 'act:5c01ea',
  'act:674b10', 'act:4e8ab6', 'act:bc4a75', 'act:6cfa84', 'act:a25f45',
  'act:afw4f7', 'act:oj04fd', 'act:80af7b', 'act:b5c3f8', 'act:bf051a',
  'act:2779a5', 'act:b4f0c3', 'act:bc659a',
  'pattern:composite-arrow-traversal', 'pattern:composite-arrow-boundary',
  'pattern:focus-moves-to-destination-on-open', 'pattern:focus-moves-into-region-on-open',
  'pattern:failed-submit-focuses-first-error', 'pattern:bypass-block-skip-link',
  'pattern:navigation-landmark-name', 'pattern:declared-decorative-icon-hidden',
  'pattern:checkbox-visible-label-hidden',
  'pattern:generic-wrapper-has-no-aria-label', 'pattern:table-column-header-scope',
  'pattern:pointer-activation-reaches-target',
  'pattern:keyboard-focus-exposes-tooltip', 'pattern:dialog-cancellation-preserves-state',
  'pattern:section-navigation-collapsed', 'pattern:section-navigation-expanded',
  'pattern:section-navigation-static', 'pattern:escape-navigates-parent',
  'pattern:dialog-focus-management',
  'abstain:no-key', 'abstain:too-vague', 'abstain:ambiguous',
] as const;

const patternParams: Readonly<Record<string, Readonly<Record<string, string | number>>>> = {
  'pattern:composite-arrow-traversal': { composite: '#fixture' },
  'pattern:composite-arrow-boundary': { composite: '#fixture' },
  'pattern:focus-moves-to-destination-on-open': { trigger: '#fixture', region: '#fixture', ready: '#fixture', destination: '#fixture' },
  'pattern:focus-moves-into-region-on-open': { trigger: '#fixture', region: '#fixture' },
  'pattern:failed-submit-focuses-first-error': { errorTarget: '#fixture', form: '#fixture', orderedFields: '#fixture', submit: '#fixture' },
  'pattern:bypass-block-skip-link': { link: '#fixture', bypasses: '#fixture' },
  'pattern:navigation-landmark-name': { navigation: '#fixture', name: 'fixture navigation' },
  'pattern:declared-decorative-icon-hidden': { icon: '#fixture', control: '#fixture', name: 'fixture checkbox' },
  'pattern:generic-wrapper-has-no-aria-label': { count: 1, selector: '#fixture' },
  'pattern:table-column-header-scope': { count: 2, headers: 'table thead th' },
  'pattern:pointer-activation-reaches-target': { item: '#fixture' },
  'pattern:keyboard-focus-exposes-tooltip': { actions: '#fixture' },
  'pattern:dialog-cancellation-preserves-state': { data: '#fixture', dialog: '#fixture', invoker: '#fixture', navigation: '#fixture' },
  'pattern:section-navigation-collapsed': { collapse: '#fixture', destination: '#fixture', firstField: '#fixture', navControl: '#fixture', panel: '#fixture', section: '#fixture' },
  'pattern:section-navigation-expanded': { collapse: '#fixture', destination: '#fixture', firstField: '#fixture', navControl: '#fixture', panel: '#fixture', section: '#fixture' },
  'pattern:section-navigation-static': { destination: '#fixture', firstField: '#fixture', navControl: '#fixture', panel: '#fixture', section: '#fixture' },
  'pattern:escape-navigates-parent': { childInvoker: '#fixture', childMarker: '#fixture', childText: 'Child', destination: '#fixture', destinationText: 'Parent', invoker: '#fixture', panel: '#fixture', parentMarker: '#fixture', parentText: 'Root' },
  'pattern:dialog-focus-management': { dialog: '#fixture', invoker: '#fixture', within: '#fixture' },
  'pattern:checkbox-visible-label-hidden': { root: '#checkbox-label', name: 'Dog' },
};

const ticket = { key: 'catalogue-fixture', url: 'https://example.test/catalogue', title: 'catalogue', body: '' };
const substrate = { kind: 'component', harnessUrl: 'http://localhost:6006/iframe.html?id=catalogue', component: 'Catalogue', fixture: 'default' } satisfies Substrate;

function sink(): { io: Io; out: string[]; err: string[] } {
  const out: string[] = [];
  const err: string[] = [];
  return { io: { out: (text) => out.push(text), err: (text) => err.push(text) }, out, err };
}

describe('public catalogue compatibility', () => {
  it('publishes exactly the reviewed key identities', async () => {
    const captured = sink();
    expect(await run(['keys', '--json'], captured.io)).toBe(0);
    const rows = JSON.parse(captured.out.join('')) as { key: string }[];
    expect(rows.map((row) => row.key)).toEqual(PUBLIC_CATALOGUE_KEYS);
  });

  it('compiles every executable catalogue entry in the fixture', () => {
    for (const key of PUBLIC_CATALOGUE_KEYS) {
      if (key.startsWith('abstain:')) continue;
      const input: CompileSpecInput = {
        key,
        ticket,
        substrate,
        ...(key.startsWith('pattern:') ? { params: patternParams[key] } : {}),
      };
      const result = compileSpec(input);
      expect(result.status, `${key}: ${result.status === 'compiled' ? 'compiled' : result.reason}`).toBe('compiled');
    }
  });

  it('compiles the exact table-header value through the public CLI entry point', async () => {
    const compiled = sink();
    expect(await run([
      'compile', '--key', 'pattern:table-column-header-scope',
      '--param', 'headers=table thead th', '--param', 'count=2',
      '--ticket-key', 'MOS-1909', '--ticket-url', 'https://jira.granicus.com/browse/MOS-1909',
      '--ticket-title', 'DataView header scope', '--url', substrate.harnessUrl,
      '--kind', 'component', '--component', 'DataView', '--json',
    ], compiled.io)).toBe(0);
    const spec = JSON.parse(compiled.out.join('')) as { assertions: unknown[] };
    expect(spec.assertions).toEqual([
      { kind: 'dom', id: 'column-header-scope', selector: 'table thead th', expect: { attributePresent: { scope: 'col' }, count: 2 } },
    ]);
  });

  it('refuses an absent or zero measured header set through the public CLI', async () => {
    const args = [
      'compile', '--key', 'pattern:table-column-header-scope',
      '--param', 'headers=table thead th',
      '--ticket-key', 'MOS-1909', '--ticket-url', 'https://jira.granicus.com/browse/MOS-1909',
      '--ticket-title', 'DataView header scope', '--url', substrate.harnessUrl,
      '--kind', 'component', '--component', 'DataView', '--json',
    ];
    const missing = sink();
    expect(await run(args, missing.io)).toBe(1);
    expect(missing.err.join('\n')).toMatch(/count/);

    const zero = sink();
    expect(await run([...args, '--param', 'count=0'], zero.io)).toBe(1);
    expect(zero.err.join('\n')).toMatch(/greater than or equal to 1/);
  });

  it('compiles exact checkbox label hiding and exposed explicit name through the public CLI', async () => {
    const compiled = sink();
    expect(await run([
      'compile', '--key', 'pattern:checkbox-visible-label-hidden',
      '--param', 'root=label[data-testid="label-test-id"]',
      '--param', 'name=Dog',
      '--ticket-key', 'MOS-1906', '--ticket-url', 'https://jira.granicus.com/browse/MOS-1906',
      '--ticket-title', 'Checkbox duplicate label announcement', '--url', substrate.harnessUrl,
      '--kind', 'component', '--component', 'CheckboxList', '--json',
    ], compiled.io)).toBe(0);
    const spec = JSON.parse(compiled.out.join('')) as { assertions: unknown[] };
    expect(spec.assertions).toEqual([
      { kind: 'dom', id: 'one-checkbox-label-root', selector: ':is(label[data-testid="label-test-id"])', expect: { count: 1 } },
      { kind: 'dom', id: 'one-outer-label-visible', selector: ':is(label[data-testid="label-test-id"]) > span:last-child', expect: { count: 1, attributeAbsent: ['aria-hidden'] } },
      { kind: 'dom', id: 'visible-label-hidden', selector: ':is(label[data-testid="label-test-id"]) > span:last-child > span[data-checkbox-visible-label]', expect: { count: 1, attributePresent: { 'aria-hidden': 'true' } } },
      { kind: 'dom', id: 'checkbox-explicit-name', selector: ':is(label[data-testid="label-test-id"]) input[type="checkbox"]', expect: { count: 1, attributePresent: { 'aria-label': 'Dog' } } },
      { kind: 'ax-node', id: 'checkbox-exposed-with-name', selector: ':is(label[data-testid="label-test-id"]) input[type="checkbox"]', expect: { role: 'checkbox', name: 'Dog' }, mustExist: true },
    ]);
  });

  it('refuses an under-specified checkbox root and unknown count through the public CLI', async () => {
    const args = [
      'compile', '--key', 'pattern:checkbox-visible-label-hidden',
      '--param', 'root=#checkbox-label', '--param', 'name=Dog',
      '--ticket-key', 'MOS-1906', '--ticket-url', 'https://jira.granicus.com/browse/MOS-1906',
      '--ticket-title', 'Checkbox duplicate label announcement', '--url', substrate.harnessUrl,
      '--kind', 'component', '--component', 'CheckboxList', '--json',
    ];
    const missing = sink();
    expect(await run([
      'compile', '--key', 'pattern:checkbox-visible-label-hidden', '--param', 'root=#checkbox-label',
      '--ticket-key', 'MOS-1906', '--ticket-url', 'https://jira.granicus.com/browse/MOS-1906',
      '--ticket-title', 'Checkbox duplicate label announcement', '--url', substrate.harnessUrl,
      '--kind', 'component', '--component', 'CheckboxList', '--json',
    ], missing.io)).toBe(1);
    expect(missing.err.join('\n')).toMatch(/name/);
    const unknown = sink();
    expect(await run([...args, '--param', 'count=1'], unknown.io)).toBe(1);
    expect(unknown.err.join('\n')).toMatch(/does not declare.*count/i);
  });

  it('keeps abstentions public and refuses them at the compiler boundary', () => {
    const abstentions = PUBLIC_CATALOGUE_KEYS.filter((key) => key.startsWith('abstain:'));
    expect(abstentions).toEqual([
      'abstain:no-key', 'abstain:too-vague', 'abstain:ambiguous',
    ]);
    for (const key of abstentions) {
      const result = compileSpec({ key, ticket, substrate });
      expect(result.status, key).toBe('refused');
      if (result.status === 'refused') expect(result.refusal.kind, key).toBe('abstention');
    }
  });
});
