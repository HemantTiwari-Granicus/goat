import { createHash } from 'node:crypto';
import { checkParamValue, getPattern, type PatternParamKind } from '@wcag-bot/gate0';
import { getEntry, type CompileKey } from './catalogue.js';

export interface ParameterFact {
  readonly name: string;
  readonly kind: PatternParamKind;
  readonly value: string | number;
}

export interface ParameterFactsProvenance {
  /** Human-readable path or URL of the caller's observation artifact. */
  readonly source: string;
  /** The concrete browser/DOM probe the provenance says produced these bindings. */
  readonly probe: string;
  readonly observedAt: string;
  /** Optional digest of a separate raw observation artifact. */
  readonly evidenceSha256?: string;
}

/** Caller-supplied selector/count bindings with declared provenance for one candidate only. */
export interface ParameterFacts {
  readonly ticketKey: string;
  readonly candidateKey: CompileKey;
  readonly params: readonly ParameterFact[];
  readonly provenance: ParameterFactsProvenance;
  /** SHA-256 of the exact parameter-facts file bytes. */
  readonly factsSha256: string;
}

export type ParseParameterFactsResult =
  | { readonly ok: true; readonly facts: ParameterFacts }
  | { readonly ok: false; readonly reason: string };

const TOP_LEVEL_FIELDS = new Set(['ticketKey', 'candidateKey', 'params', 'provenance']);
const PARAM_FIELDS = new Set(['name', 'kind', 'value']);
const PROVENANCE_FIELDS = new Set(['source', 'probe', 'observedAt', 'evidenceSha256']);
const SHA256 = /^[a-f0-9]{64}$/;

/**
 * Parse a separately supplied facts document before a provider is selected.
 *
 * This deliberately supports pattern keys only. Pattern templates publish the
 * authoritative param kind contract (`selector` or `count`); ACT catalogue
 * slots are prose classification hints rather than Gate 0 params, so treating
 * them as measured compile inputs would conflate two different interfaces.
 */
export function parseParameterFacts(
  raw: string,
  expectedTicketKey: string,
): ParseParameterFactsResult {
  const factsSha256 = createHash('sha256').update(raw, 'utf8').digest('hex');

  let value: unknown;
  try {
    value = JSON.parse(raw) as unknown;
  } catch (error) {
    return { ok: false, reason: `parameter facts are not valid JSON: ${messageOf(error)}` };
  }
  if (!isPlainObject(value)) return { ok: false, reason: 'parameter facts must be one JSON object' };

  const unknownTop = unknownFields(value, TOP_LEVEL_FIELDS);
  if (unknownTop.length > 0) {
    return { ok: false, reason: `parameter facts contain unknown field(s): ${unknownTop.join(', ')}` };
  }

  const ticketKey = value['ticketKey'];
  if (typeof ticketKey !== 'string' || ticketKey.trim() === '') {
    return { ok: false, reason: 'parameter facts ticketKey must be a non-empty string' };
  }
  if (ticketKey.trim() !== expectedTicketKey.trim()) {
    return {
      ok: false,
      reason: `parameter facts ticketKey ${JSON.stringify(ticketKey.trim())} does not match classification ticket ${JSON.stringify(expectedTicketKey.trim())}`,
    };
  }

  const candidateKey = value['candidateKey'];
  if (typeof candidateKey !== 'string' || candidateKey.trim() === '') {
    return { ok: false, reason: 'parameter facts candidateKey must be a non-empty string' };
  }
  const entry = getEntry(candidateKey);
  if (!entry) return { ok: false, reason: `parameter facts candidateKey is not in the catalogue: ${candidateKey}` };
  if (entry.family !== 'pattern') {
    return {
      ok: false,
      reason: `parameter facts currently require a pattern:* candidate with typed Gate 0 params; got ${candidateKey}`,
    };
  }
  const pattern = getPattern(candidateKey.slice('pattern:'.length));
  if (!pattern) {
    return { ok: false, reason: `parameter facts candidate has no Gate 0 pattern: ${candidateKey}` };
  }

  const rawParams = value['params'];
  if (!Array.isArray(rawParams)) {
    return { ok: false, reason: 'parameter facts params must be an array of {name, kind, value} objects' };
  }

  const expected = new Map(pattern.params.map((param) => [param.name, param]));
  const seen = new Set<string>();
  const params: ParameterFact[] = [];
  for (let index = 0; index < rawParams.length; index++) {
    const rawParam = rawParams[index];
    if (!isPlainObject(rawParam)) {
      return { ok: false, reason: `parameter facts params[${index}] must be an object` };
    }
    const unknown = unknownFields(rawParam, PARAM_FIELDS);
    if (unknown.length > 0) {
      return { ok: false, reason: `parameter facts params[${index}] contain unknown field(s): ${unknown.join(', ')}` };
    }
    const name = rawParam['name'];
    if (typeof name !== 'string' || name.trim() === '') {
      return { ok: false, reason: `parameter facts params[${index}].name must be a non-empty string` };
    }
    if (seen.has(name)) return { ok: false, reason: `parameter facts duplicate param: ${name}` };
    seen.add(name);
    const declaration = expected.get(name);
    if (!declaration) {
      return {
        ok: false,
        reason: `${candidateKey} defines no measured Gate 0 param "${name}" (known: ${[...expected.keys()].join(', ')})`,
      };
    }
    if (rawParam['kind'] !== declaration.kind) {
      return {
        ok: false,
        reason: `${candidateKey}.${name} must declare kind "${declaration.kind}", got ${JSON.stringify(rawParam['kind'])}`,
      };
    }
    const problem = checkParamValue(declaration, rawParam['value']);
    if (problem) return { ok: false, reason: `${candidateKey}.${name} ${problem}` };
    params.push({ name, kind: declaration.kind, value: rawParam['value'] as string | number });
  }
  for (const name of expected.keys()) {
    if (!seen.has(name)) return { ok: false, reason: `parameter facts are missing required Gate 0 param: ${name}` };
  }

  const provenance = parseProvenance(value['provenance']);
  if (!provenance.ok) return provenance;

  return {
    ok: true,
    facts: {
      ticketKey: ticketKey.trim(),
      candidateKey: candidateKey as CompileKey,
      params,
      provenance: provenance.value,
      factsSha256,
    },
  };
}

function parseProvenance(value: unknown):
  | { readonly ok: true; readonly value: ParameterFactsProvenance }
  | { readonly ok: false; readonly reason: string } {
  if (!isPlainObject(value)) return { ok: false, reason: 'parameter facts provenance must be an object' };
  const unknown = unknownFields(value, PROVENANCE_FIELDS);
  if (unknown.length > 0) {
    return { ok: false, reason: `parameter facts provenance contains unknown field(s): ${unknown.join(', ')}` };
  }
  for (const field of ['source', 'probe', 'observedAt'] as const) {
    if (typeof value[field] !== 'string' || value[field].trim() === '') {
      return { ok: false, reason: `parameter facts provenance.${field} must be a non-empty string` };
    }
  }
  const evidenceSha256 = value['evidenceSha256'];
  if (evidenceSha256 !== undefined && (typeof evidenceSha256 !== 'string' || !SHA256.test(evidenceSha256))) {
    return { ok: false, reason: 'parameter facts provenance.evidenceSha256 must be a lowercase SHA-256 digest' };
  }
  const observedAt = value['observedAt'] as string;
  if (Number.isNaN(Date.parse(observedAt))) {
    return { ok: false, reason: 'parameter facts provenance.observedAt must be an ISO-style date-time' };
  }
  return {
    ok: true,
    value: {
      source: (value['source'] as string).trim(),
      probe: (value['probe'] as string).trim(),
      observedAt,
      ...(typeof evidenceSha256 === 'string' ? { evidenceSha256 } : {}),
    },
  };
}

function unknownFields(value: Readonly<Record<string, unknown>>, allowed: ReadonlySet<string>): string[] {
  return Object.keys(value).filter((key) => !allowed.has(key));
}

function isPlainObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function messageOf(error: unknown): string {
  return error instanceof Error ? error.message : String(error);
}
