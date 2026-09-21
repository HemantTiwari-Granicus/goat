/**
 * What each behaviour scenario reads out of `assertion.params`.
 *
 * ## Why this table exists
 *
 * `params` is a free-form bag (`z.record(z.string(), z.unknown())`), and G6 read
 * it with `need('x') ?? scope`, where `scope` is
 * `params.within ?? spec.target.selector`. **A param name a scenario does not
 * read was therefore dropped in silence and the assertion retargeted to the
 * spec's target selector** — nothing abstained, nothing warned.
 *
 * That was an executed false-PASS, not a theoretical one. `escape-closes` reads
 * `target`; the compiler's `pattern:dialog-focus-management` and the eval
 * harness both passed `dialog`. Take the ordinary MUI arrangement — a drawer as
 * the spec's target, its confirmation dialog rendered through a PORTAL at body
 * level — where Escape closes the drawer and does nothing to the dialog. The
 * gate was asked about the dialog, evaluated the drawer, and reported "Escape
 * dismissed the element in place" while the dialog was still on screen with
 * focus inside it. Note the portal is load-bearing: nest the dialog inside the
 * target and `display:none` hides the whole subtree, so both readings agree and
 * the retarget is invisible rather than harmful.
 *
 * It is the `matchExpectation` defect — "an `expect` with no recognised key
 * asserted nothing and returned PASS" — reopened for `params`. That one was
 * fixed for `expect` keys and never swept into `params`.
 *
 * ## Why it lives in `assertion-spec` and not in the gate
 *
 * Two packages have to agree on these names and neither may import the other:
 * `gate0` emits them and `a11y-verify` reads them. The defect above **is** that
 * disagreement. Keeping one table both depend on is what makes the drift
 * impossible rather than merely discouraged.
 *
 * The enforcement still lives in the gate, per the standing rule that a guard
 * belongs on the path rather than in a validator that is not: `parseSpec` does
 * NOT reject an unknown param, because a caller error must produce an
 * *abstention with a reason*, not a thrown exception — "I could not look" is
 * never a pass, and it is not a crash either. G6 calls `checkBehaviorParams`
 * itself and abstains. Gate 0 additionally checks its own emissions at compile
 * time so a template cannot ship a name no gate reads.
 */
import type { BehaviorScenario } from './schema.js';

export type BehaviorParamKind = 'selector' | 'text' | 'key' | 'token';

export interface BehaviorParamSpec {
  readonly name: string;
  readonly kind: BehaviorParamKind;
  /** A required param that is absent makes the scenario abstain, never default. */
  readonly required: boolean;
  readonly description: string;
  /** Allowed literal values for a token parameter. */
  readonly values?: readonly string[];
}

/**
 * The arrow keys the composite scenarios can drive, mapped to their reverse.
 *
 * The reverse used to be `key === 'ArrowDown' ? 'ArrowUp' : 'ArrowDown'`, so a
 * horizontal composite tested with `ArrowRight` was walked back with
 * `ArrowDown` — a different axis. The traversal scenario asserts that the
 * reverse key returns focus to where it started, so on a correct toolbar that
 * produced a confident FAIL, and the pair is what stops a composite that moves
 * forward and strands the user from passing.
 */
export const REVERSE_ARROW_KEY: Readonly<Record<string, string>> = {
  ArrowDown: 'ArrowUp',
  ArrowUp: 'ArrowDown',
  ArrowRight: 'ArrowLeft',
  ArrowLeft: 'ArrowRight',
};

const within: BehaviorParamSpec = {
  name: 'within',
  kind: 'selector',
  required: false,
  description:
    'Narrows the region under test. Absent means the spec target selector, which is ' +
    'wider — supply it whenever the assertion is about something smaller than the target.',
};

const sel = (name: string, description: string): BehaviorParamSpec => ({
  name,
  kind: 'selector',
  required: false,
  description,
});

const req = (name: string, description: string): BehaviorParamSpec => ({
  name,
  kind: 'selector',
  required: true,
  description,
});
const reqText = (name: string, description: string): BehaviorParamSpec => ({ name, kind: 'text', required: true, description });

const arrowKey: BehaviorParamSpec = {
  name: 'key',
  kind: 'key',
  required: false,
  description: `Which arrow key drives traversal. One of ${Object.keys(REVERSE_ARROW_KEY).join(', ')}; defaults to ArrowDown.`,
};

const token = (name: string, values: readonly string[], description: string): BehaviorParamSpec => ({
  name,
  kind: 'token',
  required: true,
  description,
  values,
});

/**
 * One entry per `BehaviorScenario`, listing exactly the names the gate reads.
 *
 * `within` appears only on the scenarios that actually consult the scope.
 * `focus-moves-into-region-on-open` does not: it names both of its elements
 * outright, which is why it was the one scenario in the file built correctly,
 * and declaring `within` there would re-introduce the lie this table exists to
 * remove.
 */
export const BEHAVIOR_SCENARIO_PARAMS: Readonly<
  Record<BehaviorScenario, readonly BehaviorParamSpec[]>
> = {
  'tab-order-matches-dom': [within],
  'focus-visible-at-every-stop': [within],
  'no-keyboard-trap': [within],

  'focus-trapped-in-dialog': [
    within,
    sel('dialog', 'The dialog focus must be contained within. Defaults to the scope.'),
  ],
  'escape-closes': [
    within,
    sel('target', 'The element Escape must dismiss. Defaults to the scope.'),
  ],
  'focus-returns-to-invoker': [
    within,
    req('invoker', 'The control that opens the target and must receive focus back'),
    sel('target', 'The thing that opens and is then dismissed. Defaults to the scope.'),
  ],
  'expanded-state-flips': [
    within,
    sel('trigger', 'The control carrying aria-expanded. Defaults to the scope.'),
    sel('region', 'The region whose visibility must track aria-expanded when aria-controls is absent.'),
  ],
  'single-tabbable-in-composite': [
    within,
    sel('composite', 'The composite that must expose one tab stop. Defaults to the scope.'),
  ],
  'arrow-keys-traverse-composite': [
    within,
    sel('composite', 'The composite whose items the arrow keys traverse. Defaults to the scope.'),
    arrowKey,
  ],
  'arrow-key-stays-within-composite': [
    within,
    sel('composite', 'The composite focus must not leave. Defaults to the scope.'),
    arrowKey,
  ],
  'focus-moves-into-region-on-open': [
    req('trigger', 'The control that opens the region'),
    req('region', 'The region that opens, and that focus must land inside'),
    sel('ready', 'Visible marker proving the opening transition and content render completed'),
    sel('destination', 'Exact element inside the region that must receive focus after opening'),
  ],
  'activation-moves-focus-to-target': [
    within,
    sel('link', 'The in-page link being activated. Defaults to the scope.'),
    sel('target', 'Where focus must land. Derived from the link href when absent.'),
    sel('bypasses', 'The repeated block the link must skip past. Unchecked when absent.'),
  ],
  'section-navigation-to-collapsible-section': [
    req('navControl', 'The explicit control that navigates to this section'),
    req('section', 'The target form section'),
    req('panel', 'The target section panel controlled by the collapse button'),
    req('destination', 'The focus destination: the collapse button or an independent heading'),
    req('firstField', 'The first eligible field reached by Tab after the destination'),
    req('collapse', 'The collapse button controlling the target panel'),
    token('initialState', ['collapsed', 'expanded'], 'Whether this fixture starts with the target panel collapsed or expanded'),
  ],
  'section-navigation-to-static-section': [
    req('navControl', 'The explicit control that navigates to this non-collapsible section'),
    req('section', 'The target non-collapsible form section'),
    req('panel', 'The visible panel belonging to the target section'),
    req('destination', 'The independent heading that receives focus'),
    req('firstField', 'The first eligible field reached by Tab after the destination'),
  ],
  'escape-cancels-dialog-preserving-state': [
    req('invoker', 'The control that opens the dialog and receives focus after cancellation'),
    req('dialog', 'The dialog that Escape must cancel'),
    req('data', 'An observable edited value that cancellation must preserve'),
    req('navigation', 'An observable navigation state that cancellation must preserve'),
  ],
  'pointer-activation-reaches-target': [
    within,
    sel('item', 'The element the pointer must actually activate. Defaults to the scope.'),
  ],
  // All four are required. There is no safe default for a form's first error:
  // an omitted selector could turn a ticket-specific focus assertion into a
  // whole-page scan or borrow an invalid field from an adjacent form.
  'failed-submit-focuses-first-error': [
    req('form', 'The native form whose failed submit is being observed'),
    req('submit', 'The unique submit control that receives keyboard focus before Enter'),
    req('errorTarget', 'The exact first invalid field that must receive focus after the failed submit'),
    req(
      'orderedFields',
      'A selector matching this form’s eligible fields in frozen first-error order; the target must be its first visible invalid match',
    ),
  ],
  // Names its group outright — no `within` fallback. Same shape as
  // `focus-moves-into-region-on-open`: an under-specified group would otherwise
  // silently retarget to the spec target and verify the wrong subtree.
  'focus-exposes-description': [
    req(
      'actions',
      'The group of keyboard-focusable actions that must expose a non-empty accessible description on focus',
    ),
  ],
  'escape-navigates-parent': [
    req('invoker', 'The unique root control that opens the closed panel'),
    req('childInvoker', 'The unique parent-panel control that opens the child level'),
    req('panel', 'The one flyout panel that remains visible after Escape'),
    req('parentMarker', 'A unique visible control proving the immediately preceding panel returned'),
    req('childMarker', 'A unique child-only control that must no longer be visible after Escape'),
    req('destination', 'The exact control that must receive focus after returning to the parent'),
    reqText('parentText', 'Normalized text proving the immediately preceding parent panel'),
    reqText('childText', 'Normalized text proving the child panel before Escape'),
    reqText('destinationText', 'Normalized text on the exact focused destination'),
  ],
};

export function behaviorParamsFor(scenario: BehaviorScenario): readonly BehaviorParamSpec[] {
  return BEHAVIOR_SCENARIO_PARAMS[scenario] ?? [];
}

/**
 * Why this scenario cannot run against these params, or `undefined` when it can.
 *
 * One predicate, shared by the gate and the compiler, so the two cannot drift
 * into disagreeing about what "valid" means — the round-7 lesson that
 * `z.string().min(1)` accepting `' '` while every consumer treats a whitespace
 * selector as absent silently widens the blast radius.
 */
export function checkBehaviorParams(
  scenario: BehaviorScenario,
  params: Readonly<Record<string, unknown>> | undefined,
): string | undefined {
  const declared = behaviorParamsFor(scenario);
  const byName = new Map(declared.map((p) => [p.name, p]));
  const supplied = params ?? {};
  const names = declared.map((p) => p.name);
  const accepted = names.length > 0 ? names.join(', ') : '(none)';

  // 1. A name this scenario does not read. THE defect: it used to be dropped in
  //    silence and the assertion evaluated against the spec's target selector
  //    instead, which is a different element and usually a wider one.
  const unknown = Object.keys(supplied).filter((k) => !byName.has(k));
  if (unknown.length > 0) {
    return (
      `params ${unknown.map((u) => `'${u}'`).join(', ')} ${unknown.length === 1 ? 'is' : 'are'} ` +
      `not read by the '${scenario}' scenario, so ${unknown.length === 1 ? 'it' : 'they'} would ` +
      `be silently ignored and the assertion would fall back to a wider scope. ` +
      `This scenario reads: ${accepted}`
    );
  }

  // 2. A required param that is absent. Never defaulted: defaulting is how an
  //    under-specified spec becomes a whole-page scan that verifies something
  //    other than the ticket.
  const missing = declared.filter((p) => p.required && supplied[p.name] === undefined);
  if (missing.length > 0) {
    return `scenario requires ${missing.map((p) => `params.${p.name}`).join(', ')}`;
  }

  // 3. A declared param carrying a value the gate cannot use. Previously
  //    `typeof params[key] === 'string'` was the only test, so `composite: 5`
  //    and `composite: '  '` both read as absent and fell back to the scope —
  //    the same silent retarget, reached by a different route.
  for (const [name, value] of Object.entries(supplied)) {
    const spec = byName.get(name);
    if (!spec || value === undefined) continue;
    const bad = checkBehaviorParamValue(spec, value);
    if (bad) return `params.${name} ${bad}`;
  }

  return undefined;
}

/** Why one param value is unusable, or `null` when it is fine. */
export function checkBehaviorParamValue(spec: BehaviorParamSpec, value: unknown): string | null {
  if (typeof value !== 'string') {
    return `must be a string, got ${value === null ? 'null' : typeof value}`;
  }
  switch (spec.kind) {
    case 'selector':
    case 'text':
      // `.trim()`, not `.length` — a whitespace selector reads as absent to
      // every consumer and silently widens the scope.
      return value.trim() === '' ? 'must not be empty or whitespace-only' : null;
    case 'key':
      return REVERSE_ARROW_KEY[value] === undefined
        ? `must be one of ${Object.keys(REVERSE_ARROW_KEY).join(', ')}, got ${JSON.stringify(value)}`
        : null;
    case 'token':
      return spec.values?.includes(value)
        ? null
        : `must be one of ${(spec.values ?? []).join(', ')}, got ${JSON.stringify(value)}`;
  }
}
