import { assertionsOfKind, type AssertionSpec } from '@wcag-bot/assertion-spec';
import type { Gate, GateContext, GateResult, AssertionOutcome } from '../types.js';
import type { PageSession } from '../substrate/playwright.js';

/**
 * G8 — DOM-level properties.
 *
 * Exists because some accessibility defects are about markup that keeps a node
 * *out of* the accessibility tree, which no AX-tree gate can decide.
 *
 * DMSMVR-4209 is the measured case: `aria-label="record-title"` on a generic
 * wrapper makes a screen reader announce the label verbatim instead of the
 * content. The property to verify is that the wrapper has no accessible name —
 * but an element with no name and no role is not a node in the tree, so an
 * `ax-node` assertion reports "no element matched" whether the defect is
 * present or fixed. It cannot fail, and it cannot confirm.
 *
 * This gate is read-only. It asserts on attributes, never on computed
 * accessibility semantics: anything the AX tree *can* express belongs in G2a or
 * G2b, where the browser does the computing rather than this gate guessing at
 * it from markup.
 */
export function createDomGate(session: PageSession): Gate {
  return {
    id: 'G8',
    mutatesPage: false,

    appliesTo(spec: AssertionSpec) {
      return assertionsOfKind(spec, 'dom').length > 0;
    },

    async run(ctx: GateContext): Promise<GateResult> {
      const started = Date.now();
      const outcomes: AssertionOutcome[] = [];

      for (const a of assertionsOfKind(ctx.spec, 'dom')) {
        outcomes.push(await evaluate(session, a));
      }

      return {
        gate: 'G8',
        status: outcomes.some((o) => o.status === 'fail') ? 'fail' : 'pass',
        assertions: outcomes,
        durationMs: Date.now() - started,
      };
    },
  };
}

type DomAssertion = Extract<
  ReturnType<typeof assertionsOfKind<'dom'>>[number],
  { kind: 'dom' }
>;

async function evaluate(session: PageSession, a: DomAssertion): Promise<AssertionOutcome> {
  const { selector, expect } = a;

  // An expectation that asserts nothing must abstain, never pass. The schema's
  // `.refine` counts top-level keys, so `attributePresent: {}` satisfies it —
  // one key present, zero properties checkable — and the loops below then
  // iterate nothing and fall through to PASS. This is the same hole
  // `evaluateExpectation` closed for `state: {}`, reopened by a gate written
  // afterwards that did not inherit the lesson: count CHECKABLE entries, never
  // trust key presence.
  const checkable =
    (expect.attributeAbsent?.length ?? 0) +
    Object.keys(expect.attributePresent ?? {}).length +
    (expect.count === undefined ? 0 : 1);
  if (checkable === 0) {
    return {
      assertionId: a.id,
      status: 'inconclusive',
      reason:
        `expectation asserts no checkable property (attributeAbsent/attributePresent are ` +
        `empty and no count was given), so it cannot decide anything`,
    };
  }

  // Resolve through Playwright's locator, which pierces shadow roots.
  //
  // A hand-rolled `document.querySelectorAll` walk does not, and with
  // `count: 0` asserted that turned "I could not look" into a PASS: a wrapper
  // carrying the exact DMSMVR-4209 defect, inside a custom element, was
  // reported absent, and absence satisfies "none of these are broken".
  //
  // Re-running the whole selector at each shadow root does not fix it either —
  // that was the measured flaw in G2b's first piercing attempt. A selector
  // with a light-DOM ancestor part (`#host .thing`, the shape every real spec
  // uses) never matches when re-rooted inside the shadow tree. The locator
  // already solves this properly, so use it rather than reimplementing it.
  const attrNames = [
    ...(expect.attributeAbsent ?? []),
    ...Object.keys(expect.attributePresent ?? {}),
  ];
  const found = await session.page
    .locator(selector)
    .evaluateAll(
      (els, attrs) =>
        els.map((el) => ({
          tag: el.tagName.toLowerCase(),
          id: el.id || null,
          attrs: Object.fromEntries(
            (attrs as string[]).map((n) => [n, el.getAttribute(n)]),
          ) as Record<string, string | null>,
        })),
      attrNames,
    )
    .catch(() => null);

  if (found === null) {
    return { assertionId: a.id, status: 'inconclusive', reason: `could not query ${selector}` };
  }

  const describe = (i: number) => {
    const el = found[i];
    return el ? `${el.tag}${el.id ? `#${el.id}` : ''}[${i}]` : `[${i}]`;
  };

  // ---- count -----------------------------------------------------------------
  // Unlike the AX gates, a zero match here is a FAIL when a count is asserted:
  // this gate exists partly so that "the thing is missing" is expressible.
  if (expect.count !== undefined) {
    if (found.length !== expect.count) {
      return {
        assertionId: a.id,
        status: 'fail',
        expected: `${expect.count} element(s) matching ${selector}`,
        actual: `${found.length} found`,
        nodes: [{ selector }],
      };
    }
    // `count: 0` is a legitimate and useful assertion — "no generic container
    // anywhere carries aria-label". It must be able to PASS. The empty-match
    // guard below used to swallow it and return INCONCLUSIVE with the
    // self-contradicting reason "no count was asserted".
    if (found.length === 0) {
      return {
        assertionId: a.id,
        status: 'pass',
        actual: `no element matches ${selector}, as asserted`,
      };
    }
  }

  // With no count asserted, an empty match cannot support a verdict either way.
  if (found.length === 0) {
    return {
      assertionId: a.id,
      status: 'inconclusive',
      reason: `${selector} matched no element, and no count was asserted`,
    };
  }

  // ---- attributeAbsent -------------------------------------------------------
  const offenders: string[] = [];
  for (const name of expect.attributeAbsent ?? []) {
    found.forEach((el, i) => {
      if (el.attrs[name] !== null) offenders.push(`${describe(i)} has ${name}="${el.attrs[name]}"`);
    });
  }
  if (offenders.length) {
    return {
      assertionId: a.id,
      status: 'fail',
      expected: `no ${(expect.attributeAbsent ?? []).join(', ')} on ${selector}`,
      actual: offenders.join('; '),
      nodes: [{ selector }],
    };
  }

  // ---- attributePresent ------------------------------------------------------
  const missing: string[] = [];
  for (const [name, want] of Object.entries(expect.attributePresent ?? {})) {
    found.forEach((el, i) => {
      const got = el.attrs[name];
      if (got === null) missing.push(`${describe(i)} is missing ${name}`);
      // `null` in the spec means "present, any value" — an explicit string
      // demands that exact value.
      else if (want !== null && got !== want) {
        missing.push(`${describe(i)} has ${name}="${got}", expected "${want}"`);
      }
    });
  }
  if (missing.length) {
    return {
      assertionId: a.id,
      status: 'fail',
      expected: `${Object.keys(expect.attributePresent ?? {}).join(', ')} on ${selector}`,
      actual: missing.join('; '),
      nodes: [{ selector }],
    };
  }

  return {
    assertionId: a.id,
    status: 'pass',
    actual: `${found.length} element(s) matched ${selector} and satisfied every asserted attribute`,
  };
}
