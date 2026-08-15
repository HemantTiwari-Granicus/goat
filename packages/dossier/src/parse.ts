/**
 * `parseDossier` — load and validate a `ComponentDossier` from `unknown`.
 *
 * Fails closed: every problem is collected (not just the first), reported with
 * a `path` and a `message`, and nothing is silently coerced, defaulted, or
 * dropped into looking valid. An object with an unrecognised extra key is
 * REJECTED, not stripped — `packages/assertion-spec/src/schema.ts` documents
 * at length why silently discarding an unknown key is the more dangerous
 * choice (a misspelled field disappears instead of failing loudly). The same
 * principle decides the `Researched<T>` cases here: `{status: 'unknown',
 * value: [...]}` is REJECTED rather than accepted-with-the-value-ignored,
 * because silently ignoring a `value` next to `status: 'unknown'` is exactly
 * the kind of contradiction that should never resolve itself quietly.
 *
 * **Why no schema library.** `packages/assertion-spec` validates with `zod`;
 * `packages/inference/src/validate.ts` validates by hand, with no schema
 * dependency at all. This module follows the second idiom, deliberately:
 * - The load-bearing distinction here — `Researched<T>`'s tagged
 *   known/unknown union with DIFFERENT admitted keys per tag (`value` only
 *   under `known`, `reason` only under `unknown`) — is exactly a
 *   `z.discriminatedUnion`, so zod is not a poor fit mechanically. But this
 *   package has zero other reasons to want a schema library (no
 *   content-hash-over-a-schema requirement the way `assertion-spec` has, no
 *   large shared vocabulary of assertion kinds), and adding a dependency
 *   "because the shape is the kind zod is good at" is not a justification —
 *   `packages/inference` already proves this repo's hand-rolled style covers
 *   discriminated, multi-field validation with typed, evidence-carrying
 *   refusals just as well.
 * - Keeping `@wcag-bot/dossier` dependency-free (no runtime `dependencies` key
 *   at all — see `package.json`) is also a small, direct assist to
 *   `test/authoring-only-guard.test.ts`: fewer edges out of this package is
 *   less surface for a future dependency bump to accidentally create one.
 */
import type { ComponentDossier, HarnessAddress, PropChainEntry, Researched } from './types.js';
import { isPlausibleSha } from './sha.js';

export interface DossierValidationIssue {
  readonly path: string;
  readonly message: string;
}

export type ParseDossierResult =
  | { readonly ok: true; readonly dossier: ComponentDossier }
  | { readonly ok: false; readonly errors: readonly DossierValidationIssue[] };

function isPlainObject(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

function describe(v: unknown): string {
  if (v === null) return 'null';
  if (Array.isArray(v)) return 'an array';
  return typeof v;
}

function requireNonEmptyString(raw: unknown, path: string, issues: DossierValidationIssue[]): string | undefined {
  if (typeof raw !== 'string' || raw.trim() === '') {
    issues.push({ path, message: `must be a non-empty string, got ${describe(raw)}` });
    return undefined;
  }
  return raw;
}

function requireSha(raw: unknown, path: string, issues: DossierValidationIssue[]): string | undefined {
  if (typeof raw !== 'string' || !isPlausibleSha(raw)) {
    issues.push({ path, message: `must be a git SHA (4-40 hex characters), got ${describe(raw)}` });
    return undefined;
  }
  return raw;
}

function validateStringArray(raw: unknown, path: string, issues: DossierValidationIssue[]): readonly string[] | undefined {
  if (!Array.isArray(raw)) {
    issues.push({ path, message: `expected an array of strings, got ${describe(raw)}` });
    return undefined;
  }
  const out: string[] = [];
  let ok = true;
  raw.forEach((item, i) => {
    if (typeof item !== 'string') {
      issues.push({ path: `${path}[${i}]`, message: `expected a string, got ${describe(item)}` });
      ok = false;
    } else {
      out.push(item);
    }
  });
  return ok ? out : undefined;
}

const PROP_CHAIN_ENTRY_KEYS = ['component', 'file', 'props'];

function validatePropChainEntry(raw: unknown, path: string, issues: DossierValidationIssue[]): PropChainEntry | undefined {
  if (!isPlainObject(raw)) {
    issues.push({ path, message: `expected an object with "component"/"file"/"props", got ${describe(raw)}` });
    return undefined;
  }
  const extra = Object.keys(raw).filter((k) => !PROP_CHAIN_ENTRY_KEYS.includes(k));
  if (extra.length > 0) issues.push({ path, message: `unexpected key(s): ${extra.join(', ')}` });

  const component = requireNonEmptyString(raw['component'], `${path}.component`, issues);
  const file = requireNonEmptyString(raw['file'], `${path}.file`, issues);
  const props = validateStringArray(raw['props'], `${path}.props`, issues);

  if (component === undefined || file === undefined || props === undefined || extra.length > 0) return undefined;
  return { component, file, props };
}

function validatePropChain(raw: unknown, path: string, issues: DossierValidationIssue[]): readonly PropChainEntry[] | undefined {
  if (!Array.isArray(raw)) {
    issues.push({ path, message: `expected an array of prop-chain entries, got ${describe(raw)}` });
    return undefined;
  }
  const out: PropChainEntry[] = [];
  let ok = true;
  raw.forEach((item, i) => {
    const entry = validatePropChainEntry(item, `${path}[${i}]`, issues);
    if (entry === undefined) ok = false;
    else out.push(entry);
  });
  return ok ? out : undefined;
}

function validateHarnessAddress(raw: unknown, path: string, issues: DossierValidationIssue[]): HarnessAddress | undefined {
  if (!isPlainObject(raw)) {
    issues.push({ path, message: `expected an object with "kind", got ${describe(raw)}` });
    return undefined;
  }
  const kind = raw['kind'];
  if (kind === 'storybook') {
    const extra = Object.keys(raw).filter((k) => k !== 'kind' && k !== 'storyId');
    if (extra.length > 0) issues.push({ path, message: `unexpected key(s): ${extra.join(', ')}` });
    const storyId = requireNonEmptyString(raw['storyId'], `${path}.storyId`, issues);
    if (storyId === undefined || extra.length > 0) return undefined;
    return { kind: 'storybook', storyId };
  }
  if (kind === 'dev-server') {
    const extra = Object.keys(raw).filter((k) => k !== 'kind' && k !== 'route');
    if (extra.length > 0) issues.push({ path, message: `unexpected key(s): ${extra.join(', ')}` });
    const route = requireNonEmptyString(raw['route'], `${path}.route`, issues);
    if (route === undefined || extra.length > 0) return undefined;
    return { kind: 'dev-server', route };
  }
  issues.push({ path: `${path}.kind`, message: `"kind" must be "storybook" or "dev-server", got ${describe(kind)}` });
  return undefined;
}

/**
 * Parse one `Researched<T>` field. `status: 'known'` admits only `status` and
 * `value`; `status: 'unknown'` admits only `status` and an optional `reason`.
 * Any other key alongside either — in particular a `value` sitting next to
 * `status: 'unknown'` — is rejected rather than silently dropped, so an
 * ambiguous input can never resolve itself into a confident-looking answer.
 */
function parseResearched<T>(
  raw: unknown,
  path: string,
  validateValue: (value: unknown, path: string, issues: DossierValidationIssue[]) => T | undefined,
  issues: DossierValidationIssue[],
): Researched<T> | undefined {
  if (!isPlainObject(raw)) {
    issues.push({ path, message: `expected an object with a "status" field, got ${describe(raw)}` });
    return undefined;
  }
  const status = raw['status'];
  if (status === 'known') {
    const extra = Object.keys(raw).filter((k) => k !== 'status' && k !== 'value');
    if (extra.length > 0) {
      issues.push({
        path,
        message: `status "known" admits only "status" and "value"; unexpected key(s): ${extra.join(', ')}`,
      });
    }
    if (!('value' in raw)) {
      issues.push({ path: `${path}.value`, message: 'status "known" requires a "value" key' });
      return undefined;
    }
    const value = validateValue(raw['value'], `${path}.value`, issues);
    if (value === undefined || extra.length > 0) return undefined;
    return { status: 'known', value };
  }
  if (status === 'unknown') {
    const extra = Object.keys(raw).filter((k) => k !== 'status' && k !== 'reason');
    if (extra.length > 0) {
      issues.push({
        path,
        message:
          `status "unknown" admits only "status" and "reason"; unexpected key(s): ${extra.join(', ')} ` +
          `(a "value" here would contradict "unknown" — did you mean status: "known"?)`,
      });
      return undefined;
    }
    if ('reason' in raw && typeof raw['reason'] !== 'string') {
      issues.push({ path: `${path}.reason`, message: `"reason" must be a string, got ${describe(raw['reason'])}` });
      return undefined;
    }
    const reason = raw['reason'];
    return typeof reason === 'string' ? { status: 'unknown', reason } : { status: 'unknown' };
  }
  issues.push({ path: `${path}.status`, message: `"status" must be "known" or "unknown", got ${describe(status)}` });
  return undefined;
}

const TOP_LEVEL_KEYS = [
  'componentPath',
  'derivedAtSha',
  'repoRoot',
  'propChain',
  'consumers',
  'harnessAddress',
  'knownQuirks',
];

export function parseDossier(input: unknown): ParseDossierResult {
  if (!isPlainObject(input)) {
    return { ok: false, errors: [{ path: '<root>', message: `expected an object, got ${describe(input)}` }] };
  }

  const issues: DossierValidationIssue[] = [];

  const extraTop = Object.keys(input).filter((k) => !TOP_LEVEL_KEYS.includes(k));
  if (extraTop.length > 0) {
    issues.push({ path: '<root>', message: `unexpected key(s): ${extraTop.join(', ')}` });
  }

  const componentPath = requireNonEmptyString(input['componentPath'], 'componentPath', issues);
  const derivedAtSha = requireSha(input['derivedAtSha'], 'derivedAtSha', issues);
  const repoRoot = requireNonEmptyString(input['repoRoot'], 'repoRoot', issues);
  const propChain = parseResearched(input['propChain'], 'propChain', validatePropChain, issues);
  const consumers = parseResearched(input['consumers'], 'consumers', validateStringArray, issues);
  const harnessAddress = parseResearched(input['harnessAddress'], 'harnessAddress', validateHarnessAddress, issues);
  const knownQuirks = parseResearched(input['knownQuirks'], 'knownQuirks', validateStringArray, issues);

  if (
    componentPath === undefined ||
    derivedAtSha === undefined ||
    repoRoot === undefined ||
    propChain === undefined ||
    consumers === undefined ||
    harnessAddress === undefined ||
    knownQuirks === undefined ||
    issues.length > 0
  ) {
    return { ok: false, errors: issues };
  }

  return {
    ok: true,
    dossier: { componentPath, derivedAtSha, repoRoot, propChain, consumers, harnessAddress, knownQuirks },
  };
}
