import type { Locator } from 'playwright';
import type { PageSession } from '../substrate/playwright.js';
import {
  parseAriaSnapshotNode,
  CDP_CAPABILITIES,
  type AccessibleNode,
} from './node.js';
import { isRetargetedToDescendant } from './retarget.js';
import { resolvePiercingNodes, readAttributeByNodeId, type CdpLike } from './resolve.js';

interface AXValue {
  value?: unknown;
}
interface AXProperty {
  name: string;
  value?: AXValue;
}
interface AXNode {
  ignored?: boolean;
  ignoredReasons?: AXProperty[];
  role?: AXValue;
  name?: AXValue;
  description?: AXValue;
  value?: AXValue;
  properties?: AXProperty[];
}

/** The two instruments that can produce an accessible node. */
export type AxRoute = 'cdp-ax-tree' | 'aria-snapshot';

/** One element the selector matched, and what could be read from it. */
export interface AccessibleNodeRead {
  /** Position within the locator's match list — the evidence selector's `nth`. */
  readonly index: number;
  readonly node: AccessibleNode | undefined;
  /**
   * The snapshot described a DESCENDANT rather than this element, so we do not
   * know which node was read. Never the same thing as "not exposed": one is
   * "I could not look", the other is evidence.
   */
  readonly retargeted: boolean;
}

export interface AccessibleNodesResult {
  /** How many elements the Playwright locator matched. */
  readonly matched: number;
  /** The instrument the caller asked for. */
  readonly requestedRoute: AxRoute;
  /** The instrument that actually answered. Compare the two before trusting a pass. */
  readonly route: AxRoute;
  /**
   * Present exactly when `route` is weaker than `requestedRoute`, naming the
   * cause. Its absence is the caller's guarantee that the requested instrument
   * is the one that ran.
   */
  readonly downgradeReason?: string;
  readonly nodes: readonly AccessibleNodeRead[];
}

/**
 * Read EVERY element a selector matches, from whichever source can see the most.
 *
 * Shared so that gates asking the same question get the same answer. Two
 * evidence sources disagreeing about the same node is a verifier bug; two gates
 * *implementing* the read differently is how that bug gets created.
 *
 * Two properties this function exists to guarantee:
 *
 *  1. **Every match, never the first.** A reader that resolves `.first()` lets a
 *     caller certify N elements having examined one. WCAG conformance is
 *     conjunctive — `collapseNodes` fails an assertion if any matching node
 *     fails — and a reader that hands back a single node makes that contract
 *     unstateable for its callers.
 *  2. **The route is declared.** CDP and Playwright's ARIA snapshot are not
 *     interchangeable: the snapshot carries no accessible description, no range
 *     values, no posinset/setsize/editable and no aria-required/current/invalid,
 *     which is why 78 of 395 priority-1 assertions require CDP. Silently
 *     dropping to it reported "I used a weaker instrument and it was fine"
 *     identically to "I used the right instrument and it was fine". The caller
 *     now has to look at `route` and `downgradeReason` to tell them apart —
 *     and an assertion the answering route cannot decide must not pass.
 */
export async function readAccessibleNodes(
  session: PageSession,
  selector: string,
  opts: { preferCdp?: boolean } = {},
): Promise<AccessibleNodesResult> {
  const requestedRoute: AxRoute = opts.preferCdp ? 'cdp-ax-tree' : 'aria-snapshot';
  const locator = session.page.locator(selector);
  const matched = await locator.count();

  if (matched === 0) {
    return { matched: 0, requestedRoute, route: requestedRoute, nodes: [] };
  }

  if (opts.preferCdp) {
    if (!session.supportsCdp) {
      return {
        matched,
        requestedRoute,
        route: 'aria-snapshot',
        downgradeReason:
          `CDP is Chromium-only and this run used ${session.engine}, so the ` +
          `accessibility tree could not be read directly`,
        nodes: await readAllViaSnapshot(locator, matched),
      };
    }

    const viaCdp = await readAllViaCdp(session, selector, matched);
    if ('nodes' in viaCdp) {
      return { matched, requestedRoute, route: 'cdp-ax-tree', nodes: viaCdp.nodes };
    }
    // The requested instrument could not answer for the whole match set. Falling
    // back is still worth doing — the snapshot can produce a real FAIL, and
    // suppressing evidence is worse than reporting it — but the downgrade is
    // recorded so the caller cannot read the result as a CDP answer.
    return {
      matched,
      requestedRoute,
      route: 'aria-snapshot',
      downgradeReason: viaCdp.downgradeReason,
      nodes: await readAllViaSnapshot(locator, matched),
    };
  }

  return {
    matched,
    requestedRoute,
    route: 'aria-snapshot',
    nodes: await readAllViaSnapshot(locator, matched),
  };
}

/**
 * Single-node convenience for callers that are asking about one element and are
 * not deciding an assertion from the answer.
 *
 * Anything evaluating a spec must use `readAccessibleNodes` and collapse: this
 * returns the FIRST match, which is exactly the shape that let G4 certify N
 * elements from one.
 */
export async function readAccessibleNode(
  session: PageSession,
  selector: string,
  opts: { preferCdp?: boolean } = {},
): Promise<AccessibleNode | undefined> {
  const read = await readAccessibleNodes(session, selector, opts);
  const first = read.nodes[0];
  if (!first || first.retargeted) return undefined;
  return first.node;
}

async function readAllViaSnapshot(
  locator: Locator,
  count: number,
): Promise<AccessibleNodeRead[]> {
  const out: AccessibleNodeRead[] = [];
  for (let index = 0; index < count; index++) {
    const nth = locator.nth(index);
    const yaml = await nth.ariaSnapshot();
    // Without this guard a roleless wrapper's snapshot — which is really its
    // child's — gets parsed as though it described the wrapper. That is how
    // three ARIA-AT priority-1 assertions passed against a plain <div>.
    if (await isRetargetedToDescendant(nth, yaml)) {
      out.push({ index, node: undefined, retargeted: true });
      continue;
    }
    out.push({ index, node: parseAriaSnapshotNode(yaml), retargeted: false });
  }
  return out;
}

/**
 * Read every match through CDP, or say why it could not.
 *
 * No retarget guard here, deliberately: retargeting is an artefact of the ARIA
 * *snapshot* omitting roleless containers. CDP addresses the resolved element
 * itself and reports a roleless wrapper honestly as `generic`, so there is no
 * ambiguity about which node was read. `gates/cdp-ax-tree.ts` makes the same
 * call for the same reason.
 */
async function readAllViaCdp(
  session: PageSession,
  selector: string,
  expected: number,
): Promise<{ nodes: AccessibleNodeRead[] } | { downgradeReason: string }> {
  // A failure here is an infrastructure failure and is deliberately not caught:
  // it surfaces as a gate-level inconclusive rather than being laundered into a
  // quiet downgrade.
  const client = await session.page.context().newCDPSession(session.page);
  try {
    await client.send('Accessibility.enable');
    const { root } = (await client.send('DOM.getDocument', { depth: -1, pierce: true })) as {
      root: { nodeId: number };
    };

    const resolved = await resolvePiercingNodes(
      client as unknown as CdpLike,
      root.nodeId,
      selector,
    );
    const nodeIds = resolved.ids;
    // Name the instrument that actually answered. `degradedTo` is set only when
    // the piercing query could not run and the weaker, non-piercing
    // `DOM.querySelectorAll` stood in for it — and a fixer sent to cross a
    // shadow boundary that was never the problem loses the same time as one sent
    // to the wrong file.
    const instrument =
      resolved.degradedTo !== undefined
        ? ` — the piercing query could not run (${resolved.degradedTo}), so CDP fell back to ` +
          `DOM.querySelectorAll, which stops at every shadow boundary`
        : '';

    if (nodeIds.length === 0) {
      return {
        downgradeReason:
          `CDP resolved no node for ${selector}, which the page's own selector engine ` +
          `matched ${expected} time(s)${instrument}`,
      };
    }
    // The contract is "every match". Resolution can legitimately see FEWER nodes
    // than Playwright does — a selector with a light-DOM ancestor part
    // (`#scope .thing`) never matches when re-rooted at a shadow root — and
    // reading the subset while reporting on the whole set is the false-PASS this
    // reader exists to make impossible.
    if (nodeIds.length !== expected) {
      return {
        downgradeReason:
          `CDP resolved ${nodeIds.length} of the ${expected} element(s) matching ${selector} — ` +
          `the rest are behind a boundary it could not cross${instrument}`,
      };
    }

    const out: AccessibleNodeRead[] = [];
    for (const [index, nodeId] of nodeIds.entries()) {
      const { nodes } = (await client.send('Accessibility.getPartialAXTree', {
        nodeId,
        fetchRelatives: false,
      })) as { nodes: AXNode[] };

      // Chromium never surfaces aria-valuetext through the AX tree — `value` is
      // always the numeric valuenow. ARIA says valuetext supersedes it for
      // announcement, so read the attribute directly, from the SAME node the AX
      // record came from.
      const valueText = await readAttributeByNodeId(
        client as unknown as CdpLike,
        nodeId,
        'aria-valuetext',
      );

      out.push({ index, node: toAccessibleNode(nodes, valueText), retargeted: false });
    }
    return { nodes: out };
  } finally {
    await client.detach().catch(() => {});
  }
}

function toAccessibleNode(
  nodes: readonly AXNode[],
  valueText: string | undefined,
): AccessibleNode | undefined {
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

  const raw = node.value?.value;
  const value =
    valueText !== undefined && valueText !== ''
      ? valueText
      : typeof raw === 'string' || typeof raw === 'number'
        ? raw
        : undefined;

  return {
    role: typeof node.role?.value === 'string' ? node.role.value : '',
    name: typeof node.name?.value === 'string' ? node.name.value : '',
    description: typeof node.description?.value === 'string' ? node.description.value : undefined,
    value,
    states,
    source: 'cdp-ax-tree',
    capabilities: CDP_CAPABILITIES,
  };
}
