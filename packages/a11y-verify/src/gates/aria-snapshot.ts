import { assertionsOfKind, type AssertionSpec } from '@wcag-bot/assertion-spec';
import type { Gate, GateContext, GateResult, AssertionOutcome } from '../types.js';
import type { PageSession } from '../substrate/playwright.js';
import { accessibleNodeEvidence, evaluateExpectation, parseAriaSnapshotNode } from '../ax/node.js';
import { collapseNodes } from './collapse.js';
import { isRetargetedToDescendant, RETARGET_REASON } from '../ax/retarget.js';

/**
 * G2a — accessible role/name/state via Playwright's ARIA snapshot.
 *
 * Cross-browser and cheap, so it is the default evidence source. It is NOT the
 * browser's accessibility tree: it omits accessible descriptions and every range
 * value. Assertions touching those come back `inconclusive` here and are decided
 * by G2b instead — see `AccessibleNode.capabilities`.
 */
export function createAriaSnapshotGate(session: PageSession): Gate {
  return {
    id: 'G2a',
    // `locator.count()` and `locator.ariaSnapshot()` only. Nothing here — nor in
    // the retarget guard it calls, which takes further snapshots — touches the
    // page. This gate is one of the readers the ordering exists to protect.
    mutatesPage: false,

    appliesTo(spec: AssertionSpec) {
      return assertionsOfKind(spec, 'ax-node').length > 0;
    },

    async run(ctx: GateContext): Promise<GateResult> {
      const started = Date.now();
      const outcomes: AssertionOutcome[] = [];

      for (const assertion of assertionsOfKind(ctx.spec, 'ax-node')) {
        const locator = session.page.locator(assertion.selector);
        const count = await locator.count();

        if (count === 0) {
            // Not `fail`: a selector matching nothing means the assertion did not
            // apply, which is a fact about the SPEC, not evidence the code is
            // broken. `computeVerdict` turns an undecided assertion into
            // INCONCLUSIVE, which escalates — the honest outcome for a stale or
            // mistargeted selector.
            //
            // Unless the spec says absence IS the defect. `mustExist` is the
            // opt-in for tickets like "there is no skip link", which otherwise
            // can never reproduce a baseline and escalate forever.
          outcomes.push({
            assertionId: assertion.id,
            ...(assertion.mustExist
              ? {
                  status: 'fail' as const,
                  expected: `an element matching ${assertion.selector}`,
                  actual: 'no element matched',
                }
              : {
                  status: 'inapplicable' as const,
                  expected: assertion.expect,
                  actual: undefined,
                  reason: `no element matched ${assertion.selector}`,
                }),
            nodes: [{ selector: assertion.selector }],
          });
          continue;
        }

        // Every match must satisfy the expectation. "Ribbon buttons have no
        // labels" is about all of them; passing on the first would close the
        // ticket while leaving most instances broken.
        const nodeOutcomes: AssertionOutcome[] = [];
        for (let i = 0; i < count; i++) {
          const nth = locator.nth(i);
          const yaml = await nth.ariaSnapshot();

          // Playwright omits roleless "generic" containers from the snapshot
          // entirely, so for `<div><button role="tab">…` the snapshot of the DIV
          // is the BUTTON's. Parsing the first line would then assert the
          // expectation against a DESCENDANT and pass — role="tab" satisfied by
          // a plain div. Detect it by comparing against the first child's own
          // snapshot: if they are identical, the element contributed nothing and
          // we cannot tell which node we are looking at.
          const retargeted = await isRetargetedToDescendant(nth, yaml);
          if (retargeted) {
            nodeOutcomes.push({
              assertionId: assertion.id,
              status: 'inconclusive',
              expected: assertion.expect,
              reason: `${assertion.selector}: ${RETARGET_REASON}`,
              nodes: [{ selector: `${assertion.selector} >> nth=${i}` }],
            });
            continue;
          }

          const node = parseAriaSnapshotNode(yaml);
          const evaluation = evaluateExpectation(assertion.expect, node);
          nodeOutcomes.push({
            assertionId: assertion.id,
            status: evaluation.status,
            expected: evaluation.expected,
            actual: evaluation.actual,
            ...(evaluation.reason ? { reason: evaluation.reason } : {}),
            nodes: [{ selector: `${assertion.selector} >> nth=${i}`, axSubtree: accessibleNodeEvidence(node) }],
          });
        }

        outcomes.push(collapseNodes(assertion.id, nodeOutcomes));
      }

      return {
        gate: 'G2a',
        status: worstStatus(outcomes),
        assertions: outcomes,
        detail: { engine: session.engine },
        durationMs: Date.now() - started,
      };
    },
  };
}

/**
 * Gate status answers "did this gate execute?", not "did the assertions pass".
 *
 * It deliberately never returns `inconclusive`: at gate level that means an
 * infrastructure failure and halts the run without retrying. An assertion this
 * source merely cannot observe is a routing outcome, not a broken harness — it
 * propagates as an assertion-level `inconclusive` so G2b gets its turn and the
 * final verdict still refuses to PASS on it. Genuine execution failures reach
 * `inconclusive` by throwing, which the gate runner isolates.
 */
function worstStatus(outcomes: readonly AssertionOutcome[]): GateResult['status'] {
  return outcomes.some((o) => o.status === 'fail') ? 'fail' : 'pass';
}
