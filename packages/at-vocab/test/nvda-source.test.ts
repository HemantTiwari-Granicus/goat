/**
 * The NVDA tables, diffed against NVDA's own source.
 *
 * **This file is what the word `verified` in `RECHECK_NVDA_VERIFIED` means.**
 *
 * Before it existed, `src/data/nvda.ts` was a hand transcription of a research
 * document that was itself a hand transcription of NVDA's source. Two copies
 * deep, with no way to fail. The docs were candid about the risk — "the
 * reference itself has been confidently wrong twice" — but candour is not a
 * check, and a check that cannot fail is worse than no check at all.
 *
 * So the re-read was made mechanical. `scripts/extract-nvda-source.py` parses
 * NVDA's `role.py`, `state.py`, `aria.py`, `processAndLabelStates.py` and
 * `configSpec.py` at the pinned commit and writes
 * `src/data/nvda-source.snapshot.json`. Everything below compares this
 * package's tables to that snapshot. When the two disagree, the TypeScript is
 * wrong — the snapshot is NVDA.
 *
 * Running it against a *different* checkout is a one-liner, and that is the
 * point of the SHA assertion:
 *
 *     python3 scripts/extract-nvda-source.py ~/at-sources/nvda \
 *       > src/data/nvda-source.snapshot.json
 *
 * **What this file does not prove.** Every assertion keyed by a role token
 * leans on `NVDA_ROLE_TOKEN_TO_ENUM`, whose first hop lives in Chromium, not
 * NVDA. Those claims are checked here and still carry
 * `RECHECK_CHROMIUM_BRIDGE_PENDING`, so they annotate and abstain rather than
 * accuse. Saying so is the whole discipline: this test raises confidence in the
 * NVDA half and grants nothing to the half it cannot see.
 */
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { describe, expect, it } from 'vitest';
import {
  NVDA_CONFIG_DEFAULTS,
  NVDA_HASPOPUP_WORDS,
  NVDA_INHERENTLY_CLICKABLE,
  NVDA_LANDMARK_WORDS,
  NVDA_NOT_CHECKED_ROLES,
  NVDA_POSITIVE_SELECTED_DROPPED_ON,
  NVDA_READONLY_KEPT_ON,
  NVDA_SELECTABLE_ROLES,
  NVDA_ROLE_TOKEN_TO_ENUM,
  NVDA_ROLE_WORDS,
  NVDA_SILENT_ROLES_ON_FOCUS,
  NVDA_SILENT_VALUE_ROLES,
  NVDA_STATE_WORDS,
  NVDA_SWITCH_WORDS,
} from '../src/data/nvda.js';
import { PIN_NVDA } from '../src/pins.js';
import type { StateFact } from '../src/types.js';

interface Snapshot {
  readonly commit: string;
  readonly roleEnum: Record<string, number>;
  readonly roleLabels: Record<string, string>;
  readonly silentRolesOnFocus: readonly string[];
  readonly silentValuesForRoles: readonly string[];
  readonly clickableRoles: readonly string[];
  readonly stateEnum: Record<string, number>;
  readonly stateLabels: Record<string, string>;
  readonly negativeStateLabels: Record<string, string>;
  readonly landmarkRoles: Record<string, string>;
  readonly ariaHaspopupValuesToNVDAStates: Record<string, string>;
  readonly ariaRolesToNVDARoles: Record<string, string>;
  readonly lineSpans: Record<string, string>;
  readonly configDefaults: Record<string, string>;
  readonly stateFilterSource: Record<string, string>;
  readonly stateFilterRoleConditions: Record<
    string,
    readonly {
      readonly line: number;
      readonly bodyStates: readonly string[];
      readonly tuples: readonly { readonly negated: boolean; readonly roles: readonly string[] }[];
    }[]
  >;
}

const snapshot: Snapshot = JSON.parse(
  readFileSync(fileURLToPath(new URL('../src/data/nvda-source.snapshot.json', import.meta.url)), 'utf8'),
) as Snapshot;

/** `nvda@4c2ce75b` -> `4c2ce75b`. */
const PINNED_SHA = PIN_NVDA.split('@')[1]!;

describe('the snapshot is the artifact this package claims to have re-read', () => {
  it('came from the commit named in PIN_NVDA', () => {
    // Guards the failure mode that would quietly undo everything else here:
    // regenerating the snapshot from whatever happens to be checked out. A
    // green test against the wrong commit is exactly the fake pass the charter
    // ranks below an admitted gap.
    expect(snapshot.commit.startsWith(PINNED_SHA)).toBe(true);
  });

  it('extracted every table non-empty', () => {
    // `aggregateMetrics([])` returning a confident zero is in this repo's own
    // list of paid-for defects. An extractor that silently produced `{}` would
    // make every comparison below vacuously pass.
    expect(Object.keys(snapshot.roleLabels).length).toBeGreaterThan(100);
    expect(Object.keys(snapshot.stateLabels).length).toBeGreaterThan(40);
    expect(snapshot.silentRolesOnFocus.length).toBeGreaterThan(0);
    expect(snapshot.clickableRoles.length).toBeGreaterThan(0);
  });
});

describe('the [SRC] citations resolve to the lines they name', () => {
  // Line-number citations are version-fragile by design; that is why the commit
  // is pinned. A citation that no longer resolves is a finding, not a
  // formatting problem.
  it.each([
    ['controlTypes/role.py:208-536', '_roleLabels'],
    ['controlTypes/role.py:539-552', 'silentRolesOnFocus'],
    ['controlTypes/role.py:555-562', 'silentValuesForRoles'],
    ['controlTypes/role.py:565-577', 'clickableRoles'],
    ['aria.py:77-92', 'landmarkRoles'],
    ['aria.py:118-125', 'ariaHaspopupValuesToNVDAStates'],
  ])('%s is %s', (cited, name) => {
    expect(snapshot.lineSpans[name]).toBe(cited);
  });

  it('state.py:114-217,220-232 is the two label dicts', () => {
    // Cited as one span in the reference, which papered over the gap between
    // them. Split, so each half is checkable.
    expect(snapshot.lineSpans._stateLabels).toBe('controlTypes/state.py:114-217');
    expect(snapshot.lineSpans._negativeStateLabels).toBe('controlTypes/state.py:220-232');
  });
});

describe('role words are NVDA’s own labels', () => {
  it('every role token maps to a real NVDA Role', () => {
    // Totality first. A token missing from the bridge would otherwise skip the
    // word comparison below and look like a pass.
    for (const token of NVDA_ROLE_WORDS.keys()) {
      const member = NVDA_ROLE_TOKEN_TO_ENUM.get(token);
      expect(member, `no Role mapping for role token "${token}"`).toBeDefined();
      expect(snapshot.roleEnum, `Role.${member} does not exist`).toHaveProperty(member!);
    }
  });

  it('every role word is the label NVDA gives that Role', () => {
    const wrong: string[] = [];
    for (const [token, word] of NVDA_ROLE_WORDS) {
      const member = NVDA_ROLE_TOKEN_TO_ENUM.get(token)!;
      const actual = snapshot.roleLabels[member];
      if (actual !== word) wrong.push(`${token} → Role.${member}: says "${actual}", table says "${word}"`);
    }
    expect(wrong).toEqual([]);
  });

  it('landmark words come straight from aria.landmarkRoles', () => {
    // No bridge here, and that is why these can accuse. NVDA reads the raw
    // `xml-roles` token and looks it up in this very dict
    // (`gecko_ia2.py:183`), so the ARIA token reaches NVDA untranslated.
    expect(Object.fromEntries(NVDA_LANDMARK_WORDS)).toEqual(snapshot.landmarkRoles);
  });
});

describe('state words are NVDA’s own labels', () => {
  /** The package's state kinds, joined to NVDA's `State` enum members. */
  const STATE_KIND_TO_ENUM: ReadonlyMap<StateFact['kind'], string> = new Map([
    ['checked', 'CHECKED'],
    ['pressed', 'PRESSED'],
    ['selected', 'SELECTED'],
    ['expanded', 'EXPANDED'],
    ['required', 'REQUIRED'],
    ['invalid', 'INVALID_ENTRY'],
    ['disabled', 'UNAVAILABLE'],
    ['readonly', 'READONLY'],
    ['visited', 'VISITED'],
    ['modal', 'MODAL'],
    ['busy', 'BUSY'],
    ['multiline', 'MULTILINE'],
    ['autocomplete', 'AUTOCOMPLETE'],
    ['samePage', 'INTERNAL_LINK'],
    ['multiSelectable', 'MULTISELECTABLE'],
    ['clickable', 'CLICKABLE'],
    ['haspopup', 'HASPOPUP'],
    ['sort', 'SORTED'],
  ]);

  it('every positive form matches _stateLabels', () => {
    const wrong: string[] = [];
    for (const [kind, words] of NVDA_STATE_WORDS) {
      const member = STATE_KIND_TO_ENUM.get(kind);
      expect(member, `no State mapping for state kind "${kind}"`).toBeDefined();
      const actual = snapshot.stateLabels[member!];
      if (actual !== words.positive) {
        wrong.push(`${kind} → State.${member}: says "${actual}", table says "${words.positive}"`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('every negative form matches _negativeStateLabels, or is absent from both', () => {
    // `negative: null` is a claim — "NVDA never speaks this in the negative" —
    // so it is checked, not skipped. `expanded` is the deliberate exception:
    // NVDA has no negative label for it because the false side is its own
    // positive state, `COLLAPSED`.
    const wrong: string[] = [];
    for (const [kind, words] of NVDA_STATE_WORDS) {
      const member = STATE_KIND_TO_ENUM.get(kind)!;
      const actual = snapshot.negativeStateLabels[member];
      const expected = kind === 'expanded' ? snapshot.stateLabels.COLLAPSED : words.negative;
      if ((actual ?? null) !== (expected ?? null) && !(kind === 'expanded')) {
        wrong.push(`${kind} → State.${member}: says ${JSON.stringify(actual ?? null)}, table says ${JSON.stringify(words.negative)}`);
      }
      if (kind === 'expanded' && words.negative !== snapshot.stateLabels.COLLAPSED) {
        wrong.push(`expanded: negative form should be Role COLLAPSED's label "${snapshot.stateLabels.COLLAPSED}"`);
      }
    }
    expect(wrong).toEqual([]);
  });

  it('a switch says on/off, because the xml-roles fix-up rewrites CHECKED to ON', () => {
    expect(NVDA_SWITCH_WORDS.positive).toBe(snapshot.stateLabels.ON);
    expect(NVDA_SWITCH_WORDS.negative).toBe(snapshot.negativeStateLabels.ON);
  });

  it('haspopup words are the labels of the states aria.py maps each token to', () => {
    // Two hops, both inside NVDA: token → State (`aria.py:118-125`), then
    // State → label (`state.py`). No browser in the path, so this can accuse.
    const wrong: string[] = [];
    for (const [token, word] of NVDA_HASPOPUP_WORDS) {
      const member = snapshot.ariaHaspopupValuesToNVDAStates[token];
      const actual = member === undefined ? undefined : snapshot.stateLabels[member];
      if (actual !== word) wrong.push(`aria-haspopup="${token}" → State.${member}: says "${actual}", table says "${word}"`);
    }
    // And totality in the other direction: a token NVDA handles but this table
    // omits would silently fall back to the generic `subMenu`.
    for (const token of Object.keys(snapshot.ariaHaspopupValuesToNVDAStates)) {
      if (!NVDA_HASPOPUP_WORDS.has(token)) wrong.push(`aria-haspopup="${token}" is unmapped in NVDA_HASPOPUP_WORDS`);
    }
    expect(wrong).toEqual([]);
  });
});

describe('role sets are exact pre-images of NVDA’s sets', () => {
  /**
   * Every role token this package knows that lands on one of `members`.
   *
   * Pre-image rather than image, and the direction matters: it is what catches
   * both a token that should not be in a set (`tab` in the selectable roles)
   * and one that is missing from it (`slider` in the clickable roles). Four of
   * the eight defects the 2026-08-20 re-read found were one or the other.
   */
  function preimage(members: readonly string[]): Set<string> {
    const wanted = new Set(members);
    const out = new Set<string>();
    for (const [token, member] of NVDA_ROLE_TOKEN_TO_ENUM) {
      if (wanted.has(member)) out.add(token);
    }
    return out;
  }

  /** Sorted arrays, so a failure prints the difference rather than "Set !== Set". */
  function sorted(set: ReadonlySet<string>): string[] {
    return [...set].sort();
  }

  it('NVDA_SILENT_VALUE_ROLES is silentValuesForRoles', () => {
    // The one that mattered most: `progressbar` used to be here, but NVDA's
    // sixth member is BUSY_INDICATOR — a *different* role that a progress bar
    // only becomes when it is indeterminate.
    expect(sorted(NVDA_SILENT_VALUE_ROLES)).toEqual(sorted(preimage(snapshot.silentValuesForRoles)));
  });

  it('NVDA_INHERENTLY_CLICKABLE is clickableRoles', () => {
    expect(sorted(NVDA_INHERENTLY_CLICKABLE)).toEqual(sorted(preimage(snapshot.clickableRoles)));
  });

  it('NVDA_SILENT_ROLES_ON_FOCUS is silentRolesOnFocus', () => {
    // NVDA's set names roles this package has no web token for (PANE,
    // ROOTPANE, FRAME, UNKNOWN, BORDER), which the bridge cannot produce. They
    // are kept in the package table because a tree can still report them, so
    // the comparison is over the tokens the bridge covers — and the assertion
    // below pins the remainder rather than letting it drift unwatched.
    const bridged = preimage(snapshot.silentRolesOnFocus);
    const unbridged = ['pane', 'rootpane', 'frame', 'unknown', 'border'];
    expect(sorted(NVDA_SILENT_ROLES_ON_FOCUS)).toEqual([...bridged, ...unbridged].sort());
  });
});

describe('claims that rest on a shipped default', () => {
  it('every recorded default is configSpec.py’s default', () => {
    // "NVDA does not announce X at the default profile" is only true while the
    // default holds. A flip upstream turns a correct abstention into a wrong
    // one, silently, which is why these are data and not prose.
    const wrong: string[] = [];
    for (const [key, value] of NVDA_CONFIG_DEFAULTS) {
      const actual = snapshot.configDefaults[key];
      if (actual !== value) wrong.push(`${key}: configSpec says ${actual}, table says ${value}`);
    }
    expect(wrong).toEqual([]);
  });

  it('reportMultiSelect is off, which is why multi-select is not conveyed', () => {
    // Named on its own because it is a correction, not a confirmation: the
    // package used to predict NVDA speaking `aria-multiselectable`.
    expect(snapshot.configDefaults.reportMultiSelect).toBe('false');
  });
});

describe('the state-filter role sets are NVDA’s own tuples', () => {
  /**
   * The tuple in `fn` whose `if` body touches exactly `state`.
   *
   * Keyed by the state it guards rather than by position, because position
   * would break the first time upstream reordered a branch — a false failure,
   * which trains people to relax tests.
   */
  function tupleGuarding(fn: string, state: string, negated = false): string[] {
    const records = snapshot.stateFilterRoleConditions[fn] ?? [];
    const hits = records.filter((r) => r.bodyStates.includes(state));
    expect(hits, `no ${fn} branch guards State.${state}`).toHaveLength(1);
    const tuples = hits[0]?.tuples.filter((t) => t.negated === negated) ?? [];
    expect(tuples, `no ${negated ? 'not-in' : 'in'} role tuple guarding State.${state}`).toHaveLength(1);
    return [...(tuples[0]?.roles ?? [])];
  }

  function preimage(members: readonly string[]): string[] {
    const wanted = new Set(members);
    const out: string[] = [];
    for (const [token, member] of NVDA_ROLE_TOKEN_TO_ENUM) if (wanted.has(member)) out.push(token);
    return out.sort();
  }

  it('NVDA_SELECTABLE_ROLES is the negative-selected tuple', () => {
    // Catches `tab` being added back, which a substring check could not: a
    // wrongly *present* member leaves the source text untouched.
    expect([...NVDA_SELECTABLE_ROLES].sort()).toEqual(
      preimage(tupleGuarding('_processNegativeStates', 'SELECTED')),
    );
  });

  it('NVDA_POSITIVE_SELECTED_DROPPED_ON is the positive-selected discard tuple', () => {
    expect([...NVDA_POSITIVE_SELECTED_DROPPED_ON].sort()).toEqual(
      preimage(tupleGuarding('_processPositiveStates', 'SELECTED')),
    );
  });

  it('NVDA_READONLY_KEPT_ON is the tuple READONLY is NOT discarded for', () => {
    // A `not in` test, so the package's set is the tuple itself rather than its
    // complement. Asserting the negation flag is part of the claim.
    expect([...NVDA_READONLY_KEPT_ON].sort()).toEqual(
      preimage(tupleGuarding('_processPositiveStates', 'READONLY', true)),
    );
  });

  it('NVDA_NOT_CHECKED_ROLES is the role tuple plus exactly the CHECKABLE clause', () => {
    // NVDA's condition is `role in (...) or State.CHECKABLE in states`. The
    // package cannot see CHECKABLE, so it widens the set by hand — and a
    // hand-widened set is where an extra member hides. This pins the widening
    // to one named token instead of leaving it open.
    const fromTuple = preimage(tupleGuarding('_processNegativeStates', 'CHECKED'));
    const extra = [...NVDA_NOT_CHECKED_ROLES].filter((t) => !fromTuple.includes(t)).sort();
    expect(fromTuple.every((t) => NVDA_NOT_CHECKED_ROLES.has(t))).toBe(true);
    expect(extra).toEqual(['menuitemradio']);
    expect(snapshot.stateFilterSource._processNegativeStates).toContain('State.CHECKABLE in states');
  });
});

describe('the state-filter rules are pinned to the source they were read from', () => {
  // `processAndLabelStates.py` encodes its rules as control flow, not as data,
  // so they cannot be extracted into a table without re-deriving them — and a
  // re-derivation is the thing this whole file exists to avoid. Instead the
  // function bodies are pinned verbatim. When upstream edits one, this goes red
  // and a human re-reads it, which is the correct outcome rather than a
  // convenient one.
  it.each([
    ['_processPositiveStates', 'Role.EDITABLETEXT'],
    ['_processNegativeStates', 'Role.TABLECOLUMNHEADER'],
    ['transformRoleStates', 'Role.BUSY_INDICATOR'],
  ])('%s still contains the branch this package models', (fn, marker) => {
    expect(snapshot.stateFilterSource[fn]).toContain(marker);
  });

  it('the negative-selected rule still requires SELECTABLE and FOCUSABLE', () => {
    // The specific lines that refuted the reference's multi-selection story.
    const source = snapshot.stateFilterSource._processNegativeStates;
    expect(source).toContain('State.SELECTABLE in states');
    expect(source).toContain('State.FOCUSABLE in states');
    expect(source).not.toContain('reportMultiSelect');
  });

  it('a determinate progress bar keeps its role', () => {
    // The condition that makes `progressbar` wrong in silentValuesForRoles: the
    // rewrite to BUSY_INDICATOR fires only on INDETERMINATE/HALFCHECKED.
    expect(snapshot.stateFilterSource.transformRoleStates).toContain('State.INDETERMINATE');
  });
});

describe('the trap the re-read walked into', () => {
  it('aria.ariaRolesToNVDARoles is NOT the mapping for chromium-ia2', () => {
    // Kept as an executable warning. This dict looks like the role bridge and
    // is used only by the MSHTML and UIA paths. Believing it costs real
    // accuracy: it sends both menu-item variants to plain MENUITEM, losing the
    // words NVDA actually speaks.
    expect(snapshot.ariaRolesToNVDARoles.menuitemcheckbox).toBe('MENUITEM');
    expect(snapshot.ariaRolesToNVDARoles.menuitemradio).toBe('MENUITEM');

    // Whereas the real path, via Chromium's ComputeIA2Role and NVDA's IA2
    // table, produces these — which is what the package now records.
    expect(NVDA_ROLE_TOKEN_TO_ENUM.get('menuitemcheckbox')).toBe('CHECKMENUITEM');
    expect(NVDA_ROLE_TOKEN_TO_ENUM.get('menuitemradio')).toBe('RADIOMENUITEM');
    expect(snapshot.roleLabels.CHECKMENUITEM).toBe('check menu item');
    expect(snapshot.roleLabels.RADIOMENUITEM).toBe('radio menu item');
  });

  it('RADIOMENUITEM is not silent on focus, though CHECKMENUITEM is', () => {
    // The asymmetry that made `menuitemradio` wrong in the silent set. It looks
    // like an upstream oversight and it is still what ships, so it is what the
    // package must predict.
    expect(snapshot.silentRolesOnFocus).toContain('CHECKMENUITEM');
    expect(snapshot.silentRolesOnFocus).not.toContain('RADIOMENUITEM');
  });
});
