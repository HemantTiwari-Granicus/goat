/**
 * Project a completed run into a ledger record.
 *
 * Accepts a structural snapshot (not a runner import) so this package stays off
 * the verification import graph. The CLI / MCP boundary builds the snapshot
 * from `RunResult` and injects the sink as `deps.ledger`.
 */
import { fingerprintFromEvidence, fingerprintNode, type NodeFacts } from './fingerprint.js';
import {
  assertSafeLedgerPath,
  type LedgerAttempt,
  type LedgerGateEvidence,
  type LedgerHunk,
  type LedgerPatch,
  type LedgerRecord,
} from './types.js';

/** Minimal shape of the runner's RunResult; kept local on purpose. */
export interface RunSnapshot {
  readonly ticket: string;
  readonly compileKey: string | null;
  readonly specId: string | null;
  /**
   * Structured failing-node facts from step 5 (Decision B). Prefer this over
   * any prose/`actual` parsing. Absent → fingerprint falls back to opts.node,
   * then `unknown`.
   */
  readonly nodeFacts?: NodeFacts | null;
  readonly outcome: {
    readonly kind: string;
    readonly baseline?: VerdictSnap;
    readonly fixed?: VerdictSnap;
    readonly vacuity?: VerdictSnap;
    readonly regression?: { readonly status?: string; readonly measured?: boolean };
    readonly patch?: {
      readonly files: readonly SnapshotPatchFile[];
      readonly changes: readonly string[];
      readonly provenance?: string;
    };
    readonly attempted?: readonly LedgerAttempt[];
  };
  readonly steps?: readonly { readonly step: string; readonly detail?: string }[];
}

/** Patch file as carried on the runtime patch (codemod/model). Hunks preferred. */
export interface SnapshotPatchFile {
  readonly path: string;
  readonly linesChanged: number;
  readonly before?: string;
  readonly after?: string;
  readonly hunks?: readonly {
    readonly beforeStart: number;
    readonly afterStart: number;
    readonly beforeLines: readonly string[];
    readonly afterLines: readonly string[];
  }[];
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
   * Structured node facts when the snapshot did not carry them.
   * Values of attributes are ignored; only names matter.
   */
  readonly node?: Partial<NodeFacts> & {
    readonly tag?: string | null;
    readonly role?: string | null;
    readonly attributeNames?: readonly string[];
    readonly parentLandmark?: string | null;
  };
  readonly now?: () => Date;
}

export function buildLedgerRecord(opts: BuildRecordOptions): LedgerRecord {
  const { snapshot } = opts;
  const outcome = snapshot.outcome;
  const isReady = outcome.kind === 'PR-READY';
  const componentPath = normaliseComponentPath(opts.componentPath ?? null);

  const fingerprint = resolveFingerprint(snapshot, opts.node);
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

function resolveFingerprint(
  snapshot: RunSnapshot,
  node: BuildRecordOptions['node'],
): string {
  if (snapshot.nodeFacts) {
    return fingerprintNode(snapshot.nodeFacts);
  }
  if (node && (node.tag || node.role || (node.attributeNames?.length ?? 0) > 0 || node.parentLandmark)) {
    return fingerprintFromEvidence({
      tag: node.tag ?? null,
      role: node.role ?? null,
      attributeNames: node.attributeNames ?? [],
      parentLandmark: node.parentLandmark ?? null,
    });
  }
  // No structured facts: still emit a stable unknown fingerprint rather than
  // inventing identity from prose (Decision B). Class-tier recall will not match.
  return fingerprintNode({
    tag: 'unknown',
    role: null,
    attributeNames: [],
    parentLandmark: null,
  });
}

function normaliseComponentPath(path: string | null): string | null {
  if (path === null || path === undefined) return null;
  const trimmed = path.trim();
  if (!trimmed) return null;
  assertSafeLedgerPath(trimmed, 'componentPath');
  return trimmed.replace(/\\/g, '/');
}

/**
 * Project the runtime patch to the ledger shape: path + line count + minimal
 * hunks. Never whole files, never absolute paths (Decision C / LEARNING.md §2).
 */
function projectPatch(
  patch:
    | {
        readonly files: readonly SnapshotPatchFile[];
        readonly changes: readonly string[];
      }
    | undefined,
): LedgerPatch | null {
  if (!patch) return null;
  for (const f of patch.files) assertSafeLedgerPath(f.path, 'patch.files.path');
  return {
    files: patch.files.map((f) => ({
      path: f.path.replace(/\\/g, '/'),
      linesChanged: f.linesChanged,
      hunks: projectHunks(f),
    })),
    summary: patch.changes.join('; '),
  };
}

function projectHunks(file: SnapshotPatchFile): LedgerHunk[] {
  if (file.hunks && file.hunks.length > 0) {
    return file.hunks.map((h) => ({
      beforeStart: h.beforeStart,
      afterStart: h.afterStart,
      beforeLines: [...h.beforeLines],
      afterLines: [...h.afterLines],
    }));
  }
  // Fallback: if only full before/after text is present, store a single
  // synthetic hunk of the *changed* lines only — never the whole file when
  // the two sides share a long common prefix/suffix.
  if (typeof file.before === 'string' && typeof file.after === 'string' && file.before !== file.after) {
    return [minimalHunkFromTexts(file.before, file.after)];
  }
  return [];
}

/**
 * Build one hunk from whole-file before/after by trimming the shared prefix
 * and suffix line-by-line. Caps at 200 changed lines per side so a runaway
 * rewrite cannot bloat the ledger.
 */
function minimalHunkFromTexts(before: string, after: string): LedgerHunk {
  const MAX = 200;
  const b = before.split('\n');
  const a = after.split('\n');
  let start = 0;
  while (start < b.length && start < a.length && b[start] === a[start]) start += 1;
  let bEnd = b.length - 1;
  let aEnd = a.length - 1;
  while (bEnd >= start && aEnd >= start && b[bEnd] === a[aEnd]) {
    bEnd -= 1;
    aEnd -= 1;
  }
  const beforeLines = b.slice(start, bEnd + 1).slice(0, MAX);
  const afterLines = a.slice(start, aEnd + 1).slice(0, MAX);
  return {
    beforeStart: start + 1,
    afterStart: start + 1,
    beforeLines,
    afterLines,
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
