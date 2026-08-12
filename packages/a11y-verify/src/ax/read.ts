import type { PageSession } from '../substrate/playwright.js';
import {
  parseAriaSnapshotNode,
  CDP_CAPABILITIES,
  type AccessibleNode,
} from './node.js';
import { isRetargetedToDescendant } from './retarget.js';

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

/**
 * Read one accessible node, from whichever source can see the most.
 *
 * Shared so that gates asking the same question get the same answer. Two
 * evidence sources disagreeing about the same node is a verifier bug; two gates
 * *implementing* the read differently is how that bug gets created.
 */
export async function readAccessibleNode(
  session: PageSession,
  selector: string,
  opts: { preferCdp?: boolean } = {},
): Promise<AccessibleNode | undefined> {
  if (opts.preferCdp && session.supportsCdp) {
    const node = await readViaCdp(session, selector);
    if (node) return node;
  }
  const locator = session.page.locator(selector).first();
  if ((await locator.count()) === 0) return undefined;
  const yaml = await locator.ariaSnapshot();
  // Without this guard a roleless wrapper's snapshot — which is really its
  // child's — gets parsed as though it described the wrapper. That is how three
  // ARIA-AT priority-1 assertions passed against a plain <div>.
  if (await isRetargetedToDescendant(locator, yaml)) return undefined;
  return parseAriaSnapshotNode(yaml);
}

async function readViaCdp(
  session: PageSession,
  selector: string,
): Promise<AccessibleNode | undefined> {
  const client = await session.page.context().newCDPSession(session.page);
  try {
    await client.send('Accessibility.enable');
    const { root } = (await client.send('DOM.getDocument', { depth: -1, pierce: true })) as {
      root: { nodeId: number };
    };
    const { nodeId } = (await client.send('DOM.querySelector', {
      nodeId: root.nodeId,
      selector,
    })) as { nodeId: number };
    if (!nodeId) return undefined;

    const { nodes } = (await client.send('Accessibility.getPartialAXTree', {
      nodeId,
      fetchRelatives: false,
    })) as { nodes: AXNode[] };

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

    // Chromium never surfaces aria-valuetext through the AX tree — `value` is
    // always the numeric valuenow. ARIA says valuetext supersedes it for
    // announcement, so read the attribute directly. Deliberately uncaught: a
    // swallowed error would fall back to the number and turn a FAIL into a PASS.
    const valueText = await session.page
      .locator(selector)
      .first()
      .getAttribute('aria-valuetext');

    const raw = node.value?.value;
    const value =
      valueText !== null && valueText !== ''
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
  } finally {
    await client.detach().catch(() => {});
  }
}
