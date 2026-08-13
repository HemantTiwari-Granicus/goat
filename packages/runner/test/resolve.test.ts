import { describe, it, expect, beforeAll, afterAll } from 'vitest';
import { dirname, join } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { PlaywrightSubstrate, type PageSession } from '@wcag-bot/a11y-verify';
import type { AssertionSpec } from '@wcag-bot/assertion-spec';
import { readPhrase, resolveParams, resolutionNeedsPage, deriveSelector } from '../src/index.js';

/**
 * Step 2 — the seam Phase 5 exists to close.
 *
 * Every resolution outcome is attacked in three directions, the repo's standing
 * rule: it fires when it should, it does NOT fire when the page is unambiguous,
 * and the evidence it carries is exact enough for a triager to act on without
 * reading this code.
 *
 * The numbers here are measured against `fixtures/resolve.html` and asserted
 * exactly. If one moves, the fixture or the resolver changed — that is a finding
 * to investigate, not a test to relax.
 */

const HERE = dirname(fileURLToPath(import.meta.url));
const FIXTURE = pathToFileURL(join(HERE, 'fixtures/resolve.html')).href;

let substrate: PlaywrightSubstrate;
let session: PageSession;

beforeAll(async () => {
  substrate = new PlaywrightSubstrate();
  session = await substrate.open({ substrate: { kind: 'page', url: FIXTURE } } as AssertionSpec);
}, 60_000);

afterAll(async () => {
  await session?.close();
  await substrate?.dispose();
});

const COMPOSITE = 'pattern:composite-arrow-traversal';

const resolve = (phrases: Record<string, string>, supplied: Record<string, string | number> = {}) =>
  resolveParams({ session, compileKey: COMPOSITE, phrases, supplied });

describe('reading a phrase as role + accessible name', () => {
  it('takes the LAST role word as the head, not the first', () => {
    // PHASE5 §2's own worked example. Reading "main" as the role resolves this
    // phrase to a `main` landmark, which is a different element entirely.
    const reading = readPhrase('the main navigation');
    expect(reading.role).toBe('navigation');
    expect(reading.name).toBe('main');
    expect(reading.roles).toEqual(['main', 'navigation']);
    expect(reading.compound).toBe(false);
  });

  it('reads the longest spelling, so "tab list" is not "tab" plus "list"', () => {
    expect(readPhrase('the tab list').role).toBe('tablist');
    expect(readPhrase('the tab list').roles).toEqual(['tablist']);
    expect(readPhrase('the list').role).toBe('list');
  });

  it('leaves the qualifier as the name needle and drops stopwords', () => {
    const reading = readPhrase('the search results list');
    expect(reading.role).toBe('list');
    expect(reading.name).toBe('search results');
  });

  it('names no role when the phrase names no element kind', () => {
    const reading = readPhrase('the thing at the top of the screen');
    expect(reading.role).toBeNull();
    expect(reading.roles).toEqual([]);
  });

  it('flags a phrase that joins two roles as compound', () => {
    const reading = readPhrase('the dialog and the toolbar');
    expect(reading.compound).toBe(true);
    expect(reading.roles).toEqual(['dialog', 'toolbar']);
  });
});

describe('resolving against the live substrate', () => {
  it('resolves exactly one match to a selector that finds it again', async () => {
    const { params, failures } = await resolve({ composite: 'the main navigation' });
    expect(failures).toHaveLength(0);
    const composite = params['composite'];
    expect(composite?.source).toBe('substrate');
    expect(composite?.phrase).toBe('the main navigation');
    expect(composite?.value).toBe('body > nav:nth-of-type(1)');
    expect(composite?.evidence).toContain('matched exactly 1 element');

    // The claim the evidence makes has to be true: re-running the selector must
    // find that element and only that element.
    const again = session.page.locator(String(composite?.value));
    expect(await again.count()).toBe(1);
    expect(await again.getAttribute('aria-label')).toBe('Main navigation');
  });

  it('escalates on more than one match instead of ranking them', async () => {
    // Three elements on this page have role=navigation. PHASE5 §2: "Ambiguity is
    // an escalation, not a ranking problem."
    const { params, failures } = await resolve({ composite: 'the navigation' });
    expect(params['composite']).toBeUndefined();
    expect(failures).toHaveLength(1);
    const failure = failures[0]!;
    expect(failure.cause).toBe('ambiguous');
    if (failure.cause !== 'ambiguous') throw new Error('unreachable');
    expect(failure.role).toBe('navigation');
    expect(failure.matches).toHaveLength(3);
    expect(failure.matches.map((m) => m.name).sort()).toEqual([
      'Footer links',
      'Main navigation',
      'Shadow menu',
    ]);
  });

  it('escalates on zero matches and says what the page does have', async () => {
    const { failures } = await resolve({ composite: 'the tab list' });
    expect(failures).toHaveLength(1);
    const failure = failures[0]!;
    expect(failure.cause).toBe('no-match');
    if (failure.cause !== 'no-match') throw new Error('unreachable');
    expect(failure.role).toBe('tablist');
    expect(failure.candidates).toHaveLength(0);
    expect(failure.detail).toContain('no element with role "tablist"');
  });

  it('escalates when the name qualifier matches nothing, listing the names that exist', async () => {
    // The role is right and the name is not. Falling back to "the only element
    // with that role" would resolve this to the wrong nav — the confident wrong
    // selector this seam exists to prevent — so it escalates with the three
    // real names, which is a ten-second fix for a human.
    const { failures } = await resolve({ composite: 'the primary navigation' });
    expect(failures).toHaveLength(1);
    const failure = failures[0]!;
    expect(failure.cause).toBe('no-match');
    if (failure.cause !== 'no-match') throw new Error('unreachable');
    expect(failure.name).toBe('primary');
    expect(failure.candidates).toHaveLength(3);
    expect(failure.candidates.map((c) => c.name)).toContain('Main navigation');
  });

  it('escalates a phrase with no role rather than searching the page text', async () => {
    const { failures } = await resolve({ composite: 'the thing at the top' });
    expect(failures).toHaveLength(1);
    expect(failures[0]!.cause).toBe('no-role-in-phrase');
  });

  it('escalates a compound phrase before it queries anything', async () => {
    const { failures } = await resolve({ composite: 'the navigation and the dialog' });
    expect(failures).toHaveLength(1);
    const failure = failures[0]!;
    expect(failure.cause).toBe('ambiguous-role');
    if (failure.cause !== 'ambiguous-role') throw new Error('unreachable');
    expect(failure.roles).toEqual(['navigation', 'dialog']);
  });

  it('escalates a unique match it cannot name — a shadow root has no CSS path', async () => {
    const { failures } = await resolve({ composite: 'the shadow navigation' });
    expect(failures).toHaveLength(1);
    expect(failures[0]!.cause).toBe('unstable-selector');
    expect(failures[0]!.detail).toContain('shadow root');
  });

  it('lets a caller-supplied selector win without touching the page', async () => {
    // Source 1 in PHASE5 §2. The phrase here is the ambiguous one that escalates
    // on its own; supplying the selector is how a triager unblocks it.
    const { params, failures } = await resolve(
      { composite: 'the navigation' },
      { composite: '#results' },
    );
    expect(failures).toHaveLength(0);
    expect(params['composite']).toEqual({
      slot: 'composite',
      kind: 'selector',
      value: '#results',
      source: 'caller',
    });
  });

  it('prefers a stable id over a positional path', async () => {
    const selector = await deriveSelector(session.page.locator('#results'));
    expect(selector).toBe('#results');
  });
});

describe('count params — the slot prose structurally cannot supply', () => {
  const WRAPPERS = 'pattern:generic-wrapper-has-no-aria-label';

  it('counts the resolved selector on the substrate', async () => {
    // PHASE3's finding: both classifier arms abstained on DMSMVR-4209 because
    // `count` is a property of the page, not of the ticket.
    const { params, failures } = await resolveParams({
      session,
      compileKey: WRAPPERS,
      phrases: {},
      supplied: { selector: '#results li' },
    });
    expect(failures).toHaveLength(0);
    expect(params['count']).toMatchObject({ value: 2, source: 'substrate', kind: 'count' });
    expect(params['count']?.evidence).toBe(
      'counted 2 element(s) matching #results li on the unpatched substrate',
    );
  });

  it('escalates rather than pinning an assertion to zero elements', async () => {
    const { failures } = await resolveParams({
      session,
      compileKey: WRAPPERS,
      phrases: {},
      supplied: { selector: '#nothing-matches-this' },
    });
    expect(failures).toHaveLength(1);
    expect(failures[0]!.cause).toBe('empty-count');
  });

  it('takes a caller-supplied count over the substrate', async () => {
    const { params } = await resolveParams({
      session,
      compileKey: WRAPPERS,
      phrases: {},
      supplied: { selector: '#results li', count: 7 },
    });
    expect(params['count']).toMatchObject({ value: 7, source: 'caller' });
  });
});

describe('when a page is needed at all', () => {
  it('needs one for an unfilled phrase', () => {
    expect(resolutionNeedsPage(COMPOSITE, { composite: 'the main navigation' }, {})).toBe(true);
  });

  it('needs none when every slot is caller-supplied', () => {
    expect(
      resolutionNeedsPage(COMPOSITE, { composite: 'the main navigation' }, { composite: '#nav' }),
    ).toBe(false);
  });

  it('needs one for an unsupplied count even with every selector supplied', () => {
    expect(
      resolutionNeedsPage(
        'pattern:generic-wrapper-has-no-aria-label',
        {},
        { selector: '.wrap > div' },
      ),
    ).toBe(true);
  });

  it('never needs one for an act: key with a supplied target', () => {
    expect(resolutionNeedsPage('act:97a4e1', {}, {})).toBe(false);
  });
});

describe('act: keys, which are scoped by one target and declare no params', () => {
  it('resolves a single prose slot into the target selector', async () => {
    const { params, failures, targetSelector } = await resolveParams({
      session,
      compileKey: 'act:97a4e1',
      phrases: { element: 'the search results list' },
      supplied: {},
    });
    expect(failures).toHaveLength(0);
    expect(targetSelector).toBe('#results');
    expect(params['element']?.source).toBe('substrate');
  });

  it('refuses to choose between two named elements', async () => {
    const { failures } = await resolveParams({
      session,
      compileKey: 'act:97a4e1',
      phrases: { element: 'the main navigation', region: 'the search results list' },
      supplied: {},
    });
    expect(failures).toHaveLength(1);
    const failure = failures[0]!;
    expect(failure.cause).toBe('multiple-target-slots');
    if (failure.cause !== 'multiple-target-slots') throw new Error('unreachable');
    expect(failure.slots).toEqual(['element', 'region']);
  });

  it('resolves nothing and fails nothing when the key names no element', async () => {
    // Legitimate: Gate 0 falls back to the rule's own applicability selector,
    // which is the right scope when the ticket names no narrower one.
    const { params, failures, targetSelector } = await resolveParams({
      session,
      compileKey: 'act:97a4e1',
      phrases: {},
      supplied: {},
    });
    expect(failures).toHaveLength(0);
    expect(Object.keys(params)).toHaveLength(0);
    expect(targetSelector).toBeUndefined();
  });
});
