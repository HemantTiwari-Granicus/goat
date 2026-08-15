import { createHash } from 'node:crypto';
import { AssertionSpecSchema, type AssertionSpec, type Assertion, type Substrate } from './schema.js';
import { SpecValidationError } from './errors.js';
import { resolveSubstrate } from './harness-path.js';

export * from './schema.js';
export * from './behavior-params.js';
export * from './errors.js';
export * from './refusal.js';
export {
  normalizeHarnessPath,
  harnessUrlFromPath,
  requireRepoRoot,
  resolveComponentSubstrate,
  resolveSubstrate,
} from './harness-path.js';

/**
 * Substrate fields that carry absolute checkout paths are runtime-only when a
 * stable repo-relative token is declared. Gates read `harnessUrl`/`url`; identity
 * reads `harnessPath` instead so two worktrees compile the same `specId`.
 */
function substrateForIdentity(substrate: Substrate): unknown {
  if (substrate.kind === 'component' && substrate.harnessPath) {
    const { harnessUrl: _runtimeOnly, ...rest } = substrate;
    return rest;
  }
  return substrate;
}

/** Stable stringify — key order must not change the hash. */
function canonical(value: unknown): string {
  if (value === null || typeof value !== 'object') return JSON.stringify(value) ?? 'null';
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`;
  const entries = Object.entries(value as Record<string, unknown>)
    .filter(([, v]) => v !== undefined)
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  return `{${entries.map(([k, v]) => `${JSON.stringify(k)}:${canonical(v)}`).join(',')}}`;
}

/**
 * Content hash over everything except `specId` itself.
 *
 * This is what makes the spec tamper-evident: if the fixer edits the spec to make
 * its own patch pass, the hash no longer matches and the runner rejects the run.
 * The filesystem permission is the primary defence; this is the detector.
 */
export function computeSpecId(spec: Omit<AssertionSpec, 'specId'> & { specId?: string }): string {
  const { specId: _ignored, substrate, ...rest } = spec;
  const identity = { ...rest, substrate: substrateForIdentity(substrate) };
  return createHash('sha256').update(canonical(identity)).digest('hex').slice(0, 32);
}

export function withSpecId(spec: Omit<AssertionSpec, 'specId'>): AssertionSpec {
  return { ...spec, specId: computeSpecId(spec) } as AssertionSpec;
}

export function verifySpecId(spec: AssertionSpec): boolean {
  return computeSpecId(spec) === spec.specId;
}

export interface ParseSpecOptions {
  /** Required when `substrate.harnessPath` is set — derives the absolute `harnessUrl`. */
  readonly repoRoot?: string;
}

/**
 * Parse and validate. Use for anything crossing a trust boundary — model output,
 * a file on disk, an MCP tool argument.
 */
export function parseSpec(input: unknown, options?: ParseSpecOptions): AssertionSpec {
  if (options?.repoRoot !== undefined && options.repoRoot.trim() === '') {
    throw new SpecValidationError('repoRoot must not be empty or whitespace', [
      { path: 'repoRoot', message: 'must not be empty or whitespace' },
    ]);
  }
  const result = AssertionSpecSchema.safeParse(input);
  if (!result.success) {
    const issues = result.error.issues.map((i) => ({
      path: i.path.join('.'),
      message: i.message,
    }));
    throw new SpecValidationError(
      `invalid AssertionSpec: ${issues.map((i) => `${i.path || '<root>'}: ${i.message}`).join('; ')}`,
      issues,
    );
  }
  try {
    return { ...result.data, substrate: resolveSubstrate(result.data.substrate, options?.repoRoot) };
  } catch (err) {
    if (err instanceof SpecValidationError) throw err;
    throw err;
  }
}

/** Parse and additionally require the content hash to match. */
export function parseSpecStrict(input: unknown, options?: ParseSpecOptions): AssertionSpec {
  const spec = parseSpec(input, options);
  if (!verifySpecId(spec)) {
    throw new SpecValidationError('specId does not match spec content — spec was modified', [
      { path: 'specId', message: 'content hash mismatch' },
    ]);
  }
  return spec;
}

/** Assertions of a given kind, narrowed. */
export function assertionsOfKind<K extends Assertion['kind']>(
  spec: AssertionSpec,
  kind: K,
): Extract<Assertion, { kind: K }>[] {
  return spec.assertions.filter((a): a is Extract<Assertion, { kind: K }> => a.kind === kind);
}

/**
 * True when the spec may drive the fix loop. Page substrates are single-shot
 * confirmation only — iterating on them is what makes the loop uneconomic.
 */
export function isLoopEligible(spec: AssertionSpec): boolean {
  return spec.substrate.kind === 'component';
}
export * from './scope.js';
