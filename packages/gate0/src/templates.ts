import type { Assertion } from '@wcag-bot/assertion-spec';

/**
 * How a known accessibility rule becomes machine-checkable assertions.
 *
 * Gate 0 is deterministic wherever the rule is known: an ACT rule id indexes
 * straight into a template, and no model is involved. A model is only needed
 * upstream, to identify *which* rule and *which* element a prose ticket is about
 * — and once it has, the assertion is a lookup (PLAN §12).
 *
 * Templates deliberately assert only what the gates can decide. A rule whose
 * real requirement is a judgment about meaning ("is this heading descriptive?")
 * has no template, so Gate 0 refuses the ticket instead of inventing a check
 * that passes for the wrong reason.
 */
export interface RuleTemplate {
  readonly actRuleId: string;
  readonly ruleName: string;
  readonly wcagSc: string;
  readonly level: 'A' | 'AA';
  /** Page-scoped rules cannot iterate in the fix loop (ARCHITECTURE §1). */
  readonly scope: 'component' | 'page';
  /** CSS selector for the elements this rule applies to. */
  readonly applicability: string;
  /** Assertions to evaluate against `selector`. */
  readonly build: (selector: string) => Assertion[];
}

const named = (
  actRuleId: string,
  ruleName: string,
  wcagSc: string,
  applicability: string,
  role?: string,
): RuleTemplate => ({
  actRuleId,
  ruleName,
  wcagSc,
  // Hardcoded because every accessible-name rule below sits under 4.1.2, 1.1.1
  // or 1.3.1, all of which are level A. Adding a name rule under an AA
  // criterion means giving this the same parameter `engineRule` carries.
  level: 'A',
  scope: 'component',
  applicability,
  build: (selector) => [
    {
      kind: 'ax-node',
      id: 'hasAccessibleName',
      selector,
      // `.+` and not `.*`: a pattern matching the empty string asserts nothing.
      expect: { ...(role ? { role } : {}), namePattern: '.+' },
    },
  ],
});

const engineRule = (
  actRuleId: string,
  ruleName: string,
  wcagSc: string,
  axeRuleId: string,
  applicability = 'body',
  scope: 'component' | 'page' = 'component',
  // Defaulted, never derived — and the default is the trap. `level` is copied
  // verbatim into `criterion.level`, so it is not cosmetic: it is what anything
  // downstream filters and reports by. `A` was hardcoded here, which silently
  // misreported every spec compiled from b4f0c3 (SC 1.4.4 Resize Text is AA).
  // Read the level off the criterion, not off this default.
  level: 'A' | 'AA' = 'A',
): RuleTemplate => ({
  actRuleId,
  ruleName,
  wcagSc,
  level,
  scope,
  applicability,
  build: () => [{ kind: 'rule', id: axeRuleId, engine: 'axe', ruleId: axeRuleId }],
});

/**
 * Rules deliberately WITHOUT a template, because the engine we would delegate to
 * does not actually decide them.
 *
 * Two failure modes, and the second is the one that hides. A delegated rule can
 * be *wrong* (false-PASS, loud once measured) or it can be *silent* (never
 * fires, so every case abstains). Silence is safe at the verdict but it is still
 * a false claim of coverage: Gate 0 accepts the ticket, the runner spins up, and
 * the oracle can never reach PASS. The escalation was decidable before any of
 * that was spent.
 *
 * WRONG — measured in calibration, each produced a false-PASS on a `failed` case:
 *
 *   6a7281  ARIA state or property has valid value
 *           axe's `aria-valid-attr-value` accepts `aria-errormessage="a b"`,
 *           where the attribute takes a single ID reference.
 *   ff89c9  ARIA required context role
 *           axe's `aria-required-parent` misses a generic element between
 *           `role="list"` and `role="listitem"`.
 *
 * SILENT — measured by `scripts/audit-engine-rules.mjs`, zero violations across
 * every ACT case the rule is credited with:
 *
 *   e6952f  Attribute is not duplicated          } both delegated to `duplicate-id`,
 *   3ea0c8  Id attribute value is unique         } which axe ships DISABLED. WCAG 2.2
 *           removed SC 4.1.1, so axe deprecated the rule; it is still returned by
 *           `axe.getRules()` (105 rules) but `_audit` carries `enabled: false`, so
 *           it never runs. Verified directly: a document with two `id="a"` divs
 *           produces no `duplicate-id` result in any bucket. An existence check
 *           would have passed this — enablement is the property that matters.
 *   307n5z  Element with presentational children has no focusable content
 *           axe's `presentation-role-conflict` runs, but reports every ACT
 *           `failed` case inapplicable — the two rules are scoped differently.
 *   d0f69e  Table header cell has assigned cells
 *           axe's `th-has-data-cells` only ever returns `incomplete` here, and
 *           incomplete is an abstention, not a detection.
 *
 * Removing the template is not a workaround for the metric — it corrects the
 * system's description of itself. Gate 0 refuses these rules and escalates,
 * which is truthful; claiming coverage we do not have was the actual defect.
 * Each needs a bespoke check before it can return.
 *
 * The guard against this recurring is `test/engine-rules.test.ts`, which fails
 * if any surviving `engineRule` names a rule the injected axe will not run.
 */
export const KNOWN_ENGINE_GAPS: readonly string[] = [
  '6a7281',
  'ff89c9',
  'e6952f',
  '3ea0c8',
  '307n5z',
  'd0f69e',
];

export const TEMPLATES: readonly RuleTemplate[] = [
  // ---- accessible name (the highest-volume class in the wild) ----
  named('97a4e1', 'Button has non-empty accessible name', '4.1.2', 'button, [role="button"], input[type="button"], input[type="submit"], input[type="reset"]'),
  named('c487ae', 'Link has non-empty accessible name', '4.1.2', 'a[href], [role="link"]'),
  named('e086e5', 'Form field has non-empty accessible name', '4.1.2', 'input:not([type="hidden"]):not([type="button"]):not([type="submit"]):not([type="reset"]), select, textarea'),
  named('23a2a8', 'Image has non-empty accessible name', '1.1.1', 'img[alt]:not([alt=""]), [role="img"]'),
  // NOT a namePattern check: Chromium supplies a default accessible name
  // ("Submit") for `input[type=image]`, so `.+` matches even when the author
  // provided nothing — the assertion could never fail. Measured in calibration.
  engineRule('59796f', 'Image button has non-empty accessible name', '4.1.2', 'input-image-alt', 'input[type="image"]'),
  named('cae760', 'Iframe element has non-empty accessible name', '4.1.2', 'iframe'),
  named('m6b1q3', 'Menuitem has non-empty accessible name', '4.1.2', '[role="menuitem"], [role="menuitemcheckbox"], [role="menuitemradio"]'),
  named('ffd0e9', 'Heading has non-empty accessible name', '1.3.1', 'h1, h2, h3, h4, h5, h6, [role="heading"]'),

  // ---- ARIA validity: mechanical, and the class LLM patches most often break ----
  engineRule('5f99a7', 'ARIA attribute is defined in WAI-ARIA', '4.1.2', 'aria-valid-attr'),

  engineRule('5c01ea', 'ARIA state or property is permitted', '4.1.2', 'aria-allowed-attr'),
  engineRule('674b10', 'Role attribute has valid value', '1.3.1', 'aria-roles'),
  engineRule('4e8ab6', 'Element with role has required states and properties', '4.1.2', 'aria-required-attr'),
  // Flags all 7 `failed` cases, but also one ACT labels `passed` — a false-FAIL,
  // and part of the measured 7.8%. Kept: over-firing costs reviewer friction,
  // under-firing costs a shipped defect.
  engineRule('bc4a75', 'ARIA required owned elements', '1.3.1', 'aria-required-children'),

  // Flags 5 of 6 ACT `failed` cases; the sixth lands in `incomplete`, which G1
  // reports as INCONCLUSIVE. Partial detection with no over-firing is sound —
  // the miss costs an escalation, never a false-PASS. Pinned in the audit.
  engineRule('6cfa84', 'Element with aria-hidden has no focusable content', '4.1.2', 'aria-hidden-focus'),

  // 307n5z, e6952f, 3ea0c8 and d0f69e were here. Each delegated to an axe rule
  // that never fires on the cases it was credited with — see KNOWN_ENGINE_GAPS.

  // ---- tables ----
  engineRule('a25f45', 'Headers attribute refers to cells in the same table', '1.3.1', 'td-headers-attr', 'table'),

  // ---- visual ----
  {
    actRuleId: 'afw4f7',
    ruleName: 'Text has minimum contrast',
    wcagSc: '1.4.3',
    level: 'AA',
    scope: 'component',
    applicability: 'p, span, a, h1, h2, h3, h4, h5, h6, li, td, th, label, button',
    // 3 is the standard's large-text floor. G7 raises it to 4.5 for ordinary
    // text from the measured font metrics, and an explicit stricter assertion
    // threshold still wins, so this does not weaken normal-size checks.
    build: (selector) => [{ kind: 'contrast', id: 'minimumContrast', selector, minRatio: 3 }],
  },
  {
    actRuleId: 'oj04fd',
    ruleName: 'Element in sequential focus order has visible focus',
    wcagSc: '2.4.7',
    level: 'AA',
    scope: 'component',
    applicability: 'body',
    build: () => [
      { kind: 'behavior', id: 'focusVisible', scenario: 'focus-visible-at-every-stop' },
    ],
  },
  {
    actRuleId: '80af7b',
    ruleName: 'Focusable element has no keyboard trap',
    wcagSc: '2.1.2',
    level: 'A',
    scope: 'component',
    applicability: 'body',
    build: () => [{ kind: 'behavior', id: 'noKeyboardTrap', scenario: 'no-keyboard-trap' }],
  },

  // ---- page-scoped: detectable, but outside the fix loop ----
  engineRule('b5c3f8', 'HTML page has lang attribute', '3.1.1', 'html-has-lang', 'html', 'page'),
  engineRule('bf051a', 'HTML page lang attribute has valid language tag', '3.1.1', 'html-lang-valid', 'html', 'page'),
  engineRule('2779a5', 'HTML page has non-empty title', '2.4.2', 'document-title', 'html', 'page'),
  // The one AA rule reached through a helper: SC 1.4.4 Resize Text is level AA,
  // and every other template here is A. Verified against `scFromPage` in the ACT
  // corpus (`packages/act-corpus/data/raw/rules-merged.json`), which is also
  // where the rest of this file's levels were checked.
  engineRule('b4f0c3', 'Meta viewport allows for zoom', '1.4.4', 'meta-viewport', 'html', 'page', 'AA'),
  // Flags all 4 `failed` cases when axe is measured directly. Through the full
  // oracle only 3 score, because these fixtures navigate away mid-load and
  // `page.goto` is interrupted — a harness limit, not an engine blind spot.
  // Worth the distinction: read through calibration alone this looks like a 3/4
  // detection rate, and the fix would have been aimed at the wrong layer.
  engineRule('bc659a', 'Meta element has no refresh delay', '2.2.1', 'meta-refresh', 'html', 'page'),
];

const BY_ID = new Map(TEMPLATES.map((t) => [t.actRuleId, t]));

export function getTemplate(actRuleId: string): RuleTemplate | undefined {
  return BY_ID.get(actRuleId);
}

export function hasTemplate(actRuleId: string): boolean {
  return BY_ID.has(actRuleId);
}

export function listTemplates(): readonly RuleTemplate[] {
  return TEMPLATES;
}
