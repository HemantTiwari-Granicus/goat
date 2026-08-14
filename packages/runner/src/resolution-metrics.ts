/**
 * Instrumentation for the resolve stage: resolution rate given a correct key,
 * split by cause and by key family.
 *
 * Pure observation. Does not change `resolveParams`. Causes map 1:1 onto what
 * `ParamResolutionFailure.cause` already emits, plus `resolved-uniquely` for a
 * successful substrate resolution, plus `name-absence` when a naming-key ticket
 * fails with the structural signature HANDOFF §4 measured (no-match / ambiguous
 * because the accessible name *is* the defect).
 */
import type { ParamResolutionFailure, ResolvedParam } from './types.js';

/**
 * Report causes. Exhaustive over what the resolver can produce, plus the one
 * derived structural bucket the audit asked for.
 *
 * Mapping from `ParamResolutionFailure.cause`:
 *   unstable-selector → unresolvable-selector
 *   ambiguous         → ambiguous-multiple-matches (or name-absence)
 *   no-match          → target-not-found (or name-absence)
 *   not-supplied / no-role-in-phrase / ambiguous-role / empty-count /
 *   multiple-target-slots → same name (already readable)
 */
export const RESOLUTION_CAUSES = [
  'resolved-uniquely',
  'unresolvable-selector',
  'ambiguous-multiple-matches',
  'target-not-found',
  'name-absence',
  'not-supplied',
  'no-role-in-phrase',
  'ambiguous-role',
  'empty-count',
  'multiple-target-slots',
] as const;

export type ResolutionCause = (typeof RESOLUTION_CAUSES)[number];

/**
 * Key families for the per-family breakdown. `name-absence` is carved out of
 * `act` so naming tickets are not averaged into the rest of the ACT namespace.
 */
export const KEY_FAMILIES = ['name-absence', 'act', 'pattern', 'abstain', 'other'] as const;
export type KeyFamily = (typeof KEY_FAMILIES)[number];

/**
 * ACT keys whose assertion is "this control exposes a non-empty accessible
 * name". Pinned to the catalogue entries that share `NAME_CUES` for that
 * reason — if a naming key is added there, add it here too.
 */
export const NAME_ABSENCE_KEYS: ReadonlySet<string> = new Set([
  'act:97a4e1', // button
  'act:c487ae', // link
  'act:e086e5', // form field
  'act:23a2a8', // content image
  'act:59796f', // input[type=image]
  'act:cae760', // iframe
  'act:m6b1q3', // menuitem
  'act:ffd0e9', // heading
]);

export function keyFamilyOf(compileKey: string): KeyFamily {
  if (NAME_ABSENCE_KEYS.has(compileKey)) return 'name-absence';
  if (compileKey.startsWith('act:')) return 'act';
  if (compileKey.startsWith('pattern:')) return 'pattern';
  if (compileKey.startsWith('abstain:')) return 'abstain';
  return 'other';
}

/** Raw failure cause strings `resolve.ts` actually emits. */
export type RawResolutionCause = ParamResolutionFailure['cause'];

/**
 * Map one slot outcome to a report cause.
 *
 * `name-absence` is derived, not invented: only when the key is a naming key
 * AND the raw failure is the HANDOFF §4 signature (`no-match` or `ambiguous`).
 * Other failures on naming keys keep their raw mapping.
 */
export function classifySlotOutcome(
  compileKey: string,
  outcome: ResolvedParam | ParamResolutionFailure,
): ResolutionCause {
  if (!('cause' in outcome)) {
    // Caller-supplied is not a live resolution attempt — callers that want to
    // count it must not call this. Substrate (and only substrate) is unique.
    return 'resolved-uniquely';
  }
  const raw = outcome.cause;
  if (
    NAME_ABSENCE_KEYS.has(compileKey) &&
    (raw === 'no-match' || raw === 'ambiguous')
  ) {
    return 'name-absence';
  }
  switch (raw) {
    case 'unstable-selector':
      return 'unresolvable-selector';
    case 'ambiguous':
      return 'ambiguous-multiple-matches';
    case 'no-match':
      return 'target-not-found';
    case 'not-supplied':
      return 'not-supplied';
    case 'no-role-in-phrase':
      return 'no-role-in-phrase';
    case 'ambiguous-role':
      return 'ambiguous-role';
    case 'empty-count':
      return 'empty-count';
    case 'multiple-target-slots':
      return 'multiple-target-slots';
    default: {
      const _exhaustive: never = raw;
      return _exhaustive;
    }
  }
}

export interface ResolutionAttempt {
  readonly ticket: string;
  readonly compileKey: string;
  readonly keyFamily: KeyFamily;
  readonly slot: string;
  readonly cause: ResolutionCause;
  /** Present when the slot was attempted from prose (not caller-supplied). */
  readonly phrase: string | null;
  /** The resolver's own cause string, when this attempt failed. */
  readonly rawCause: RawResolutionCause | null;
}

export interface ResolutionSummary {
  readonly attempts: readonly ResolutionAttempt[];
  readonly attempted: number;
  readonly resolvedUniquely: number;
  /** `null` when attempted === 0 — there is no rate to report. */
  readonly rate: number | null;
  readonly byCause: Readonly<Record<ResolutionCause, number>>;
  readonly byKeyFamily: Readonly<
    Record<KeyFamily, { attempted: number; resolvedUniquely: number; rate: number | null }>
  >;
}

/** Empty cause histogram — every typed cause present at zero. */
export function emptyCauseCounts(): Record<ResolutionCause, number> {
  const out = {} as Record<ResolutionCause, number>;
  for (const c of RESOLUTION_CAUSES) out[c] = 0;
  return out;
}

/**
 * Build one attempt row from a resolve slot. Skips caller-supplied successes:
 * those never exercised the live path, so counting them would reintroduce the
 * bypass this instrument exists to catch.
 */
export function attemptFromSlot(
  ticket: string,
  compileKey: string,
  outcome: ResolvedParam | ParamResolutionFailure,
): ResolutionAttempt | null {
  if (!('cause' in outcome) && outcome.source === 'caller') return null;
  return {
    ticket,
    compileKey,
    keyFamily: keyFamilyOf(compileKey),
    slot: outcome.slot,
    cause: classifySlotOutcome(compileKey, outcome),
    phrase: 'phrase' in outcome ? (outcome.phrase ?? null) : null,
    rawCause: 'cause' in outcome ? outcome.cause : null,
  };
}

/**
 * Collect attempts from one `resolveParams` result. Only substrate resolutions
 * and typed failures count; caller-supplied slots are dropped.
 */
export function collectAttempts(
  ticket: string,
  compileKey: string,
  params: Readonly<Record<string, ResolvedParam>>,
  failures: readonly ParamResolutionFailure[],
): ResolutionAttempt[] {
  const out: ResolutionAttempt[] = [];
  for (const p of Object.values(params)) {
    const a = attemptFromSlot(ticket, compileKey, p);
    if (a) out.push(a);
  }
  for (const f of failures) {
    const a = attemptFromSlot(ticket, compileKey, f);
    if (a) out.push(a);
  }
  return out;
}

export function summarizeAttempts(attempts: readonly ResolutionAttempt[]): ResolutionSummary {
  const byCause = emptyCauseCounts();
  const byKeyFamily = {} as {
    -readonly [K in KeyFamily]: { attempted: number; resolvedUniquely: number; rate: number | null };
  };
  for (const f of KEY_FAMILIES) {
    byKeyFamily[f] = { attempted: 0, resolvedUniquely: 0, rate: null };
  }

  let resolvedUniquely = 0;
  for (const a of attempts) {
    byCause[a.cause] += 1;
    const fam = byKeyFamily[a.keyFamily];
    fam.attempted += 1;
    if (a.cause === 'resolved-uniquely') {
      resolvedUniquely += 1;
      fam.resolvedUniquely += 1;
    }
  }
  for (const f of KEY_FAMILIES) {
    const fam = byKeyFamily[f];
    fam.rate = fam.attempted === 0 ? null : fam.resolvedUniquely / fam.attempted;
  }

  const attempted = attempts.length;
  return {
    attempts,
    attempted,
    resolvedUniquely,
    rate: attempted === 0 ? null : resolvedUniquely / attempted,
    byCause,
    byKeyFamily,
  };
}

const ZERO_BANNER =
  '*** ZERO RESOLUTION ATTEMPTS ***\n' +
  'This arm exercised no live resolve path. The rate is undefined (not 0/0, not 100%).\n' +
  'If selectors were caller-supplied, the resolve stage was bypassed — that is the\n' +
  'instrumentation defect this metric exists to make loud. Re-run with --resolve-live.';

/**
 * Human-readable report. When `attempted === 0`, the zero banner is the first
 * thing printed — never a fabricated `0/0` or `100%`.
 */
export function formatResolutionReport(summary: ResolutionSummary): string {
  const lines: string[] = [];
  lines.push('RESOLUTION RATE (given correct key, live resolve only)');
  lines.push('='.repeat(72));

  if (summary.attempted === 0) {
    lines.push(ZERO_BANNER);
    lines.push('');
    lines.push('attempted: 0');
    lines.push('resolved-uniquely: 0');
    lines.push('rate: undefined (no attempts)');
    return lines.join('\n');
  }

  const pct = (summary.rate! * 100).toFixed(1);
  lines.push(
    `attempted: ${summary.attempted}   resolved-uniquely: ${summary.resolvedUniquely}   rate: ${pct}%`,
  );
  lines.push('');
  lines.push('By cause:');
  for (const c of RESOLUTION_CAUSES) {
    const n = summary.byCause[c];
    if (n === 0) continue;
    lines.push(`  ${c}: ${n}`);
  }
  lines.push('');
  lines.push('By key family:');
  for (const f of KEY_FAMILIES) {
    const fam = summary.byKeyFamily[f];
    if (fam.attempted === 0) continue;
    const r = fam.rate === null ? 'undefined' : `${(fam.rate * 100).toFixed(1)}%`;
    lines.push(
      `  ${f}: ${fam.resolvedUniquely}/${fam.attempted} resolved-uniquely (${r})`,
    );
  }
  return lines.join('\n');
}

/** Exported for tests that assert the loud-zero copy stays load-bearing. */
export const ZERO_ATTEMPTS_BANNER = ZERO_BANNER;
