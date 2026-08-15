import { describe, it, expect } from 'vitest';
import {
  listPatterns,
  getAssertions,
  getRequiredAssertions,
  getCoverage,
  getRequiredEvidence,
  getUnsatisfiable,
  getStats,
} from '../src/index.js';

/**
 * These numbers are the measured result that the whole no-screen-reader argument
 * rests on (docs/build.md §I.1). They are asserted exactly, not approximately: if a
 * corpus regeneration moves any of them, that is a finding to investigate, not a
 * test to relax.
 */
describe('corpus integrity', () => {
  const stats = getStats();

  it('carries all 40 APG patterns', () => {
    expect(stats.patterns).toBe(40);
    expect(listPatterns()).toHaveLength(40);
  });

  it('carries 395 priority-1 assertions', () => {
    expect(stats.priority1).toBe(395);
  });

  it('has not silently lost the 13 legacy-schema patterns', () => {
    // These have no assertions.csv upstream — a naive fetcher drops them, taking
    // both UNSAT-carrying patterns with them.
    const legacy = [
      'banner', 'breadcrumb', 'checkbox-tri-state', 'combobox-autocomplete-both-updated',
      'combobox-select-only', 'complementary', 'contentinfo', 'form', 'main',
      'menubar-editor', 'meter', 'rating-slider', 'slider-multithumb',
    ];
    for (const p of legacy) {
      expect(getRequiredAssertions(p).length, `${p} has no priority-1 assertions`).toBeGreaterThan(0);
    }
  });

  it('matches the measured bucket distribution', () => {
    expect(stats.buckets).toEqual({
      AX_STATIC: 351,
      AX_DELTA: 25,
      VSR: 17,
      UNSAT: 2,
    });
  });

  it('is 99.5% satisfiable without a real screen reader', () => {
    const satisfiable = stats.priority1 - stats.buckets.UNSAT;
    expect(satisfiable).toBe(393);
    expect(satisfiable / stats.priority1).toBeGreaterThan(0.99);
  });
});

describe('unsatisfiable assertions', () => {
  it('is exactly the two known AT-internal-mode assertions', () => {
    const found = listPatterns().flatMap((p) =>
      getUnsatisfiable(p).map((a) => `${a.pattern}/${a.assertionId}`),
    );
    expect(found.sort()).toEqual([
      'combobox-select-only/textFocusedOptionPopup',
      'menubar-editor/changeModeFromReading',
    ]);
  });

  it('routes unsatisfiable assertions to no gate', () => {
    // The verifier keys off this to emit INCONCLUSIVE rather than a vacuous PASS.
    for (const p of listPatterns()) {
      for (const a of getUnsatisfiable(p)) expect(a.evidence).toBe('none');
    }
  });

  it('leaves 38 of 40 patterns fully covered', () => {
    expect(getStats().fullyCoveredPatterns).toBe(38);
    expect(getCoverage('checkbox').fullyCovered).toBe(true);
    expect(getCoverage('menubar-editor').fullyCovered).toBe(false);
  });
});

describe('gate routing', () => {
  it('requires CDP for assertions the ARIA snapshot cannot express', () => {
    // Playwright's snapshot has no value fields and no accessible description.
    // Routing these to the snapshot gate would pass them vacuously.
    //
    // Pinned exactly, not `> 0`. The loose bound is how this went wrong: 22
    // assertions were routed to the snapshot that it structurally cannot
    // render, and a `toBeGreaterThan(0)` check passed throughout — the count
    // was 56 when the true floor was 78.
    const stats = getStats();
    expect(stats.evidence['cdp-ax-tree']).toBe(78);

    const slider = getRequiredEvidence('horizontal-slider');
    expect(slider).toContain('cdp-ax-tree');
  });

  /**
   * The structural guard behind the number above. Pinning a count catches the
   * regression that already happened; this catches the *class*, including new
   * assertions added by a future corpus refresh.
   *
   * An `AriaNode` in Playwright's snapshot carries exactly: checked, disabled,
   * expanded, level, pressed, selected — plus role and name. Anything asserting
   * a property outside that set, routed to the snapshot gate, is unfalsifiable.
   */
  it('routes no assertion to the snapshot gate that the snapshot cannot render', () => {
    const UNRENDERABLE = [
      { re: /'(?:required)'/i, why: 'aria-required has no AriaNode field' },
      { re: /'(?:current page|current)'/i, why: 'aria-current has no AriaNode field' },
      { re: /'(?:not valid|invalid)'/i, why: 'aria-invalid has no AriaNode field' },
    ];
    const RENDERABLE = /'(?:not )?(?:checked|expanded|collapsed|pressed|selected|disabled|on|off|mixed)'/i;

    const offenders = listPatterns()
      .flatMap((p) => getRequiredAssertions(p))
      .filter((a) => a.priority === 1 && a.evidence === 'aria-snapshot')
      .flatMap((a) => {
        if (RENDERABLE.test(a.statement)) return [];
        const hit = UNRENDERABLE.find((u) => u.re.test(a.statement));
        return hit ? [`${a.pattern}/${a.assertionId}: ${hit.why}`] : [];
      });

    expect(offenders).toEqual([]);
  });

  it('routes set-position, set-size and editable kinds to CDP', () => {
    // None of the three has an AriaNode field. An assertion about "the 3rd of
    // 5 options" on the snapshot gate cannot fail.
    const stranded = listPatterns()
      .flatMap((p) => getRequiredAssertions(p))
      .filter(
        (a) =>
          a.evidence === 'aria-snapshot' &&
          ['set position (posinset-equivalent)', 'set size (setsize-equivalent)', 'property (editable/textbox)'].includes(
            a.kind,
          ),
      )
      .map((a) => `${a.pattern}/${a.assertionId} [${a.kind}]`);

    expect(stranded).toEqual([]);
  });

  it('needs only three distinct simulator capabilities', () => {
    const kinds = new Set(
      listPatterns()
        .flatMap((p) => getRequiredAssertions(p))
        .filter((a) => a.bucket === 'VSR')
        .map((a) => a.kind),
    );
    // Small enough that the simulator is replaceable if Guidepup goes stale.
    expect([...kinds].sort()).toEqual([
      'focus/reading-cursor containment',
      'landmark/container boundary',
      'live-region announcement',
    ]);
  });

  it('lets a pattern skip Chromium-only gates when nothing needs them', () => {
    const checkbox = getRequiredEvidence('checkbox');
    expect(checkbox).not.toContain('cdp-ax-tree');
  });
});

describe('lookup API', () => {
  it('resolves the documented checkbox assertions', () => {
    const ids = getRequiredAssertions('checkbox').map((a) => a.assertionId);
    expect(ids).toContain('roleCheckbox');
    expect(ids).toContain('nameLettuce');
    expect(ids).toContain('stateChangeToChecked');
  });

  it('classifies a state change as needing a before/after capture', () => {
    const a = getRequiredAssertions('checkbox').find((x) => x.assertionId === 'stateChangeToChecked');
    expect(a?.bucket).toBe('AX_DELTA');
    expect(a?.evidence).toBe('ax-delta');
  });

  it('keeps priority-2 out of the required set', () => {
    const all = getAssertions('checkbox');
    const required = getRequiredAssertions('checkbox');
    expect(required.every((a) => a.priority === 1)).toBe(true);
    expect(all.length).toBeGreaterThanOrEqual(required.length);
  });

  it('throws on an unknown pattern rather than returning empty', () => {
    expect(() => getAssertions('not-a-pattern')).toThrow(/unknown APG pattern/);
  });
});
