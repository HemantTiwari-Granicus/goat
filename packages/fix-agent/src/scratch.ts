/**
 * Empty-scratch cwd around a model invocation.
 *
 * Shared by the fix path and the live classify path. The cwd is the enforcement,
 * not the instruction: the model is spawned in a directory it has never seen,
 * asserted empty before the call (so a polluted scratch root cannot masquerade
 * as "the model wrote nothing") and asserted empty afterwards (so a write is
 * visible). Never the bot's checkout, never the repo under repair.
 */
import { mkdtemp, readdir, rm } from 'node:fs/promises';
import { join } from 'node:path';
import {
  unavailableInvocationTelemetry,
  type ModelInvocationTelemetry,
  type ModelInvoker,
  type ModelInvokeResult,
} from './types.js';

/** Prefix of every classify scratch cwd, identifiable on sight next to the fix ones. */
export const CLASSIFY_SCRATCH_PREFIX = 'wcag-classify-';

/**
 * What every arm of `ScratchInvokeResult` carries.
 *
 * **`null` is a real value and it means "the model was never invoked"** — the
 * scratch was dirty before the call, so nothing was spent. It is not "we did
 * not look": an invoker that ran and published nothing gets
 * `unavailableInvocationTelemetry`, which totals as INCOMPLETE. Required on
 * every arm, and required on the failure arms too, because a spawn that died
 * after the model answered still spent the tokens it answered with. Same
 * three-way split, spelled the same way, as `ProviderProbeResult.invocation`.
 */
type ScratchTelemetry = { readonly telemetry: ModelInvocationTelemetry | null };

/** Attached when the invoker itself published nothing about a call it made. */
export const INVOKER_PUBLISHED_NO_TELEMETRY =
  'the invoker published no telemetry for this model call, so its usage is unaccounted';

export type ScratchInvokeFailure =
  | ({
      readonly ok: false;
      readonly kind: 'scratch-not-empty-before';
      readonly reason: string;
      readonly evidence: readonly string[];
    } & ScratchTelemetry)
  | ({
      readonly ok: false;
      readonly kind: 'model-wrote-to-scratch';
      readonly reason: string;
      readonly evidence: readonly string[];
    } & ScratchTelemetry)
  | ({
      readonly ok: false;
      readonly kind: 'model-removed-scratch';
      readonly reason: string;
      readonly evidence: readonly string[];
    } & ScratchTelemetry)
  | ({
      readonly ok: false;
      readonly kind: 'invoke-failed';
      readonly result: Extract<ModelInvokeResult, { ok: false }>;
    } & ScratchTelemetry);

export type ScratchInvokeResult =
  | ({ readonly ok: true; readonly reply: string; readonly cwd: string } & ScratchTelemetry)
  | ScratchInvokeFailure;

/**
 * One model call in a fresh empty directory that is thrown away afterwards.
 *
 * `prefix` defaults to the classify prefix; the fix provider keeps its own
 * `wcag-fix-agent-` prefix so a stray directory still names which path made it.
 */
export async function invokeInEmptyScratch(
  invoke: ModelInvoker,
  prompt: string,
  timeoutMs: number,
  scratchRoot: string,
  prefix: string = CLASSIFY_SCRATCH_PREFIX,
): Promise<ScratchInvokeResult> {
  const cwd = await mkdtemp(join(scratchRoot, prefix));
  try {
    const before = (await readdir(cwd)).sort();
    if (before.length > 0) {
      return {
        ok: false,
        kind: 'scratch-not-empty-before',
        reason:
          `scratch working directory was not empty before the model ran (${before.length} ` +
          `entr${before.length === 1 ? 'y' : 'ies'}). Refusing rather than attributing a ` +
          `pre-existing file to the model, or worse, treating a polluted cwd as clean.`,
        evidence: before.map((name) => `pre-existing: ${name}`),
        // The refusal happens above `invoke`, so no model ran and there is
        // nothing to account for. The only place in this function where `null`
        // is the honest answer.
        telemetry: null,
      };
    }

    const result = await invoke({ prompt, cwd, timeoutMs });
    // From here on a call was made. Whether it was accounted is the invoker's
    // answer, and silence is `unavailable` rather than zero.
    const telemetry =
      result.telemetry ?? unavailableInvocationTelemetry(INVOKER_PUBLISHED_NO_TELEMETRY);

    let left: readonly string[];
    try {
      left = (await readdir(cwd)).sort();
    } catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      return {
        ok: false,
        kind: 'model-removed-scratch',
        reason:
          `the model removed its own scratch working directory. Classification produces a key ` +
          `as DATA and must not touch the filesystem; a model that deleted a directory may have ` +
          `deleted more than this one, so the reply is discarded unread.`,
        evidence: [`scratch directory gone: ${cwd}`],
        telemetry,
      };
    }
    if (left.length > 0) {
      return {
        ok: false,
        kind: 'model-wrote-to-scratch',
        reason:
          `the model wrote ${left.length} entr${left.length === 1 ? 'y' : 'ies'} into its scratch ` +
          `working directory. Classification produces a key as DATA; a model that touched the ` +
          `filesystem may have touched more than this directory, so the reply is discarded unread.`,
        evidence: left.map((name) => `scratch entry: ${name}`),
        telemetry,
      };
    }

    if (!result.ok) return { ok: false, kind: 'invoke-failed', result, telemetry };
    // `result.telemetry` is carried out, not dropped. It used to be discarded
    // here — the seam measured it (`createCursorInvoker` publishes usage off
    // the JSON envelope) and nothing downstream could hold it, because
    // `ClassifierResult` had no accounting field. It has one now, so what the
    // invoker published reaches `runTicket`'s totals through
    // `classifyLive`'s `accounting`, and a run that classified with a model can
    // report a citable dollar instead of a standing INCOMPLETE.
    return { ok: true, reply: result.reply ?? result.stdout, cwd, telemetry };
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}
