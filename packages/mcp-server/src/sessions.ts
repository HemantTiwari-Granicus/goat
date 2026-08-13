/**
 * Where the classification budget lives between two tool calls.
 *
 * The wiring is host-as-classifier (PHASE3 §6): one tool hands the host's model
 * the prompt and the catalogue, the model answers, a second tool takes the
 * answer. Two tool calls means the budget cannot live in a local variable — it
 * has to survive from the first call to the second, keyed by ticket.
 *
 * `client.ts` states the failure this prevents: *"a fresh session per call would
 * silently give the model unlimited attempts"*. Everything here exists to keep
 * that from being reachable by any sequence of tool calls a host can make:
 *
 *  - **Submitting for a ticket with no session is refused**, not given a new
 *    one. Otherwise a model that skipped step 1 gets an unbudgeted attempt, and
 *    a model whose session closed gets another by changing nothing.
 *  - **A closed session is kept, never deleted.** `ClassificationSession` already
 *    refuses a late answer — but only if the same object is still there to
 *    refuse it. Evicting closed sessions would turn "budget exhausted" back into
 *    "fresh budget".
 *  - **Re-calling the prompt tool does not reopen a closed session.** That is the
 *    obvious bypass: get refused, re-read the prompt, answer again. The retry
 *    budget would then be "as many times as the model is willing to re-read".
 *
 * The store is per-process and deliberately not persisted. An MCP server's
 * lifetime is one editor session; a budget that survived restarts would need an
 * eviction policy nobody has specified, and the failure mode of forgetting is
 * strictly safer than the failure mode of remembering wrongly.
 */
import { ClassificationSession, MAX_ATTEMPTS, type SessionOutcome } from '@wcag-bot/inference';

export interface SessionRecord {
  readonly ticketKey: string;
  readonly session: ClassificationSession;
  /** The ticket text the first call supplied, if any. Echoed back, never edited. */
  readonly ticketText: string | undefined;
  readonly startedAt: number;
  /** The last thing the validator said. Kept so a closed session can explain itself. */
  lastOutcome: SessionOutcome | undefined;
}

/** How a `start` call was resolved — the caller renders three different things. */
export type StartDisposition = 'created' | 'reused-open' | 'refused-closed';

export interface StartResult {
  readonly disposition: StartDisposition;
  readonly record: SessionRecord;
}

export class SessionStore {
  readonly #byTicket = new Map<string, SessionRecord>();
  readonly #now: () => number;

  constructor(now: () => number = () => Date.now()) {
    this.#now = now;
  }

  /**
   * Begin — or resume — one ticket's classification.
   *
   * Idempotent while the session is open: a host that calls the prompt tool
   * twice (a retried tool call, a model re-reading the catalogue) must not
   * consume an attempt, and must not get a second budget either.
   */
  start(ticketKey: string, ticketText?: string): StartResult {
    const existing = this.#byTicket.get(ticketKey);
    if (existing) {
      return {
        disposition: existing.session.closed ? 'refused-closed' : 'reused-open',
        record: existing,
      };
    }
    const record: SessionRecord = {
      ticketKey,
      session: new ClassificationSession(ticketKey),
      ticketText,
      startedAt: this.#now(),
      lastOutcome: undefined,
    };
    this.#byTicket.set(ticketKey, record);
    return { disposition: 'created', record };
  }

  /** The record, or `undefined` when the ticket was never started. Never creates. */
  get(ticketKey: string): SessionRecord | undefined {
    return this.#byTicket.get(ticketKey);
  }

  /** Ticket keys currently held, in insertion order. For the status surface. */
  keys(): readonly string[] {
    return [...this.#byTicket.keys()];
  }

  get size(): number {
    return this.#byTicket.size;
  }
}

export { MAX_ATTEMPTS };
