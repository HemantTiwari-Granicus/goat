/**
 * Replay fall-through (LEARNING.md §3c).
 *
 * If a `replay:` candidate fails any post-apply gate, re-run as if no memory
 * existed. Ledger-blind: inspects only `patch.provenance` strings the runner
 * already carried — never imports `@wcag-bot/ledger`.
 */
import { runTicket } from './run.js';
import type {
  Escalation,
  FixRequest,
  Fixer,
  Patch,
  RunResult,
  RunTicketDeps,
  RunTicketInput,
} from './types.js';

export const REPLAY_PROVENANCE_PREFIX = 'replay:';

const POST_APPLY_FAILURES: ReadonlySet<string> = new Set([
  'FIX-DID-NOT-VERIFY',
  'VACUOUS-PASS',
  'REGRESSION-DETECTED',
  'REGRESSION-NOT-MEASURED',
  'OUT-OF-SCOPE',
  'PATCH-NOT-APPLIED',
  'NO-PATCH-APPLIER',
  'REVERT-FAILED',
  'REAPPLY-NOT-OBSERVED',
  'SUBSTRATE-LEFT-REVERTED',
]);

export function isReplayPatch(patch: Patch | undefined): boolean {
  return typeof patch?.provenance === 'string' && patch.provenance.startsWith(REPLAY_PROVENANCE_PREFIX);
}

function patchFromOutcome(result: RunResult): Patch | undefined {
  const o = result.outcome;
  if (o.kind === 'PR-READY') return o.patch;
  if ('patch' in o && o.patch) return o.patch as Patch;
  return undefined;
}

/** True when this FixRequest must not offer a replay candidate. */
export function shouldSkipReplay(req: FixRequest): boolean {
  const skip = req.skipProvenancePrefixes ?? [];
  return skip.some((p) => p === REPLAY_PROVENANCE_PREFIX || p.startsWith(REPLAY_PROVENANCE_PREFIX));
}

/**
 * Run the ticket; on a post-apply failure of a replay patch, best-effort
 * revert and re-run with `skipProvenancePrefixes: ['replay:']`.
 */
export async function runTicketWithReplayFallthrough(
  input: RunTicketInput,
  deps: RunTicketDeps,
): Promise<RunResult> {
  const first = await runTicket(input, deps);
  if (first.outcome.kind === 'PR-READY') return first;

  const esc = first.outcome as Escalation;
  if (!POST_APPLY_FAILURES.has(esc.kind)) return first;

  const failedPatch = patchFromOutcome(first);
  if (!isReplayPatch(failedPatch)) return first;

  if (failedPatch && deps.revertPatch && 'baseline' in esc && esc.baseline) {
    try {
      const scope = input.scope ?? {
        allowedWritePaths: ['containers/**', 'src/**'],
        maxFilesChanged: 20,
        maxLinesChanged: 500,
      };
      const req = {
        ticket: input.ticket,
        spec: { scope } as FixRequest['spec'],
        compileKey: first.compileKey ?? '',
        params: {},
        baseline: esc.baseline,
        ...(input.fixHint !== undefined ? { hint: input.fixHint } : {}),
        skipProvenancePrefixes: [REPLAY_PROVENANCE_PREFIX],
      } as FixRequest;
      await deps.revertPatch(failedPatch, req);
    } catch {
      // Proceed; the memory-free retry still has to be offered.
    }
  }

  const skipped: Fixer = async (req) =>
    deps.fix({
      ...req,
      skipProvenancePrefixes: [...(req.skipProvenancePrefixes ?? []), REPLAY_PROVENANCE_PREFIX],
    });

  return runTicket(input, { ...deps, fix: skipped });
}
