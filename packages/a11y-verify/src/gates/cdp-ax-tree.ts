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
    // Every CDP call this gate makes is a read: `Accessibility.enable`,
    // `DOM.getDocument`, `getPartialAXTree`, `DOM.getAttributes`. The piercing
    // resolver does run a `Runtime.evaluate` in page context, but the expression
    // only collects nodes matching the selector — it assigns nothing, and its
    // one side effect, the retained object handle, is released.
    mutatesPage: false,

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
          //
          // `DOM.querySelectorAll` does NOT pierce shadow roots, while
          // Playwright's locator does. On a web component that meant this gate
          // reported "no element matched" for an element that plainly exists —
          // safe in direction, but a confident lie that sends a fixer hunting
          // for a missing element. `resolveNodeIds` runs a piercing query in
          // page context and converts each result to a CDP nodeId, so the two
          // agree; anything it still cannot resolve is reported as what it is.
          const resolved = await resolveNodeIds(client, root.nodeId, assertion.selector);
          const nodeIds = resolved.ids;

          // The contract above is "every match must satisfy the expectation".
          // Resolution can legitimately see FEWER nodes than Playwright does —
          // a selector with a light-DOM ancestor part (`#scope .thing`) never
          // matches when re-rooted at a shadow root — and evaluating the subset
          // while claiming the whole set is a false-PASS: measured at 1 of 2
          // nodes checked, PASS, with the unchecked node holding a different
          // value. If the counts disagree, this gate cannot honour its contract
          // and says so.
          //
          // The count is therefore the guard's only evidence that it resolved
          // the WHOLE set, and a count that could not be taken is *unknown* —
          // not zero, and not permission to skip the comparison. This read used
          // to be `.catch(() => -1)`, and `-1` made the guard's own `domCount > 0`
          // test false: a failing count silently disabled the check on precisely
          // the runs where the page was least well understood, re-opening the
          // false-PASS round 6 added this guard to close. "I could not look" is
          // never a pass, so the assertion abstains with the cause named.
          let domCount: number;
          try {
            domCount = await session.page.locator(assertion.selector).count();
          } catch (err) {
            outcomes.push({
              assertionId: assertion.id,
              status: 'inconclusive',
              expected: assertion.expect,
              reason:
                `could not count the elements matching ${assertion.selector} ` +
                `(${errorText(err)}), so the ${nodeIds.length} element(s) this gate resolved ` +
                `cannot be shown to be every match — and "every match satisfies" cannot be ` +
                `established from a set of unknown size`,
            });
            continue;
          }

          // Any disagreement abstains, including "resolved none of N".
          //
          // The `nodeIds.length > 0` qualifier this condition used to carry was
          // the same fail-open one step along: when the resolver came back empty
          // while the locator saw matches, the comparison was skipped and the
          // branch below reported `no element matched ${selector}` — a confident
          // statement about a page that plainly does match, and a FAIL rather
          // than an abstention whenever `mustExist` is set. Resolving nothing
          // where something exists is a failure to look, not an absence.
          if (nodeIds.length !== domCount) {
            outcomes.push({
              assertionId: assertion.id,
              status: 'inconclusive',
              expected: assertion.expect,
              reason:
                `resolved ${nodeIds.length} of ${domCount} element(s) matching ` +
                `${assertion.selector} — ` +
                (resolved.degradedTo !== undefined
                  ? `the piercing query could not run (${resolved.degradedTo}), so this gate ` +
                    `fell back to DOM.querySelectorAll, which stops at every shadow boundary`
                  : `this gate could not reach the remainder (a shadow boundary it cannot ` +
                    `cross, or a selector its piercing query cannot run)`) +
                `, and "every match satisfies" cannot be established from a subset`,
            });
            continue;
          }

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
            // Read the attribute from the SAME node the AX record came from,
            // via its nodeId — not from `locator.nth(index)`.
            //
            // The old form assumed two independently-produced orderings agree:
            // `nodeIds` comes from this gate's own resolver (light-DOM matches
            // in document order, then a shadow-root walk), `locator.nth` from
            // Playwright's composed-tree traversal. Nothing makes those the
            // same list. Where they diverge, one element's `aria-valuetext` is
            // applied to another element's AX record — and because valuetext
            // supersedes valuenow for announcement, that silently verifies the
            // wrong node's value.
            //
            // I could not construct a case where the two orders actually
            // differ (Playwright also returns light-DOM matches first), so this
            // is a latent coupling rather than a demonstrated defect. It is
            // removed rather than relied on: correspondence-by-index between
            // two unrelated traversals is not an invariant anyone maintains.
            const attrs = (await client.send('DOM.getAttributes', { nodeId })) as {
              attributes?: string[];
            };
            const flat = attrs.attributes ?? [];
            let valueText: string | null = null;
            for (let i = 0; i + 1 < flat.length; i += 2) {
              if (flat[i] === 'aria-valuetext') {
                valueText = flat[i + 1] ?? null;
                break;
              }
            }

            const node = toAccessibleNode(nodes, valueText ?? undefined);
            const evaluation = evaluateExpectation(assertion.expect, node);

            // A roleless wrapper computes to `generic`, and CDP happily reports
            // it — so where G2a abstains with "target the element that carries
            // the role", G2b said `role: expected "tab", got "generic"`. Both
            // are FAIL-safe, but the second reads as "add role=tab to this
            // wrapper", which is the wrong fix: the selector is pointed at a
            // container and should be retargeted at the child that already has
            // the role. Same verdict, actionable reason.
            const roleless =
              evaluation.status === 'fail' &&
              assertion.expect.role !== undefined &&
              (node?.role === 'generic' || node?.role === 'none' || node?.role === 'presentation');

            perNode.push({
              assertionId: assertion.id,
              status: evaluation.status,
              expected: evaluation.expected,
              actual: evaluation.actual,
              ...(roleless
                ? {
                    reason:
                      `${assertion.selector} computes to "${node?.role}" — it carries no role of ` +
                      `its own, so this is very likely a selector aimed at a container rather ` +
                      `than a missing role on it. Retarget the element that has the role.`,
                  }
                : evaluation.reason
                  ? { reason: evaluation.reason }
                  : {}),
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

/**
 * The cause of a failed count, for the abstention's reason line.
 *
 * The reason is the whole point of abstaining here rather than skipping the
 * check: "resolved a set of unknown size" tells a triager nothing, while
 * "Execution context was destroyed" or "Unknown engine" names the thing to fix.
 */
function errorText(err: unknown): string {
  const msg = err instanceof Error ? err.message : String(err);
  const oneLine = msg.split('\n')[0]?.trim() ?? '';
  return oneLine === '' ? 'no message' : oneLine;
}

function str(v: AXValue | undefined): string | undefined {
  return typeof v?.value === 'string' ? v.value : undefined;
}

function numOrStr(v: AXValue | undefined): string | number | undefined {
  const raw = v?.value;
  return typeof raw === 'string' || typeof raw === 'number' ? raw : undefined;
}

/** What `resolveNodeIds` resolved, and on which instrument. */
interface ResolvedNodes {
  readonly ids: readonly number[];
  /**
   * Set only when the piercing query could not run and the weaker, non-piercing
   * `DOM.querySelectorAll` answered instead — carrying the cause, so the caller
   * can name the instrument in its abstention rather than guessing at a shadow
   * boundary.
   *
   * The downgrade is not itself unsafe: a fallback that misses a shadow-DOM
   * match disagrees with the locator's count, and the caller's count comparison
   * abstains on any disagreement. Where the two agree, the weaker query
   * demonstrably saw the whole set. What was missing was the *reason*, and a
   * fixer sent to cross a boundary that was never the problem loses the same
   * time as one sent to the wrong file.
   */
  readonly degradedTo?: string;
}

/**
 * Resolve a selector to CDP nodeIds, piercing shadow roots.
 *
 * `DOM.querySelectorAll` stops at every shadow boundary, so a web component's
 * internals were invisible to this gate even though Playwright's locator
 * resolves them. The result was "no element matched" for elements that exist —
 * the safe direction, but a diagnosis that sends a fixer to the wrong file.
 *
 * The query runs in page context (where shadow roots can be walked), returns a
 * real Array of elements, and each element is converted to a nodeId via
 * `DOM.requestNode`. Falls back to the non-piercing CDP query if anything in
 * that path is unavailable, so a failure here degrades to the previous
 * behaviour rather than taking the gate down — and says that it did.
 */
async function resolveNodeIds(
  client: { send: (m: never, p?: never) => Promise<unknown> },
  rootNodeId: number,
  selector: string,
): Promise<ResolvedNodes> {
  const send = (method: string, params?: unknown): Promise<unknown> =>
    (client.send as unknown as (m: string, p?: unknown) => Promise<unknown>)(method, params);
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

    if (!result?.objectId) return fallback('the piercing query returned no object handle');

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
    return { ids };
  } catch (err) {
    return fallback(errorText(err));
  }

  async function fallback(cause: string): Promise<ResolvedNodes> {
    const { nodeIds } = (await send('DOM.querySelectorAll', {
      nodeId: rootNodeId,
      selector,
    })) as { nodeIds: number[] };
    return { ids: nodeIds ?? [], degradedTo: cause };
  }
}
