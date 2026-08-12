/**
 * Resolve a selector to CDP nodeIds — every match, piercing shadow roots.
 *
 * Two properties matter and neither is optional:
 *
 *  - **Every match.** `DOM.querySelector` returns one node. A gate that resolves
 *    one element and reports a verdict for the selector is certifying elements it
 *    never looked at; WCAG conformance is conjunctive, so that is a false-PASS by
 *    construction (three `<div>`s where only the first carries `role="tab"`).
 *  - **Piercing.** `DOM.querySelectorAll` stops at every shadow boundary while
 *    Playwright's locator does not, so on a web component CDP sees fewer nodes
 *    than the selector really matches — and evaluating that subset while claiming
 *    the whole set is the same false-PASS one layer down.
 *
 * The query runs in page context (where shadow roots can be walked), returns a
 * real Array of elements, and each element is converted to a nodeId via
 * `DOM.requestNode`. If any step of that path is unavailable it falls back to the
 * non-piercing CDP query, which resolves *fewer* nodes rather than wrong ones —
 * callers must compare the result's length against the locator's own count and
 * refuse to claim "every match satisfies" from a subset.
 *
 * NOTE: `gates/cdp-ax-tree.ts` carries a private copy of this resolver
 * (`resolveNodeIds`). This module is the extraction of it; that gate should be
 * switched to import from here so the two cannot drift. It was left alone here
 * only because another change owns that file.
 */
export interface CdpLike {
  send(method: string, params?: unknown): Promise<unknown>;
}

export async function resolvePiercingNodeIds(
  client: CdpLike,
  rootNodeId: number,
  selector: string,
): Promise<number[]> {
  const send = (method: string, params?: unknown): Promise<unknown> =>
    client.send(method, params);

  try {
    const { result } = (await send('Runtime.evaluate', {
      expression: `(() => {
        const out = [];
        const visit = (root) => {
          try { out.push(...root.querySelectorAll(${JSON.stringify(selector)})); } catch { return; }
          const walker = root.querySelectorAll('*');
          for (const el of walker) if (el.shadowRoot) visit(el.shadowRoot);
        };
        visit(document);
        return Array.from(new Set(out));
      })()`,
      returnByValue: false,
    })) as { result?: { objectId?: string } };

    if (!result?.objectId) return fallback();

    const { result: props } = (await send('Runtime.getProperties', {
      objectId: result.objectId,
      ownProperties: true,
    })) as { result: { name: string; value?: { objectId?: string } }[] };

    const ids: number[] = [];
    for (const p of props) {
      // Own properties include `length` and the array indices; only the latter
      // carry element objectIds.
      if (!/^\d+$/.test(p.name) || !p.value?.objectId) continue;
      const { nodeId } = (await send('DOM.requestNode', {
        objectId: p.value.objectId,
      })) as { nodeId: number };
      if (nodeId) ids.push(nodeId);
    }
    await send('Runtime.releaseObject', { objectId: result.objectId }).catch(() => undefined);

    // An empty piercing result is authoritative: the element genuinely is not
    // there. Only fall back when the evaluation itself failed.
    return ids;
  } catch {
    return fallback();
  }

  async function fallback(): Promise<number[]> {
    const { nodeIds } = (await send('DOM.querySelectorAll', {
      nodeId: rootNodeId,
      selector,
    })) as { nodeIds: number[] };
    return nodeIds ?? [];
  }
}

/**
 * Read one attribute off a node CDP already resolved, by its own nodeId.
 *
 * Deliberately NOT `locator.nth(i).getAttribute(...)`: that assumes two
 * independently-produced orderings agree — this module's resolver (light-DOM
 * matches in document order, then a shadow-root walk) and Playwright's
 * composed-tree traversal. Nothing makes those the same list, and where they
 * diverge one element's `aria-valuetext` is applied to another element's AX
 * record. Because valuetext supersedes valuenow for announcement, that silently
 * verifies the wrong node's value.
 *
 * Deliberately uncaught for the same reason `gates/cdp-ax-tree.ts` leaves it
 * uncaught: a swallowed error is indistinguishable from "attribute absent",
 * which falls back to the numeric value and turns a correct FAIL into a PASS.
 */
export async function readAttributeByNodeId(
  client: CdpLike,
  nodeId: number,
  name: string,
): Promise<string | undefined> {
  const attrs = (await client.send('DOM.getAttributes', { nodeId })) as {
    attributes?: string[];
  };
  const flat = attrs.attributes ?? [];
  for (let i = 0; i + 1 < flat.length; i += 2) {
    if (flat[i] === name) return flat[i + 1];
  }
  return undefined;
}
