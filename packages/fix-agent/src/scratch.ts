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
import type { ModelInvoker, ModelInvokeResult } from './types.js';

/** Prefix of every classify scratch cwd, identifiable on sight next to the fix ones. */
export const CLASSIFY_SCRATCH_PREFIX = 'wcag-classify-';

export type ScratchInvokeFailure =
  | {
      readonly ok: false;
      readonly kind: 'scratch-not-empty-before';
      readonly reason: string;
      readonly evidence: readonly string[];
    }
  | {
      readonly ok: false;
      readonly kind: 'model-wrote-to-scratch';
      readonly reason: string;
      readonly evidence: readonly string[];
    }
  | {
      readonly ok: false;
      readonly kind: 'model-removed-scratch';
      readonly reason: string;
      readonly evidence: readonly string[];
    }
  | {
      readonly ok: false;
      readonly kind: 'invoke-failed';
      readonly result: Extract<ModelInvokeResult, { ok: false }>;
    };

export type ScratchInvokeResult =
  | { readonly ok: true; readonly reply: string; readonly cwd: string }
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
      };
    }

    const result = await invoke({ prompt, cwd, timeoutMs });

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
      };
    }

    if (!result.ok) return { ok: false, kind: 'invoke-failed', result };
    // **`result.telemetry` is dropped here, knowingly.** This is the third of
    // the three `invoke(` sites in this package — the classify path — and the
    // only one outside a telemetry accumulator. The seam measures it
    // (`createCursorInvoker` publishes usage off the JSON envelope); nothing
    // downstream can carry it, because the runner's `Classifier` contract
    // returns `{ok, classification}` with no accounting field and that contract
    // is frozen for this round.
    //
    // What must NOT happen is the loss going unstated: `runTicket` records step
    // 1 as an explicit unmeasured segment whenever a classifier is injected, so
    // a run that classified with a model reports its totals as INCOMPLETE with
    // this call named — never as a confident zero. Closing the gap for real
    // means widening `ClassifierResult`, which is a contract change and belongs
    // with the packages that implement it.
    return { ok: true, reply: result.reply ?? result.stdout, cwd };
  } finally {
    await rm(cwd, { recursive: true, force: true });
  }
}
