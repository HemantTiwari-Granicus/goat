/**
 * The pluggable seam — and what is deliberately NOT behind it.
 *
 * There is no API client here, now or later. The bot ships as an MCP server
 * inside Claude Code and Cursor with **no credentials of its own**, so the
 * classification step is performed by the host's model — the agent already in
 * the editor. MCP *sampling* is out (unimplemented in both hosts and deprecated
 * in the current spec revision) and *elicitation* is out too (it asks the
 * HUMAN, not the model, and Cursor does not support it). What remains is
 * host-as-classifier over ordinary tool calls, which behaves identically in
 * both hosts.
 *
 * So the production path is two tool calls and no client at all:
 *
 *   1. the host calls a tool that returns `classifierPromptPayload()`;
 *   2. the host's model answers with a key;
 *   3. the host calls a second tool with that answer, which goes through
 *      `ClassificationSession` before anything downstream sees it.
 *
 * `InferenceClient` exists for the arms that CAN do a round trip in one call —
 * the deterministic baseline, and the isolated-subagent measurement arm — so
 * both can be driven by one runner and scored on one namespace. It carries no
 * transport code, no credentials and no network.
 */
import { CATALOGUE, listKeys, type CatalogueEntry, type CompileKey } from './catalogue.js';
import { CLASSIFIER_PROMPT, buildClassificationRequest } from './prompt.js';
import {
  ClassificationSession,
  MAX_ATTEMPTS,
  refusalPrediction,
  validateAnswer,
  type Prediction,
} from './validate.js';

export interface InferenceRequest {
  readonly ticketKey: string;
  /**
   * The ticket text exactly as the condition supplies it. PHASE3 §2 runs every
   * measurement twice — `full` (verbatim, Technical Requirements block
   * included) and `prose` (block stripped) — so the text arrives pre-prepared
   * and this layer never edits it.
   */
  readonly text: string;
}

export interface InferenceClient {
  /** Arm name, recorded alongside the predictions. */
  readonly name: string;
  classify(req: InferenceRequest): Promise<Prediction>;
}

/* ------------------------------------------------------------------------- *
 * The production shape: two tool calls, no client
 * ------------------------------------------------------------------------- */

export interface ClassifierPromptPayload {
  /** The full prompt text. Self-contained; the host already holds the ticket. */
  readonly prompt: string;
  /** The same namespace, structured, for a host that would rather render it itself. */
  readonly keys: readonly CompileKey[];
  readonly catalogue: readonly CatalogueEntry[];
  /** How many answers this server will read for one ticket. */
  readonly maxAttempts: number;
}

/**
 * What the first MCP tool returns to the host model.
 *
 * Note what is NOT here: a JSON-Schema `enum` of the valid keys on the second
 * tool's input. The host does not validate a tool call against the schema before
 * it reaches this server, so an enum biases the model and enforces nothing —
 * and an enum of 30 valid keys structurally cannot express "none of these
 * apply". The three `abstain:*` keys are in this list precisely so it can.
 */
export function classifierPromptPayload(): ClassifierPromptPayload {
  return { prompt: CLASSIFIER_PROMPT, keys: listKeys(), catalogue: CATALOGUE, maxAttempts: MAX_ATTEMPTS };
}

/**
 * What the second MCP tool does with the host model's answer.
 *
 * Kept as a plain function so the MCP plumbing — which another track is still
 * settling — can call it under any wiring. The session is supplied by the
 * caller because the budget is per-ticket and has to survive across tool calls;
 * a fresh session per call would silently give the model unlimited attempts.
 */
export function acceptClassification(
  session: ClassificationSession,
  answer: unknown,
): ReturnType<ClassificationSession['submit']> {
  return session.submit(answer);
}

export { ClassificationSession, MAX_ATTEMPTS };

/* ------------------------------------------------------------------------- *
 * The measurement seam
 * ------------------------------------------------------------------------- */

/**
 * Deliver a prompt to a model and return its raw reply.
 *
 * Supplied by the caller. In the measurement arm this is an isolated subagent
 * given only the prompt and one ticket's text — PHASE3 §6's "real measurement
 * of whether a model can derive the key from prose", explicitly not the
 * production path. Nothing in this package implements one.
 */
export type AskModel = (prompt: string) => Promise<string>;

/**
 * Wrap an `AskModel` as an `InferenceClient`, with the same budget and the same
 * validator the production path uses.
 *
 * The retry is the one from `validate.ts` and behaves identically: only an
 * unreadable envelope is re-asked, at most once, with text that does not
 * restate the key list. A rejected KEY is never re-asked.
 */
export function createHostRoundTripClient(name: string, ask: AskModel): InferenceClient {
  return {
    name,
    async classify(req) {
      const session = new ClassificationSession(req.ticketKey);
      let prompt = buildClassificationRequest(req.text);
      for (;;) {
        let reply: string;
        try {
          reply = await ask(prompt);
        } catch (err) {
          // A transport failure is not an abstention the model made. It is
          // recorded as a server refusal so it can never be counted as one.
          return refusalPrediction({
            ok: false,
            refusal: { kind: 'malformed', detail: err instanceof Error ? err.message : String(err) },
            reason: `the classifier arm "${name}" failed to return a reply`,
            retryable: false,
          });
        }
        const outcome = session.submit(reply);
        if (outcome.status === 'accepted') return outcome.prediction!;
        if (outcome.status === 'retry') {
          prompt = `${outcome.retryInstruction}\n\n---\n\n${buildClassificationRequest(req.text)}`;
          continue;
        }
        return (
          outcome.prediction ??
          refusalPrediction({
            ok: false,
            refusal: outcome.refusal ?? { kind: 'malformed', detail: 'no outcome' },
            reason: outcome.reason ?? 'refused',
            retryable: false,
          })
        );
      }
    },
  };
}

/**
 * Validate an answer that arrived some other way, with no session and no retry.
 *
 * For callers that already hold a single final answer. Exported so nobody
 * reimplements the membership test — that test is the whole enforcement.
 */
export function classifyFromAnswer(answer: unknown): Prediction {
  const result = validateAnswer(answer);
  return result.ok ? result.prediction : refusalPrediction(result);
}
