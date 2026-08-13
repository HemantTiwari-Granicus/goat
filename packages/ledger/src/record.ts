/**
 * Project a completed run into a ledger record.
 *
 * Accepts a structural snapshot (not a runner import) so this package stays off
 * the verification import graph. The CLI / MCP boundary builds the snapshot
 * from `RunResult` and injects the sink as `deps.ledger`.
 */
import { fingerprintFromEvidence } from './fingerprint.js';
import {
  assertSafeLedgerPath,
  type LedgerAttempt,
  type LedgerGateEvidence,
  type LedgerPatch,
  type LedgerRecord,
} from './types.js';

/** Minimal shape of the runner's RunResult; kept local on purpose. */
export interface RunSnapshot {
  readonly ticket: string;
  readonly compileKey: string | null;
  readonly specId: string | null;
  readonly outcome: {
    readonly kind: string;
    readonly baseline?: VerdictSnap;
    readonly fixed?: VerdictSnap;
    readonly vacuity?: VerdictSnap;
    readonly regression?: { readonly status?: string; readonly measured?: boolean };
    readonly patch?: {
      readonly files: readonly { readonly path: string; readonly linesChanged: number }[];
      readonly changes: readonly string[];
      readonly provenance?: string;
    };
    readonly attempted?: readonly LedgerAttempt[];
  };
  readonly steps?: readonly { readonly step: string; readonly detail?: string }[];
}

export interface VerdictSnap {
  readonly verdict: string;
  readonly assertions?: readonly {
    readonly id: string;
    readonly status: string;
    readonly actual?: unknown;
  }[];
}

export interface BuildRecordOptions {
  readonly snapshot: RunSnapshot;
  /** Repo-relative when known. */
  readonly componentPath?: string | null;
  /**
   * Optional structural hints when the baseline actuals are thin (no tag).
   * Values of attributes are ignored; only names matter.
   */
  readonly node?: {
    readonly tag?: string | null;
    readonly role?: string | null;
    readonly attributeNames?: readonly string[];
    readonly parentLandmark?: string | null;
    readonly snippet?: string | null;
  };
  readonly now?: () => Date;
}

export function buildLedgerRecord(opts: BuildRecordOptions): LedgerRecord {
  const { snapshot } = opts;
  const outcome = snapshot.outcome;
  const isReady = outcome.kind === 'PR-READY';
  const componentPath = normaliseComponentPath(opts.componentPath ?? null);

  const actuals = (outcome.baseline?.assertions ?? [])
    .map((a) => a.actual)
    .filter((a) => a !== undefined);

  const fingerprint = fingerprintFromEvidence({
    ...(opts.node ?? {}),
    actuals,
  });

  const patch = projectPatch(outcome.patch);
  const attempts = projectAttempts(outcome);
  const provenance = projectProvenance(outcome, attempts);

  return {
    ticket: snapshot.ticket,
    ruleKey: snapshot.compileKey,
    specHash: snapshot.specId,
    componentPath,
    fingerprint,
    outcome: isReady ? 'PR-READY' : 'ESCALATED',
    escalationCause: isReady ? null : outcome.kind,
    provenance,
    patch,
    gateEvidence: projectGates(outcome),
    attempts,
    recordedAt: (opts.now ?? (() => new Date()))().toISOString(),
  };
}

function normaliseComponentPath(path: string | null): string | null {
  if (path === null || path === undefined) return null;
  const trimmed = path.trim();
  if (!trimmed) return null;
  assertSafeLedgerPath(trimmed, 'componentPath');
  return trimmed.replace(/\\/g, '/');
}

function projectPatch(
  patch:
    | {
        readonly files: readonly { readonly path: string; readonly linesChanged: number }[];
        readonly changes: readonly string[];
      }
    | undefined,
): LedgerPatch | null {
  if (!patch) return null;
  for (const f of patch.files) assertSafeLedgerPath(f.path, 'patch.files.path');
  return {
    files: patch.files.map((f) => ({ path: f.path.replace(/\\/g, '/'), linesChanged: f.linesChanged })),
    summary: patch.changes.join('; '),
  };
}

function projectAttempts(outcome: RunSnapshot['outcome']): LedgerAttempt[] {
  if (outcome.attempted && outcome.attempted.length > 0) {
    return outcome.attempted.map((a) => ({
      provider: a.provider,
      outcome: a.outcome,
      detail: a.detail,
    }));
  }
  if (outcome.patch?.provenance) {
    return [
      {
        provider: outcome.patch.provenance,
        outcome: 'patch',
        detail: outcome.patch.changes.join('; ') || 'patch produced',
      },
    ];
  }
  return [];
}

function projectProvenance(
  outcome: RunSnapshot['outcome'],
  attempts: readonly LedgerAttempt[],
): string | null {
  if (outcome.patch?.provenance) return outcome.patch.provenance;
  if (attempts.length > 0) {
    const last = attempts[attempts.length - 1]!;
    return last.outcome === 'patch' ? last.provider : `${last.provider}:refused`;
  }
  return null;
}

function projectGates(outcome: RunSnapshot['outcome']): LedgerGateEvidence {
  const g5 =
    outcome.regression === undefined
      ? null
      : outcome.regression.measured === false
        ? 'unmeasured'
        : (outcome.regression.status ?? null);
  return {
    baseline: outcome.baseline?.verdict?.toLowerCase() ?? null,
    fixed: outcome.fixed?.verdict?.toLowerCase() ?? null,
    vacuity: outcome.vacuity?.verdict?.toLowerCase() ?? null,
    g5,
  };
}
