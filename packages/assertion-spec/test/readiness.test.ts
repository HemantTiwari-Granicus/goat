import { describe, expect, it } from 'vitest';
import { withReadinessSetup, withSpecId, verifySpecId, type AssertionSpec } from '../src/index.js';

function componentSpec(setup?: AssertionSpec['substrate'] extends { setup?: infer S } ? S : never): AssertionSpec {
  return withSpecId({
    specVersion: 1,
    ticket: { key: 'k', url: 'about:blank', title: 't', body: '' },
    criterion: { wcagSc: '1.4.13', level: 'AA' },
    substrate: {
      kind: 'component',
      harnessUrl: 'http://localhost:10021/iframe.html?id=x--y&viewMode=story',
      component: 'x--y',
      fixture: 'default',
      ...(setup === undefined ? {} : { setup }),
    },
    target: { selector: '.Mos-FieldControl' },
    assertions: [{ kind: 'ax-node', id: 'a', selector: '.Mos-FieldControl', expect: { role: 'group' } }],
    scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
  } as Omit<AssertionSpec, 'specId'>);
}

describe('withReadinessSetup', () => {
  it('waits for the target when a component spec has no setup at all', () => {
    const out = withReadinessSetup(componentSpec());
    expect(out.substrate.kind).toBe('component');
    expect((out.substrate as { setup?: unknown }).setup).toEqual([
      { do: 'waitFor', selector: '.Mos-FieldControl' },
    ]);
  });

  it('recomputes the specId rather than carrying the old one', () => {
    const before = componentSpec();
    const after = withReadinessSetup(before);
    expect(after.specId).not.toBe(before.specId);
    // A spec whose id does not match its content is refused downstream, so a
    // stale id here would turn a readiness step into a tamper report.
    expect(verifySpecId(after)).toBe(true);
  });

  it('changes nothing but the setup and the id', () => {
    const before = componentSpec();
    const after = withReadinessSetup(before);
    expect(after.target).toEqual(before.target);
    expect(after.assertions).toEqual(before.assertions);
    expect((after.substrate as { harnessUrl: string }).harnessUrl).toBe(
      (before.substrate as { harnessUrl: string }).harnessUrl,
    );
  });

  it('is idempotent — a spec that already waits is returned untouched', () => {
    const ready = withReadinessSetup(componentSpec());
    expect(withReadinessSetup(ready)).toBe(ready);
  });

  it('leaves an existing setup alone, whatever it does', () => {
    const spec = componentSpec([{ do: 'click', selector: '#open' }] as never);
    expect(withReadinessSetup(spec)).toBe(spec);
  });

  it('does nothing to a page substrate — there is no story module to wait for', () => {
    const page = withSpecId({
      specVersion: 1,
      ticket: { key: 'k', url: 'about:blank', title: 't', body: '' },
      criterion: { wcagSc: '1.4.13', level: 'AA' },
      substrate: { kind: 'page', url: 'http://localhost:10021/' },
      target: { selector: 'body' },
      assertions: [{ kind: 'ax-node', id: 'a', selector: 'body', expect: { role: 'main' } }],
      scope: { allowedWritePaths: ['src/**'], maxFilesChanged: 3, maxLinesChanged: 50 },
    } as Omit<AssertionSpec, 'specId'>);
    expect(withReadinessSetup(page)).toBe(page);
  });
});
