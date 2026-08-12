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

  const found = await session.page
    .evaluate(
      ({ sel, attrs }) => {
        const els = Array.from(document.querySelectorAll(sel));
        return els.map((el) => ({
          tag: el.tagName.toLowerCase(),
          id: el.id || null,
          attrs: Object.fromEntries(attrs.map((n: string) => [n, el.getAttribute(n)])),
        }));
      },
      {
        sel: selector,
        attrs: [
          ...(expect.attributeAbsent ?? []),
          ...Object.keys(expect.attributePresent ?? {}),
        ],
      },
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
