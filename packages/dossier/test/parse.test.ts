import { describe, expect, it } from 'vitest';
import { parseDossier, type ParseDossierResult } from '../src/parse.js';
import type { ComponentDossier } from '../src/types.js';
import { validDossierInput } from './dossier-fixture.js';

function okDossier(result: ParseDossierResult): ComponentDossier {
  expect(result.ok, 'expected parseDossier to succeed').toBe(true);
  return (result as { ok: true; dossier: ComponentDossier }).dossier;
}

function errorsOf(result: ParseDossierResult): readonly { path: string; message: string }[] {
  expect(result.ok, 'expected parseDossier to fail').toBe(false);
  return (result as { ok: false; errors: readonly { path: string; message: string }[] }).errors;
}

describe('parseDossier — accepts a well-formed dossier', () => {
  it('parses the fixture', () => {
    const dossier = okDossier(parseDossier(validDossierInput()));
    expect(dossier.componentPath).toBe('src/components/Tooltip.tsx');
    expect(dossier.propChain.status).toBe('known');
    expect(dossier.harnessAddress).toEqual({ status: 'known', value: { kind: 'storybook', storyId: 'components-tooltip--default' } });
  });

  it('accepts a fully "unknown" dossier body (every Researched field unknown)', () => {
    const input = {
      ...validDossierInput(),
      propChain: { status: 'unknown' },
      consumers: { status: 'unknown', reason: 'did not look' },
      harnessAddress: { status: 'unknown' },
      knownQuirks: { status: 'unknown' },
    };
    const dossier = okDossier(parseDossier(input));
    expect(dossier.propChain).toEqual({ status: 'unknown' });
    expect(dossier.consumers).toEqual({ status: 'unknown', reason: 'did not look' });
  });

  it('accepts an abbreviated (7-char) SHA', () => {
    const dossier = okDossier(parseDossier({ ...validDossierInput(), derivedAtSha: 'abc1234' }));
    expect(dossier.derivedAtSha).toBe('abc1234');
  });
});

describe('parseDossier — fails closed on shape problems, never coerces', () => {
  it.each([
    ['null', null],
    ['a number', 42],
    ['a string', 'not a dossier'],
    ['an array', [1, 2, 3]],
  ])('rejects %s as the root value', (_label, value) => {
    const result = parseDossier(value);
    expect(result.ok).toBe(false);
    expect(errorsOf(result)[0]?.path).toBe('<root>');
  });

  it('rejects a missing componentPath', () => {
    const input = validDossierInput();
    delete input['componentPath'];
    const errors = errorsOf(parseDossier(input));
    expect(errors.some((e) => e.path === 'componentPath')).toBe(true);
  });

  it('rejects a whitespace-only componentPath', () => {
    const errors = errorsOf(parseDossier({ ...validDossierInput(), componentPath: '   ' }));
    expect(errors.some((e) => e.path === 'componentPath')).toBe(true);
  });

  it('rejects a componentPath of the wrong type', () => {
    const errors = errorsOf(parseDossier({ ...validDossierInput(), componentPath: 123 }));
    expect(errors.some((e) => e.path === 'componentPath')).toBe(true);
  });

  it('rejects a derivedAtSha that is not SHA-shaped', () => {
    const errors = errorsOf(parseDossier({ ...validDossierInput(), derivedAtSha: 'main' }));
    expect(errors.some((e) => e.path === 'derivedAtSha')).toBe(true);
  });

  it('rejects a derivedAtSha that is too short to be unambiguous', () => {
    const errors = errorsOf(parseDossier({ ...validDossierInput(), derivedAtSha: 'ab1' }));
    expect(errors.some((e) => e.path === 'derivedAtSha')).toBe(true);
  });

  it('rejects an empty repoRoot', () => {
    const errors = errorsOf(parseDossier({ ...validDossierInput(), repoRoot: '' }));
    expect(errors.some((e) => e.path === 'repoRoot')).toBe(true);
  });

  it('rejects an unrecognised top-level key rather than ignoring it', () => {
    const errors = errorsOf(parseDossier({ ...validDossierInput(), extraField: 'sneaky' }));
    expect(errors.some((e) => e.path === '<root>' && e.message.includes('extraField'))).toBe(true);
  });

  it('reports every problem at once, not just the first', () => {
    const errors = errorsOf(
      parseDossier({ ...validDossierInput(), componentPath: '', repoRoot: '', derivedAtSha: 'nope' }),
    );
    const paths = errors.map((e) => e.path).sort();
    expect(paths).toEqual(['componentPath', 'derivedAtSha', 'repoRoot']);
  });
});

describe('parseDossier — Researched<T> fields fail closed on contradictions', () => {
  it('rejects a status that is neither "known" nor "unknown"', () => {
    const errors = errorsOf(parseDossier({ ...validDossierInput(), consumers: { status: 'maybe' } }));
    expect(errors.some((e) => e.path === 'consumers.status')).toBe(true);
  });

  it('rejects status: "known" with no "value" key', () => {
    const errors = errorsOf(parseDossier({ ...validDossierInput(), consumers: { status: 'known' } }));
    expect(errors.some((e) => e.path === 'consumers.value')).toBe(true);
  });

  it('rejects status: "unknown" that also carries a "value" — this is the exact ' +
    '"did not look" vs "there are none" contradiction the type exists to keep apart', () => {
    const errors = errorsOf(
      parseDossier({ ...validDossierInput(), consumers: { status: 'unknown', value: ['src/x.tsx'] } }),
    );
    expect(errors.some((e) => e.path === 'consumers')).toBe(true);
  });

  it('rejects status: "unknown" with a non-string reason', () => {
    const errors = errorsOf(parseDossier({ ...validDossierInput(), consumers: { status: 'unknown', reason: 404 } }));
    expect(errors.some((e) => e.path === 'consumers.reason')).toBe(true);
  });

  it('rejects an unrecognised key alongside status: "known"', () => {
    const errors = errorsOf(
      parseDossier({ ...validDossierInput(), consumers: { status: 'known', value: [], extra: true } }),
    );
    expect(errors.some((e) => e.path === 'consumers')).toBe(true);
  });

  it('rejects a non-string entry inside a known consumers list', () => {
    const errors = errorsOf(
      parseDossier({ ...validDossierInput(), consumers: { status: 'known', value: ['ok.tsx', 42] } }),
    );
    expect(errors.some((e) => e.path === 'consumers.value[1]')).toBe(true);
  });

  it('rejects a propChain entry missing "props"', () => {
    const errors = errorsOf(
      parseDossier({
        ...validDossierInput(),
        propChain: { status: 'known', value: [{ component: 'Tooltip', file: 'Tooltip.tsx' }] },
      }),
    );
    expect(errors.some((e) => e.path === 'propChain.value[0].props')).toBe(true);
  });

  it('rejects a propChain entry with an unexpected key', () => {
    const errors = errorsOf(
      parseDossier({
        ...validDossierInput(),
        propChain: {
          status: 'known',
          value: [{ component: 'Tooltip', file: 'Tooltip.tsx', props: [], extra: 1 }],
        },
      }),
    );
    expect(errors.some((e) => e.path === 'propChain.value[0]')).toBe(true);
  });

  it('rejects a harnessAddress with an unknown "kind"', () => {
    const errors = errorsOf(
      parseDossier({ ...validDossierInput(), harnessAddress: { status: 'known', value: { kind: 'cypress' } } }),
    );
    expect(errors.some((e) => e.path === 'harnessAddress.value.kind')).toBe(true);
  });

  it('rejects a storybook harnessAddress missing storyId', () => {
    const errors = errorsOf(
      parseDossier({ ...validDossierInput(), harnessAddress: { status: 'known', value: { kind: 'storybook' } } }),
    );
    expect(errors.some((e) => e.path === 'harnessAddress.value.storyId')).toBe(true);
  });

  it('rejects a dev-server harnessAddress with an unexpected extra key', () => {
    const errors = errorsOf(
      parseDossier({
        ...validDossierInput(),
        harnessAddress: { status: 'known', value: { kind: 'dev-server', route: '/x', extra: 1 } },
      }),
    );
    expect(errors.some((e) => e.path === 'harnessAddress.value')).toBe(true);
  });
});

describe('parseDossier — unknown-vs-empty distinction survives a parse round-trip', () => {
  it('keeps "did not look" (unknown) and "there are none" (known, empty) as distinct shapes after parse', () => {
    const didNotLook = okDossier(
      parseDossier({ ...validDossierInput(), consumers: { status: 'unknown', reason: 'did not look for consumers' } }),
    );
    const thereAreNone = okDossier(parseDossier({ ...validDossierInput(), consumers: { status: 'known', value: [] } }));

    expect(didNotLook.consumers).toEqual({ status: 'unknown', reason: 'did not look for consumers' });
    expect(thereAreNone.consumers).toEqual({ status: 'known', value: [] });
    expect(didNotLook.consumers).not.toEqual(thereAreNone.consumers);
  });

  it('preserves both shapes through a real JSON.stringify/JSON.parse round-trip, not just an object round-trip', () => {
    const original = okDossier(
      parseDossier({
        ...validDossierInput(),
        consumers: { status: 'unknown', reason: 'did not look for consumers' },
        knownQuirks: { status: 'known', value: [] },
      }),
    );

    // The trap: `JSON.stringify({a: undefined})` is `'{}'` — if "unknown" had
    // been modelled as an omitted/undefined field instead of an explicit
    // `status` tag, this round-trip is exactly where the distinction would
    // have silently vanished.
    const roundTripped = JSON.parse(JSON.stringify(original)) as unknown;
    const reparsed = okDossier(parseDossier(roundTripped));

    expect(reparsed.consumers).toEqual({ status: 'unknown', reason: 'did not look for consumers' });
    expect(reparsed.knownQuirks).toEqual({ status: 'known', value: [] });
    expect(reparsed.consumers).not.toEqual(reparsed.knownQuirks);
    expect(reparsed).toEqual(original);
  });

  it('preserves an unknown field with no reason at all through the same round-trip', () => {
    const original = okDossier(parseDossier({ ...validDossierInput(), knownQuirks: { status: 'unknown' } }));
    expect('reason' in original.knownQuirks).toBe(false);

    const roundTripped = JSON.parse(JSON.stringify(original)) as unknown;
    const reparsed = okDossier(parseDossier(roundTripped));
    expect(reparsed.knownQuirks).toEqual({ status: 'unknown' });
    expect('reason' in reparsed.knownQuirks).toBe(false);
  });
});
