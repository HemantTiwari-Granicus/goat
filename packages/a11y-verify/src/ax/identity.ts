import { createHash } from 'node:crypto';

/**
 * Content-addressed identity for an accessibility finding.
 *
 * ADR 0002 blocked G5 on this. Both positional schemes were measured against
 * the same sibling-insertion attack and both are unstable for ONE unchanged
 * `<button id="keep">`:
 *
 * ```
 *              axe ancestry                                  xpath
 * baseline     html > body > main > div > button             …/div[1]/button[1]
 * insert BEFORE  … > button:nth-child(2)                     …/div[1]/button[2]
 * insert AFTER   … > button:nth-child(1)                     …/div[1]/button[1]
 *              3 distinct keys                               2 distinct keys
 * ```
 *
 * So ADR 0002's option 3 — delegate to IBM Equal Access, which keys on
 * xpath + ruleId — is **out**: it inherits the same weakness. Its decision rule
 * then selects option 1 (content-addressed) with option 4 (rule-level counting)
 * as the backstop, which is what this module implements.
 *
 * Why identity matters more than the diff: with a positional key, a patch that
 * adds one element makes every pre-existing violation in that container look
 * NEW (a false-FAIL storm that makes the gate unusable within a day), and
 * symmetrically a violation that was merely renumbered is indistinguishable
 * from one genuinely FIXED — a false-PASS, the class that reaches production.
 * Which way it lands depends only on how the diff is written, so it cannot be
 * papered over by comparing carefully.
 */

/** Author-controlled attributes that survive sibling churn. */
const STABLE_ATTRS = ['id', 'data-testid', 'data-test-id', 'name', 'type', 'href', 'for'] as const;

export interface FindingIdentity {
  /** Stable across sibling insertion. Safe to diff. */
  readonly key: string;
  /**
   * Whether anything distinguished this node from a sibling of the same shape.
   *
   * `false` means the element carried no stable attribute and no accessible
   * name, so this key describes a *shape*, not a node. G5 must degrade to
   * rule-level counting for those and say so — reporting "this specific node
   * regressed" from a key that cannot tell two nodes apart would manufacture
   * exactly the precision ADR 0002 refuses to fake.
   */
  readonly nodeIdentifiable: boolean;
  /** Why this node was identifiable; absent on legacy scan fixtures. */
  readonly basis?: 'stable-attribute' | 'accessible-name' | 'shape';
  /** Human-readable, for the feedback the fixer actually reads. */
  readonly descriptor: string;
}

export interface FindingInput {
  readonly ruleId: string;
  readonly tag: string;
  readonly role?: string | undefined;
  readonly accessibleName?: string | undefined;
  readonly attrs?: Readonly<Record<string, string | null | undefined>> | undefined;
}

/**
 * Derive an identity that does not move when a sibling is added or removed.
 *
 * Deliberately excludes: position, `:nth-child`, xpath indices, ancestry, and
 * the element's text content (which a fix legitimately changes — a fix that
 * adds an accessible name must not read as "the old finding vanished and a new
 * one appeared", so the name is included only when nothing else identifies the
 * node, and the caller is told via `nodeIdentifiable`).
 */
export function identifyFinding(input: FindingInput): FindingIdentity {
  const attrs = input.attrs ?? {};
  const stable: string[] = [];
  for (const name of STABLE_ATTRS) {
    const v = attrs[name];
    if (typeof v === 'string' && v.trim() !== '') stable.push(`${name}=${v.trim()}`);
  }

  // An `id` a framework generated is not author-controlled and changes between
  // renders, so it is worse than no id: it makes an unchanged node look new on
  // every scan. React's `useId` emits `:r0:`/`«r0»`, MUI emits `mui-1234`, and
  // several libraries use a bare incrementing suffix.
  const GENERATED = /^(:r[0-9a-z]+:|«r[0-9a-z]+»|mui-\d+|radix-[:\w]+|headlessui-[\w-]*\d+)$/i;
  const filtered = stable.filter((s) => {
    const [, value = ''] = s.split(/=(.*)/s);
    return !GENERATED.test(value);
  });

  const name = (input.accessibleName ?? '').trim();
  const identifiable = filtered.length > 0 || name !== '';

  // The accessible name participates only as a fallback discriminator. When a
  // stable attribute exists it is omitted, so a fix that ADDS a name keeps the
  // finding's identity and reads as "fixed", not as "one vanished and a different one appeared".
  const parts = [
    input.ruleId,
    input.tag.toLowerCase(),
    input.role ?? '',
    filtered.length > 0 ? filtered.sort().join('&') : `name:${name}`,
  ];

  return {
    key: createHash('sha256').update(parts.join('|')).digest('hex').slice(0, 16),
    nodeIdentifiable: identifiable,
    basis: filtered.length > 0 ? 'stable-attribute' : name ? 'accessible-name' : 'shape',
    descriptor:
      `${input.tag.toLowerCase()}` +
      (filtered.length > 0 ? `[${filtered.join('][')}]` : name ? ` "${name}"` : '') +
      ` (${input.ruleId})`,
  };
}

/**
 * Multiset difference: what is in `after` that was not in `before`.
 *
 * A multiset, not a set. Two identical unnamed buttons produce the same key by
 * construction — that is the honest answer, since nothing distinguishes them —
 * and a patch that takes one broken button to two must still report one new
 * violation. Set difference would report zero.
 */
export function newFindings<T extends { identity: FindingIdentity }>(
  before: readonly T[],
  after: readonly T[],
): readonly T[] {
  const budget = new Map<string, number>();
  for (const f of before) budget.set(f.identity.key, (budget.get(f.identity.key) ?? 0) + 1);

  const added: T[] = [];
  for (const f of after) {
    const left = budget.get(f.identity.key) ?? 0;
    if (left > 0) budget.set(f.identity.key, left - 1);
    else added.push(f);
  }
  return added;
}

/** Per-rule counts — the backstop that works when identity cannot. */
export function countByRule(findings: readonly { ruleId: string }[]): ReadonlyMap<string, number> {
  const counts = new Map<string, number>();
  for (const f of findings) counts.set(f.ruleId, (counts.get(f.ruleId) ?? 0) + 1);
  return counts;
}

/**
 * Rules whose violation count went UP. Immune to identity entirely.
 *
 * ADR 0002's option 4. It cannot say which node regressed, but it cannot be
 * fooled by renumbering either, so it is what G5 falls back to whenever any
 * finding in the comparison is not `nodeIdentifiable`.
 */
export function rulesThatGrew(
  before: readonly { ruleId: string }[],
  after: readonly { ruleId: string }[],
): readonly { ruleId: string; before: number; after: number }[] {
  const b = countByRule(before);
  const a = countByRule(after);
  const grew: { ruleId: string; before: number; after: number }[] = [];
  for (const [ruleId, count] of a) {
    const was = b.get(ruleId) ?? 0;
    if (count > was) grew.push({ ruleId, before: was, after: count });
  }
  return grew;
}
