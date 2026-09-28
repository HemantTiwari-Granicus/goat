/**
 * The key catalogue — the complete namespace a classifier may answer in.
 *
 * A **key** is what inference emits and what Gate 0 compiles (PHASE3 §1). This
 * file is the single source of truth for the namespace, and everything else in
 * this package is derived from it: the prompt is rendered from it, the validator
 * refuses anything outside it, and the deterministic baseline matches against
 * the vocabulary recorded here.
 *
 * Three families:
 *
 *   act:<ruleId>      23 keys, one per template in `@wcag-bot/gate0`.
 *   pattern:<name>    the behaviour/DOM shapes Gate 0 can compile.
 *   abstain:<code>     3 keys — **first-class answers, not an error path.**
 *
 * The third family is the load-bearing design decision. The obvious shape is a
 * 31-key enum plus an error for everything else, and it is wrong: an enum of
 * valid keys structurally cannot express "none of these apply", so a model told
 * "invalid key, choose from the list" keeps guessing until it lands inside the
 * list. That converts abstention into eventual compliance and manufactures
 * exactly the failure PHASE3 §4 names as the worst output the system can
 * produce — a confident fix to the wrong problem. Abstaining is therefore a
 * *key*, returnable, expected, and correct when the ticket has no key.
 *
 * ---
 *
 * **Provenance.** Every entry here was written from rule and scenario
 * vocabulary, never from ticket examples:
 *
 *   - `act:*` names, WCAG SCs and applicability from `@wcag-bot/gate0`'s
 *     `templates.ts` and the ACT rule text in `packages/act-corpus/data/raw`.
 *   - `pattern:*` properties from `BehaviorScenarioSchema`'s doc comments in
 *     `@wcag-bot/assertion-spec` and from what `a11y-verify`'s G6/G8 actually
 *     decide, read out of the gate source.
 *
 * The eval tickets were not read while writing it. A catalogue tuned against
 * the tickets it is measured on makes the measurement a lie, and this repo has
 * already shipped 25 false-PASSes that were green when written.
 */

/** A key in the union namespace. */
export type CompileKey = `act:${string}` | `pattern:${string}` | `abstain:${string}`;

/** The three abstention keys, by code. */
export type AbstentionCode = 'no-key' | 'too-vague' | 'ambiguous';

export interface ParamSlot {
  /**
   * The slot's name, and it is an interface, not a label.
   *
   * `eval/phase3/score.mjs` looks a prediction's params up **by the ground
   * truth's slot name**, so a slot this file calls one thing and
   * `eval/phase3/labels.json` calls another is not cosmetic: the scorer reads a
   * key that is not there, records the slot as unfilled, and marks a correct
   * answer wrong. That is defect D8, and it happened — this file said `element`
   * for `act:` keys where the frozen labels said `target`, so DMSMVR-4569 scored
   * zero on params in both arms while both arms were right.
   *
   * ## Why `target`, and not `element`
   *
   * **`target` is already load-bearing everywhere downstream, and `element` is
   * load-bearing nowhere.** For an `act:` key this slot is not a compile param
   * at all — Gate 0 declares none for the family and *refuses* any that are
   * supplied (`gate0/src/index.ts`: "an ACT rule template is scoped by
   * targetSelector, and accepting these would silently drop them"). What the
   * slot actually becomes is the spec's target selector, and every hop on that
   * path already has a name for it: `AssertionSpec.target.selector`,
   * `CompileKeyOptions.targetSelector`, `PatternTemplate.targetParam`,
   * `ResolveResult.targetSelector`, the MCP tool's `targetSelector` argument.
   * The runner says so in prose — "an ACT template takes no params ... so a
   * prose slot here names the target and nothing else" (`runner/src/resolve.ts`).
   * `element` appears as a field or slot name in none of those packages; the one
   * place the runner uses the word at all, it is a STOPWORD, stripped out of a
   * phrase before matching because it carries no identity.
   *
   * **`element` is uninformative in a namespace where every slot is an element.**
   * `composite`, `trigger`, `region`, `link`, `bypasses`, `item`, `within`,
   * `dialog` and `selector` all name elements; what distinguishes them is the
   * ROLE the element plays. `target` states the role — the one element the spec
   * is scoped to. `element` states the type, which is never in question.
   *
   * **It also collides with the kind vocabulary.** `labels.json` tags each slot
   * with a `kind`, and its element-ish kind is spelled `element`. Naming the slot
   * `element` too makes `params.element.kind === "element"`, which reads as a
   * tautology and loses the distinction between what a slot is called and what
   * it carries.
   *
   * **The labels are held out, so they are not the side that moves.**
   * `labels.json` is `"frozen": true`, was adjudicated against the ticket text
   * and the human diff before any arm ran, and states "Param slot: target" in
   * its own `keySpace` block, citing `gate0/src/templates.ts`. Both the Phase-3
   * model arm and Cursor answered `element` — but they answered it because the
   * prompt is rendered from THIS file and this file told them to. Rewriting the
   * ground truth to match an answer produced by the thing being measured, after
   * reading it, is how a held-out set stops being held out. The instrument moves.
   *
   * ## One name for the whole `act:` family
   *
   * All 23 `act:` templates have exactly one degree of freedom, and the runner
   * resolves whichever single slot the classifier named into the target selector
   * without ever reading its name — it refuses a *second* slot
   * (`multiple-target-slots`) but is indifferent to what the first is called. A
   * name no consumer reads is a name that drifts, and it had: this file spelled
   * the one `act:` slot three ways — `element` on 16 keys, `region` on two,
   * absent on five — so which spelling a correct answer needed depended on which
   * ACT rule the ticket happened to be about. Only `act:97a4e1` was ever
   * measured, which is why only one of the three spellings was caught.
   *
   * The per-key meaning has not been flattened: it lives in `names` below, which
   * is what the prompt shows the model and what discriminates "the button the
   * ticket says is unnamed" from "the area whose tab stops lack a focus
   * indicator". `test/labels-vocabulary.test.ts` pins all of this.
   */
  readonly name: string;
  /** Compilation cannot proceed without it. */
  readonly required: boolean;
  /**
   * The substrate answers this slot, so an unfilled one is not a refusal.
   *
   * DMSMVR-4996, the near-miss this exists to close: the classifier named the
   * right key and left `count` unfilled — which is exactly what the catalogue
   * TELLS it to do, because no reporter writes "there are exactly two wrapper
   * divs". `validateAnswer` then refused for `missing-required-param`, so a
   * correct classification became an abstention and the ticket was never run.
   *
   * The capability to fill it already existed one step later:
   * `runner/src/resolve.ts` counts the resolved selector on the BASELINE page
   * and asserts it against the PATCHED one (`source: 'substrate'`). The gap was
   * only that the classify path refused before step 2 could ask. It stayed
   * invisible because neither eval harness calls `validateAnswer` — they supply
   * classifications directly, so `pattern:generic-wrapper-has-no-aria-label`
   * runs green in phase 5 through the one route that skips the refusal.
   *
   * `required` still means what it says: the slot is load-bearing and Gate 0
   * refuses to compile without it. This flag says only WHO supplies it. If the
   * run has no substrate, the value never arrives and compilation refuses with
   * a typed cause — the floor is unchanged.
   */
  readonly probedFromSubstrate?: true;
  /**
   * What the value must NAME, in the ticket's own words.
   *
   * Always a prose phrase ("the main navigation"), never a CSS selector.
   * PHASE3 §3: a real ticket contains no selector, and the ground-truth
   * selectors in the eval fixtures are inventions of the fixture — scoring a
   * classifier against them measures its ability to guess a fixture id.
   * Resolving a phrase against a live substrate is Phase 5.
   */
  readonly names: string;
}

export interface Discriminator {
  /**
   * The neighbouring key this rules out. Either another catalogue key, or a
   * `no-key:<label>` naming a defect class the namespace deliberately omits.
   */
  readonly against: string;
  /** The single observable property in the prose that decides between them. */
  readonly decidedBy: string;
}

export interface CatalogueEntry {
  readonly key: CompileKey;
  readonly family: 'act' | 'pattern' | 'abstain';
  /** WCAG success criterion, or `null` for an abstention key. */
  readonly wcagSc: string | null;
  readonly level: 'A' | 'AA' | null;
  /** One line: the property a passing spec establishes. */
  readonly asserts: string;
  readonly params: readonly ParamSlot[];
  /** How to tell this key from the keys it is most likely to be confused with. */
  readonly discriminators: readonly Discriminator[];
  /**
   * Vocabulary drawn from the rule/scenario text above. Evidence for the
   * deterministic baseline; NOT a hint about how to fix anything.
   */
  readonly cues: readonly string[];
  /**
   * Evidence that MUST be present, as an AND of ORs: every group must have at
   * least one member present. A key whose required evidence is absent is a key
   * the text did not establish — the baseline abstains rather than reaching.
   */
  readonly requires?: readonly (readonly string[])[];
  /** Evidence that rules this key OUT, however many cues matched. */
  readonly vetoes?: readonly string[];
  /** A measured limitation a consumer of this key has to know about. */
  readonly caveat?: string;
  /** Abstention keys only: who the escalation goes to. */
  readonly escalatesTo?: string;
}

/* ------------------------------------------------------------------------- *
 * Shared vocabulary
 * ------------------------------------------------------------------------- */

/**
 * "This thing has no accessible name" — the highest-volume class in the wild,
 * and the vocabulary every `act:*` naming rule shares.
 */
const NAME_CUES = [
  'accessible name',
  'no accessible name',
  'not announced',
  'announced as',
  'announces nothing',
  'screen reader reads',
  'screen reader announces',
  'reads out',
  'aria-label',
  'aria-labelledby',
  'unlabelled',
  'unlabeled',
  'no label',
  'missing label',
  'not labelled',
  'not labeled',
  'empty name',
  'nameless',
  'blank',
];

/**
 * The direction trap, shared by every naming rule.
 *
 * `aria-label` appears in two opposite tickets: "add one to this control" and
 * "remove one from this wrapper". A classifier keying on the attribute alone
 * gets it backwards half the time, and the wrong key produces a fix that ADDS a
 * label where the fix is to remove one. Any text asking for removal is vetoed
 * off every naming rule and lands on `pattern:generic-wrapper-has-no-aria-label`.
 */
const REMOVE_LABEL_VETOES = [
  'remove the aria-label',
  'remove aria-label',
  'should not have an aria-label',
  'should not have aria-label',
  'must not have an aria-label',
  'instead of the content',
  'instead of the text',
  'announces the label instead',
  'reads the label instead',
];

/* ------------------------------------------------------------------------- *
 * act:*  — 23 keys, one per Gate 0 template
 * ------------------------------------------------------------------------- */

const ACT_ENTRIES: readonly CatalogueEntry[] = [
  {
    key: 'act:97a4e1',
    family: 'act',
    wcagSc: '4.1.2',
    level: 'A',
    asserts: 'Every element with a button role exposes a non-empty accessible name.',
    params: [{ name: 'target', required: false, names: 'the button or control the ticket says is unnamed' }],
    discriminators: [
      {
        against: 'act:c487ae',
        decidedBy:
          'What the element DOES. A button performs an action in place; a link navigates ' +
          '(`<a href>`). "Go to", "takes you to", "opens the page" is a link.',
      },
      {
        against: 'act:59796f',
        decidedBy:
          'An `input[type="image"]` is an image BUTTON and routes to 59796f, because ' +
          'Chromium supplies a default name ("Submit") for it — a namePattern of `.+` ' +
          'matches even when the author provided nothing, so the assertion could never fail.',
      },
      {
        against: 'act:23a2a8',
        decidedBy:
          'Which node needs the name. If the thing the user activates is unnamed, it is ' +
          '97a4e1 even when the missing name is on an icon inside it; 23a2a8 is for an ' +
          'image that conveys content in its own right.',
      },
      {
        against: 'act:e086e5',
        decidedBy:
          'A `<button>` is not a form field for these rules. 97a4e1 covers button, ' +
          '[role=button] and input type button/submit/reset; e086e5 covers the data-entry ' +
          'roles (textbox, checkbox, radio, combobox, listbox, slider, spinbutton, switch).',
      },
      {
        against: 'pattern:generic-wrapper-has-no-aria-label',
        decidedBy:
          'The DIRECTION of the fix. 97a4e1 asserts a name is PRESENT on an interactive ' +
          'control; the pattern asserts a name is ABSENT from a non-interactive wrapper. ' +
          'Both tickets say "aria-label" and they want opposite changes.',
      },
      {
        against: 'no-key:name-is-not-descriptive',
        decidedBy:
          'This key only decides empty vs non-empty. "The label says Add but should say ' +
          'Add Activity" is a judgment about meaning; `namePattern: ".+"` verifies a name ' +
          'exists, never that it describes the control. Abstain with no-key.',
      },
    ],
    cues: [...NAME_CUES, 'button', 'icon button', 'toggle', 'cta'],
    requires: [
      ['button', 'btn', 'toggle', 'icon button'],
      NAME_CUES,
    ],
    vetoes: [
      ...REMOVE_LABEL_VETOES,
      'input type="image"',
      'image button',
      'skip link',
      'skip to content',
      'skip to main',
    ],
  },
  {
    key: 'act:c487ae',
    family: 'act',
    wcagSc: '4.1.2',
    level: 'A',
    asserts: 'Every link exposes a non-empty accessible name.',
    params: [{ name: 'target', required: false, names: 'the link the ticket says is unnamed' }],
    discriminators: [
      {
        against: 'act:97a4e1',
        decidedBy: 'A link navigates; a button acts in place. The ticket usually says which.',
      },
      {
        against: 'pattern:bypass-block-skip-link',
        decidedBy:
          'Existence versus naming. c487ae asserts an EXISTING link has a name; the ' +
          'pattern asserts a skip link EXISTS at all and that activating it works. ' +
          '"There is no way to skip the navigation" is the pattern.',
      },
      {
        against: 'no-key:link-purpose-in-context',
        decidedBy:
          'SC 2.4.4 ("Read more" x12) is about whether the name is USEFUL, which no gate ' +
          'decides. c487ae only decides whether a name exists at all.',
      },
    ],
    cues: [...NAME_CUES, 'link', 'anchor', 'hyperlink'],
    requires: [['link', 'anchor', 'hyperlink', '<a>'], NAME_CUES],
    vetoes: [...REMOVE_LABEL_VETOES, 'skip link', 'skip to content', 'skip to main', 'skip navigation'],
  },
  {
    key: 'act:e086e5',
    family: 'act',
    wcagSc: '4.1.2',
    level: 'A',
    asserts:
      'Every form field (textbox, checkbox, radio, combobox, listbox, searchbox, slider, ' +
      'spinbutton, switch, menuitemcheckbox, menuitemradio) exposes a non-empty accessible name.',
    params: [{ name: 'target', required: false, names: 'the field the ticket says is unlabelled' }],
    discriminators: [
      {
        against: 'act:97a4e1',
        decidedBy: 'Data entry versus action. A submit button is 97a4e1, the inputs above it are e086e5.',
      },
      {
        against: 'act:4e8ab6',
        decidedBy:
          'Name versus state. e086e5 is about the accessible NAME being empty; 4e8ab6 is ' +
          'about a role\'s REQUIRED states and properties being absent (e.g. a slider with ' +
          'no `aria-valuenow`). "It has no label" versus "it exposes no value".',
      },
      {
        against: 'no-key:error-identification',
        decidedBy:
          'SC 3.3.1/3.3.2 ("the validation error is not announced", "no instructions") is ' +
          'a different criterion with no key. e086e5 only decides the field\'s name.',
      },
    ],
    cues: [
      ...NAME_CUES,
      'input',
      'form field',
      'text field',
      'textbox',
      'text box',
      'checkbox',
      'radio button',
      'dropdown',
      'select',
      'combobox',
      'textarea',
      'search box',
      'search field',
      'slider',
      'spinbutton',
      'toggle switch',
    ],
    requires: [
      [
        'input',
        'form field',
        'text field',
        'textbox',
        'text box',
        'checkbox',
        'radio button',
        'dropdown',
        'select',
        'combobox',
        'textarea',
        'search box',
        'search field',
        'slider',
        'spinbutton',
        'toggle switch',
      ],
      NAME_CUES,
    ],
    vetoes: [...REMOVE_LABEL_VETOES],
  },
  {
    key: 'act:23a2a8',
    family: 'act',
    wcagSc: '1.1.1',
    level: 'A',
    asserts: 'Every content image exposes a non-empty accessible name.',
    params: [{ name: 'target', required: false, names: 'the image the ticket says has no alt text' }],
    discriminators: [
      {
        against: 'act:97a4e1',
        decidedBy:
          'An icon inside a button is the button\'s name problem, not the image\'s. Route to ' +
          '97a4e1 whenever the unnamed thing is activatable.',
      },
      {
        against: 'act:59796f',
        decidedBy: 'An `input[type="image"]` submits a form; it is a control, not a picture.',
      },
      {
        against: 'no-key:decorative-or-content',
        decidedBy:
          'Whether an image is decorative is a judgment about PIXELS, and this project keeps ' +
          'it with a human: a wrong "decorative" call silently hides real content. If the ' +
          'ticket asks whether the image should be hidden or described, abstain with no-key.',
      },
    ],
    cues: [...NAME_CUES, 'image', 'img', 'icon', 'graphic', 'photo', 'logo', 'alt text', 'alt attribute'],
    requires: [
      ['image', 'img', 'icon', 'graphic', 'photo', 'logo', 'thumbnail'],
      [...NAME_CUES, 'alt text', 'alt attribute', 'alt=', 'no alt', 'missing alt'],
    ],
    vetoes: [
      ...REMOVE_LABEL_VETOES,
      'decorative',
      'presentational',
      'button',
      'link',
      'clickable',
      'image button',
    ],
  },
  {
    key: 'act:59796f',
    family: 'act',
    wcagSc: '4.1.2',
    level: 'A',
    asserts:
      'Every `input[type="image"]` exposes an accessible name that is neither empty nor the ' +
      'browser default ("Submit Query").',
    params: [{ name: 'target', required: false, names: 'the image button' }],
    discriminators: [
      {
        against: 'act:97a4e1',
        decidedBy:
          'The tag. `input[type="image"]` gets a browser-supplied default name, so it needs ' +
          'the engine rule; every other button shape routes to 97a4e1.',
      },
      { against: 'act:23a2a8', decidedBy: 'An `<img>` is not a submit control.' },
    ],
    cues: [...NAME_CUES, 'image button', 'input type="image"', 'image submit', 'submit image'],
    requires: [['image button', 'input type="image"', 'input type=image', 'image submit', 'submit image']],
    vetoes: [...REMOVE_LABEL_VETOES],
  },
  {
    key: 'act:cae760',
    family: 'act',
    wcagSc: '4.1.2',
    level: 'A',
    asserts: 'Every focusable iframe exposes a non-empty accessible name.',
    params: [{ name: 'target', required: false, names: 'the iframe or embedded frame' }],
    discriminators: [
      {
        against: 'act:97a4e1',
        decidedBy: 'The element is an embedded document, not a control on this page.',
      },
      {
        against: 'no-key:frame-content-not-reachable',
        decidedBy:
          '"I cannot tab into the embedded widget" is about the frame\'s CONTENTS, which ' +
          'this key says nothing about and G6 abstains on anyway.',
      },
    ],
    cues: [...NAME_CUES, 'iframe', 'embedded frame', 'embed', 'frame title'],
    requires: [['iframe', 'i-frame', 'embedded frame', 'frame title'], NAME_CUES],
    caveat:
      'Measured: this template DETECTS but cannot CONFIRM — it flags 4 of 4 ' +
      'broken iframes and then false-FAILs all 3 correct ones. In a loop that means the bot ' +
      're-fixes correct code until the budget runs out. Correct key, unusable loop.',
  },
  {
    key: 'act:m6b1q3',
    family: 'act',
    wcagSc: '4.1.2',
    level: 'A',
    asserts: 'Every menuitem exposes a non-empty accessible name.',
    params: [{ name: 'target', required: false, names: 'the menu item' }],
    discriminators: [
      {
        against: 'act:97a4e1',
        decidedBy: 'A menuitem lives inside a menu; a standalone control is 97a4e1.',
      },
      {
        against: 'pattern:composite-arrow-traversal',
        decidedBy:
          'A menu is a composite. If the complaint is that arrow keys do not move between ' +
          'the items, it is the keyboard pattern; m6b1q3 is only about the items\' names.',
      },
    ],
    cues: [...NAME_CUES, 'menu item', 'menuitem', 'menu option'],
    requires: [['menu item', 'menuitem', 'menu option'], NAME_CUES],
    vetoes: [...REMOVE_LABEL_VETOES, 'arrow key', 'arrow keys'],
  },
  {
    key: 'act:ffd0e9',
    family: 'act',
    wcagSc: '1.3.1',
    level: 'A',
    asserts: 'Every heading exposes a non-empty accessible name.',
    params: [{ name: 'target', required: false, names: 'the heading' }],
    discriminators: [
      {
        against: 'act:2779a5',
        decidedBy: 'A heading in the page body versus the document `<title>` shown in the browser tab.',
      },
      {
        against: 'no-key:heading-level-or-order',
        decidedBy:
          '"The levels skip from h1 to h4" and "there is no h1" are structural complaints ' +
          'with no key. ffd0e9 only decides whether an existing heading is empty.',
      },
      {
        against: 'no-key:heading-not-descriptive',
        decidedBy: 'SC 2.4.6 is a judgment about meaning that no gate decides.',
      },
    ],
    cues: [...NAME_CUES, 'heading', 'h1', 'h2', 'h3', 'empty heading'],
    requires: [['heading', 'h1', 'h2', 'h3', 'h4', 'h5', 'h6'], [...NAME_CUES, 'empty', 'no text']],
    vetoes: [
      ...REMOVE_LABEL_VETOES,
      'heading level',
      'heading levels',
      'skips from',
      'not descriptive',
      'hierarchy',
      'out of order',
    ],
  },
  {
    key: 'act:5f99a7',
    family: 'act',
    wcagSc: '4.1.2',
    level: 'A',
    asserts: 'Every `aria-*` attribute in scope is one that WAI-ARIA actually defines.',
    params: [{ name: 'target', required: false, names: 'the element carrying the bad attribute' }],
    discriminators: [
      {
        against: 'act:5c01ea',
        decidedBy:
          'Defined versus permitted. 5f99a7 is the attribute NOT EXISTING in the spec ' +
          '(`aria-labelledy`, `aria-describes`); 5c01ea is a real attribute used where the ' +
          'element\'s role does not allow it.',
      },
      {
        against: 'no-key:act-6a7281',
        decidedBy:
          'A defined attribute with an INVALID VALUE is ACT 6a7281, which is in ' +
          'KNOWN_ENGINE_GAPS — axe accepts `aria-errormessage="a b"` where the attribute ' +
          'takes one id reference. There is no key; abstain.',
      },
    ],
    cues: ['aria-', 'invalid aria', 'misspelled', 'typo', 'not a valid aria', 'unknown aria', 'does not exist'],
    requires: [
      ['aria-'],
      ['invalid', 'misspelled', 'mis-spelled', 'typo', 'does not exist', 'not defined', 'unknown', 'not a real'],
    ],
  },
  {
    key: 'act:5c01ea',
    family: 'act',
    wcagSc: '4.1.2',
    level: 'A',
    asserts:
      'Every ARIA state or property present is global, or supported by the element\'s role, or ' +
      'allowed on that HTML element.',
    params: [{ name: 'target', required: false, names: 'the element carrying the attribute' }],
    discriminators: [
      { against: 'act:5f99a7', decidedBy: 'Whether the attribute exists in ARIA at all.' },
      {
        against: 'act:4e8ab6',
        decidedBy:
          'OPPOSITE directions. 5c01ea = an attribute is present that should not be; 4e8ab6 ' +
          '= a required attribute is missing. Emitting one for the other produces a fix ' +
          'that removes what should be added.',
      },
      {
        against: 'pattern:generic-wrapper-has-no-aria-label',
        decidedBy:
          '`aria-label` on a roleless wrapper LOOKS like 5c01ea, but 5c01ea delegates to ' +
          'axe\'s `aria-allowed-attr`, which does not decide it — that is precisely why the ' +
          'pattern key exists, with a `dom` assertion instead.',
      },
    ],
    cues: ['aria-', 'not allowed', 'not permitted', 'prohibited', 'not supported on', 'cannot be used on'],
    requires: [
      ['aria-'],
      ['not allowed', 'not permitted', 'prohibited', 'not supported', 'cannot be used', 'invalid for'],
    ],
    vetoes: ['wrapper', 'generic element', 'plain div'],
  },
  {
    key: 'act:674b10',
    family: 'act',
    wcagSc: '1.3.1',
    level: 'A',
    asserts: 'Every `role` attribute contains at least one valid non-abstract WAI-ARIA role.',
    params: [{ name: 'target', required: false, names: 'the element carrying the bad role' }],
    discriminators: [
      { against: 'act:5f99a7', decidedBy: 'The `role` attribute itself, not an `aria-*` attribute.' },
      {
        against: 'act:bc4a75',
        decidedBy:
          'A valid role with the wrong children is bc4a75. 674b10 is the role token itself ' +
          'being unspellable (`role="buton"`, `role="widget"`).',
      },
    ],
    cues: ['role=', 'invalid role', 'unknown role', 'not a valid role', 'misspelled role'],
    requires: [['role=', 'role attribute', 'the role'], ['invalid', 'unknown', 'not a valid', 'misspelled', 'typo']],
  },
  {
    key: 'act:4e8ab6',
    family: 'act',
    wcagSc: '4.1.2',
    level: 'A',
    asserts: 'Every element with an explicit role sets the states and properties that role requires.',
    params: [{ name: 'target', required: false, names: 'the element with the incomplete role' }],
    discriminators: [
      {
        against: 'act:5c01ea',
        decidedBy: 'Missing-and-required versus present-and-not-allowed. Opposite fixes.',
      },
      {
        against: 'act:e086e5',
        decidedBy: 'A missing NAME is e086e5; a missing required STATE (`aria-checked`, `aria-valuenow`) is 4e8ab6.',
      },
      {
        against: 'no-key:live-region-not-announced',
        decidedBy:
          '"The toast/status is never announced" is SC 4.1.3 and needs `aria-live`, which ' +
          'is not a required property of any role and has no key. Abstain.',
      },
    ],
    cues: ['required', 'aria-', 'role', 'missing required', 'aria-required-attr', 'aria-checked', 'aria-valuenow'],
    requires: [['role'], ['aria-'], ['required', 'missing', 'absent', 'not set', 'never set']],
    vetoes: ['aria-live', 'live region', 'status message', 'toast'],
  },
  {
    key: 'act:bc4a75',
    family: 'act',
    wcagSc: '1.3.1',
    level: 'A',
    asserts: 'Every element with a role that requires owned elements owns only elements of the required roles.',
    params: [{ name: 'target', required: false, names: 'the container with the wrong children' }],
    discriminators: [
      { against: 'act:4e8ab6', decidedBy: 'Children versus attributes.' },
      {
        against: 'pattern:composite-arrow-traversal',
        decidedBy:
          'Structure versus behaviour. bc4a75 is about what the container OWNS in the ' +
          'accessibility tree; the pattern is about what the arrow keys DO. A list can be ' +
          'structurally perfect and keyboard-dead, and vice versa.',
      },
    ],
    cues: [
      'required children',
      'owned elements',
      'aria-required-children',
      'role="list"',
      'role="listbox"',
      'role="menu"',
      'role="tablist"',
      'role="tree"',
      'direct child',
      'must contain',
    ],
    requires: [
      ['role', 'listbox', 'tablist', 'menu', 'tree', 'grid', 'radiogroup'],
      ['required children', 'owned', 'direct child', 'direct children', 'must contain', 'wrong children', 'nested inside'],
    ],
    caveat:
      'Measured in calibration: flags all 7 ACT `failed` cases and also one the corpus ' +
      'labels `passed` — a known false-FAIL, kept because over-firing costs reviewer ' +
      'friction and under-firing costs a shipped defect.',
  },
  {
    key: 'act:6cfa84',
    family: 'act',
    wcagSc: '4.1.2',
    level: 'A',
    asserts:
      'No element with `aria-hidden="true"` contains anything reachable by sequential focus ' +
      'navigation.',
    params: [{ name: 'target', required: false, names: 'the aria-hidden container' }],
    discriminators: [
      {
        against: 'act:80af7b',
        decidedBy:
          'Reachable-but-invisible-to-AT versus unable-to-leave. 6cfa84 is a control a ' +
          'sighted keyboard user can Tab to while a screen reader user is told nothing is ' +
          'there; 80af7b is focus that cannot get out of a region.',
      },
      {
        against: 'pattern:dialog-focus-management',
        decidedBy:
          '"I can still tab to the page behind the open modal" reads like 6cfa84 if the ' +
          'background is `aria-hidden`, but the assertion the ticket wants is containment ' +
          'inside the dialog. Route on what must become true: background hidden from AT ' +
          '(6cfa84) versus focus stays in the dialog (the pattern).',
      },
    ],
    cues: ['aria-hidden', 'hidden from screen reader', 'still focusable', 'still tabbable', 'can still tab'],
    requires: [['aria-hidden'], ['focus', 'focusable', 'tabbable', 'tab to', 'tab into', 'reachable']],
  },
  {
    key: 'act:a25f45',
    family: 'act',
    wcagSc: '1.3.1',
    level: 'A',
    asserts: 'Every `headers` attribute on a cell refers only to cells in the same table.',
    params: [{ name: 'target', required: false, names: 'the table whose header associations are wrong' }],
    discriminators: [
      {
        against: 'no-key:table-headers-missing',
        decidedBy:
          '"The table has no header cells" / "the scope attribute is wrong" is ACT d0f69e, ' +
          'which is in KNOWN_ENGINE_GAPS (axe only ever returns `incomplete`). No key.',
      },
    ],
    cues: ['headers attribute', 'headers=', 'table', 'data cell', 'header cell'],
    requires: [['table'], ['headers attribute', 'headers=', 'headers attribute value']],
  },
  {
    key: 'act:afw4f7',
    family: 'act',
    wcagSc: '1.4.3',
    level: 'AA',
    asserts: 'Every visible text node meets the WCAG contrast floor against its background (4.5:1, or 3:1 for large text).',
    params: [{ name: 'target', required: false, names: 'the text the ticket says is too faint' }],
    discriminators: [
      {
        against: 'no-key:non-text-contrast',
        decidedBy:
          'SC 1.4.11 — icon fills, borders, focus rings, chart colours — is a different ' +
          'criterion with no key. afw4f7 applies only to TEXT nodes.',
      },
      {
        against: 'act:oj04fd',
        decidedBy:
          'A focus indicator that is hard to see is about the indicator, not about text. ' +
          'oj04fd asks whether anything perceptibly changes on focus; neither key measures ' +
          'the indicator\'s ratio.',
      },
      {
        against: 'no-key:reflow-or-text-spacing',
        decidedBy: '"Text is cut off at 200% zoom" is SC 1.4.10/1.4.12, not contrast.',
      },
    ],
    cues: ['contrast', 'contrast ratio', 'too faint', 'grey on white', 'gray on white', 'hard to read', 'low contrast', '4.5:1', '3:1'],
    requires: [['contrast', 'too faint', 'hard to read', 'washed out'], ['text', 'label', 'copy', 'font', 'letters', 'wording', 'caption']],
    vetoes: ['non-text contrast', '1.4.11', 'focus ring', 'focus indicator', 'icon colour', 'icon color', 'border colour', 'border color'],
    caveat:
      'G7 ABSTAINS on any paint mechanism it cannot model — gradients, background images, ' +
      'opacity, filter, mix-blend-mode, pseudo-element backgrounds, descendant text colour. ' +
      'Each of those previously reported 21.00:1 on text whose true ratio was ~1:1. A ' +
      'correct key over a gradient still produces an INCONCLUSIVE baseline, i.e. an escalation.',
  },
  {
    key: 'act:oj04fd',
    family: 'act',
    wcagSc: '2.4.7',
    level: 'AA',
    asserts: 'Every element in the sequential focus order changes what is painted when it receives focus.',
    params: [{ name: 'target', required: false, names: 'the area whose tab stops lack a focus indicator' }],
    discriminators: [
      {
        against: 'pattern:composite-arrow-traversal',
        decidedBy:
          'Whether focus MOVES or is merely invisible. "I cannot see where I am" is oj04fd; ' +
          '"the arrow keys do nothing" is the pattern. A composite can do both.',
      },
      {
        against: 'no-key:focus-indicator-contrast',
        decidedBy:
          'This key asserts a PERCEPTIBLE CHANGE, decided by pixels; it says nothing about ' +
          'the indicator\'s contrast ratio, which is SC 1.4.11 and has no key. "The ring is ' +
          'there but too faint" abstains.',
      },
      {
        against: 'act:afw4f7',
        decidedBy: 'Focus state versus resting text colour.',
      },
    ],
    cues: ['focus indicator', 'focus outline', 'focus ring', 'focus visible', 'outline: none', 'no outline', 'cannot see where', "can't see where", 'no visual indication', 'no highlight'],
    requires: [
      ['focus'],
      ['not visible', 'no visible', 'invisible', 'cannot see', "can't see", 'no outline', 'outline: none', 'outline:none', 'no indicator', 'missing indicator', 'no highlight', 'no visual indication', 'not obvious'],
    ],
    vetoes: ['1.4.11', 'non-text contrast', 'too faint', 'low contrast'],
  },
  {
    key: 'act:80af7b',
    family: 'act',
    wcagSc: '2.1.2',
    level: 'A',
    asserts: 'Focus can leave the region by keyboard — a proven focus cycle is a trap.',
    params: [{ name: 'target', required: false, names: 'the region focus cannot escape' }],
    discriminators: [
      {
        against: 'pattern:dialog-focus-management',
        decidedBy:
          'THE MOST DANGEROUS PAIR IN THIS CATALOGUE. The two return OPPOSITE verdicts on a ' +
          'correct APG modal: 80af7b asserts focus CAN leave, the pattern asserts focus is ' +
          'CONTAINED. A modal is supposed to cycle. If the region is a dialog/modal/overlay, ' +
          'it is never 80af7b — a "stuck in the modal" complaint is really "Escape does not ' +
          'close it", which the pattern covers.',
      },
      {
        against: 'pattern:composite-arrow-boundary',
        decidedBy:
          'The KEY pressed. 80af7b is about Tab; the boundary pattern is about arrow keys. ' +
          'Focus leaking out of a menu on ArrowDown is not a Tab trap.',
      },
      {
        against: 'act:6cfa84',
        decidedBy: 'Cannot leave versus should not have been reachable.',
      },
    ],
    cues: ['keyboard trap', 'trapped', 'stuck', 'cannot tab out', "can't tab out", 'cannot escape', 'cannot leave', 'focus never leaves'],
    requires: [
      ['keyboard', 'tab', 'tabbing', 'tab key'],
      ['trap', 'trapped', 'stuck', 'cannot escape', "can't escape", 'cannot leave', "can't leave", 'cannot get out', "can't get out", 'cannot exit', 'never leaves'],
    ],
    vetoes: ['modal', 'dialog', 'lightbox', 'overlay', 'popup'],
  },
  {
    key: 'act:b5c3f8',
    family: 'act',
    wcagSc: '3.1.1',
    level: 'A',
    asserts: 'The document element has a non-empty `lang` attribute.',
    params: [],
    discriminators: [
      { against: 'act:bf051a', decidedBy: 'Absent versus present-but-invalid.' },
      {
        against: 'no-key:language-of-parts',
        decidedBy: 'SC 3.1.2 (a passage in another language) is a different criterion with no key.',
      },
    ],
    cues: ['lang attribute', 'lang=', 'page language', 'language of page', 'html lang'],
    requires: [['lang'], ['missing', 'absent', 'no lang', 'not set', 'without', 'never set', 'empty']],
    caveat: 'Page-scoped: detectable, but outside the fix loop (ARCHITECTURE §1).',
  },
  {
    key: 'act:bf051a',
    family: 'act',
    wcagSc: '3.1.1',
    level: 'A',
    asserts: 'The document element\'s `lang` attribute is a known primary language tag.',
    params: [],
    discriminators: [{ against: 'act:b5c3f8', decidedBy: 'Present-but-invalid versus absent.' }],
    cues: ['lang attribute', 'invalid language', 'not a valid language tag', 'wrong language code'],
    requires: [['lang'], ['invalid', 'not valid', 'wrong', 'incorrect', 'unknown', 'bad']],
    caveat: 'Page-scoped: detectable, but outside the fix loop.',
  },
  {
    key: 'act:2779a5',
    family: 'act',
    wcagSc: '2.4.2',
    level: 'A',
    asserts: 'The document has a `<title>` element whose text is not only whitespace.',
    params: [],
    discriminators: [
      { against: 'act:ffd0e9', decidedBy: 'The browser-tab title versus a heading in the page.' },
      {
        against: 'no-key:title-not-descriptive',
        decidedBy: 'Only emptiness is decidable; "the title is the same on every page" abstains.',
      },
    ],
    cues: ['page title', 'document title', '<title>', 'browser tab', 'title element'],
    requires: [['page title', 'document title', '<title>', 'title element', 'browser tab'], ['missing', 'empty', 'no title', 'blank', 'not set']],
    caveat: 'Page-scoped: detectable, but outside the fix loop.',
  },
  {
    key: 'act:b4f0c3',
    family: 'act',
    wcagSc: '1.4.4',
    level: 'AA',
    asserts:
      'The viewport meta tag does not set `user-scalable=no` or a `maximum-scale` below 2.',
    params: [],
    discriminators: [
      {
        against: 'no-key:reflow',
        decidedBy: '"The layout breaks at 400% zoom" is SC 1.4.10 and has no key; this key is only the meta tag.',
      },
    ],
    cues: ['viewport', 'user-scalable', 'maximum-scale', 'pinch zoom', 'cannot zoom', 'zoom is disabled'],
    requires: [['viewport', 'user-scalable', 'maximum-scale'], ['zoom', 'scale', 'pinch']],
    caveat: 'Page-scoped: detectable, but outside the fix loop.',
  },
  {
    key: 'act:bc659a',
    family: 'act',
    wcagSc: '2.2.1',
    level: 'A',
    asserts:
      'Any `<meta http-equiv="refresh">` has a delay of 0 or more than 20 hours — no timed auto-refresh.',
    params: [],
    discriminators: [
      {
        against: 'no-key:session-timeout',
        decidedBy:
          'SC 2.2.1 also covers session timeouts and carousels, which have no key. This key ' +
          'requires an actual `<meta http-equiv="refresh">`.',
      },
    ],
    cues: ['meta refresh', 'http-equiv="refresh"', 'auto-refresh', 'page refreshes automatically', 'automatic redirect'],
    requires: [['meta refresh', 'http-equiv', 'auto-refresh', 'refreshes automatically', 'automatically redirect']],
    caveat: 'Page-scoped: detectable, but outside the fix loop.',
  },
];

/* ------------------------------------------------------------------------- *
 * pattern:*  — behaviour/DOM shapes Gate 0 compiles
 * ------------------------------------------------------------------------- */

const ARROW_CUES = [
  'arrow key',
  'arrow keys',
  'arrowdown',
  'arrowup',
  'arrowleft',
  'arrowright',
  'up arrow',
  'down arrow',
  'left arrow',
  'right arrow',
  'cursor key',
  'cursor keys',
];

const PATTERN_ENTRIES: readonly CatalogueEntry[] = [
  {
    key: 'pattern:composite-arrow-traversal',
    family: 'pattern',
    wcagSc: '2.1.1',
    level: 'A',
    asserts:
      'Inside the composite, the traversal key moves focus to a DIFFERENT item that is still ' +
      'inside the composite, and the reverse key returns focus to where it started.',
    params: [
      {
        name: 'composite',
        required: true,
        names: 'the composite widget — the menu, tab list, listbox, tree, toolbar, radio group or navigation whose items the arrows should move between',
      },
    ],
    discriminators: [
      {
        against: 'pattern:composite-arrow-boundary',
        decidedBy:
          'ABSENCE versus OVER-REACH, and getting it backwards produces a spec that PASSES ' +
          'on the reported bug. Traversal = the arrow does nothing, focus never moves. ' +
          'Boundary = the arrow works and carries focus out of the composite. The schema ' +
          'says it plainly: for the boundary defect, "every \'does the arrow move focus\' ' +
          'assertion passes on the broken version".',
      },
      {
        against: 'no-key:single-tabbable-in-composite',
        decidedBy:
          'Counting tab stops is a DIFFERENT property, and the schema warns it is not a ' +
          'substitute: "a composite with one tab stop and completely dead arrow keys ' +
          'satisfies it". A ticket that only says "I have to tab through all 40 items" or ' +
          '"the whole nav should be one tab stop" describes roving tabindex, which G6 can ' +
          'check but no key compiles. Abstain unless the text also puts the arrow keys in ' +
          'evidence, or names a composite role whose APG pattern is arrow-driven.',
      },
      {
        against: 'act:80af7b',
        decidedBy:
          'Tab versus arrows, and cannot-leave versus does-not-move. A keyboard trap is ' +
          'about escaping a region; traversal is about moving inside one.',
      },
      {
        against: 'act:oj04fd',
        decidedBy: 'Focus moves but is invisible (oj04fd) versus focus does not move at all.',
      },
      {
        against: 'pattern:focus-moves-into-region-on-open',
        decidedBy: 'Crossing INTO a region on activation versus moving between items already inside one.',
      },
    ],
    cues: [...ARROW_CUES, 'keyboard navigation', 'roving tabindex', 'menu', 'tab list', 'tablist', 'listbox', 'tree', 'toolbar', 'radio group', 'navigation'],
    requires: [
      ARROW_CUES,
      ['do not move', 'does not move', "don't move", "doesn't move", 'nothing happens', 'no effect', 'not able to', 'cannot navigate', "can't navigate", 'do nothing', 'does nothing', 'are ignored', 'is ignored', 'not supported', 'no keyboard support', 'not working', "don't work", 'does not work'],
    ],
    vetoes: ['escapes', 'leaves the', 'moves out of', 'past the last', 'beyond the last', 'outside the', 'continues past'],
  },
  {
    key: 'pattern:composite-arrow-boundary',
    family: 'pattern',
    wcagSc: '2.4.3',
    level: 'A',
    asserts:
      'At the composite\'s last or first item, the traversal key does not carry focus out of the ' +
      'composite — holding at the boundary and wrapping both satisfy it.',
    params: [
      {
        name: 'composite',
        required: true,
        names: 'the composite widget focus is escaping from',
      },
    ],
    discriminators: [
      {
        against: 'pattern:composite-arrow-traversal',
        decidedBy:
          'The defect is OVER-REACH, not absence. This key requires evidence that the arrows ' +
          'DO work and go too far. G6 enforces the distinction itself: if the arrow never ' +
          'moves focus, this scenario returns INCONCLUSIVE by design, because "a composite ' +
          'that ignores the key is indistinguishable from one whose boundary holds".',
      },
      {
        against: 'act:80af7b',
        decidedBy:
          'Directly contradictory goals. 80af7b wants focus to be ABLE to leave (by Tab); ' +
          'this key wants it NOT to leave (by arrow). Asserting both on one navigation ' +
          'gives the fixer two incompatible targets.',
      },
      {
        against: 'pattern:dialog-focus-management',
        decidedBy: 'Containment inside a composite on ARROWS versus inside a modal on TAB.',
      },
    ],
    cues: [...ARROW_CUES, 'escapes', 'leaves the', 'last item', 'first item', 'wraps', 'past the end'],
    requires: [
      ARROW_CUES,
      ['escape', 'escapes', 'escaped', 'leaves', 'left the', 'moves out of', 'move out of', 'out of the', 'past the last', 'beyond the last', 'outside the', 'jumps to', 'jumps out', 'continues past', 'exits', 'carries on'],
    ],
    vetoes: ['do not move', 'does not move', "don't move", "doesn't move", 'nothing happens', 'no effect', 'does nothing'],
  },
  {
    key: 'pattern:focus-moves-to-destination-on-open',
    family: 'pattern',
    wcagSc: '2.4.3',
    level: 'A',
    asserts: 'After the opening transition renders content, focus lands on the exact declared heading or control inside the opened region.',
    params: [
      { name: 'trigger', required: true, names: 'the control that opens the region' },
      { name: 'region', required: true, names: 'the region that opens' },
      { name: 'ready', required: true, names: 'a visible marker after the opening transition and content render' },
      { name: 'destination', required: true, names: 'the exact heading or control inside the region that must receive focus' },
    ],
    discriminators: [{ against: 'pattern:focus-moves-into-region-on-open', decidedBy: 'Use this for a specific heading/control after rendering; focus anywhere inside the container is insufficient. Fallback, repeated-opening and reader-speech obligations require separate evidence.' }],
    cues: ['focus', 'heading', 'drawer', 'opens', 'animation'],
    requires: [['focus'], ['open', 'opens', 'opening'], ['heading', 'first focusable', 'destination']],
    vetoes: [],
  },
  {
    key: 'pattern:focus-moves-into-region-on-open',
    family: 'pattern',
    wcagSc: '2.4.3',
    level: 'A',
    asserts:
      'Activating the trigger makes the region visible AND leaves focus inside that region.',
    params: [
      { name: 'trigger', required: true, names: 'the control that opens the region' },
      { name: 'region', required: true, names: 'the panel, dialog, drawer, menu or section that opens' },
    ],
    discriminators: [
      {
        against: 'pattern:dialog-focus-management',
        decidedBy:
          'ENTRY versus CONTAINMENT+ESCAPE+RETURN. This key is the opening transition only. ' +
          '"I can tab out behind the open modal", "Escape does not close it", or "focus is ' +
          'lost after the dialog closes" is the dialog key (which emits focus-returns-to-invoker).',
      },
      {
        against: 'pattern:bypass-block-skip-link',
        decidedBy:
          'Both move focus on activation. The skip link is an in-page link to an EXISTING ' +
          'region whose point is bypassing a repeated block; this key is a trigger that ' +
          'OPENS something.',
      },
      {
        against: 'no-key:expanded-state-flips',
        decidedBy:
          '"The button never says expanded/collapsed" is an ARIA state complaint, not a focus ' +
          'complaint. G6 implements `expanded-state-flips`; no key compiles it.',
      },
    ],
    cues: ['focus', 'opens', 'moved into', 'placed in', 'stays on the', 'remains on', 'dialog', 'panel', 'drawer', 'flyout', 'popover'],
    requires: [
      ['focus'],
      ['open', 'opens', 'opened', 'opening', 'expand', 'expands', 'launch', 'activat', 'click', 'trigger', 'press'],
      ['does not move', "doesn't move", 'is not moved', 'not moved into', 'never moves', 'stays on', 'remains on', 'is not placed', 'not sent to', 'not set to', 'is not focused', 'no focus', 'left behind', 'not moved to'],
    ],
    vetoes: ['returns to', 'return focus', 'after clos', 'when clos', 'on close', 'after dismiss', 'once dismissed', 'back to the button', 'back to the trigger'],
  },
  {
    key: 'pattern:failed-submit-focuses-first-error',
    family: 'pattern',
    wcagSc: '3.3.1',
    level: 'A',
    asserts:
      'After the named form fails validation on submit, the first invalid field in the named ' +
      'ordered field set receives programmatic focus.',
    params: [
      { name: 'form', required: true, names: 'the form container whose failed submit is under test' },
      { name: 'submit', required: true, names: 'the unique control that submits the form' },
      { name: 'errorTarget', required: true, names: 'the field expected to be the first invalid field after submit' },
      { name: 'orderedFields', required: true, names: 'the ordered set of fields used to determine which invalid field is first' },
    ],
    discriminators: [
      {
        against: 'no-key:sc-3.3.1-3.3.3-error-identification',
        decidedBy:
          'The known pattern is the narrow failed-submit focus behavior: it names a form, a submit ' +
          'control, an ordered field set, and the expected first invalid field. General error ' +
          'identification, labels, instructions, suggestions, error wording, or announcement ' +
          'without this focus transition remains the no-key family.',
      },
      {
        against: 'pattern:focus-moves-into-region-on-open',
        decidedBy:
          'A failed form submission that moves focus to an invalid field versus activation that ' +
          'opens a region and moves focus inside it.',
      },
    ],
    cues: [
      'focus',
      'focused',
      'first error',
      'first errored',
      'error field',
      'invalid field',
      'moveToError',
      'validation error',
      'submit',
      'submitted',
      'submission',
      'failed submit',
    ],
    requires: [
      ['focus', 'focused', 'moveToError'],
      ['first error', 'first errored', 'error field', 'invalid field', 'validation error'],
      ['submit', 'submitted', 'submission', 'failed submit'],
    ],
    vetoes: ['error message only', 'labels and instructions only', 'live region only', 'screen reader announcement only'],
  },
  {
    key: 'pattern:bypass-block-skip-link',
    family: 'pattern',
    wcagSc: '2.4.1',
    level: 'A',
    asserts:
      'A skip link exists in the accessibility tree, activating it moves focus to its target, ' +
      'and the next tab stop after that is past the block being bypassed.',
    params: [
      { name: 'link', required: true, names: 'the skip link (e.g. "the skip to main content link")' },
      { name: 'bypasses', required: true, names: 'the repeated block it must skip past — usually the navigation or the site header' },
    ],
    discriminators: [
      {
        against: 'act:c487ae',
        decidedBy:
          'This key opts into `mustExist`, so ABSENCE is the defect. Ordinary missing-element ' +
          'abstention is untouched everywhere else: every other gate calls a missing element ' +
          '`inapplicable`, which is why "there is no skip link" escalated forever before this ' +
          'existed. Use c487ae when a skip link exists and has no name.',
      },
      {
        against: 'no-key:landmarks-or-headings',
        decidedBy:
          'SC 2.4.1 is also satisfiable by landmarks or headings. "There is no `<main>`" or ' +
          '"the page has no landmarks" has no key. This key requires a skip LINK.',
      },
      {
        against: 'pattern:focus-moves-into-region-on-open',
        decidedBy: 'An in-page link to a static target versus a trigger that opens something.',
      },
    ],
    cues: ['skip link', 'skip to content', 'skip to main', 'skip navigation', 'bypass block', 'bypass the navigation', 'skip-link'],
    requires: [['skip link', 'skip-link', 'skip to content', 'skip to main', 'skip navigation', 'skip the navigation', 'bypass block', 'bypass the']],
    caveat:
      'The first skip-link fix of this shape shipped as a false-PASS ' +
      '(`id="main-content"` landed on a wrapper that still contained the navigation). The ' +
      '`bypasses` param is what closes that hole: without it G6 says the block being skipped ' +
      'was NOT checked, and the assertion passes on the broken fix.',
  },
  {
    key: 'pattern:navigation-landmark-name', family: 'pattern', wcagSc: '4.1.2', level: 'A',
    asserts: 'One declared navigation landmark exposes the exact required accessible name.',
    params: [
      { name: 'navigation', required: true, names: 'the navigation landmark requiring a name' },
      { name: 'name', required: true, names: 'the required accessible name, supplied by the caller or ticket' },
    ],
    discriminators: [{ against: 'act:c487ae', decidedBy: 'The navigation landmark itself, not a link within it.' }],
    cues: ['navigation', 'landmark', 'nav', 'accessible name', 'label'],
    requires: [['navigation', 'landmark', 'sidenav', '<nav>'], ['name', 'label']],
    caveat: 'Requires an explicit naming contract. Does not require every single navigation landmark to be named or prove uniqueness among all landmarks. Native reader announcements remain separate.',
  },
  {
    key: 'pattern:declared-decorative-icon-hidden', family: 'pattern', wcagSc: '1.1.1', level: 'A',
    asserts: 'One explicitly declared decorative icon wrapper has aria-hidden=true and its named checkbox remains exposed.',
    params: [
      { name: 'icon', required: true, names: 'the icon wrapper explicitly identified as decorative' },
      { name: 'control', required: true, names: 'the associated checkbox that must remain exposed' },
      { name: 'name', required: true, names: 'the expected checkbox accessible name' },
    ],
    discriminators: [{ against: 'act:6cfa84', decidedBy: 'An explicit instruction to hide a decorative checkbox icon while preserving its control, not whether already hidden content can receive focus.' }],
    cues: ['decorative', 'checkbox', 'icon', 'aria-hidden'],
    requires: [['decorative'], ['checkbox'], ['aria-hidden', 'hide', 'hidden', 'suppress']],
    caveat: 'Never infers whether content is decorative from pixels. Only use when that judgment is explicitly provided. Checks markup and control accessibility, not whether a native reader produces redundant speech.',
  },
  {
    key: 'pattern:checkbox-visible-label-hidden', family: 'pattern', wcagSc: '4.1.2', level: 'A',
    asserts: 'Within one explicitly identified Checkbox label root, only the marked visible-label text is aria-hidden; the outer label remains exposed while its contained native input carries the exact explicit aria-label and remains an exposed checkbox with that accessible name.',
    params: [
      { name: 'root', required: true, names: 'the rendered label root in prose that contains both this Checkbox visible text and its native input — NOT a CSS selector or separate unrelated text and input selectors' },
      { name: 'name', required: true, names: 'the expected accessible name taken from the visible Checkbox label or explicit ticket requirement' },
    ],
    discriminators: [
      { against: 'act:e086e5', decidedBy: 'That rule checks only that an input has a non-empty accessible name. This key separately requires the selected visible-label surface to be hidden while the paired input keeps the exact explicit name and remains exposed.' },
      { against: 'pattern:declared-decorative-icon-hidden', decidedBy: 'This ticket explicitly hides duplicate visible label text, not a decorative icon wrapper.' },
    ],
    cues: ['checkbox', 'visible label', 'label text', 'aria-hidden'],
    requires: [['checkbox'], ['visible label', 'label text', 'visible text'], ['aria-hidden', 'hidden', 'hide', 'suppress']],
    caveat: 'Use only when exactly one Checkbox label root is selected on the component story. Gate 0 requires exactly one root, exactly one unhidden outer label span, exactly one marked text-only child span, and exactly one contained native input, then checks exact DOM attributes and the input role/name through the ARIA snapshot gate. Compile separate specs for separate Checkbox cases. This does not establish naming relationships for other controls, reader browse-mode speech, or native assistive-technology output.',
  },
  {
    key: 'pattern:generic-wrapper-has-no-aria-label',
    family: 'pattern',
    wcagSc: '1.3.1',
    level: 'A',
    asserts:
      'The named non-interactive wrappers carry no `aria-label`/`aria-labelledby`, so a screen ' +
      'reader announces their content rather than a machine string, and the expected number of ' +
      'such wrappers is present.',
    params: [
      { name: 'selector', required: true, names: 'the wrapper element, in prose ("the record title container") — NOT a CSS selector' },
      { name: 'count', required: true, probedFromSubstrate: true, names: 'how many such wrappers must match, as digits. Gate 0 requires it: without a count the assertion also passes when nothing matches at all, which is indistinguishable from "the wrappers are gone". Give it ONLY if the ticket states a number — otherwise leave it out entirely and the runner counts it on the page. Leaving it out is a correct answer here, never an abstention' },
    ],
    discriminators: [
      {
        against: 'act:97a4e1',
        decidedBy:
          'THE DIRECTION, and this is the pair a keyword classifier gets wrong. The naming ' +
          'rules assert a name is PRESENT on an interactive control; this key asserts a name ' +
          'is ABSENT from a wrapper. Both tickets contain the word "aria-label" and they want ' +
          'opposite edits. Decide on whether the element is something the user operates.',
      },
      {
        against: 'act:5c01ea',
        decidedBy:
          'ARIA does prohibit `aria-label` on a generic role, which sounds like 5c01ea — but ' +
          '5c01ea delegates to axe\'s `aria-allowed-attr`, which does not decide this case. ' +
          'The pattern exists because the ax-node route cannot state it either: an element ' +
          'with no name and no role is not a node in the accessibility tree, so ' +
          '`expect: { name: "" }` is schema-valid and unsatisfiable. That is what G8 is for.',
      },
      {
        against: 'act:6cfa84',
        decidedBy: '`aria-hidden` on focusable content, not `aria-label` on a wrapper.',
      },
    ],
    cues: ['aria-label', 'aria-labelledby', 'wrapper', 'generic', 'div', 'container', 'announces the label instead', 'reads the label instead', 'instead of the content', 'should not have'],
    requires: [
      ['aria-label', 'aria-labelledby'],
      ['wrapper', 'generic', 'div', 'container', 'non-interactive', 'not interactive', 'not a control', 'plain element'],
    ],
    caveat:
      'The compiled assertion is `dom attributeAbsent` plus `count`. The count matters because ' +
      'of a measured trap: the ticket names one instance and the fix touches N (measured on 2 ' +
      'of 2 naming tickets). A count the prose does not state must be left unfilled, ' +
      'not guessed — step 2 counts it on the live baseline page and asserts it against the ' +
      'patched one, which is the only non-tautological source for it. An answer that names this ' +
      'key with `selector` alone is COMPLETE; DMSMVR-4996 was lost because that answer used to ' +
      'be refused for the empty slot.',
  },
  {
    key: 'pattern:table-column-header-scope',
    family: 'pattern',
    wcagSc: '1.3.1',
    level: 'A',
    asserts:
      'Every measured rendered `<th>` column header, including a bulk-selection header, has ' +
      'the exact `scope="col"` attribute, and the positive expected number of headers exists.',
    params: [
      { name: 'headers', required: true, names: 'all rendered table column headers that require scope="col", including a bulk-selection header — NOT a CSS selector' },
      { name: 'count', required: true, probedFromSubstrate: true, names: 'the positive number of these headers measured on the pristine page (not a CSS selector); the compiled check refuses zero so an empty or wrong selector cannot pass' },
    ],
    discriminators: [
      {
        against: 'no-key:act-d0f69e-table-header-cells',
        decidedBy:
          'This key checks the exact DOM value `scope="col"` on a measured set of rendered ' +
          'column headers. The ACT rule checks table-header relationships through axe, whose ' +
          '`th-has-data-cells` result is an intentional engine gap and cannot supply this check.',
      },
      {
        against: 'pattern:generic-wrapper-has-no-aria-label',
        decidedBy: 'Column header scope is a required present value on table headers; generic-wrapper-has-no-aria-label asserts absence of aria-label on non-interactive wrappers.',
      },
    ],
    cues: ['scope="col"', 'scope=col', 'column header', 'table header', '<th>', 'scope attribute'],
    requires: [
      ['scope="col"', 'scope=col', 'column scope'],
      ['column header', 'table header', '<th>', 'header cell'],
    ],
    vetoes: ['scope="row"', 'row header'],
    caveat:
      'Checks only that every measured rendered column-header element carries `scope="col"` ' +
      'and that the measured set is non-empty. It does not prove header/cell association, ' +
      'scope for row headers, accessible names, or actual screen-reader speech.',
  },
  {
    key: 'pattern:pointer-activation-reaches-target',
    family: 'pattern',
    wcagSc: '2.1.1',
    level: 'A',
    asserts:
      'A full mousedown/mouseup sequence aimed at the item produces a click event ON the item — ' +
      'nothing tears it down or swallows the pointer in between.',
    params: [{ name: 'item', required: true, names: 'the thing the user is trying to click' }],
    discriminators: [
      {
        against: 'pattern:focus-moves-into-region-on-open',
        decidedBy:
          'Both involve clicking. This key asserts the click REACHED the item; the other ' +
          'asserts where FOCUS ended up. "The menu closes before I can click the option" is ' +
          'this key; "the panel opens but focus stays on the button" is the other.',
      },
      {
        against: 'no-key:target-size',
        decidedBy:
          '"The hit area is too small" is SC 2.5.5 and has no key. This key is about a ' +
          'pointer sequence being consumed, not about geometry.',
      },
      {
        against: 'pattern:composite-arrow-traversal',
        decidedBy:
          'This is the POINTER path and asserts nothing about the keyboard. A keyboard-only ' +
          'complaint never routes here.',
      },
    ],
    cues: ['mouse', 'click', 'clicking', 'pointer', 'tap', 'mousedown', 'mouseup', 'blur handler', 'closes before', 'disappears before'],
    requires: [
      ['mouse', 'click', 'clicking', 'pointer', 'tap', 'tapping'],
      ['nothing happens', 'does not work', "doesn't work", 'closes before', 'disappears', 'dismissed before', 'cannot click', "can't click", 'not clickable', 'unclickable', 'never fires', 'is swallowed', 'is eaten', 'closes as soon as', 'collapses before'],
    ],
    vetoes: ['too small', 'target size', 'hit area', 'touch target'],
  },
  {
    key: 'pattern:keyboard-focus-exposes-tooltip',
    family: 'pattern',
    wcagSc: '1.4.13',
    level: 'AA',
    asserts:
      'Keyboard focus on each action in the named group exposes a non-empty accessible ' +
      'description (a tooltip that resolves in the accessibility tree).',
    params: [
      {
        name: 'actions',
        required: true,
        names: 'the group of page actions / toolbar controls the ticket says to tab through',
      },
    ],
    discriminators: [
      {
        against: 'act:oj04fd',
        decidedBy:
          'oj04fd asserts a PERCEPTIBLE FOCUS INDICATOR paint change. This key asserts that ' +
          'tooltip / description CONTENT is exposed on focus. A control can have a visible ' +
          'ring and still expose no tooltip.',
      },
      {
        against: 'act:97a4e1',
        decidedBy:
          '97a4e1 asserts an accessible NAME is present on a control. This key asserts an ' +
          'accessible DESCRIPTION appears on focus. An icon button can be named and still ' +
          'fail to expose its tooltip description when focused.',
      },
    ],
    cues: ['tooltip', 'tool tip', 'tabbing', 'keyboard', 'focused action', 'page actions', 'on focus', 'hover'],
    requires: [
      ['tooltip', 'tool tip', 'tooltips'],
      ['keyboard', 'tabbing', 'tab', 'focus', 'focused'],
    ],
    caveat:
      'Detect and verify only — the fix side is HUMAN. Authoring tooltip text is content ' +
      'authoring (same line that keeps alt text out of the fixer); wiring a hover-only tooltip ' +
      'to focus is repairing existing interactive logic (the DMSMVR-5192 class the fixer ' +
      'refuses). No codemod covers this key; a run escalates as FIX-REFUSED with a typed ' +
      'reason. SC alternative readings: Understanding 1.4.13 Additional Notes points hover/' +
      'focus *trigger* parity at 2.1.1 Keyboard; if the tooltip is the control\'s only name, ' +
      'that is 4.1.2 and act:97a4e1 already owns it.',
  },
  {
    key: 'pattern:dialog-cancellation-preserves-state',
    family: 'pattern',
    wcagSc: '2.4.3',
    level: 'A',
    asserts:
      'Escape cancels the named dialog without changing the declared edited data or navigation state, returns focus to its invoker, and permits reopening.',
    params: [
      { name: 'invoker', required: true, names: 'the control that opens the confirmation dialog' },
      { name: 'dialog', required: true, names: 'the confirmation dialog cancelled by Escape' },
      { name: 'data', required: true, names: 'the edited field or observable value cancellation must retain' },
      { name: 'navigation', required: true, names: 'the current navigation state or route cancellation must retain' },
    ],
    discriminators: [
      {
        against: 'pattern:dialog-focus-management',
        decidedBy:
          'Both prove dialog focus/close behaviour. Choose this key when the defect is that cancel takes the affirmative path, loses edits, or changes route; choose dialog-focus-management when containment, Escape dismissal, or focus return itself is broken.',
      },
    ],
    cues: ['dialog', 'modal', 'escape', 'cancel', 'discard', 'unsaved', 'retain', 'keep', 'preserve', 'changes lost', 'navigation'],
    requires: [
      ['dialog', 'modal', 'confirmation', 'confirm'],
      ['cancel', 'escape', 'esc', 'discard'],
      ['retain', 'keep', 'preserve', 'lost', 'loss', 'navigation', 'route', 'leave'],
    ],
    caveat:
      'This key is for an observable cancellation effect. It requires one data selector and one navigation selector because a dialog merely disappearing does not prove that the caller did not take its affirmative action.',
  },
  {
    key: 'pattern:section-navigation-collapsed',
    family: 'pattern',
    wcagSc: '2.4.3',
    level: 'A',
    asserts:
      'Pointer and keyboard section navigation opens an initially collapsed form section, focuses its declared collapse button or independent heading, and Tabs to its first eligible field.',
    params: [
      { name: 'navControl', required: true, names: 'the explicit control that navigates to the section' },
      { name: 'section', required: true, names: 'the target form section' },
      { name: 'panel', required: true, names: 'the target section panel' },
      { name: 'destination', required: true, names: 'the declared focus destination in the target section' },
      { name: 'firstField', required: true, names: 'the target section’s first eligible field' },
      { name: 'collapse', required: true, names: 'the button that expands and collapses the target panel' },
    ],
    discriminators: [{ against: 'pattern:section-navigation-expanded', decidedBy: 'Choose this key only when the target panel starts collapsed. The expanded key is a separate observable state, not a retry of the same assertion.' }],
    cues: ['section', 'form', 'collapsed', 'expand', 'navigation', 'jump', 'focus', 'first field'],
    requires: [['section', 'form'], ['collapsed', 'collapse', 'expand'], ['navigation', 'jump', 'focus']],
  },
  {
    key: 'pattern:section-navigation-expanded',
    family: 'pattern',
    wcagSc: '2.4.3',
    level: 'A',
    asserts:
      'Pointer and keyboard section navigation reaches an initially expanded collapsible form section, preserves its declared focus destination, and Tabs to its first eligible field.',
    params: [
      { name: 'navControl', required: true, names: 'the explicit control that navigates to the section' },
      { name: 'section', required: true, names: 'the target form section' },
      { name: 'panel', required: true, names: 'the target section panel' },
      { name: 'destination', required: true, names: 'the declared focus destination in the target section' },
      { name: 'firstField', required: true, names: 'the target section’s first eligible field' },
      { name: 'collapse', required: true, names: 'the button that expands and collapses the target panel' },
    ],
    discriminators: [{ against: 'pattern:section-navigation-collapsed', decidedBy: 'Choose this key only when the target panel starts expanded; collapsed targets use the companion key.' }],
    cues: ['section', 'form', 'expanded', 'collapse', 'navigation', 'jump', 'focus', 'first field'],
    requires: [['section', 'form'], ['expanded', 'open'], ['navigation', 'jump', 'focus']],
  },
  {
    key: 'pattern:section-navigation-static',
    family: 'pattern',
    wcagSc: '2.4.3',
    level: 'A',
    asserts:
      'Pointer and keyboard section navigation reaches a non-collapsible form section’s independent heading and first eligible field.',
    params: [
      { name: 'navControl', required: true, names: 'the explicit control that navigates to the section' },
      { name: 'section', required: true, names: 'the target non-collapsible form section' },
      { name: 'panel', required: true, names: 'the visible panel in that target section' },
      { name: 'destination', required: true, names: 'the independent heading that receives focus' },
      { name: 'firstField', required: true, names: 'the target section’s first eligible field' },
    ],
    discriminators: [{ against: 'pattern:section-navigation-collapsed', decidedBy: 'Use this key when the target has no collapse control at all; collapsed sections require aria-expanded and aria-controls checks.' }],
    cues: ['section', 'form', 'navigation', 'jump', 'heading', 'focus', 'first field'],
    requires: [['section', 'form'], ['navigation', 'jump', 'focus'], ['heading']],
  },
  {
    key: 'pattern:escape-navigates-parent',
    family: 'pattern',
    wcagSc: '2.4.3',
    level: 'A',
    asserts: 'At a child navigation level, Escape keeps the flyout open, returns to the immediate parent panel, removes child-only content, and focuses the declared parent destination.',
    params: [
      { name: 'invoker', required: true, names: 'the root control that opens the closed flyout' },
      { name: 'childInvoker', required: true, names: 'the parent-panel control that opens the child level' },
      { name: 'panel', required: true, names: 'the flyout that must remain open' },
      { name: 'parentMarker', required: true, names: 'a unique visible control proving the immediate parent panel' },
      { name: 'childMarker', required: true, names: 'a unique child-only control that must disappear' },
      { name: 'destination', required: true, names: 'the exact parent control that receives focus' },
      { name: 'parentText', required: true, names: 'the visible parent-panel title or marker text' },
      { name: 'childText', required: true, names: 'the visible child-panel title or marker text' },
      { name: 'destinationText', required: true, names: 'the text on the exact focused destination' },
    ],
    discriminators: [{ against: 'pattern:composite-arrow-boundary', decidedBy: 'Choose this key when Escape must pop a visible child panel. Arrow-boundary is for arrow keys that leave a composite.' }],
    cues: ['escape', 'esc', 'back', 'parent', 'sub-navigation', 'submenu', 'flyout'],
    requires: [['escape', 'esc'], ['back', 'parent', 'previous'], ['navigation', 'submenu', 'flyout']],
    caveat: 'Use only for the depth-two return path. Depth-one dismissal, mobile dismissal, pointer, and leaf-navigation behaviour need separate ticket evidence.',
  },
  {
    key: 'pattern:dialog-focus-management',
    family: 'pattern',
    wcagSc: '2.4.3',
    level: 'A',
    asserts:
      'While the dialog is open focus cycles within it and never escapes, Escape dismisses it ' +
      'in place, AND focus returns to the invoker that opened it.',
    params: [
      { name: 'within', required: true, names: 'the region focus must stay inside while the dialog is open. Normally the same element as `dialog`, and it is correct to give both the same phrase' },
      { name: 'dialog', required: true, names: 'the thing Escape must dismiss' },
      { name: 'invoker', required: true, names: 'the control that opens the dialog and must receive focus back when it closes' },
    ],
    discriminators: [
      {
        against: 'act:80af7b',
        decidedBy:
          'THE MOST DANGEROUS PAIR IN THIS CATALOGUE — the two return OPPOSITE verdicts on the ' +
          'same correct modal, and G6 says so in its own source. A modal is SUPPOSED to cycle. ' +
          'If the element is a dialog/modal/overlay, this key; if the trapping region is not a ' +
          'modal, 80af7b. A spec asserting both on one element is an authoring error.',
      },
      {
        against: 'pattern:focus-moves-into-region-on-open',
        decidedBy:
          'Containment+Escape+return versus the ENTRY transition alone. "Focus does not go into ' +
          'the dialog when it opens" is the other key. "Focus is lost after the dialog closes" ' +
          'stays HERE — this key emits focus-returns-to-invoker.',
      },
    ],
    cues: ['modal', 'dialog', 'lightbox', 'overlay', 'popup', 'escape', 'esc key', 'tab out', 'behind the modal', 'focus escapes', 'returns to', 'return focus', 'focus is lost'],
    requires: [
      ['modal', 'dialog', 'lightbox', 'overlay', 'popup'],
      ['focus', 'tab', 'tabbing', 'escape', 'esc key', 'trap', 'behind', 'close', 'dismiss', 'return', 'returns', 'returned', 'invoker', 'lost'],
    ],
    // Entry — "the dialog opens but focus stays on the button" — is
    // `pattern:focus-moves-into-region-on-open`, which vetoes this key's
    // vocabulary symmetrically. Restoration used to be a no-key defect; it is
    // now part of this key, so return-focus phrasing must NOT be vetoed here.
    vetoes: [
      'does not move into',
      "doesn't move into",
      'is not moved into',
      'never moves into',
      'stays on the',
      'remains on the',
      'is not placed',
    ],
    caveat:
      'One thing a consumer has to know: this key asserts BOTH halves, so a ticket that only ' +
      'reports "Escape does not close it" still routes here — it is the only key covering ' +
      'modal dialog behaviour — but containment and focus-return are asserted too, and the ' +
      'baseline may FAIL for a reason the ticket never reported. A true finding, not a false ' +
      'one, but it surprises a triager. (The MEASURED HAZARD this caveat used to carry — the ' +
      'Escape half silently evaluating the spec target because `escape-closes` reads ' +
      '`params.target` and never read `dialog` — was fixed in adversarial round 9. The ' +
      'compiler maps the key\'s `dialog` slot onto the param the gate reads, and G6 abstains ' +
      'on any param name a scenario does not read. The return leg is now a first-class ' +
      'assertion on this key via `invoker`.)',
  },
];

/* ------------------------------------------------------------------------- *
 * abstain:*  — 3 keys. First-class answers, not an error path.
 * ------------------------------------------------------------------------- */

const ABSTAIN_ENTRIES: readonly CatalogueEntry[] = [
  {
    key: 'abstain:no-key',
    family: 'abstain',
    wcagSc: null,
    level: null,
    asserts:
      'The ticket describes a specific, real accessibility defect, and this namespace has no ' +
      'key that states it. Nothing is wrong with the ticket.',
    params: [],
    discriminators: [
      {
        against: 'abstain:too-vague',
        decidedBy:
          'Whether you can say WHAT IS BROKEN. If you can name the defect in one sentence and ' +
          'no key states it, this is the answer. If you cannot name it, it is too-vague.',
      },
      {
        against: 'abstain:ambiguous',
        decidedBy:
          'Whether a key COULD state it. Ambiguous means two or more keys state it and the ' +
          'text does not choose; no-key means none of them do.',
      },
    ],
    cues: [],
    escalatesTo:
      'the team that owns the key space — it is a request for a new template, and the reason ' +
      'text should name the property that could not be stated.',
  },
  {
    key: 'abstain:too-vague',
    family: 'abstain',
    wcagSc: null,
    level: null,
    asserts:
      'The ticket does not identify a specific defect at all — no element, no observable ' +
      'behaviour, or only a criterion number with no symptom. Nothing can be keyed from it.',
    params: [],
    discriminators: [
      {
        against: 'abstain:no-key',
        decidedBy: 'no-key means you know what is broken. too-vague means you do not.',
      },
      {
        against: 'abstain:ambiguous',
        decidedBy:
          'Ambiguous requires a defect specific enough to have candidates. "Fix the ' +
          'accessibility issues on this screen" has none.',
      },
    ],
    cues: [],
    escalatesTo:
      'the ticket reporter — it needs more information before anyone, human or machine, can act.',
  },
  {
    key: 'abstain:ambiguous',
    family: 'abstain',
    wcagSc: null,
    level: null,
    asserts:
      'The ticket identifies a real defect, two or more keys could state it, and the text does ' +
      'not contain the evidence that decides between them.',
    params: [],
    discriminators: [
      {
        against: 'abstain:no-key',
        decidedBy: 'Candidates exist here; in no-key none do.',
      },
      {
        against: 'abstain:too-vague',
        decidedBy: 'The defect is specific here; the text is simply missing one discriminating fact.',
      },
    ],
    cues: [],
    escalatesTo:
      'an accessibility reviewer with the page in front of them — the missing fact is usually ' +
      'one observation away. The reason text MUST name the candidate keys and the fact that ' +
      'would decide.',
  },
];

/* ------------------------------------------------------------------------- *
 * Defect classes deliberately outside the namespace
 * ------------------------------------------------------------------------- */

export interface NoKeyDefect {
  readonly label: string;
  /** Why there is no key, in the terms the escalation should use. */
  readonly why: string;
  /** True when a gate could already decide it and only the compile key is missing. */
  readonly gateExists: boolean;
}

/**
 * The named near-misses, so `abstain:no-key` can be a POSITIVE identification
 * rather than "nothing matched".
 *
 * Four of these have a working G6 scenario and no key — the gate can decide
 * them today and Phase 3a's namespace simply stops short. That is
 * a cheap finding to act on and an expensive one to rediscover, so it is
 * recorded rather than left implicit. (focus-returns-to-invoker used to be the
 * fifth; pattern:dialog-focus-management now emits it.)
 */
export const NO_KEY_DEFECTS: readonly NoKeyDefect[] = [
  // focus-returns-to-invoker was here. It is now emitted by
  // pattern:dialog-focus-management — keeping a no-key entry would tell the
  // classifier to abstain on the exact tickets the dialog key must catch.
  {
    label: 'tab-order-matches-dom',
    why: 'Tab order versus DOM and visual order. G6 implements it; no key compiles it.',
    gateExists: true,
  },
  {
    label: 'expanded-state-flips',
    why: '`aria-expanded` not flipping, or not matching what is shown. G6 implements it; no key compiles it.',
    gateExists: true,
  },
  {
    label: 'single-tabbable-in-composite',
    why: 'Roving tabindex — the number of tab stops in a composite. G6 implements it; no key compiles it, and it is NOT a substitute for arrow traversal.',
    gateExists: true,
  },
  {
    label: 'escape-closes-standalone',
    why: 'Escape dismissing something that is not a dialog (a popover, a combobox listbox). G6 implements the scenario, but the only key carrying it also asserts dialog focus containment.',
    gateExists: true,
  },
  {
    label: 'act-6a7281-aria-value-valid',
    why: 'ARIA state or property has a valid value. In KNOWN_ENGINE_GAPS — axe accepts `aria-errormessage="a b"`, a measured false-PASS.',
    gateExists: false,
  },
  {
    label: 'act-ff89c9-required-context-role',
    why: 'ARIA required context role. In KNOWN_ENGINE_GAPS — axe misses a generic element between `role="list"` and `role="listitem"`.',
    gateExists: false,
  },
  {
    label: 'act-e6952f-duplicate-attribute',
    why: 'In KNOWN_ENGINE_GAPS — delegated to axe `duplicate-id`, which axe ships DISABLED.',
    gateExists: false,
  },
  {
    label: 'act-3ea0c8-unique-id',
    why: 'In KNOWN_ENGINE_GAPS — same disabled axe rule; WCAG 2.2 removed SC 4.1.1.',
    gateExists: false,
  },
  {
    label: 'act-307n5z-presentational-children',
    why: 'In KNOWN_ENGINE_GAPS — axe\'s `presentation-role-conflict` reports every ACT failed case inapplicable.',
    gateExists: false,
  },
  {
    label: 'act-d0f69e-table-header-cells',
    why: 'In KNOWN_ENGINE_GAPS — axe\'s `th-has-data-cells` only ever returns `incomplete`, which is an abstention.',
    gateExists: false,
  },
  { label: 'sc-1.4.11-non-text-contrast', why: 'Icon, border, focus-ring and control contrast. No template.', gateExists: false },
  { label: 'sc-2.5.5-target-size', why: 'Hit area geometry. No template.', gateExists: false },
  { label: 'sc-1.4.10-reflow', why: 'Layout at 320px / 400% zoom. No template.', gateExists: false },
  { label: 'sc-1.4.12-text-spacing', why: 'Text spacing overrides. No template.', gateExists: false },
  { label: 'sc-3.1.2-language-of-parts', why: '`lang` on a passage rather than the document. No template.', gateExists: false },
  { label: 'sc-2.4.6-descriptive-headings-labels', why: 'Whether a name is USEFUL. A judgment about meaning; deliberately never templated.', gateExists: false },
  { label: 'sc-2.4.4-link-purpose', why: 'Whether a link name conveys its destination. Same judgment class.', gateExists: false },
  { label: 'sc-4.1.3-status-messages', why: 'Live regions — toasts, validation summaries, results counts. No template.', gateExists: false },
  { label: 'sc-3.3.1-3.3.3-error-identification', why: 'Form error identification, labels/instructions, suggestions. No template.', gateExists: false },
  { label: 'sc-1.1.1-decorative-judgment', why: 'Whether an image is decorative. Ground truth is in pixels, so this project keeps it with a human.', gateExists: false },
  { label: 'sc-1.2.x-captions-audio-description', why: 'Media alternatives. Judgment tier, and the corpus fixtures are deliberately not vendored.', gateExists: false },
  { label: 'sc-2.2.1-session-timeout', why: 'Timeouts and carousels. The only 2.2.1 key requires a `<meta http-equiv="refresh">`.', gateExists: false },
];

/* ------------------------------------------------------------------------- *
 * The namespace
 * ------------------------------------------------------------------------- */

export const CATALOGUE: readonly CatalogueEntry[] = [
  ...ACT_ENTRIES,
  ...PATTERN_ENTRIES,
  ...ABSTAIN_ENTRIES,
];

const BY_KEY = new Map<string, CatalogueEntry>(CATALOGUE.map((e) => [e.key, e]));

export function getEntry(key: string): CatalogueEntry | undefined {
  return BY_KEY.get(key);
}

/** The only membership test. The validator refuses everything this rejects. */
export function isCatalogueKey(key: unknown): key is CompileKey {
  return typeof key === 'string' && BY_KEY.has(key);
}

export function isAbstentionKey(key: unknown): key is `abstain:${AbstentionCode}` {
  return typeof key === 'string' && (BY_KEY.get(key)?.family === 'abstain');
}

export function abstentionCodeOf(key: string): AbstentionCode | undefined {
  if (!isAbstentionKey(key)) return undefined;
  return key.slice('abstain:'.length) as AbstentionCode;
}

export const ABSTENTION_KEYS: readonly `abstain:${AbstentionCode}`[] = ABSTAIN_ENTRIES.map(
  (e) => e.key as `abstain:${AbstentionCode}`,
);

export function listKeys(): readonly CompileKey[] {
  return CATALOGUE.map((e) => e.key);
}

/**
 * Slots an ANSWER must fill for the answer to be compilable.
 *
 * Excludes `probedFromSubstrate` slots: they are required for compilation but
 * supplied by step 2 against the live page, not by the model. Refusing an
 * answer for leaving one empty discards a correct key over a value the ticket
 * structurally cannot contain — DMSMVR-4996.
 */
export function requiredParams(key: string): readonly string[] {
  return (getEntry(key)?.params ?? [])
    .filter((p) => p.required && !p.probedFromSubstrate)
    .map((p) => p.name);
}

/** Slots the substrate fills at step 2. Never asked of the model. */
export function probedParams(key: string): readonly string[] {
  return (getEntry(key)?.params ?? []).filter((p) => p.probedFromSubstrate).map((p) => p.name);
}

export function knownParams(key: string): readonly string[] {
  return (getEntry(key)?.params ?? []).map((p) => p.name);
}
