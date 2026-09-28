/**
 * The constraints, as tests.
 *
 * Every assertion here corresponds to a numbered constraint in
 * `docs/plans/2026-08-16-screen-reader-verification.md` §9. The plan's own words
 * for why these are tests rather than review notes: this repo's most expensive
 * defect class is "optional, with a safe-looking default", it has now been paid
 * for ten times, and it is designed in rather than reviewed in.
 */
import { describe, expect, it } from 'vitest';
import {
  AGREED_ROLE_WORDS,
  CALIBRATION_QUEUE,
  DIVERGENCES,
  JAWS_HTML_DEFAULTS,
  JAWS_UNSOURCED_PROFILE_CLAIMS,
  PROFILE,
  JAWS_ROLE_WORDS,
  JAWS_SHIP_CONFLICTS,
  JAWS_STATE_WORDS,
  JAWS_STRUCTURE_CONVEYANCE,
  LEXICON,
  NVDA_ROLE_WORDS,
  NVDA_STATE_WORDS,
  READERS,
  VOICEOVER_ROLE_DIVERGENCES,
  UNPROVABLE_ROLE_WORDS,
  VOICEOVER_STATE_DIVERGENCES,
  VO_FACTORY_DEFAULTS,
  NEEDS_VO_ORDER_CALIBRATION,
  VO_CURRENT_WORDS,
  VO_HINTS,
  VO_LOCALE_MISMATCH,
  VO_OBSERVED_SLOT_ORDER,
  VO_OBSERVED_UTTERANCES,
  VO_ROLE_WORDS,
  VO_STATE_WORDS,
  VO_SWITCH_WORDS,
  canAccuse,
  checkAnnouncementDemand,
  conveyanceOf,
  demote,
  evidenceLines,
  explainQuotedBehavior,
  projectFocusUtterance,
  renderForEvidence,
  stableSemanticUnits,
  type AxNodeFacts,
  type Consumption,
} from '../src/index.js';
import {
  NVDA_LANDMARK_PROVENANCE,
  NVDA_ROLE_PROVENANCE,
  NVDA_STATE_PROVENANCE,
} from '../src/data/nvda.js';
import { JAWS_ROLE_PROVENANCE, JAWS_VERBOSITY_PROVENANCE } from '../src/data/jaws.js';
import { VO_CONVEYANCE_PROVENANCE, VO_ROLE_PROVENANCE } from '../src/data/voiceover.js';
import { ADVISORY_CLAIMS, REFUTED_CLAIMS } from '../src/advisory.js';

function node(overrides: Partial<AxNodeFacts> & Pick<AxNodeFacts, 'role'>): AxNodeFacts {
  return {
    name: '',
    value: null,
    description: null,
    placeholder: null,
    keyShortcuts: null,
    errorMessage: null,
    roleDescription: null,
    current: null,
    level: null,
    posInSet: null,
    setSize: null,
    orientation: null,
    states: [],
    selectable: false,
    focusable: false,
    ...overrides,
  };
}

describe('C2 — fail-closed vocabulary', () => {
  it('an unknown structure returns Unknown, not "conveyed"', () => {
    for (const reader of ['nvda', 'jaws'] as const) {
      const r = conveyanceOf(reader, 'wombat-region');
      expect(r.known).toBe(false);
      // The reassuring answer is specifically what must not come back.
      if (r.known) throw new Error('unreachable');
    }
  });

  it('Unknown carries the query, so an abstention can name what it could not find', () => {
    const r = conveyanceOf('jaws', 'wombat-region');
    expect(r.known).toBe(false);
    if (!r.known) {
      expect(r.query).toContain('wombat-region');
      expect(r.reason.length).toBeGreaterThan(0);
    }
  });

  it('a demand for an unrecorded structure abstains rather than approving it', () => {
    const c = checkAnnouncementDemand('nvda', 'wombat-region');
    expect(c.kind).toBe('demote');
    if (c.kind === 'demote') expect(c.to).toBe('inconclusive');
  });
});

describe('C3 — provenance is mandatory and pinned', () => {
  const ALL_PROVENANCE = [
    NVDA_ROLE_PROVENANCE,
    NVDA_STATE_PROVENANCE,
    JAWS_ROLE_PROVENANCE,
    JAWS_VERBOSITY_PROVENANCE,
  ];

  it('every provenance record carries a tag, a source, a pin and a re-check status', () => {
    for (const p of ALL_PROVENANCE) {
      expect(p.tag.length).toBeGreaterThan(0);
      expect(p.source.length).toBeGreaterThan(0);
      expect(p.pin.length).toBeGreaterThan(0);
      expect(['verified', 'pending']).toContain(p.recheck.state);
    }
  });

  it('every utterance item carries provenance — no anonymous predictions', () => {
    const p = projectFocusUtterance(
      'nvda',
      node({ role: 'checkbox', name: 'Subscribe', states: [{ kind: 'checked', value: true }] }),
    );
    expect(p.items.length).toBeGreaterThan(0);
    for (const item of p.items) {
      expect(item.provenance.pin.length).toBeGreaterThan(0);
      expect(item.provenance.source.length).toBeGreaterThan(0);
    }
  });

  it('advisory claims are all tagged advisory — none leak a decision-path tag', () => {
    for (const claim of ADVISORY_CLAIMS) {
      expect(['UNVERIFIED', 'JAWS-BIN-BEHAVIOR']).toContain(claim.provenance.tag);
    }
  });

  it('the refuted-claims list is non-empty, because deleting corrections gets them rediscovered', () => {
    expect(REFUTED_CLAIMS.length).toBeGreaterThan(0);
  });
});

describe('C1 — annotate, abstain or fail; never pass', () => {
  /**
   * The structural half of C1. `Consumption` is a two-member union and neither
   * member has a field a caller could read as approval. This test is written as
   * an exhaustive switch so that ADDING a pass-shaped member to the union makes
   * the file stop compiling rather than merely leaving a case untested.
   */
  it('Consumption has exactly two shapes, and neither is a pass', () => {
    const samples: Consumption[] = [
      { kind: 'annotation', lines: ['x'] },
      { kind: 'demote', to: 'inconclusive', reason: 'x', evidence: [] },
      { kind: 'demote', to: 'fail', reason: 'x', evidence: [] },
    ];
    for (const s of samples) {
      switch (s.kind) {
        case 'annotation':
          expect(Array.isArray(s.lines)).toBe(true);
          break;
        case 'demote':
          expect(['inconclusive', 'fail']).toContain(s.to);
          break;
        default: {
          const never: never = s;
          throw new Error(`unhandled Consumption shape: ${JSON.stringify(never)}`);
        }
      }
    }
  });

  it('no consumer function can return anything but an annotation or a demotion', () => {
    const facts = node({ role: 'link', name: 'Home', current: 'page' });
    const results: Consumption[] = [
      evidenceLines(facts, [projectFocusUtterance('nvda', facts), projectFocusUtterance('jaws', facts)]),
      explainQuotedBehavior('banner', 'jaws'),
      explainQuotedBehavior('current page', 'nvda'),
      checkAnnouncementDemand('jaws', 'contentinfo'),
      checkAnnouncementDemand('nvda', 'main'),
    ];
    for (const r of results) {
      expect(['annotation', 'demote']).toContain(r.kind);
    }
  });
});

describe('the re-check gate — un-re-read data may abstain but never accuse', () => {
  it('canAccuse is false for a role-token citation — the browser half is unpinned', () => {
    // Updated 2026-08-20, deliberately, which is what the previous version of
    // this test asked for by name. The NVDA half of these citations HAS now
    // been re-opened and is mechanically checked (`test/nvda-source.test.ts`).
    // Role-token claims stay unable to accuse anyway, because getting from
    // `role="checkbox"` to `Role.CHECKBOX` runs through Chromium's mapping and
    // Chromium is not pinned here.
    expect(canAccuse([NVDA_ROLE_PROVENANCE])).toBe(false);
    expect(canAccuse([JAWS_ROLE_PROVENANCE])).toBe(false);
  });

  it('canAccuse is TRUE for the NVDA claims that need no browser mapping', () => {
    // The first citations in this package that may report a defect, and the
    // whole point of doing the re-read. A state word and a landmark word reach
    // NVDA's tables from an ARIA token without crossing into Chromium, so both
    // hops are inside the pinned commit and both are diffed against it.
    //
    // If this ever goes false, `demote('fail')` has become unreachable again
    // and the package is back to describing rather than accusing.
    expect(canAccuse([NVDA_STATE_PROVENANCE])).toBe(true);
    expect(canAccuse([NVDA_LANDMARK_PROVENANCE])).toBe(true);

    // Mixed evidence takes the weaker status — `every`, not `some`. A verified
    // citation standing next to a pending one must not launder it.
    expect(canAccuse([NVDA_STATE_PROVENANCE, NVDA_ROLE_PROVENANCE])).toBe(false);
  });

  it('canAccuse is false for an empty evidence list — no evidence is not strong evidence', () => {
    expect(canAccuse([])).toBe(false);
  });

  it('a FAIL asked for with no citation is weakened AND says why', () => {
    // The weakest of the three cases, and the one that would otherwise render a
    // sentence ending in "because " — a downgrade with no stated cause.
    const c = demote('fail', 'the landmark is not announced', [], []);
    expect(c.kind).toBe('demote');
    if (c.kind === 'demote') {
      expect(c.to).toBe('inconclusive');
      expect(c.reason).toContain('no citation was supplied');
      expect(c.reason).not.toMatch(/because\s*$/);
    }
  });

  it('a requested FAIL is weakened to inconclusive while citations are pending', () => {
    const c = demote('fail', 'the landmark is not announced', ['evidence'], [NVDA_ROLE_PROVENANCE]);
    expect(c.kind).toBe('demote');
    if (c.kind === 'demote') {
      expect(c.to).toBe('inconclusive');
      // The weakening must say what would lift it, or it is just a silent downgrade.
      expect(c.reason).toContain('not been re-read');
      expect(c.reason).toContain('ax_platform_node_win.cc');
    }
  });

  it('canAccuse rejects advisory tags even when they are re-checked', () => {
    const rechecked = {
      tag: 'JAWS-BIN-BEHAVIOR',
      source: 'x',
      pin: 'y',
      recheck: { state: 'verified', on: '2026-08-16', against: 'the binary' },
      confidence: { level: 'source-derived' },
    } as const;
    expect(canAccuse([rechecked])).toBe(false);
  });

  it('canAccuse rejects an uncalibrated claim even when it is re-checked and well-tagged', () => {
    // The third gate, and the one VoiceOver forced into existence. This claim is
    // the right KIND of evidence and HAS been re-read — and the source still does
    // not contain the answer. Re-reading a loctable never reveals the order the
    // engine speaks its strings in.
    const rechecked = {
      tag: 'VO-FILE',
      source: 'SCRGeneral.loctable',
      pin: 'voiceover@macOS-26.5.2-25F84',
      recheck: { state: 'verified', on: '2026-08-16', against: 'the local resource bundle' },
      confidence: {
        level: 'calibrate',
        question: 'what order does VoiceOver assemble these in?',
        harness: 'AppleScript last phrase',
      },
    } as const;
    expect(canAccuse([rechecked])).toBe(false);
    const c = demote('fail', 'the name is not announced', [], [rechecked]);
    if (c.kind === 'demote') {
      expect(c.to).toBe('inconclusive');
      expect(c.reason).toContain('await calibration');
    }
  });

  it('canAccuse accepts a re-checked, settled, decision-path claim — the gate can open', () => {
    // A guard that can never pass is not a guard; this proves the gate has a
    // reachable open state and is not accidentally wired shut forever.
    const rechecked = {
      tag: 'SRC',
      source: 'speech.py:2007',
      pin: 'nvda@4c2ce75b',
      recheck: { state: 'verified', on: '2026-08-16', against: 'the public NVDA repo at 4c2ce75b' },
      confidence: { level: 'source-derived' },
    } as const;
    expect(canAccuse([rechecked])).toBe(true);
    const c = demote('fail', 'x', [], [rechecked]);
    if (c.kind === 'demote') expect(c.to).toBe('fail');
  });
});

describe('the abstention class — reader behavior is not a page defect', () => {
  it('a JAWS report of a silent contentinfo landmark abstains with the gate named', () => {
    const c = checkAnnouncementDemand('jaws', 'contentinfo');
    expect(c.kind).toBe('demote');
    if (c.kind === 'demote') {
      expect(c.to).toBe('inconclusive');
      expect(c.evidence.join(' ')).toContain('Virtual Cursor Verbosity = High');
      expect(c.evidence.join(' ')).toContain('No page change can produce this announcement');
    }
  });

  it('the same landmark under NVDA is satisfiable page-side, and says so', () => {
    const c = checkAnnouncementDemand('nvda', 'contentinfo');
    expect(c.kind).toBe('annotation');
    if (c.kind === 'annotation') expect(c.lines.join(' ')).toContain('content info landmark');
  });

  it('a JAWS tutor hint has no page-side cause and routes to an abstention', () => {
    const c = explainQuotedBehavior('To activate press Enter.', 'jaws');
    expect(c.kind).toBe('demote');
  });

  it('a genuine page property routes to an annotation, not an abstention', () => {
    const c = explainQuotedBehavior('not checked', 'nvda');
    expect(c.kind).toBe('annotation');
    if (c.kind === 'annotation') expect(c.lines.join(' ')).toContain('aria-checked=false');
  });

  it('names the wrong reader when a token belongs to the other one', () => {
    const c = explainQuotedBehavior('To activate press Enter.', 'nvda');
    expect(c.kind).toBe('annotation');
    if (c.kind === 'annotation') expect(c.lines.join(' ')).toContain('not by NVDA');
  });
});

describe('C8 — every prediction is stamped with the profile it is true at', () => {
  it('evidence lines label predictions as predictions and name the profile', () => {
    const facts = node({ role: 'button', name: 'Save' });
    const c = evidenceLines(facts, [projectFocusUtterance('nvda', facts), projectFocusUtterance('jaws', facts)]);
    expect(c.kind).toBe('annotation');
    if (c.kind === 'annotation') {
      for (const line of c.lines.filter((l) => l.startsWith('NVDA') || l.startsWith('JAWS'))) {
        expect(line).toContain('source-derived prediction, not a recording');
      }
      expect(c.lines.join('\n')).toContain('4c2ce75b');
      expect(c.lines.join('\n')).toContain('J2026.2608.25.400');
    }
  });

  it('an incomplete projection is marked incomplete in the evidence, not silently rendered', () => {
    const facts = node({ role: 'wombat', name: 'Thing' });
    const c = evidenceLines(facts, [projectFocusUtterance('nvda', facts)]);
    if (c.kind === 'annotation') expect(c.lines.join('\n')).toContain('incomplete projection');
  });
});

describe('cross-reader safety — what an assertion author must not write', () => {
  it('stable units exclude heading phrasing, which the two readers segment differently', () => {
    const units = stableSemanticUnits(node({ role: 'heading', name: 'Intro', level: 2 }));
    expect(units).toEqual(['Intro']);
    expect(units.join(' ')).not.toContain('heading');
  });

  it('drops `check box` and `not checked` — VoiceOver says neither', () => {
    // THE headline regression from adding the third reader, and the reason this
    // package exists rather than a lookup table in a doc.
    //
    // With NVDA and JAWS only, this returned ['Subscribe', 'check box',
    // 'not checked'] and both extra units looked completely safe — the two
    // readers agreed word for word. VoiceOver says `checkbox` and `unchecked`.
    // An assertion carrying those units would have failed on the reader QE
    // actually runs, and the failure would have been read as a page defect.
    const units = stableSemanticUnits(
      node({ role: 'checkbox', name: 'Subscribe', states: [{ kind: 'checked', value: false }] }),
    );
    expect(units).toEqual(['Subscribe']);
  });

  it('keeps units all three readers genuinely share', () => {
    expect(stableSemanticUnits(node({ role: 'link', name: 'Docs' }))).toEqual(['Docs', 'link']);
    expect(stableSemanticUnits(node({ role: 'button', name: 'Save' }))).toEqual(['Save', 'button']);
    // `combo box` used to be here. The Safari capture on 2026-08-16 said
    // `pop-up button`, so the role word is gone and only the name and the
    // (confirmed) state polarity survive.
    expect(
      stableSemanticUnits(node({ role: 'combobox', name: 'Country', states: [{ kind: 'expanded', value: false }] })),
    ).toEqual(['Country', 'collapsed']);
  });

  it('withholds a role word nobody disagrees about, when one reader has no entry for it', () => {
    // `switch`: NVDA and VoiceOver both say `switch`; the JAWS role table has no
    // entry at all. That is "unprovable", not "divergent" — and the conservative
    // answer is the same either way, so the role word is dropped while the
    // agreed on/off state survives.
    expect(
      stableSemanticUnits(node({ role: 'switch', name: 'Alerts', states: [{ kind: 'checked', value: true }] })),
    ).toEqual(['Alerts', 'on']);
    expect(UNPROVABLE_ROLE_WORDS.map((u) => u.role)).toContain('switch');
    for (const u of UNPROVABLE_ROLE_WORDS) {
      expect(AGREED_ROLE_WORDS.has(u.role)).toBe(false);
    }
  });

  it('every agreed role word really is what all three readers say', () => {
    // The table is only trustworthy if it agrees with the three vocabularies it
    // claims to summarise. Checked mechanically rather than by eye, because the
    // eye is exactly what missed `checkbox` vs `check box` the first time.
    for (const [role, agreed] of AGREED_ROLE_WORDS) {
      const words = READERS.map((reader) => {
        // Deliberately UNNAMED. NVDA drops the role word for a named list item
        // or cell (`silentRolesOnFocus`), so naming the node here would make
        // this check report a suppression as a missing vocabulary entry — the
        // first version of this test did exactly that.
        const p = projectFocusUtterance(reader, node({ role }));
        return p.items.find((i) => i.slot === 'role')?.text.toLowerCase();
      });
      for (const w of words) {
        expect(w, `role="${role}" claims agreed word "${agreed}" but a reader says "${w ?? '<none>'}"`).toBe(
          agreed.toLowerCase(),
        );
      }
    }
  });

  it('the VoiceOver divergence receipts match the real vocabularies', () => {
    for (const d of VOICEOVER_ROLE_DIVERGENCES) {
      const vo = projectFocusUtterance('voiceover', node({ role: d.role, name: 'X' }));
      const spoken = vo.items.find((i) => i.slot === 'role')?.text;
      expect(spoken, `VOICEOVER_ROLE_DIVERGENCES says ${d.role} → "${d.voiceover}"`).toBe(d.voiceover);
    }
  });

  it('no divergent role word survives into the agreed table', () => {
    for (const d of VOICEOVER_ROLE_DIVERGENCES) {
      expect(AGREED_ROLE_WORDS.has(d.role), `${d.role} diverges and must not be in AGREED_ROLE_WORDS`).toBe(false);
    }
  });

  it('stable units never contain a comma — G3 matches whole comma-delimited segments', () => {
    // A unit containing a comma would be split by the consumer and match across
    // segment boundaries. The measured version of this bug: `"checked"` matched
    // `"checkbox, Lettuce, not checked"`.
    for (const role of ['checkbox', 'link', 'button', 'switch', 'textbox']) {
      for (const unit of stableSemanticUnits(node({ role, name: 'Name' }))) {
        expect(unit).not.toContain(',');
      }
    }
  });

  it('stable units are never blank — a blank segment is an assertion that cannot fail', () => {
    for (const role of ['checkbox', 'link', 'button', 'switch', 'textbox', 'heading']) {
      for (const unit of stableSemanticUnits(node({ role, name: 'Name' }))) {
        expect(unit.trim().length).toBeGreaterThan(0);
      }
    }
  });

  it('the pinned divergence table is complete enough to cover the reference §8 rows', () => {
    const topics = DIVERGENCES.map((d) => d.topic);
    for (const required of [
      'heading phrasing',
      'table dimensions',
      'container boundaries',
      'landmark announcement at default profile',
      'interaction hints',
    ]) {
      expect(topics).toContain(required);
    }
    for (const d of DIVERGENCES) {
      expect(d.consequence.length).toBeGreaterThan(0);
    }
  });
});

describe('VoiceOver — words known, order not', () => {
  it('a VoiceOver projection is complete and explicitly unordered', () => {
    const p = projectFocusUtterance(
      'voiceover',
      node({ role: 'checkbox', name: 'Subscribe', states: [{ kind: 'checked', value: true }] }),
    );
    // Both claims at once, which is the point: every word is right, and there
    // is no sequence. Completeness and ordering are separate questions.
    expect(p.complete).toBe(true);
    expect(p.ordering.level).toBe('calibrate');
    expect(p.items.map((i) => i.text)).toContain('checkbox');
    expect(p.items.map((i) => i.text)).toContain('checked');
  });

  it('NVDA and JAWS projections ARE ordered', () => {
    for (const reader of ['nvda', 'jaws'] as const) {
      const p = projectFocusUtterance(reader, node({ role: 'button', name: 'Save' }));
      expect(p.ordering.level).toBe('source-derived');
    }
  });

  it('an unordered projection is never rendered as a sentence', () => {
    const p = projectFocusUtterance('voiceover', node({ role: 'link', name: 'Docs' }));
    const rendered = renderForEvidence(p);
    // A space-joined "Docs link" would be indistinguishable from a transcript.
    expect(rendered).toContain('order not calibrated');
    expect(rendered).toContain('·');
  });

  it('the evidence lines say "word set only" and name the harness that would settle it', () => {
    const facts = node({ role: 'link', name: 'Docs' });
    const c = evidenceLines(facts, [projectFocusUtterance('voiceover', facts)]);
    expect(c.kind).toBe('annotation');
    if (c.kind === 'annotation') {
      const text = c.lines.join('\n');
      expect(text).toContain('word set only');
      expect(text).toContain('AppleScript');
      expect(text).toContain('macOS-26.5.2');
    }
  });

  it('announces every landmark — no verbosity gate, unlike JAWS', () => {
    for (const landmark of ['banner', 'contentinfo', 'complementary', 'search', 'form', 'main']) {
      const vo = checkAnnouncementDemand('voiceover', landmark);
      const jaws = checkAnnouncementDemand('jaws', landmark);
      expect(vo.kind, `VoiceOver should announce ${landmark}`).toBe('annotation');
      if (landmark !== 'main') {
        expect(jaws.kind, `JAWS should be silent about ${landmark} at Medium`).toBe('demote');
      }
    }
  });

  it('carries the interaction hint, which like a JAWS tutor hint has no page-side cause', () => {
    const p = projectFocusUtterance('voiceover', node({ role: 'link', name: 'Docs' }));
    expect(p.items.some((i) => i.slot === 'tutor')).toBe(true);
    expect(p.items.find((i) => i.slot === 'tutor')?.text).toContain('Control-Option-Space');
  });

  it('maps a toggle button through the checkbox vocabulary — Safari has no pressed state', () => {
    const p = projectFocusUtterance(
      'voiceover',
      node({ role: 'togglebutton', name: 'Mute', states: [{ kind: 'pressed', value: true }] }),
    );
    const texts = p.items.map((i) => i.text);
    expect(texts).toContain('checked');
    expect(texts).not.toContain('pressed');
  });

  it('the state divergence receipts match the real vocabularies', () => {
    for (const d of VOICEOVER_STATE_DIVERGENCES) {
      // Spot-check the two that matter most rather than parsing every row's prose.
      if (d.state === 'aria-checked=false') {
        expect(VO_STATE_WORDS.get('checked')?.negative).toBe('unchecked');
        expect(NVDA_STATE_WORDS.get('checked')?.negative).toBe('not checked');
      }
      if (d.state === 'disabled') {
        expect(VO_STATE_WORDS.get('disabled')?.positive).toBe('dimmed');
      }
    }
  });
});

describe('the first real VoiceOver recordings (2026-08-16, caption panel)', () => {
  it('confirms the predicted button hint, word for word', () => {
    // The single strongest validation this package has: a string predicted from
    // a resource file, then observed verbatim coming out of the real reader.
    const predicted = VO_HINTS.get('button');
    expect(VO_OBSERVED_UTTERANCES.map((o) => o.spoken)).toContain(predicted);
  });

  it('CONFIRMS the locale-independent words against the Safari run', () => {
    // The payoff. Every word below was predicted from a shipped resource file
    // and then observed coming out of Safari + VoiceOver on 2026-08-16. None of
    // them is affected by the en-IN locale, so each is a genuine confirmation.
    const spoken = VO_OBSERVED_UTTERANCES.map((o) => o.spoken).join(' | ');
    const confirmed: readonly [string, string][] = [
      ['switch role', 'switch'],
      ['switch off state', 'off'],
      ['mixed checked state', 'mixed'],
      ['collapsed state', 'collapsed'],
      ['required state', 'required'],
      ['invalid state', 'invalid data'],
      ['aria-current=page', 'current page'],
      ['link role', 'link'],
      ['button role', 'button'],
      ['select role', 'pop-up button'],
    ];
    for (const [what, word] of confirmed) {
      expect(spoken, `${what}: "${word}" should appear in a recording`).toContain(word);
    }
    // And the tables must still say the same thing the reader said.
    expect(VO_ROLE_WORDS.get('switch')).toBe('switch');
    expect(VO_SWITCH_WORDS.negative).toBe('off');
    expect(VO_STATE_WORDS.get('checked')?.mixed).toBe('mixed');
    expect(VO_STATE_WORDS.get('expanded')?.negative).toBe('collapsed');
    expect(VO_STATE_WORDS.get('invalid')?.positive).toBe('invalid data');
    expect(VO_CURRENT_WORDS.get('page')).toBe('current page');
    // Corrected BY the Safari run: it is hyphenated, and it is not `combo box`.
    expect(VO_ROLE_WORDS.get('combobox')).toBe('pop-up button');
  });

  it('drops `combo box` from the agreed set — Safari says `pop-up button`', () => {
    // The second word the third reader disqualified. NVDA and JAWS both say
    // `combo box`; asserting it would fail on the reader QE runs.
    expect(AGREED_ROLE_WORDS.has('combobox')).toBe(false);
    expect(VOICEOVER_ROLE_DIVERGENCES.some((d) => d.role === 'combobox')).toBe(true);
    expect(stableSemanticUnits(node({ role: 'combobox', name: 'Country' }))).toEqual(['Country']);
  });

  it('records both order EXCEPTIONS rather than pretending the order is uniform', () => {
    // A link inverts to state → role → name; a valued field leads with the
    // value. Both are in the recordings, and both are why `ordering` is still
    // `calibrate` even though the base order is now confirmed six times over.
    const spoken = VO_OBSERVED_UTTERANCES.map((o) => o.spoken);
    expect(spoken).toContain('current page, link, Current page link');
    expect(spoken.some((s) => s.startsWith('nope, contents selected'))).toBe(true);
    expect(NEEDS_VO_ORDER_CALIBRATION.question).toContain('EXCEPTION');
    expect(NEEDS_VO_ORDER_CALIBRATION.question).toContain('CONFIRMED');
  });

  it('puts the ROLE LAST for VoiceOver — the correction the recordings forced', () => {
    // `Subscribe, ticked, Tick box` / `Delete, dimmed, button`: name, state,
    // role. This module emitted role-second for all three readers until the
    // recordings said otherwise. The two Windows readers keep role-second.
    const facts = node({ role: 'checkbox', name: 'Subscribe', states: [{ kind: 'checked', value: true }] });
    const vo = projectFocusUtterance('voiceover', facts).items.map((i) => i.slot);
    expect(vo.indexOf('state')).toBeLessThan(vo.indexOf('role'));

    for (const reader of ['nvda', 'jaws'] as const) {
      const slots = projectFocusUtterance(reader, facts).items.map((i) => i.slot);
      expect(slots.indexOf('role'), `${reader} keeps role before state`).toBeLessThan(slots.indexOf('state'));
    }
  });

  it('collapses to name → role when there is no state, matching `Save, button`', () => {
    // The `tutor` slot is excluded on purpose. The recordings show the hint as a
    // SEPARATE caption-panel display arriving ~0.5s later — `Save, button` and
    // `You are currently on a button…` are two utterances, not one. The
    // projection carries both because a consumer needs to know the hint exists;
    // the slot tag is what keeps them distinguishable.
    const p = projectFocusUtterance('voiceover', node({ role: 'button', name: 'Save' }));
    const announcement = p.items.filter((i) => i.slot !== 'tutor').map((i) => i.text);
    expect(announcement).toEqual(['Save', 'button']);
    expect(p.items.some((i) => i.slot === 'tutor')).toBe(true);
  });

  it('records the locale mismatch — the capture machine is not en-US', () => {
    // The finding that invalidates every WORD comparison from these captures,
    // and the one the `en-US` pin exists to surface. Asserted so the caveat
    // cannot be quietly dropped when someone folds the results in.
    expect(VO_LOCALE_MISMATCH.packagePin).toBe('en-US');
    expect(VO_LOCALE_MISMATCH.captureMachine).toContain('en_IN');
    const pairs = VO_LOCALE_MISMATCH.provenWordDifferences;
    expect(pairs.some((p) => p.enUS === 'checkbox' && p.observed === 'Tick box')).toBe(true);
    expect(pairs.some((p) => p.enUS === 'unchecked' && p.observed === 'unticked')).toBe(true);
    // Every claimed difference must actually appear in a recording, or the
    // table is asserting something no capture supports.
    const all = VO_OBSERVED_UTTERANCES.map((o) => o.spoken).join(' | ');
    for (const p of pairs) {
      expect(all, `no recording contains "${p.observed}"`).toContain(p.observed);
    }
  });

  it('keeps the en-US tables unchanged — a translation is not a refutation', () => {
    // `Tick box` is what an en-IN machine says. It is not evidence that
    // `checkbox` is wrong for en-US, and folding it in would corrupt the table.
    expect(VO_ROLE_WORDS.get('checkbox')).toBe('checkbox');
    expect(VO_STATE_WORDS.get('checked')?.negative).toBe('unchecked');
  });

  it('shows name before role in every sample that has both', () => {
    // The open question static extraction could not answer. Asserted against the
    // recordings rather than stated in prose, so a contradicting capture from
    // Safari makes this go red instead of quietly disagreeing with a comment.
    const withBoth = [
      { spoken: 'Prompt, text entry area', name: 'Prompt', role: 'text entry area' },
      { spoken: 'application, Markup, button', name: 'Markup', role: 'button' },
    ];
    for (const s of withBoth) {
      const observed = VO_OBSERVED_UTTERANCES.find((o) => o.spoken.includes(s.spoken));
      expect(observed, `no recording contains "${s.spoken}"`).toBeDefined();
      expect(observed!.spoken.indexOf(s.name)).toBeLessThan(observed!.spoken.indexOf(s.role));
    }
    expect(VO_OBSERVED_SLOT_ORDER.indexOf('name')).toBeLessThan(VO_OBSERVED_SLOT_ORDER.indexOf('role'));
    expect(VO_OBSERVED_SLOT_ORDER.indexOf('state')).toBeLessThan(VO_OBSERVED_SLOT_ORDER.indexOf('role'));
  });

  it('keeps ordering unsettled anyway — the recordings are Electron, not Safari', () => {
    // Strong evidence on the wrong substrate is still the wrong substrate. The
    // WebKit-specific role words are exactly the ones Electron would not use, so
    // the projection stays a word set until a Safari capture exists.
    const p = projectFocusUtterance('voiceover', node({ role: 'button', name: 'Save' }));
    expect(p.ordering.level).toBe('calibrate');
  });

  it('records that the hint role word differs from the announcement role word', () => {
    // `text area` in the hint, `text entry area` in the announcement — the same
    // element, two different words, on two different surfaces. Worth a test
    // because assuming they match is the obvious wrong inference.
    const all = VO_OBSERVED_UTTERANCES.map((o) => o.spoken).join(' | ');
    expect(all).toContain('You are currently on a text area.');
    expect(all).toContain('text entry area');
  });

  it('every recording carries a note saying what it demonstrates', () => {
    for (const o of VO_OBSERVED_UTTERANCES) {
      expect(o.spoken.trim().length).toBeGreaterThan(0);
      expect(o.note.trim().length).toBeGreaterThan(0);
    }
  });
});

describe('the JAWS facts the second research pass overturned', () => {
  it('records that JAWS DOES auto-read the page — the user layer overrides the base config', () => {
    // Keys carry their shipped section since 2026-08-20: half this table was
    // filed under `[HTML]` and does not live there. The filename is the shipped
    // one too — `enu_virtual.jsi` was the MSI's internal key, and the file
    // installs as SETTINGS/enu/PersonalizedSettings/virtual.jsi.
    const v = JAWS_HTML_DEFAULTS.get('[HTML] SayAllOnDocumentLoad') ?? '';
    expect(v).toContain('virtual.jsi');
    expect(v).toContain('DOES auto-read');
    // The refuted claim must not survive anywhere in the table.
    expect([...JAWS_HTML_DEFAULTS.values()].join(' ')).not.toContain('does NOT auto-read');
  });

  it('records DocumentPresentationMode=0, in the shipped file’s own words', () => {
    // Was asserted as "Simple Layout". The value 0 is right and that label is
    // not in the product: Default.JCF's own comment for this key reads
    // "standard layout = 0". `test/jaws-artifacts.test.ts` holds the value.
    const v = JAWS_HTML_DEFAULTS.get('[HTML] DocumentPresentationMode') ?? '';
    expect(v).toContain('0');
    expect(v).toContain('standard layout');
    expect(v).not.toContain('Screen Layout');
  });

  it('no longer claims a JAWS punctuation level, because no shipped file sets one', () => {
    // The 2026-08-20 recheck refuted this outright. `Punctuation` does not occur
    // in Default.JCF or in the shipped Eloquence voice profile, so "JAWS ships
    // Most" was never sourced — see JAWS_UNSOURCED_PROFILE_CLAIMS. VoiceOver's
    // side of the comparison was read from a real factory-default Mac and stands.
    expect([...JAWS_HTML_DEFAULTS.keys()].some((k) => k.includes('Punctuation'))).toBe(false);
    expect(JAWS_UNSOURCED_PROFILE_CLAIMS.map((c) => c.setting)).toContain('Punctuation');
    expect(PROFILE.jaws).not.toContain('punctuation=Most');
    expect(VO_FACTORY_DEFAULTS.get('Punctuation')).toContain('Some');
  });

  it('keeps the product’s own contradictions as data rather than picking a side', () => {
    expect(JAWS_SHIP_CONFLICTS.length).toBeGreaterThan(0);
    for (const c of JAWS_SHIP_CONFLICTS) {
      expect(c.conflict.length).toBeGreaterThan(0);
      expect(c.affects.length).toBeGreaterThan(0);
    }
  });

  it('emits the disputed `blank` with calibrate confidence, so it cannot accuse', () => {
    const p = projectFocusUtterance('jaws', node({ role: 'textbox', name: 'Search', placeholder: 'type query' }));
    const blank = p.items.find((i) => i.text === 'blank');
    expect(blank).toBeDefined();
    expect(blank?.provenance.confidence.level).toBe('calibrate');
    expect(canAccuse([blank!.provenance])).toBe(false);
  });
});

describe('the calibration queue is a work list, not a disclaimer', () => {
  it('every entry names a question, a harness and what blocks it', () => {
    expect(CALIBRATION_QUEUE.length).toBeGreaterThan(0);
    for (const c of CALIBRATION_QUEUE) {
      expect(READERS).toContain(c.reader);
      expect(c.question.length).toBeGreaterThan(0);
      expect(c.harness.length).toBeGreaterThan(0);
      expect(c.blockedOn.length).toBeGreaterThan(0);
    }
  });

  it('the cheapest entry is VoiceOver — no Windows host, no licence', () => {
    const first = CALIBRATION_QUEUE[0];
    expect(first?.reader).toBe('voiceover');
    expect(first?.blockedOn).not.toContain('Windows');
    expect(first?.blockedOn).not.toContain('licence');
  });
});

describe('table totality', () => {
  it('every NVDA role word is non-empty and lower-case-keyed', () => {
    for (const [key, word] of NVDA_ROLE_WORDS) {
      expect(key).toBe(key.toLowerCase());
      expect(word.trim().length).toBeGreaterThan(0);
    }
  });

  it('every JAWS role word is non-empty and lower-case-keyed', () => {
    for (const [key, word] of JAWS_ROLE_WORDS) {
      expect(key).toBe(key.toLowerCase());
      expect(word.trim().length).toBeGreaterThan(0);
    }
  });

  it('all three readers model the same set of states — a missing state is a silent hole', () => {
    const nvda = [...NVDA_STATE_WORDS.keys()].sort();
    expect([...JAWS_STATE_WORDS.keys()].sort()).toEqual(nvda);
    expect([...VO_STATE_WORDS.keys()].sort()).toEqual(nvda);
  });

  it('every VoiceOver role word is non-empty and lower-case-keyed', () => {
    for (const [key, word] of VO_ROLE_WORDS) {
      expect(key).toBe(key.toLowerCase());
      expect(word.trim().length).toBeGreaterThan(0);
    }
  });

  it('the divergence table has a VoiceOver column on every row', () => {
    for (const d of DIVERGENCES) {
      expect(d.voiceover.length, `divergence "${d.topic}" has no VoiceOver column`).toBeGreaterThan(0);
    }
  });

  it('a state with no negative form says so with null, rather than an empty string', () => {
    for (const [, words] of NVDA_STATE_WORDS) {
      expect(words.negative === null || words.negative.length > 0).toBe(true);
      expect(words.mixed === null || words.mixed.length > 0).toBe(true);
    }
  });

  it('every JAWS structure conveyance names its gate when it is not conveyed', () => {
    for (const [, c] of JAWS_STRUCTURE_CONVEYANCE) {
      if (c.state === 'verbosity-gated') {
        expect(c.requiresProfile.length).toBeGreaterThan(0);
        expect(c.why.length).toBeGreaterThan(0);
      }
      if (c.state === 'suppressed') expect(c.why.length).toBeGreaterThan(0);
    }
  });

  it('every lexicon entry answers the defect-or-behavior question explicitly', () => {
    for (const e of LEXICON) {
      expect(e.token).toBe(e.token.toLowerCase());
      expect(e.readers.length).toBeGreaterThan(0);
      expect(e.axProperty.length).toBeGreaterThan(0);
      // null is a real answer here ("this IS a page property"); undefined is not.
      expect(e.defaultProfileNote === null || e.defaultProfileNote.length > 0).toBe(true);
    }
  });

  it('the lexicon has no duplicate tokens — a shadowed entry is silently unreachable', () => {
    const tokens = LEXICON.map((e) => e.token);
    expect(new Set(tokens).size).toBe(tokens.length);
  });
});
