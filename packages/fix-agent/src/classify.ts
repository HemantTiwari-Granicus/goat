/**
 * Live classification: the same `createCursorInvoker` the fix path uses, with
 * every protection that path already had and the classify shell-pipe lacked.
 *
 * `--mode ask` (read-only), process-group SIGTERM→SIGKILL, settle-on-exit, an
 * explicit timeout, and an empty scratch cwd asserted empty before and after.
 * Ticket prose stays behind `<<<TICKET` / `TICKET` via `buildClassificationRequest`.
 *
 * The retry budget is the in-process `ClassificationSession` — one store for the
 * whole run, so exhausting it refuses rather than spawning a fresh CLI process
 * with a fresh budget (the headless pipe gap).
 */
import { tmpdir } from 'node:os';
import {
  ClassificationSession,
  MAX_ATTEMPTS,
  buildClassificationRequest,
  type Prediction,
  type SessionOutcome,
} from '@wcag-bot/inference';
import { createCursorInvoker, resolveCursorBinary } from './cursor.js';
import { CLASSIFY_SCRATCH_PREFIX, invokeInEmptyScratch, type ScratchInvokeFailure } from './scratch.js';
import {
  DEFAULT_MODEL_TIMEOUT_MS,
  type ModelInvoker,
} from './types.js';

export interface LiveClassifyInput {
  readonly ticketKey: string;
  /** Verbatim ticket text. Fenced as data before it reaches the model. */
  readonly ticketText: string;
}

export interface LiveClassifyConfig {
  /** Defaults to `createCursorInvoker` — the only spawn seam. Injected by tests. */
  readonly invoke?: ModelInvoker;
  /** Defaults to `$WCAG_BOT_CURSOR_BIN`, then `cursor-agent`. */
  readonly binary?: string;
  /** Defaults to `DEFAULT_MODEL_TIMEOUT_MS` (300 s). */
  readonly timeoutMs?: number;
  /** Where scratch cwds are created. Defaults to `os.tmpdir()`. */
  readonly scratchRoot?: string;
}

export type LiveClassifyAccepted = {
  readonly status: 'accepted';
  readonly prediction: Prediction;
  readonly attemptsUsed: number;
};

export type LiveClassifyEscalated = {
  readonly status: 'escalate';
  readonly prediction?: Prediction;
  readonly reason: string;
  readonly attemptsUsed: number;
  readonly refusal?: SessionOutcome['refusal'];
};

export type LiveClassifyModelFailed = ScratchInvokeFailure & {
  readonly status: 'model-failed';
  readonly attemptsUsed: number;
};

export type LiveClassifyResult = LiveClassifyAccepted | LiveClassifyEscalated | LiveClassifyModelFailed;

/**
 * Classify one ticket by invoking the host model in-process.
 *
 * Same catalogue validation and abstention rules as `wcag classify --answer`;
 * the only change is *how* the answer is obtained.
 */
export async function classifyLive(
  input: LiveClassifyInput,
  config: LiveClassifyConfig = {},
): Promise<LiveClassifyResult> {
  const ticketKey = input.ticketKey.trim();
  if (ticketKey === '') {
    return {
      status: 'escalate',
      reason:
        'ticketKey is required and must not be empty — the retry budget is per ticket, ' +
        'so an unnamed ticket has no budget to keep',
      attemptsUsed: 0,
    };
  }
  if (input.ticketText.trim() === '') {
    return {
      status: 'escalate',
      reason:
        'ticket text is required for --live classification. Without it there is nothing to ' +
        'fence as data, and the model would be classifying an empty string.',
      attemptsUsed: 0,
    };
  }

  const binary = resolveCursorBinary(config.binary);
  const invoke = config.invoke ?? createCursorInvoker({ binary });
  const timeoutMs = config.timeoutMs ?? DEFAULT_MODEL_TIMEOUT_MS;
  const scratchRoot = config.scratchRoot ?? tmpdir();

  const session = new ClassificationSession(ticketKey);
  let prompt = buildClassificationRequest(input.ticketText);

  // Bounded by MAX_ATTEMPTS inside ClassificationSession: only an unreadable
  // envelope buys a second turn, then escalate. The loop cannot run forever.
  for (let turn = 0; turn < MAX_ATTEMPTS + 1; turn++) {
    const invoked = await invokeInEmptyScratch(
      invoke,
      prompt,
      timeoutMs,
      scratchRoot,
      CLASSIFY_SCRATCH_PREFIX,
    );
    if (!invoked.ok) {
      return { status: 'model-failed', attemptsUsed: session.attempts, ...invoked };
    }

    const outcome = session.submit(invoked.reply);
    if (outcome.status === 'accepted') {
      return {
        status: 'accepted',
        prediction: outcome.prediction!,
        attemptsUsed: session.attempts,
      };
    }
    if (outcome.status === 'retry') {
      prompt =
        `${outcome.retryInstruction ?? ''}\n\n---\n\n${buildClassificationRequest(input.ticketText)}`;
      continue;
    }
    return {
      status: 'escalate',
      attemptsUsed: session.attempts,
      reason: outcome.reason ?? 'refused',
      ...(outcome.prediction ? { prediction: outcome.prediction } : {}),
      ...(outcome.refusal ? { refusal: outcome.refusal } : {}),
    };
  }

  return {
    status: 'escalate',
    attemptsUsed: session.attempts,
    reason: `classification of ${ticketKey} exhausted the attempt budget without a terminal outcome`,
  };
}

export { CLASSIFY_SCRATCH_PREFIX, invokeInEmptyScratch } from './scratch.js';
