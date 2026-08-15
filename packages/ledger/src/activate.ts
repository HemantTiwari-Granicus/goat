/**
 * Activation: `--ledger <dir>` or `WCAG_BOT_LEDGER`. Absent means off.
 * Never defaulted on. Six fields in this repo have defaulted to the wrong side.
 */
import { resolve } from 'node:path';
import { buildLedgerRecord, type BuildRecordOptions, type RunSnapshot } from './record.js';
import { createLedgerWriter, sanitiseTargetRepo } from './writer.js';

export type LedgerActivation =
  | {
      readonly enabled: false;
      /**
       * Set by a CALLER (never by this module) when activation was attempted
       * and refused — a stray `WCAG_BOT_LEDGER` with no target repo, say. A
       * ledger configuration problem must degrade to "off, and here is why",
       * never to blocking the run it was never allowed to gate (F7 /
       * LEARNING.md §0).
       */
      readonly misconfigured?: string;
    }
  | {
      readonly enabled: true;
      readonly rootDir: string;
      readonly targetRepo: string;
      readonly source: 'flag' | 'env';
    };

/**
 * Values that mean "the ledger is explicitly off", case-insensitively.
 * An operator's stated intent must never be inverted by an ambient
 * `WCAG_BOT_LEDGER` they may not even know is set (F8).
 */
const OFF_VALUES = new Set(['false', '0', 'off', 'no']);

export function isExplicitLedgerOff(value: string | undefined): boolean {
  return value !== undefined && OFF_VALUES.has(value.trim().toLowerCase());
}

export interface ResolveLedgerOptions {
  /** Value of `--ledger`, when present. */
  readonly flag?: string;
  /** Value of `--target-repo`, when present. */
  readonly targetRepoFlag?: string;
  readonly env?: NodeJS.ProcessEnv;
  /** Optional per-input override (e.g. from the run JSON). */
  readonly targetRepoInput?: string;
}

/**
 * Resolve whether the ledger is on. Flag wins over env. Target repo is required
 * when enabled (per-tenant namespace inside the store).
 */
export function resolveLedgerActivation(opts: ResolveLedgerOptions): LedgerActivation {
  const env = opts.env ?? process.env;
  const flag = opts.flag?.trim();
  const envDir = env['WCAG_BOT_LEDGER']?.trim();

  // An explicit off wins over the environment, full stop — never falls
  // through to WCAG_BOT_LEDGER (F8). Checked before anything else so a
  // caller's stated "no" cannot be second-guessed by an ambient var.
  if (isExplicitLedgerOff(flag)) return { enabled: false };

  let root: string | undefined;
  let source: 'flag' | 'env' | undefined;
  if (flag && flag !== 'true') {
    root = flag;
    source = 'flag';
  } else if (flag === 'true') {
    // `--ledger` with no path was parsed as 'true'; refuse rather than guess.
    throw new Error('--ledger requires a directory path (or set WCAG_BOT_LEDGER)');
  } else if (envDir) {
    root = envDir;
    source = 'env';
  }

  if (!root || !source) return { enabled: false };

  const targetRaw =
    opts.targetRepoFlag?.trim() ||
    opts.targetRepoInput?.trim() ||
    env['WCAG_BOT_TARGET_REPO']?.trim();
  if (!targetRaw) {
    throw new Error(
      'ledger is on but no target repo was named. Pass --target-repo <slug> or set ' +
        'WCAG_BOT_TARGET_REPO. Records are namespaced per target so patches cannot leak across tenants.',
    );
  }

  return {
    enabled: true,
    rootDir: resolve(root),
    targetRepo: sanitiseTargetRepo(targetRaw),
    source,
  };
}

export function ledgerStatusLine(activation: LedgerActivation): string {
  return activation.enabled
    ? `ledger: on (${activation.targetRepo} → ${activation.rootDir})`
    : 'ledger: off';
}

/** What a run's ledger write(s) actually did. Always the truth, never a guess. */
export interface LedgerTally {
  readonly written: number;
  readonly failed: number;
  readonly lastReason?: string;
}

/**
 * The line a caller prints AFTER the run, never before (F3).
 *
 * `ledgerStatusLine` above is unchanged and still describes activation alone
 * — it is what let a caller print "ledger: on" from configuration and then
 * silently drop every write failure, so `$?`/the JSON payload read success
 * with zero rows actually written. This is the line that replaces it at the
 * point a caller reports the run: it can only say "on" once a write is known
 * to have happened.
 */
export function ledgerOutcomeLine(activation: LedgerActivation, tally: LedgerTally): string {
  if (!activation.enabled) {
    return activation.misconfigured ? `ledger: off (misconfigured: ${activation.misconfigured})` : 'ledger: off';
  }
  const where = `${activation.targetRepo} → ${activation.rootDir}`;
  // Named so a caller who set no ledger flag can see an ambient
  // WCAG_BOT_LEDGER is what turned this on (F7's second half).
  const envNote = activation.source === 'env' ? ' [source: env]' : '';
  const total = tally.written + tally.failed;

  if (tally.failed > 0) {
    // Must NEVER contain the substring "ledger: on" — a write failure read as
    // "ledger: on" with the reason discarded is exactly F3.
    const reasonNote = tally.lastReason ? `: ${tally.lastReason}` : '';
    return (
      `ledger: FAILED — ${tally.written} of ${total} record(s) written to ` +
      `${activation.rootDir} (${activation.targetRepo})${envNote}${reasonNote}`
    );
  }
  if (tally.written > 0) {
    return `ledger: on (${where})${envNote} — ${tally.written} record(s) written`;
  }
  // F10's shape: the run ended before the ledger step ever ran (an
  // escalation before step 12, or the pipeline itself unavailable). This
  // must not read as success — "on" with nothing written is the same
  // laundering as the FAILED case, just without an error to blame.
  return `ledger: no record (${where})${envNote} — the run ended before the ledger step`;
}

/**
 * Build the `deps.ledger` sink the runner calls once per completed run.
 * Write failures are returned, never thrown through to verification.
 */
export function createLedgerSink(opts: {
  readonly rootDir: string;
  readonly targetRepo: string;
  readonly componentPath?: string | null;
  readonly node?: BuildRecordOptions['node'];
  readonly now?: () => Date;
}): {
  readonly writer: ReturnType<typeof createLedgerWriter>;
  readonly sink: (snapshot: RunSnapshot) => Promise<{ ok: true; path: string } | { ok: false; reason: string }>;
} {
  const writer = createLedgerWriter({
    rootDir: opts.rootDir,
    targetRepo: opts.targetRepo,
  });

  return {
    writer,
    sink: async (snapshot) => {
      try {
        const record = buildLedgerRecord({
          snapshot,
          ...(opts.componentPath !== undefined ? { componentPath: opts.componentPath } : {}),
          ...(opts.node !== undefined ? { node: opts.node } : {}),
          ...(opts.now !== undefined ? { now: opts.now } : {}),
        });
        await writer.append(record);
        return { ok: true, path: writer.recordsPath };
      } catch (err) {
        return {
          ok: false,
          reason: err instanceof Error ? err.message : String(err),
        };
      }
    },
  };
}
