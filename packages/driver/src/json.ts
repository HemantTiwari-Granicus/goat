import { NonSerializableSlotError } from './errors.js';

export type JsonValue = null | boolean | number | string | JsonValue[] | { [key: string]: JsonValue };
export type JsonObject = { [key: string]: JsonValue };

/**
 * A deep clone that *rejects* anything which is not plain JSON, rather than
 * coercing it.
 *
 * This is load-bearing for the stage-scoped context contract. `structuredClone`
 * would do most of the job, but it accepts Maps, Sets, Dates and typed arrays —
 * live objects that can carry references — and its failure mode is a
 * host-defined `DataCloneError` rather than a typed refusal with a path. The
 * whole point of the contract is that a stage receives *data*, so the clone that
 * builds a stage's view must refuse anything by which a reference could travel.
 *
 * Rejected on purpose: functions, symbols, class instances, Map/Set/Date/RegExp,
 * getters that are not own data properties (a getter is code), and non-finite
 * numbers (JSON cannot represent them, so persisting them would lose data
 * silently).
 */
export function cloneJson(value: unknown, path = '$'): JsonValue {
  if (value === null) return null;
  const t = typeof value;
  if (t === 'boolean' || t === 'string') return value as boolean | string;
  if (t === 'number') {
    if (!Number.isFinite(value as number)) {
      throw new NonSerializableSlotError(path, `non-finite number (${String(value)})`);
    }
    return value as number;
  }
  if (t === 'function') throw new NonSerializableSlotError(path, 'function');
  if (t === 'symbol') throw new NonSerializableSlotError(path, 'symbol');
  if (t === 'bigint') throw new NonSerializableSlotError(path, 'bigint');
  if (t === 'undefined') throw new NonSerializableSlotError(path, 'undefined');

  if (Array.isArray(value)) {
    const out: JsonValue[] = [];
    for (let i = 0; i < value.length; i += 1) {
      out.push(cloneJson(value[i], `${path}[${i}]`));
    }
    return out;
  }

  const proto: unknown = Object.getPrototypeOf(value as object);
  if (proto !== Object.prototype && proto !== null) {
    const name = (value as object).constructor?.name ?? 'object with a non-plain prototype';
    throw new NonSerializableSlotError(path, name);
  }

  const out: JsonObject = {};
  for (const key of Object.getOwnPropertyNames(value as object)) {
    const desc = Object.getOwnPropertyDescriptor(value as object, key);
    if (desc === undefined) continue;
    if (typeof desc.get === 'function' || typeof desc.set === 'function') {
      throw new NonSerializableSlotError(`${path}.${key}`, 'accessor property (a getter is code, not data)');
    }
    if (!desc.enumerable) continue;
    out[key] = cloneJson(desc.value, `${path}.${key}`);
  }
  // A symbol-keyed property cannot be reached through the typed view, but it can
  // be reached through reflection, so it must not survive the clone. Own symbol
  // keys are simply not copied above; assert none were expected to be.
  return out;
}

/** Recursively `Object.freeze`. A frozen view cannot be edited into a wider one. */
export function deepFreeze<T>(value: T): T {
  if (value === null || typeof value !== 'object') return value;
  if (Object.isFrozen(value)) return value;
  Object.freeze(value);
  for (const key of Object.getOwnPropertyNames(value)) {
    deepFreeze((value as Record<string, unknown>)[key]);
  }
  return value;
}

/**
 * Stable stringify — object keys sorted at every level, so two structurally
 * identical values hash identically regardless of construction order. Used for
 * packet identity in the adjudication log.
 */
export function stableStringify(value: JsonValue): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(stableStringify).join(',')}]`;
  const keys = Object.keys(value).sort();
  return `{${keys.map((k) => `${JSON.stringify(k)}:${stableStringify(value[k] as JsonValue)}`).join(',')}}`;
}
