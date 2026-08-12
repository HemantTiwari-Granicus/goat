import type { AssertionOutcome } from '../types.js';

/**
 * Collapse per-node outcomes into one outcome for the assertion.
 *
 * Shared by every gate that evaluates a selector matching more than one element.
 * "Ribbon buttons have no labels" is about all of them — passing on the first
 * match would close the ticket while leaving most instances broken.
 *
 * Undecided nodes are reported even when others failed: "1 failed, 3 undecidable
 * of 5" must not read as a bare failure, or the fixer patches one node, sees the
 * assertion still failing, and has no idea three were never checked.
 */
export function collapseNodes(
  assertionId: string,
  outcomes: readonly AssertionOutcome[],
): AssertionOutcome {
  if (outcomes.length === 0) {
    return {
      assertionId,
      status: 'inconclusive',
      reason: 'no nodes were evaluated',
    };
  }
  if (outcomes.length === 1) return { ...outcomes[0]!, assertionId };

  const failed = outcomes.filter((o) => o.status === 'fail');
  // `inapplicable` counts as undecided, not as passing. Collapsing a set of
  // inapplicable outcomes to `pass` is a fail-open one gate away from the hole
  // the spec/outcome reconciliation in `computeVerdict` exists to close.
  const undecided = outcomes.filter(
    (o) => o.status === 'inconclusive' || o.status === 'inapplicable',
  );
  const status = failed.length > 0 ? 'fail' : undecided.length > 0 ? 'inconclusive' : 'pass';

  const primary = failed[0] ?? undecided[0] ?? outcomes[0]!;
  const parts: string[] = [];
  if (primary.reason) parts.push(primary.reason);
  if (failed.length > 0) parts.push(`${failed.length} of ${outcomes.length} nodes failed`);
  if (undecided.length > 0) parts.push(`${undecided.length} of ${outcomes.length} undecidable`);

  return {
    assertionId,
    status,
    expected: primary.expected,
    actual: primary.actual,
    ...(parts.length > 0 ? { reason: parts.join('; ') } : {}),
    // Keep evidence for every node that did not pass, so the fixer knows which
    // instances to touch rather than only that "some" were wrong.
    nodes: [...failed, ...undecided].flatMap((o) => o.nodes ?? []),
  };
}
