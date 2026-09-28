import { acceptanceManifestId, freezeAcceptanceManifest, freezeAcceptanceTrust, type AcceptanceManifest, type AcceptanceTrust } from '@wcag-bot/assertion-spec';
import { getTrustedAcceptanceContext, type HostAcceptanceContextResult } from '@wcag-bot/acceptance';
import { InvalidConfigError, UnknownConfigKeyError } from './errors.js';
import type { GateName } from './ports.js';

/** Which seat is making a model call. Each has its own pre-authorised estimate. */
export type CallKind = 'triage' | 'brief' | 'fix' | 'refute' | 'adjudicate';

export const CALL_KINDS: readonly CallKind[] = ['triage', 'brief', 'fix', 'refute', 'adjudicate'];

/**
 * ARCHITECTURE §6: iteration cap 3. A constant, not a setting — the cap is one
 * of the two things §6 says the orchestrator enforces "never the model", and a
 * knob is exactly how it stops being enforced.
 */
export const ITERATION_CAP = 3;
export const DEFAULT_MAX_FIX_CALLS = 3;

/**
 * TICKET-CALIBRATION §3b step 5: *"at most 2 QE cycles per ticket; past the cap,
 * honest escalation to a human with the full history attached."*
 *
 * A constant, unlike its §3a counterpart below, and the asymmetry is the
 * documents': §3a marks its cap tunable in as many words, §3b does not. §3b is
 * also the gate that decides the contract's number — NORTH-STAR §2 counts *QE
 * first-try pass at this gate* — so a knob here is a knob on the metric itself,
 * raising the cycle count until a ticket eventually passes.
 */
export const QE_CYCLE_CAP = 2;

/**
 * TICKET-CALIBRATION §3a step 5: *"at most **2 rework rounds** (a config, not a
 * constant)"*. Taken at its word — this is the one cap the charter explicitly
 * marks tunable, because a PR thread's round count is process friction rather
 * than a safety property. It still defaults to the documented 2, and it is still
 * the orchestrator that enforces it; a config is not a suggestion to the model,
 * which never sees this number.
 */
export const DEFAULT_PR_REWORK_ROUND_CAP = 2;
export const DEFAULT_MAX_BUDGET_USD = 5;

/**
 * Placeholder pre-authorisation sizes, in tokens, derived from the
 * SESSION-REPORT-cost-critique §4 decomposition. **These are estimates, not
 * measurements** — the per-stage telemetry that would measure them is a
 * concurrent job. They are the amount pre-authorised per call, which is also
 * what an unavailable cost reading is charged (see `BudgetLedger`), so a
 * campaign should re-derive them from real telemetry before trusting a
 * `degraded` ledger's totals.
 */
export const DEFAULT_CALL_ESTIMATES: Readonly<Record<CallKind, number>> = {
  triage: 30_000,
  /**
   * The brief is a template render, not a model call today. It is gated anyway,
   * at a small estimate: if a future renderer reaches for a model, it is already
   * behind the budget rather than newly outside it. Over-counting a template is
   * the harmless direction.
   */
  brief: 5_000,
  fix: 500_000,
  refute: 300_000,
  adjudicate: 60_000,
};

export interface DriverConfig {
  /** Operator-owned evidence pins; never supplied by the fixer/oracle result. */
  readonly acceptanceTrust?: AcceptanceTrust;
  readonly acceptanceManifest?: AcceptanceManifest;
  /** Opaque host authority; created once by an adapter and never serialized. */
  readonly hostAcceptanceContext?: HostAcceptanceContextResult;
  readonly acceptanceVerifierVersion?: string;
  readonly acceptanceHarnessIdentity?: string;
  readonly uncoveredRequirements?: readonly string[];
  readonly ticketKey: string;
  /** Per-ticket cap. The variance alarm of cost-critique §2.10. */
  readonly budgetCapTokens: number;
  /** Per-ticket dollar cap (D-budget): aborts work, does not bound spend. */
  readonly maxBudgetUsd?: number;
  /** Started fixer invocations, including cancelled or failed calls. Capped at 3. */
  readonly maxFixCalls?: number;
  readonly callEstimates?: Partial<Record<CallKind, number>>;
  /**
   * TICKET-CALIBRATION §3a: at most 2 PR-comment rework rounds, "a config, not a
   * constant". Past the cap the ticket escalates on the PR rather than thrashing.
   * Its §3b sibling, the QE cycle cap, is deliberately NOT here — see `QE_CYCLE_CAP`.
   */
  readonly prReworkRoundCap?: number;
  /** The gates G8 runs. Exit codes, not opinions. */
  readonly gates?: readonly GateName[];
  /**
   * The brief template's boilerplate for the two mandatory-bespoke fields. When
   * supplied, a rendered brief whose fields match it is rejected
   * (TICKET-CALIBRATION §9 lever 4 guardrail).
   */
  readonly briefBoilerplate?: { readonly failureModeIFear: string; readonly whatNotToTouch: string };
  readonly branch?: string;
  readonly prTitle?: string;
  /** B3-minimal: stop after verify + evidence, before review/refute/judgment. */
  readonly stopAfterEvidence?: boolean;
}

export interface ResolvedDriverConfig {
  readonly acceptanceTrust: AcceptanceTrust | null;
  readonly acceptanceManifest: AcceptanceManifest | null;
  readonly hostAcceptanceContext: HostAcceptanceContextResult | null;
  readonly acceptanceVerifierVersion: string | null;
  readonly acceptanceHarnessIdentity: string | null;
  readonly uncoveredRequirements: readonly string[];
  readonly ticketKey: string;
  readonly budgetCapTokens: number;
  readonly maxBudgetUsd: number;
  readonly maxFixCalls: number;
  readonly callEstimates: Readonly<Record<CallKind, number>>;
  readonly prReworkRoundCap: number;
  readonly gates: readonly GateName[];
  readonly briefBoilerplate: { readonly failureModeIFear: string; readonly whatNotToTouch: string } | null;
  readonly branch: string;
  readonly prTitle: string;
  readonly stopAfterEvidence: boolean;
}

const KNOWN_KEYS: ReadonlySet<string> = new Set([
  'acceptanceTrust',
  'acceptanceManifest',
  'hostAcceptanceContext',
  'acceptanceVerifierVersion',
  'acceptanceHarnessIdentity',
  'uncoveredRequirements',
  'ticketKey',
  'budgetCapTokens',
  'maxBudgetUsd',
  'maxFixCalls',
  'callEstimates',
  'prReworkRoundCap',
  'gates',
  'briefBoilerplate',
  'branch',
  'prTitle',
  'stopAfterEvidence',
]);

/**
 * Config is a closed set.
 *
 * An unrecognised key is rejected rather than ignored. That matters for one
 * property in particular: there is no way to disable stop-the-line, and a
 * caller reaching for `{ continueOnFalsePass: true }` must be told the key does
 * nothing rather than be left believing it took effect. Silently ignoring
 * unknown keys is how a safety property becomes a setting people think they
 * have.
 */
export function resolveDriverConfig(config: DriverConfig): ResolvedDriverConfig {
  const unknown = Object.keys(config).filter((k) => !KNOWN_KEYS.has(k));
  if (unknown.length > 0) throw new UnknownConfigKeyError(unknown.sort());

  if (typeof config.ticketKey !== 'string' || config.ticketKey.trim().length === 0) {
    throw new InvalidConfigError('ticketKey must be a non-empty string');
  }
  if (!Number.isFinite(config.budgetCapTokens) || config.budgetCapTokens <= 0) {
    throw new InvalidConfigError(`budgetCapTokens must be a positive finite number, got ${String(config.budgetCapTokens)}`);
  }
  const maxBudgetUsd = config.maxBudgetUsd ?? DEFAULT_MAX_BUDGET_USD;
  if (!Number.isFinite(maxBudgetUsd) || maxBudgetUsd <= 0) {
    throw new InvalidConfigError(`maxBudgetUsd must be a positive finite number, got ${String(config.maxBudgetUsd)}`);
  }
  const maxFixCalls = config.maxFixCalls ?? DEFAULT_MAX_FIX_CALLS;
  if (!Number.isInteger(maxFixCalls) || maxFixCalls < 1 || maxFixCalls > ITERATION_CAP) {
    throw new InvalidConfigError(
      `maxFixCalls must be an integer from 1 through ${ITERATION_CAP}, got ${String(config.maxFixCalls)}`,
    );
  }

  // A cap of 0 is legal and means "no rework round at all — the first comment
  // escalates". A fractional or negative one is not: the counter it bounds is a
  // count of rounds, and `rounds >= 2.5` would silently allow a third round.
  const prCap = config.prReworkRoundCap ?? DEFAULT_PR_REWORK_ROUND_CAP;
  if (!Number.isInteger(prCap) || prCap < 0) {
    throw new InvalidConfigError(`prReworkRoundCap must be a non-negative integer, got ${String(config.prReworkRoundCap)}`);
  }

  const estimates: Record<CallKind, number> = { ...DEFAULT_CALL_ESTIMATES };
  const supplied = config.callEstimates;
  if (supplied !== undefined) {
    for (const [k, v] of Object.entries(supplied)) {
      if (!CALL_KINDS.includes(k as CallKind)) {
        throw new InvalidConfigError(`callEstimates has an unknown call kind '${k}'`);
      }
      if (v === undefined) continue;
      if (!Number.isFinite(v) || v <= 0) {
        throw new InvalidConfigError(`callEstimates.${k} must be a positive finite number, got ${String(v)}`);
      }
      estimates[k as CallKind] = v;
    }
  }

  if (config.stopAfterEvidence !== undefined && typeof config.stopAfterEvidence !== 'boolean') {
    throw new InvalidConfigError(`stopAfterEvidence must be a boolean, got ${String(config.stopAfterEvidence)}`);
  }

  if (config.uncoveredRequirements !== undefined && (!Array.isArray(config.uncoveredRequirements) || config.uncoveredRequirements.some(q => typeof q !== 'string' || q.trim() === ''))) {
    throw new InvalidConfigError('uncoveredRequirements must contain non-empty outcome quotes');
  }
  // This is intentionally retained by reference. The acceptance package brands
  // host results with a runtime WeakSet, so cloning, freezing again, or storing
  // it in a checkpoint turns a trusted context into an explicit forgery.
  const hostAcceptanceContext = config.hostAcceptanceContext ?? null;
  // A successful host result provides the same semantic contract that the
  // checkpoint has always persisted. We record those values, never the opaque
  // result itself, so a resumed process must rebuild equivalent host authority.
  const host = getTrustedAcceptanceContext(hostAcceptanceContext);
  const suppliedManifest = config.acceptanceManifest === undefined ? null : freezeAcceptanceManifest(config.acceptanceManifest);
  const acceptanceManifest = suppliedManifest ?? host?.manifest ?? null;
  if (suppliedManifest && host && acceptanceManifestId(suppliedManifest) !== host.manifestId) throw new InvalidConfigError('host acceptance context manifest differs from driver manifest');
  if (acceptanceManifest && acceptanceManifest.ticketKey !== config.ticketKey) throw new InvalidConfigError('acceptance manifest ticketKey differs from driver ticketKey');
  const acceptanceVerifierVersion = config.acceptanceVerifierVersion ?? host?.verifierVersion ?? null;
  if (host && config.acceptanceVerifierVersion !== undefined && config.acceptanceVerifierVersion !== host.verifierVersion) throw new InvalidConfigError('host acceptance context verifier differs from driver verifier pin');
  if (acceptanceManifest && !hostAcceptanceContext && (typeof acceptanceVerifierVersion !== 'string' || acceptanceVerifierVersion.trim() === '')) throw new InvalidConfigError('manifest mode requires a pre-fixer acceptanceVerifierVersion pin');
  const acceptanceHarnessIdentity = config.acceptanceHarnessIdentity ?? host?.acceptancePolicyHash ?? null;
  if (host && config.acceptanceHarnessIdentity !== undefined && config.acceptanceHarnessIdentity !== host.acceptancePolicyHash) throw new InvalidConfigError('host acceptance context policy differs from driver policy pin');
  if (acceptanceManifest && !hostAcceptanceContext && (typeof acceptanceHarnessIdentity !== 'string' || acceptanceHarnessIdentity.trim() === '')) throw new InvalidConfigError('manifest mode requires a pre-fixer acceptanceHarnessIdentity pin');
  const suppliedTrust = config.acceptanceTrust === undefined ? null : freezeAcceptanceTrust(config.acceptanceTrust);
  const acceptanceTrust = suppliedTrust ?? host?.trust ?? null;
  if (suppliedTrust && host && JSON.stringify(suppliedTrust) !== JSON.stringify(host.trust)) throw new InvalidConfigError('host acceptance context trust differs from driver trust pin');
  if (acceptanceTrust?.expectedAcceptancePolicyHash !== undefined && acceptanceTrust.expectedAcceptancePolicyHash !== acceptanceHarnessIdentity) throw new InvalidConfigError('trusted evidence policy differs from the pre-fixer acceptanceHarnessIdentity pin');
  return {
    acceptanceTrust,
    acceptanceVerifierVersion,
    acceptanceHarnessIdentity,
    acceptanceManifest,
    hostAcceptanceContext,
    uncoveredRequirements: Object.freeze([...(config.uncoveredRequirements ?? [])]),
    ticketKey: config.ticketKey,
    budgetCapTokens: config.budgetCapTokens,
    maxBudgetUsd,
    maxFixCalls,
    callEstimates: estimates,
    prReworkRoundCap: prCap,
    gates: config.gates ?? ['build', 'typecheck', 'test'],
    briefBoilerplate: config.briefBoilerplate ?? null,
    branch: config.branch ?? `wcag-bot/${config.ticketKey}`,
    prTitle: config.prTitle ?? `${config.ticketKey} — accessibility fix`,
    stopAfterEvidence: config.stopAfterEvidence ?? false,
  };
}
