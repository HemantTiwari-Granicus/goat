import { assertionsOfKind, type AssertionSpec } from '@wcag-bot/assertion-spec';
import type { Gate, GateContext, GateResult, AssertionOutcome } from '../types.js';
import type { PageSession } from '../substrate/playwright.js';
import {
  evaluateExpectation,
  CDP_CAPABILITIES,
  ARIA_SNAPSHOT_STATES,
  type AccessibleNode,
} from '../ax/node.js';
import { collapseNodes } from './collapse.js';

/** Shape of the bits of CDP's AXNode we consume. */
interface AXValue {
  value?: unknown;
}
interface AXProperty {
  name: string;
  value?: AXValue;
}
interface AXNode {
  nodeId: string;
  ignored?: boolean;
  ignoredReasons?: AXProperty[];
  role?: AXValue;
  name?: AXValue;
  description?: AXValue;
  value?: AXValue;
  properties?: AXProperty[];
}

/**
 * G2b — the properties Playwright's ARIA snapshot structurally cannot express.
 *
 * 56 of 395 ARIA-AT priority-1 assertions (14.2%) live here: range values on
 * sliders/meters/progressbars, accessible descriptions, error-message wiring,
 * live-region properties. Routing those to G2a would pass them vacuously.
 *
 * Chromium-only, because CDP is. On another engine the affected assertions come
 * back `inconclusive` rather than silently skipped.
 */
/**
 * Whether this assertion is beyond what the ARIA snapshot can observe.
 *
 * Must stay in step with `ARIA_SNAPSHOT_STATES`: if G2a abstains on something
 * and this returns false, that assertion can never be decided by anything, and
 * the run deadlocks at INCONCLUSIVE forever. `aria-expanded="false"` is one of
 * the most common assertions in the corpus and did exactly that.
 */
export function needsCdp(expect: {
  description?: unknown;
  value?: unknown;
  state?: Record<string, unknown> | undefined;
}): boolean {
  if (expect.description !== undefined || expect.value !== undefined) return true;
  if (!expect.state) return false;
  return Object.entries(expect.state).some(
    ([key, want]) =>
      !ARIA_SNAPSHOT_STATES.has(key) || want === false || want === 'false',
  );
}

export function createCdpAxTreeGate(session: PageSession): Gate {
  return {
    id: 'G2b',

    appliesTo(spec: AssertionSpec) {
      return assertionsOfKind(spec, 'ax-node').some((a) => needsCdp(a.expect));
    },

    async run(ctx: GateContext): Promise<GateResult> {
      const started = Date.now();
      const relevant = assertionsOfKind(ctx.spec, 'ax-node').filter((a) => needsCdp(a.expect));

      if (!session.supportsCdp) {
        return {
          gate: 'G2b',
          status: 'pass',
          assertions: relevant.map((a) => ({
            assertionId: a.id,
            status: 'inconclusive' as const,
            expected: a.expect,
            reason:
              `accessible description and range values require CDP, which is ` +
              `Chromium-only; this run used ${session.engine}`,
          })),
          detail: { engine: session.engine, cdpAvailable: false },
          durationMs: Date.now() - started,
        };
      }

      // A failure here is an infrastructure failure and should surface as a
      // gate-level inconclusive, so it is deliberately not caught.
      const client = await session.page.context().newCDPSession(session.page);
      try {
        await client.send('Accessibility.enable');
        const { root } = (await client.send('DOM.getDocument', {
          depth: -1,
          pierce: true,
        })) as { root: { nodeId: number } };

        const outcomes: AssertionOutcome[] = [];
        for (const assertion of relevant) {
          // querySelectorAll, not querySelector: every match must satisfy the
          // expectation, exactly as G2a requires. Checking only the first node
          // would silently void that guarantee for any assertion that needs CDP,
          // since G2a abstains on all of them and this gate's answer wins.
          //
          // There is no supported Playwright Locator -> CDP backendNodeId bridge
          // (microsoft/playwright#32114), so resolution goes through CDP's own
          // DOM domain rather than through a Playwright handle.
          const { nodeIds } = (await client.send('DOM.querySelectorAll', {
            nodeId: root.nodeId,
            selector: assertion.selector,
          })) as { nodeIds: number[] };

          if (!nodeIds || nodeIds.length === 0) {
            // Not `fail`: a selector matching nothing means the assertion did not
            // apply, which is a fact about the SPEC, not evidence the code is
            // broken. `computeVerdict` turns an undecided assertion into
            // INCONCLUSIVE, which escalates — the honest outcome for a stale or
            // mistargeted selector.
            // …unless the spec declares that absence is itself the defect.
            outcomes.push({
              assertionId: assertion.id,
              ...(assertion.mustExist
                ? {
                    status: 'fail' as const,
                    expected: `an element matching ${assertion.selector}`,
                    actual: 'no element matched',
                    nodes: [{ selector: assertion.selector }],
                  }
                : {
                    status: 'inapplicable' as const,
                    expected: assertion.expect,
                    actual: undefined,
                    reason: `no element matched ${assertion.selector}`,
                  }),
            });
            continue;
          }

          const locator = session.page.locator(assertion.selector);
          const perNode: AssertionOutcome[] = [];

          for (const [index, nodeId] of nodeIds.entries()) {
            const { nodes } = (await client.send('Accessibility.getPartialAXTree', {
              nodeId,
              fetchRelatives: false,
            })) as { nodes: AXNode[] };

            // Chromium does not surface aria-valuetext through the AX tree: its
            // `value` is always the numeric valuenow, and the `valuetext`
            // property comes back empty (or, on a native range input, the
            // stringified number). Measured on Chromium 151 across
            // div[role=slider], input[type=range], progressbar and spinbutton.
            //
            // ARIA says valuetext supersedes valuenow for announcement, and six
            // ARIA-AT priority-1 assertions test that override, so trusting
            // CDP's `value` would verify "70" against "70 percent".
            //
            // Deliberately not caught: a swallowed error is indistinguishable
            // from "attribute absent", which silently falls back to the numeric
            // value and turns a correct FAIL into a PASS. Let it reach the gate
            // runner and become INCONCLUSIVE.
            const valueText = await locator.nth(index).getAttribute('aria-valuetext');

            const node = toAccessibleNode(nodes, valueText ?? undefined);
            const evaluation = evaluateExpectation(assertion.expect, node);
            perNode.push({
              assertionId: assertion.id,
              status: evaluation.status,
              expected: evaluation.expected,
              actual: evaluation.actual,
              ...(evaluation.reason ? { reason: evaluation.reason } : {}),
              nodes: [{ selector: `${assertion.selector} >> nth=${index}`, axSubtree: node }],
            });
          }

          outcomes.push(collapseNodes(assertion.id, perNode));
        }

        return {
          gate: 'G2b',
          status: outcomes.some((o) => o.status === 'fail') ? 'fail' : 'pass',
          assertions: outcomes,
          detail: { engine: session.engine, cdpAvailable: true },
          durationMs: Date.now() - started,
        };
      } finally {
        await client.detach().catch(() => {});
      }
    },
  };
}

function toAccessibleNode(
  nodes: readonly AXNode[],
  valueTextOverride?: string,
): AccessibleNode | undefined {
  // getPartialAXTree returns the node plus context; an ignored node is one the
  // browser excluded from the tree, so a screen reader would never reach it.
  const node = nodes.find((n) => !n.ignored) ?? nodes[0];
  if (!node) return undefined;

  const states: Record<string, unknown> = {};
  for (const p of node.properties ?? []) {
    if (p.value?.value !== undefined) states[p.name] = p.value.value;
  }
  if (node.ignored) {
    states['ignored'] = true;
    states['ignoredReasons'] = (node.ignoredReasons ?? []).map((r) => r.name);
  }

  // aria-valuetext supersedes valuenow for announcement, per ARIA.
  const value =
    valueTextOverride !== undefined && valueTextOverride !== ''
      ? valueTextOverride
      : numOrStr(node.value);

  return {
    role: str(node.role) ?? '',
    name: str(node.name) ?? '',
    description: str(node.description),
    value,
    states,
    source: 'cdp-ax-tree',
    capabilities: CDP_CAPABILITIES,
  };
}

function str(v: AXValue | undefined): string | undefined {
  return typeof v?.value === 'string' ? v.value : undefined;
}

function numOrStr(v: AXValue | undefined): string | number | undefined {
  const raw = v?.value;
  return typeof raw === 'string' || typeof raw === 'number' ? raw : undefined;
}
