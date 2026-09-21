import { assertionsOfKind, type AssertionSpec } from '@wcag-bot/assertion-spec';
import {
  getAssertions,
  isKnownPattern,
  type AriaAtAssertion,
} from '@wcag-bot/aria-at-data';
import type { Gate, GateContext, GateResult, AssertionOutcome } from '../types.js';
import type { PageSession } from '../substrate/playwright.js';
import { readAccessibleNodes } from '../ax/read.js';
import { accessibleNodeEvidence, evaluateExpectation } from '../ax/node.js';
import { RETARGET_REASON } from '../ax/retarget.js';
import { collapseNodes } from './collapse.js';
import { needsCdp } from './cdp-ax-tree.js';

/**
 * G4 — ARIA-AT conformance.
 *
 * This is the gate that makes "no screen readers" defensible rather than merely
 * convenient. W3C's ARIA-AT assertions are assistive-technology-agnostic by
 * construction — "Role 'checkbox' is conveyed", never "NVDA utters X" — so they
 * can be satisfied from the accessibility tree and the simulator. Measured
 * across all 40 APG patterns: 393 of 395 priority-1 assertions (99.5%) are.
 *
 * The remaining two are honoured, not hidden. `combobox-select-only`'s
 * `textFocusedOptionPopup` and `menubar-editor`'s `changeModeFromReading` assert
 * an assistive technology's own internal navigation-mode state, which is not a
 * property of the page. Those report INCONCLUSIVE. Never PASS.
 */
export function createAriaAtGate(session: PageSession): Gate {
  return {
    id: 'G4',
    // Reads only: a locator count, then the shared AX reader (CDP queries or an
    // ARIA snapshot). ARIA-AT scenarios that need the widget *driven* into a
    // state are not run here — they are the VSR bucket, handed to G3, which is
    // the gate that declares itself mutating.
    mutatesPage: false,

    appliesTo(spec: AssertionSpec) {
      return assertionsOfKind(spec, 'aria-at').length > 0;
    },

    async run(ctx: GateContext): Promise<GateResult> {
      const started = Date.now();
      const outcomes: AssertionOutcome[] = [];

      for (const assertion of assertionsOfKind(ctx.spec, 'aria-at')) {
        outcomes.push(await resolve(session, ctx.spec, assertion));
      }

      return {
        gate: 'G4',
        status: outcomes.some((o) => o.status === 'fail') ? 'fail' : 'pass',
        assertions: outcomes,
        durationMs: Date.now() - started,
      };
    },
  };
}

async function resolve(
  session: PageSession,
  spec: AssertionSpec,
  assertion: { id: string; pattern: string; assertionId: string; priority: 1 | 2 | 3 },
): Promise<AssertionOutcome> {
  if (!isKnownPattern(assertion.pattern)) {
    return {
      assertionId: assertion.id,
      status: 'fail',
      reason: `"${assertion.pattern}" is not an APG pattern in the ARIA-AT corpus`,
    };
  }

  const record = getAssertions(assertion.pattern).find(
    (a) => a.assertionId === assertion.assertionId,
  );
  if (!record) {
    return {
      assertionId: assertion.id,
      status: 'fail',
      reason: `ARIA-AT has no assertion "${assertion.assertionId}" for pattern "${assertion.pattern}"`,
    };
  }

  if (record.bucket === 'UNSAT') {
    return {
      assertionId: assertion.id,
      status: 'inconclusive',
      expected: record.statement,
      reason:
        `this assertion is about the assistive technology's own internal state, ` +
        `not the page: ${record.reason} — it cannot be decided without a real AT`,
    };
  }

  // Priority 2 and 3 are advisory. Their unsatisfiable rate is 12.5% against
  // priority 1's 0.5%, because W3C were already filtering AT-specific assertions
  // out of priority 1 — so enforcing them would import that noise as failures.
  if (assertion.priority !== 1) {
    return {
      assertionId: assertion.id,
      status: 'inapplicable',
      expected: record.statement,
      reason: `priority ${assertion.priority} assertions are advisory; only priority 1 is enforced`,
    };
  }

  // Checked BEFORE `toExpectation`, which returns undefined for all three VSR
  // kinds — so this branch was dead code and the only pointer from G4 to G3
  // ("express it as an announcement assertion") was never emitted. Callers got
  // the generic "no concrete check is derivable" instead, which does not say
  // what to do next.
  if (record.bucket === 'VSR') {
    return {
      assertionId: assertion.id,
      status: 'inconclusive',
      expected: record.statement,
      reason:
        `this assertion needs simulated announcement output (${record.kind}); ` +
        `express it as an "announcement" assertion so G3 can decide it`,
    };
  }

  const expectation = toExpectation(record);
  if (!expectation) {
    // Better to say "I cannot express this yet" than to invent a check that
    // passes for the wrong reason.
    return {
      assertionId: assertion.id,
      status: 'inconclusive',
      expected: record.statement,
      reason:
        `no concrete check is derivable from this assertion yet ` +
        `(kind "${record.kind}", bucket ${record.bucket})`,
    };
  }

  // F3: three different causes reached `evaluateExpectation(…, undefined)` and
  // all came out as FAIL with a message asserting the DOM *did* match — "the
  // element matched in the DOM but is not present in the accessibility tree" —
  // which is factually false when the selector matched nothing at all, and
  // wrong again when the retarget guard fired. G2a answers the identical
  // question with `inapplicable`; two gates disagreeing on the same input is a
  // verifier bug, and FAIL is the unsafe side of it.
  const matched = await session.page
    .locator(spec.target.selector)
    .count()
    .catch(() => -1);
  if (matched === 0) {
    return {
      assertionId: assertion.id,
      status: 'inconclusive',
      expected: record.statement,
      reason:
        `no element matched ${spec.target.selector}, so this assertion did not apply — ` +
        `a stale or mistargeted selector is a fact about the spec, not evidence of a defect`,
    };
  }
  // A count that could not be taken is UNKNOWN, not one and not zero. Falling
  // through on it would evaluate whatever the reader happened to resolve while
  // having no idea how much of the page that was.
  if (matched < 0) {
    return {
      assertionId: assertion.id,
      status: 'inconclusive',
      expected: record.statement,
      reason:
        `could not count the elements matching ${spec.target.selector}, so this gate does ` +
        `not know how much of the page it would be certifying`,
    };
  }

  const requiresCdp = requiresCdpRoute(record, expectation);

  const read = await readAccessibleNodes(session, spec.target.selector, {
    preferCdp: requiresCdp,
  });

  // EVERY match must satisfy the assertion, exactly as G2a and G2b require.
  // Resolving `.first()` while reporting `matched N element(s)` certified N
  // elements from one: three <div>s where only the first carries role="tab"
  // came back PASS. WCAG conformance is conjunctive and `collapseNodes` is where
  // that is enforced.
  const perNode: AssertionOutcome[] = [];
  const expected = `${record.statement} → ${JSON.stringify(expectation)}`;

  for (const entry of read.nodes) {
    const nodeSelector =
      read.matched === 1
        ? spec.target.selector
        : `${spec.target.selector} >> nth=${entry.index}`;

    // The element exists but no accessible node could be read. Two causes, and
    // they need opposite verdicts:
    //
    //  - the snapshot RETARGETED to a descendant, so this gate genuinely does
    //    not know which node it is looking at → abstain. Deciding either way is
    //    how three priority-1 assertions once passed against a plain <div>.
    //  - the element is simply not exposed. For an ARIA-AT assertion of the form
    //    "the role of the checkbox is conveyed", NOT being exposed is precisely
    //    the reported defect → FAIL.
    if (entry.retargeted) {
      perNode.push({
        assertionId: assertion.id,
        status: 'inconclusive',
        expected,
        reason: `${nodeSelector}: ${RETARGET_REASON}`,
        nodes: [{ selector: nodeSelector }],
      });
      continue;
    }

    if (!entry.node) {
      perNode.push({
        assertionId: assertion.id,
        status: 'fail',
        expected,
        actual: 'the element is not exposed in the accessibility tree at all',
        reason:
          `${nodeSelector} does not appear in the accessibility tree — so the property ` +
          `this assertion requires is not conveyed`,
        nodes: [{ selector: nodeSelector }],
      });
      continue;
    }

    const evaluation = evaluateExpectation(expectation, entry.node);

    // "I used a weaker instrument and it was fine" must never be reported as "I
    // used the right instrument and it was fine". The ARIA snapshot carries no
    // accessible description, no range values, no posinset/setsize/editable and
    // no aria-required/current, and renders the states it does carry only when
    // true — so a pass it produces for a CDP-requiring assertion is a pass on
    // evidence that could not have failed.
    //
    // A FAIL from the weaker route stands: a definite failure is evidence, and
    // suppressing it because the instrument was second-best is how a real defect
    // disappears. Only the PASS is withdrawn.
    if (evaluation.status === 'pass' && requiresCdp && entry.node.source !== 'cdp-ax-tree') {
      perNode.push({
        assertionId: assertion.id,
        status: 'inconclusive',
        expected,
        actual: evaluation.actual,
        reason:
          `this assertion requires the accessibility tree (CDP), but it was answered from ` +
          `the ${entry.node.source} route` +
          (read.downgradeReason ? ` — ${read.downgradeReason}` : '') +
          `. The snapshot cannot express what this assertion asks about, so a pass from it ` +
          `would be vacuous.`,
        nodes: [{ selector: nodeSelector, axSubtree: accessibleNodeEvidence(entry.node) }],
      });
      continue;
    }

    // A roleless wrapper computes to `generic`, and CDP reports it faithfully —
    // so where the snapshot route abstains with "target the element that carries
    // the role", this route would say `role: expected "tab", got "generic"`,
    // which reads as "add role=tab to this wrapper". Same verdict, actionable
    // reason. `gates/cdp-ax-tree.ts` says the identical thing for the identical
    // input; two gates disagreeing about one element is a verifier bug.
    const roleless =
      evaluation.status === 'fail' &&
      expectation['role'] !== undefined &&
      (entry.node.role === 'generic' ||
        entry.node.role === 'none' ||
        entry.node.role === 'presentation');

    perNode.push({
      assertionId: assertion.id,
      status: evaluation.status,
      expected,
      actual: evaluation.actual,
      ...(roleless
        ? {
            reason:
              `${nodeSelector} computes to "${entry.node.role}" — it carries no role of its ` +
              `own, so this is very likely a selector aimed at a container rather than a ` +
              `missing role on it. Retarget the element that has the role.`,
          }
        : evaluation.reason
          ? { reason: evaluation.reason }
          : {}),
      nodes: [{ selector: nodeSelector, axSubtree: accessibleNodeEvidence(entry.node) }],
    });
  }

  return collapseNodes(assertion.id, perNode);
}

/**
 * Which instrument this assertion needs, from BOTH sources of that fact.
 *
 *  - The corpus's own routing (`evidence`), which pins the 78 of 395 priority-1
 *    assertions that require CDP.
 *  - What the derived expectation actually asks for. The two disagree today for
 *    **5 derivable priority-1 assertions** — `checkbox/stateNotChecked` plus the
 *    `stateCollapsed` / `stateButtonCollapsed` siblings in `accordion`, `banner`,
 *    `disclosure-faq` and `disclosure-navigation`. The corpus routes those to
 *    `aria-snapshot`, and the snapshot renders the states it carries **only when
 *    true**, so it cannot distinguish `aria-checked="false"` from no
 *    `aria-checked` at all. Asking the corpus alone left all five permanently
 *    INCONCLUSIVE — G4 has no G2b counterpart to hand them on to, so nothing
 *    else was ever going to decide them.
 *
 * Asking the expectation alone would be the mirror-image mistake: it cannot see
 * the requirement of an assertion whose derived shape looks innocuous. Both
 * sources, OR'd, or the routing is only as good as whichever one is wrong.
 */
export function requiresCdpRoute(
  record: AriaAtAssertion,
  expectation: Record<string, unknown> | undefined = toExpectation(record),
): boolean {
  if (record.evidence === 'cdp-ax-tree') return true;
  if (!expectation) return false;
  return needsCdp(
    expectation as { description?: unknown; value?: unknown; state?: Record<string, unknown> },
  );
}

/**
 * Derive a concrete expectation from an ARIA-AT assertion.
 *
 * The statements are formulaic — "Role 'checkbox' is conveyed", "Name of the
 * checkbox, 'Lettuce', is conveyed" — so the asserted value is the quoted token.
 * Returning `undefined` when nothing can be extracted is deliberate: an assertion
 * we cannot express must abstain, not silently become a check that always passes.
 */
export function toExpectation(record: AriaAtAssertion): Record<string, unknown> | undefined {
  // "X is not conveyed" is a NEGATIVE assertion: the value must be absent.
  // The expectation model can only express equality, so inverting it — which is
  // what a naive last-quoted-token extraction does — asserts exactly the
  // opposite and passes on the defect the assertion exists to catch. Abstain.
  if (/\bis not conveyed\b/i.test(record.statement)) return undefined;

  const value = extractQuoted(record.statement);

  switch (true) {
    case record.kind === 'role':
      return value ? { role: normaliseRole(value) } : undefined;

    case record.kind.startsWith('accessible name'):
      return value ? { name: value } : undefined;

    case record.kind === 'boolean/enum state': {
      if (!value) return undefined;
      const key = /check/i.test(record.statement)
        ? 'checked'
        : /expand|collaps/i.test(record.statement)
          ? 'expanded'
          : /select/i.test(record.statement)
            ? 'selected'
            : /press/i.test(record.statement)
              ? 'pressed'
              : /disab/i.test(record.statement)
                ? 'disabled'
                : undefined;
      if (!key) return undefined;
      const polarity = statePolarity(value);
      // An unrecognised state word could mean either polarity; guessing would be
      // a coin flip on a MUST assertion.
      return polarity === undefined ? undefined : { state: { [key]: polarity } };
    }

    case record.kind.startsWith('value'):
      return value ? { value } : undefined;

    case record.kind === 'property (level)':
      return value ? { state: { level: Number(value) } } : undefined;

    case record.kind.startsWith('relation'):
      return value ? { description: value } : undefined;

    default:
      return undefined;
  }
}

/**
 * Pull the asserted value out of a statement.
 *
 * The naive `/'([^']+)'/` treats an intra-word apostrophe as a closing quote, so
 * "…but can't find a space there?" truncates at "can". Prefer the greedy form
 * anchored on the statement's trailing clause.
 */
function extractQuoted(statement: string): string | undefined {
  const anchored = /'(.*)',\s*is conveyed/i.exec(statement);
  if (anchored?.[1]) return anchored[1];
  const all = [...statement.matchAll(/'([^']+)'/g)].map((m) => m[1]).filter(Boolean);
  return all[all.length - 1];
}

/**
 * Map an ARIA-AT state word to a boolean.
 *
 * The corpus expresses negatives three ways — "not checked", "collapsed",
 * "unchecked" — and a `\bnot\b` test catches only the first. The four
 * "'collapsed'" assertions were mapped to `expanded: true`, so `stateCollapsed`
 * and `stateExpanded` produced identical expectations and both passed on the
 * same element.
 */
function statePolarity(word: string): boolean | undefined {
  const w = word.trim().toLowerCase();
  if (/^(not |un)/.test(w) || ['collapsed', 'off', 'false'].includes(w)) return false;
  if (['checked', 'expanded', 'selected', 'pressed', 'disabled', 'on', 'true'].includes(w)) {
    return true;
  }
  return undefined;
}

/**
 * ARIA-AT statements use prose role names ("radio button", "spin button"); the
 * accessibility tree exposes ARIA tokens ("radio", "spinbutton"). Comparing them
 * verbatim failed 15 priority-1 assertions against correct markup.
 *
 * `image` -> `img` also reconciles the two evidence sources, which otherwise
 * disagree about the same element.
 */
export function normaliseRole(prose: string): string {
  const key = prose.trim().toLowerCase();
  const MAP: Record<string, string> = {
    'menu button': 'button',
    'toggle button': 'button',
    'radio button': 'radio',
    'spin button': 'spinbutton',
    'tab panel': 'tabpanel',
    'menu item radio': 'menuitemradio',
    'menu item checkbox': 'menuitemcheckbox',
    'menu item': 'menuitem',
    'navigation landmark': 'navigation',
    'banner landmark': 'banner',
    'image': 'img',
  };
  return MAP[key] ?? key.replace(/\s+/g, '');
}
