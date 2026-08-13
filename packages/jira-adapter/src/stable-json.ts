/**
 * Deterministic JSON rendering — one utility, two consumers.
 *
 * `FileJiraTransport`'s journal (two identical runs must be byte-identical)
 * and `reportOutcome`'s wiki-markup evidence block (rendered output must be
 * deterministic, CLAUDE.md) both need the same property: object key order
 * must not depend on how the value happened to be built. `JSON.stringify`
 * alone preserves *insertion* order, which is an accident of the code path
 * that constructed the object, not a property of its content — so this sorts
 * keys recursively before stringifying rather than trusting insertion order.
 */

/** Recursively sorts object keys. Arrays keep their order — position is content there. */
export function sortKeysDeep(value: unknown): unknown {
  if (Array.isArray(value)) return value.map(sortKeysDeep);
  if (value !== null && typeof value === 'object') {
    const source = value as Record<string, unknown>;
    const out: Record<string, unknown> = {};
    for (const key of Object.keys(source).sort()) {
      out[key] = sortKeysDeep(source[key]);
    }
    return out;
  }
  return value;
}

/** `JSON.stringify` with keys sorted at every level and a trailing newline. */
export function stableJson(value: unknown, space: number | string = 2): string {
  return `${JSON.stringify(sortKeysDeep(value), null, space)}\n`;
}
