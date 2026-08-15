/**
 * The composition — and the two things it must NOT do.
 *
 * Firing on a refusal is the easy half. The half that costs something is the
 * boundary: a **throw** is a defect in this repository and a **success with an
 * empty patch** is a fixer bug, and routing either to a model converts a bug
 * into a plausible-looking patch and hides it for good.
 */
import { describe, it, expect } from 'vitest';
import { createFallbackFixer, stampCodemodProvenance } from '../src/fallback.js';
import type { FixOutcome, FixRequest, Fixer, Patch } from '@wcag-bot/runner';
import { makeRequest } from './fixture.js';

const patch = (provenance: Patch['provenance']): Patch => ({
  files: [{ path: 'containers/a.html', linesChanged: 2 }],
  changes: ['did a thing'],
  ...(provenance ? { provenance } : {}),
});

const patching = (provenance: Patch['provenance']): Fixer => () => ({ ok: true, patch: patch(provenance) });
const refusing = (reason: string): Fixer => () => ({ ok: false, reason });
const throwing = (message: string): Fixer => () => {
  throw new Error(message);
};

function counted(inner: Fixer): { fixer: Fixer; calls: FixRequest[] } {
  const calls: FixRequest[] = [];
  return {
    calls,
    fixer: (req) => {
      calls.push(req);
      return inner(req);
    },
  };
}

describe('createFallbackFixer', () => {
  it('does not call the model when the codemod patched', async () => {
    const secondary = counted(patching('model:cursor-agent'));
    const outcome = await createFallbackFixer(
      patching('codemod:apply-roving-tabindex'),
      secondary.fixer,
      { secondary: 'model:cursor-agent' },
    )(makeRequest());

    expect(secondary.calls).toHaveLength(0);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.patch.provenance).toBe('codemod:apply-roving-tabindex');
    expect(outcome.attempted).toEqual([
      { provider: 'codemod', outcome: 'patch', detail: 'codemod:apply-roving-tabindex' },
    ]);
  });

  it('calls the model on a typed refusal, with the SAME request object', async () => {
    const req = makeRequest();
    const secondary = counted(patching('model:cursor-agent'));
    const outcome = await createFallbackFixer(
      refusing('[existing-behaviour] the composite already binds keydown'),
      secondary.fixer,
      { secondary: 'model:cursor-agent' },
    )(req);

    expect(secondary.calls).toHaveLength(1);
    // Identity, not equality: a fallback that rebuilt the request would be free
    // to change the goal between the two providers.
    expect(secondary.calls[0]).toBe(req);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.patch.provenance).toBe('model:cursor-agent');
    expect(outcome.attempted).toEqual([
      { provider: 'codemod', outcome: 'refused', detail: 'existing-behaviour' },
      { provider: 'model:cursor-agent', outcome: 'patch', detail: 'model:cursor-agent' },
    ]);
  });

  it('does NOT call the model when the codemod threw — a crash is not a refusal', async () => {
    const secondary = counted(patching('model:cursor-agent'));
    const fixer = createFallbackFixer(throwing('cannot read properties of undefined'), secondary.fixer, {
      secondary: 'model:cursor-agent',
    });

    await expect(fixer(makeRequest())).rejects.toThrow('cannot read properties of undefined');
    expect(secondary.calls).toHaveLength(0);
  });

  it('does NOT call the model on an empty patch reported as success', async () => {
    // The runner treats this as "a fixer bug, not a ticket outcome" and it must
    // reach that guard. Quietly handing it to a model would launder a broken
    // transform into a model-authored patch.
    const secondary = counted(patching('model:cursor-agent'));
    const empty: Fixer = () => ({ ok: true, patch: { files: [], changes: [] } });
    const outcome = await createFallbackFixer(empty, secondary.fixer, { secondary: 'model:cursor-agent' })(
      makeRequest(),
    );

    expect(secondary.calls).toHaveLength(0);
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.patch.files).toHaveLength(0);
  });

  it('reports both reasons when both refuse, in order', async () => {
    const outcome = await createFallbackFixer(
      refusing('[existing-behaviour] the composite already binds keydown'),
      refusing('[patch-empty] the model declined: the defect is in a file not in scope'),
      { secondary: 'model:cursor-agent' },
    )(makeRequest());

    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.reason).toContain('existing-behaviour');
    expect(outcome.reason).toContain('the defect is in a file not in scope');
    expect(outcome.attempted).toEqual([
      { provider: 'codemod', outcome: 'refused', detail: 'existing-behaviour' },
      { provider: 'model:cursor-agent', outcome: 'refused', detail: 'patch-empty' },
    ]);
  });

  it('reads a typed cause off the provider when it carries one', async () => {
    const typed: Fixer = () =>
      ({
        ok: false,
        reason: 'a long paragraph nobody wants in a table',
        refusal: { cause: 'model-timeout', reason: 'x', evidence: [] },
      }) as FixOutcome;
    const outcome = await createFallbackFixer(refusing('[no-codemod] nothing covers this'), typed, {
      secondary: 'model:cursor-agent',
    })(makeRequest());

    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.attempted?.[1]).toEqual({
      provider: 'model:cursor-agent',
      outcome: 'refused',
      detail: 'model-timeout',
    });
  });

  it('falls back to the first line when a refusal carries no bracketed cause', async () => {
    const outcome = await createFallbackFixer(
      refusing('no bounded codemod covers pattern:dialog-focus-management\nsecond line'),
      refusing('[patch-empty] declined'),
      { secondary: 'model:cursor-agent' },
    )(makeRequest());

    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.attempted?.[0]?.detail).toContain('no bounded codemod covers');
    expect(outcome.attempted?.[0]?.detail).not.toContain('second line');
  });

  it('takes provider names from the caller', async () => {
    const outcome = await createFallbackFixer(refusing('[x] nope'), patching('model:other'), {
      primary: 'codemod:phase5',
      secondary: 'model:other',
    })(makeRequest());

    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.attempted?.map((a) => a.provider)).toEqual(['codemod:phase5', 'model:other']);
  });

  it('awaits a promise-returning provider', async () => {
    const async: Fixer = async () => ({ ok: true, patch: patch('model:cursor-agent') });
    const outcome = await createFallbackFixer(refusing('[x] nope'), async, {
      secondary: 'model:cursor-agent',
    })(makeRequest());
    expect(outcome.ok).toBe(true);
  });

  // D1 round 2, finding 3: there is no default label any more. A caller that
  // omits it (exactly the shape `eval/fix-agent/phase5-fallback.mjs` had)
  // must be refused at construction, not silently mislabelled.
  it.each([undefined, '', '   '])('refuses to construct when names.secondary is %j', (secondary) => {
    expect(() =>
      createFallbackFixer(
        refusing('[x] nope'),
        patching('model:whatever'),
        // @ts-expect-error: exercising the runtime guard a plain-JS (.mjs) caller can hit
        { secondary },
      ),
    ).toThrow(/requires names\.secondary/);
  });
});

describe('stampCodemodProvenance', () => {
  const codemodShaped = (codemod: unknown): Fixer => () =>
    ({
      ok: true,
      patch: { files: [{ path: 'containers/a.html', linesChanged: 2 }], changes: ['x'], codemod },
    }) as unknown as ReturnType<Fixer>;

  it('tags a patch with the transform’s own name', async () => {
    const outcome = await stampCodemodProvenance(codemodShaped('apply-roving-tabindex'))(makeRequest());
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.patch.provenance).toBe('codemod:apply-roving-tabindex');
    // The rest of the patch is untouched, so the codemod applier still
    // recognises it and can still land and revert it.
    expect((outcome.patch as unknown as { codemod: string }).codemod).toBe('apply-roving-tabindex');
  });

  it('takes the selecting name when the adapter narrowed the patch', async () => {
    // `eval/phase5/fixer.mjs` returns only the runner's three fields, so the
    // transform name is gone by the time the patch arrives.
    const outcome = await stampCodemodProvenance(
      codemodShaped(undefined),
      (req) => (req.hint as { codemod?: string } | undefined)?.codemod,
    )(makeRequest({ hint: { codemod: 'insert-skip-link' } }));
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.patch.provenance).toBe('codemod:insert-skip-link');
  });

  it('prefers the patch’s own name over the one the caller supplies', async () => {
    const outcome = await stampCodemodProvenance(codemodShaped('what-actually-ran'), () => 'what-was-asked-for')(
      makeRequest(),
    );
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.patch.provenance).toBe('codemod:what-actually-ran');
  });

  it('leaves an unidentifiable patch UNSTAMPED rather than calling it a codemod', async () => {
    // Absence means "unknown author, treat as model-authored, human PR only".
    // A `codemod:unknown` label would move it to the side that can auto-merge.
    const outcome = await stampCodemodProvenance(codemodShaped(undefined))(makeRequest());
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.patch.provenance).toBeUndefined();
  });

  it('never overwrites a provenance the provider already set', async () => {
    const outcome = await stampCodemodProvenance(patching('model:cursor-agent'))(makeRequest());
    expect(outcome.ok).toBe(true);
    if (!outcome.ok) return;
    expect(outcome.patch.provenance).toBe('model:cursor-agent');
  });

  it('passes a refusal straight through', async () => {
    const outcome = await stampCodemodProvenance(refusing('[existing-behaviour] no'))(makeRequest());
    expect(outcome.ok).toBe(false);
    if (outcome.ok) return;
    expect(outcome.reason).toContain('existing-behaviour');
  });
});
