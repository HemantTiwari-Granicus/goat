import type { Assertion } from '@wcag-bot/assertion-spec';

/**
 * The second half of Gate 0's key space: behaviour and DOM patterns.
 *
 * `act:<ruleId>` covers rules an ACT rule id names. It covers **2 of the 10**
 * tickets in `eval/phase2` (PHASE3 §0). The other eight are about behaviour a
 * component must exhibit — arrow keys traversing a composite, focus entering a
 * region when it opens, a skip link that actually bypasses the block — or about
 * markup that keeps a node *out of* the accessibility tree. No ACT rule id
 * indexes any of those, so before this file a perfect classifier produced a key
 * that compiled to nothing for 8 of 10 tickets.
 *
 * A pattern is not a rule and deliberately does not pretend to be one: it has no
 * `actRuleId`, because inventing one would make the spec claim ACT-calibrated
 * provenance it does not have.
 *
 * ## Params are required, never defaulted
 *
 * Every param here names an element. The gates fall back to the spec's target
 * selector when a scenario param is absent (`behavior.ts:65-67`), and the target
 * selector's own fallback is whatever the caller passed — `body` in the worst
 * case. So an under-specified key does not fail: it silently compiles to a
 * whole-page scan that verifies something other than the ticket. That is the
 * "spec breadth ≠ substrate coverage" defect docs/completeness.md §5 measured, and it
 * is why a missing or blank param refuses here rather than defaulting.
 */

/** What kind of value a param carries, and therefore what "valid" means for it. */
export type PatternParamKind = 'selector' | 'count';

export interface PatternParam {
  readonly name: string;
  readonly kind: PatternParamKind;
  /** Prose the classifier (Phase 3b) and a triager both read. */
  readonly description: string;
}

export type PatternParamValue = string | number;
export type PatternParams = Readonly<Record<string, PatternParamValue>>;

export interface PatternTemplate {
  /** The part after `pattern:` in a key. */
  readonly name: string;
  readonly description: string;
  readonly wcagSc: string;
  readonly level: 'A' | 'AA';
  /** Page-scoped patterns cannot iterate in the fix loop (ARCHITECTURE §1). */
  readonly scope: 'component' | 'page';
  /** Every param is required. There are no optional params by design — see above. */
  readonly params: readonly PatternParam[];
  /**
   * Which param names the element under test when the caller supplies no
   * `targetSelector`.
   *
   * MUST be one of this template's own `selector` params, never a literal like
   * `body`. The default has to be narrower-or-equal to what the assertions
   * already look at, or omitting the target quietly widens the blast radius of
   * the non-regression gate. Enforced in `test/patterns.test.ts`.
   */
  readonly targetParam: string;
  readonly build: (params: PatternParams) => Assertion[];
}

/**
 * Why a param value is unusable, or `null` when it is fine.
 *
 * One predicate, used both by `compileFromKey`'s validation and by the readers
 * `build` uses, so the two cannot drift into disagreeing about "valid".
 */
export function checkParamValue(param: PatternParam, value: unknown): string | null {
  if (value === undefined || value === null) return `was not supplied`;
  switch (param.kind) {
    case 'selector':
      if (typeof value !== 'string') return `must be a CSS selector string, got ${typeof value}`;
      // `.trim()`, not `.length`. `z.string().min(1)` accepts `' '` while every
      // consumer treats a whitespace selector as absent and falls back to an
      // unscoped scan — the exact validator/consumer disagreement round 7
      // measured.
      if (value.trim() === '') return `must not be empty or whitespace-only`;
      return null;
    case 'count':
      if (typeof value !== 'number') return `must be a number, got ${typeof value}`;
      if (!Number.isInteger(value) || value < 0) return `must be a non-negative integer`;
      return null;
  }
}

function readParam(params: PatternParams, param: PatternParam): PatternParamValue {
  const bad = checkParamValue(param, params[param.name]);
  // Unreachable through `compileFromKey`, which validates first. Reachable when
  // a caller invokes `build` directly, and a throw is the right answer there: an
  // `undefined` spliced into a selector produces the string "undefined", which
  // matches nothing and reads as a working spec.
  if (bad) throw new Error(`pattern param '${param.name}' ${bad}`);
  return params[param.name] as PatternParamValue;
}

const selector = (name: string, description: string): PatternParam => ({
  name,
  kind: 'selector',
  description,
});

/** Reader for a `selector` param, validated on the way out. */
const sel = (params: PatternParams, name: string): string =>
  readParam(params, selector(name, '')) as string;

/** Reader for a `count` param, validated on the way out. */
const cnt = (params: PatternParams, name: string): number =>
  readParam(params, { name, kind: 'count', description: '' }) as number;

export const PATTERNS: readonly PatternTemplate[] = [
  // ---- composites (DMSMVR-5055, -5110, -5192) --------------------------------
  {
    name: 'composite-arrow-traversal',
    description:
      'Arrow keys move focus between the items of a composite widget (menu, listbox, ' +
      'tablist, toolbar, nav). The APG roving-tabindex property.',
    wcagSc: '2.1.1',
    level: 'A',
    scope: 'component',
    params: [selector('composite', 'The composite widget whose items the arrow keys must traverse')],
    targetParam: 'composite',
    build: (p) => [
      {
        kind: 'behavior',
        id: 'traverse',
        scenario: 'arrow-keys-traverse-composite',
        params: { composite: sel(p, 'composite') },
      },
    ],
  },
  {
    // A separate key from traversal, not a flag on it. The defect is over-reach,
    // not absence: every "does the arrow move focus" assertion PASSes on the
    // broken version, which is why DMSMVR-5192 shipped as a partial revert of
    // -5110's own fix. Folding it into traversal would let one key compile to a
    // spec that cannot distinguish the two.
    name: 'composite-arrow-boundary',
    description:
      'An arrow key at the first/last item of a composite does not move focus out of it.',
    // 2.4.3 rather than 2.1.1: the keys work, they carry focus somewhere
    // meaningless. That is the criterion DMSMVR-5192 was filed under.
    wcagSc: '2.4.3',
    level: 'A',
    scope: 'component',
    params: [selector('composite', 'The composite widget focus must not escape from')],
    targetParam: 'composite',
    build: (p) => [
      {
        kind: 'behavior',
        id: 'boundary',
        scenario: 'arrow-key-stays-within-composite',
        params: { composite: sel(p, 'composite') },
      },
    ],
  },

  // ---- focus management (DMSMVR-4195, -4584) ---------------------------------
  {
    name: 'focus-moves-into-region-on-open',
    description:
      'Activating a trigger opens a region (overlay, drawer, panel) and moves focus into it.',
    wcagSc: '2.4.3',
    level: 'A',
    scope: 'component',
    params: [
      selector('trigger', 'The control that opens the region'),
      selector('region', 'The region that opens, and that focus must land inside'),
    ],
    // The region, not the trigger: the region is what the assertion is about,
    // and it is the subtree a regression gate should be watching.
    targetParam: 'region',
    build: (p) => [
      {
        kind: 'behavior',
        id: 'opens',
        scenario: 'focus-moves-into-region-on-open',
        params: { trigger: sel(p, 'trigger'), region: sel(p, 'region') },
      },
    ],
  },
  {
    /**
     * RESOLVED 2026-08-12 (adversarial round 9). This template used to emit
     * `params: { dialog }` for the `escape-closes` assertion, and that scenario
     * reads `params.target`, falling back to `params.within ?? target.selector`.
     * The name was dropped in silence and the assertion evaluated against the
     * spec's target selector instead — an **executed false-PASS**, measured on
     * the ordinary MUI shape: a drawer as the target, its confirm dialog
     * portalled to `body`, Escape closing the drawer and leaving the dialog up.
     * The gate watched the drawer vanish and reported "Escape dismissed the
     * element in place".
     *
     * Two things changed. G6 now abstains on any param name the scenario does
     * not read (`BEHAVIOR_SCENARIO_PARAMS`), so this template can no longer
     * compile to something that verifies while naming the wrong slot. And the
     * mapping below is explicit: the KEY's params are unchanged — `within` and
     * `dialog`, as PHASE3 §1 and `eval/phase3/labels.json` freeze them — and
     * `build` maps `dialog` onto the assertion param the gate actually reads.
     * The key namespace is the classifier's interface; the assertion params are
     * the gate's. They are allowed to differ, but only through a mapping that
     * is written down.
     *
     * The eval's baseline for DMSMVR-4584 used to lean on the bug: with a target
     * of `#t4584` the FAIL meant "the section did not vanish on Escape", which
     * is true of any section and of a correct dialog too. `eval/phase2/run.mjs`
     * now opens the dialog in `substrate.setup`, so the baseline FAIL is the
     * real property — focus escapes the open dialog, and Escape does not close
     * it. See the note there.
     */
    name: 'dialog-focus-management',
    description:
      'A modal dialog contains focus while open, is dismissible with Escape, and returns ' +
      'focus to its invoker on close. Compiles the triad; a dialog satisfying any proper ' +
      'subset is still broken. The return leg is APG modal dialog behaviour — without it a ' +
      'close path that strands focus on body (inert lifted before restore) passes trap+Escape ' +
      'while leaving the keyboard user lost.',
    wcagSc: '2.4.3',
    level: 'A',
    scope: 'component',
    params: [
      selector('within', 'The dialog focus must be contained within'),
      selector('dialog', 'The dialog Escape must dismiss'),
      // Required: G6's focus-returns-to-invoker reads `invoker` and refuses to
      // invent one. Omitting it used to leave the close-path assertion unreachable
      // from any compiled spec (gate implemented, no template emitted it).
      selector('invoker', 'The control that opens the dialog and must receive focus back on close'),
    ],
    targetParam: 'within',
    build: (p) => [
      // `within` scopes containment; `escape-closes` calls the same thing
      // `target`. Mapped, not renamed — the key's open-state slots stay as PHASE3
      // named them. `invoker` is new and maps 1:1 onto the return assertion.
      { kind: 'behavior', id: 'trap', scenario: 'focus-trapped-in-dialog', params: { within: sel(p, 'within') } },
      { kind: 'behavior', id: 'esc', scenario: 'escape-closes', params: { target: sel(p, 'dialog') } },
      {
        kind: 'behavior',
        id: 'restore',
        scenario: 'focus-returns-to-invoker',
        params: { invoker: sel(p, 'invoker'), target: sel(p, 'dialog') },
      },
    ],
  },

  // ---- bypass blocks (DMSMVR-4196) -------------------------------------------
  {
    // Two assertions, and both are load-bearing.
    //
    // `mustExist` reproduces the baseline: every gate calls a missing element
    // `inapplicable`, so "there is no skip link" was INCONCLUSIVE and escalated
    // forever. And the behaviour assertion carries `bypasses` because the FIRST
    // human fix for this ticket shipped a false-PASS — `id + tabindex +
    // role="main"` on a wrapper that still contained the nav, so focus moved,
    // the structural check passed, and the next Tab went straight back into the
    // block the link exists to skip.
    name: 'bypass-block-skip-link',
    description:
      'A skip link exists, and activating it moves focus past the repeated block ' +
      'rather than to an element that still contains it.',
    wcagSc: '2.4.1',
    level: 'A',
    scope: 'component',
    params: [
      selector('link', 'The skip link itself'),
      selector('bypasses', 'The repeated block (usually the nav) the link must skip past'),
    ],
    targetParam: 'link',
    build: (p) => [
      {
        kind: 'ax-node',
        id: 'exists',
        selector: sel(p, 'link'),
        expect: { role: 'link', namePattern: '.+' },
        mustExist: true,
      },
      {
        kind: 'behavior',
        id: 'skip',
        scenario: 'activation-moves-focus-to-target',
        params: { link: sel(p, 'link'), bypasses: sel(p, 'bypasses') },
      },
    ],
  },

  // ---- markup that keeps a node out of the AX tree (DMSMVR-4209) -------------
  {
    // Deliberately a `dom` assertion, not `ax-node`. The property is that the
    // wrapper exposes NO accessible name, and an element with no name and no
    // role is not a node in the accessibility tree at all — so an AX assertion
    // cannot evaluate it in either direction. Asserting a *particular* name
    // would be wrong the other way: a generic <div> has no name-from-content,
    // so demanding one can never pass.
    name: 'generic-wrapper-has-no-aria-label',
    description:
      'Generic wrappers carry no aria-label, so a screen reader reads their content ' +
      'instead of announcing a test hook. Requires the expected number of wrappers.',
    wcagSc: '1.3.1',
    level: 'A',
    scope: 'component',
    params: [
      selector('selector', 'The wrappers that must expose no accessible name'),
      {
        name: 'count',
        kind: 'count',
        // Without it the assertion passes when the selector matches nothing,
        // which is indistinguishable from "the wrappers are gone".
        description: 'How many wrappers must match — pins the spec to a known substrate',
      },
    ],
    targetParam: 'selector',
    build: (p) => [
      {
        kind: 'dom',
        id: 'noname',
        selector: sel(p, 'selector'),
        expect: { attributeAbsent: ['aria-label'], count: cnt(p, 'count') },
      },
    ],
  },

  // ---- pointer (DMSMVR-5071) --------------------------------------------------
  {
    name: 'pointer-activation-reaches-target',
    description:
      'A pointer activation reaches its target rather than being eaten by a blur or ' +
      'mousedown handler that tears the target down first.',
    wcagSc: '2.1.1',
    level: 'A',
    scope: 'component',
    params: [selector('item', 'The element the pointer must actually activate')],
    targetParam: 'item',
    build: (p) => [
      {
        kind: 'behavior',
        id: 'pointer',
        scenario: 'pointer-activation-reaches-target',
        params: { item: sel(p, 'item') },
      },
    ],
  },

  // ---- tooltip on keyboard focus (DMSMVR-5139) --------------------------------
  {
    // Component, not page: the ticket names a group of page actions (a toolbar /
    // action strip), which is the same grain as every other behaviour pattern
    // here. Page scope would take it out of the fix loop (ARCHITECTURE §1) for
    // no gain — the oracle still verifies one named group.
    name: 'keyboard-focus-exposes-tooltip',
    description:
      'Keyboard focus on each action in the named group exposes a non-empty accessible ' +
      'description (a tooltip that resolves in the accessibility tree, not a dangling ' +
      'aria-describedby).',
    // 1.4.13 (Content on Hover or Focus, AA): custom tooltips that appear on
    // hover or focus are the Understanding doc's canonical example. Caveat in
    // the catalogue records the alternative readings (2.1.1 trigger parity;
    // 4.1.2 when the tooltip is the control's only name).
    wcagSc: '1.4.13',
    level: 'AA',
    scope: 'component',
    params: [
      selector(
        'actions',
        'The group of controls (page actions, toolbar) that must expose a tooltip description on keyboard focus',
      ),
    ],
    targetParam: 'actions',
    build: (p) => [
      {
        kind: 'behavior',
        id: 'tooltip',
        scenario: 'focus-exposes-description',
        params: { actions: sel(p, 'actions') },
      },
    ],
  },
  {
    // MOS-1910. This is deliberately narrower than the general 3.3.1 family:
    // the scenario proves focus after a failed submit, not error wording,
    // suggestions, live-region output, or screen-reader speech.
    name: 'failed-submit-focuses-first-error',
    description:
      'After a failed form submit, the first invalid field in the named ordered field set ' +
      'receives programmatic focus.',
    wcagSc: '3.3.1',
    level: 'A',
    scope: 'component',
    params: [
      selector('form', 'The form container whose failed submit is under test'),
      selector('submit', 'The unique control that submits the form'),
      selector('errorTarget', 'The field expected to be the first invalid field after submit'),
      selector('orderedFields', 'The ordered set of fields used to determine which invalid field is first'),
    ],
    targetParam: 'errorTarget',
    build: (p) => [
      {
        kind: 'behavior',
        id: 'failed-submit-focus',
        scenario: 'failed-submit-focuses-first-error',
        params: {
          form: sel(p, 'form'),
          submit: sel(p, 'submit'),
          errorTarget: sel(p, 'errorTarget'),
          orderedFields: sel(p, 'orderedFields'),
        },
      },
    ],
  },
];

const BY_NAME = new Map(PATTERNS.map((p) => [p.name, p]));

export function getPattern(name: string): PatternTemplate | undefined {
  return BY_NAME.get(name);
}

export function hasPattern(name: string): boolean {
  return BY_NAME.has(name);
}

export function listPatterns(): readonly PatternTemplate[] {
  return PATTERNS;
}
