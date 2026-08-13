/**
 * Activation: `--ledger <dir>` or `WCAG_BOT_LEDGER`. Absent means off.
 * Never defaulted on. Six fields in this repo have defaulted to the wrong side.
 */
import { resolve } from 'node:path';
import { buildLedgerRecord, type BuildRecordOptions, type RunSnapshot } from './record.js';
import { createLedgerWriter, sanitiseTargetRepo } from './writer.js';

export type LedgerActivation =
  | { readonly enabled: false }
  | {
      readonly enabled: true;
      readonly rootDir: string;
      readonly targetRepo: string;
      readonly source: 'flag' | 'env';
    };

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

  let root: string | undefined;
  let source: 'flag' | 'env' | undefined;
  if (flag && flag !== 'true' && flag !== 'false') {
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
        // Prefer structured facts on the snapshot (Decision B). opts.node is a
        // CLI override for fixtures that never opened a page.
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
