/**
 * Every refusal this package can make, as a named type.
 *
 * NORTH-STAR rule 5: *an admitted gap beats a fake pass.* A watcher's whole job
 * is to convert an external surface it does not control into a driver
 * transition, and the interesting failures are all of the form "I could not
 * read that". Each one below exists so the caller sees which reading failed and
 * on what evidence, rather than seeing an empty poll — which is what "nothing
 * happened" and "I could not look" would otherwise both render as.
 */

export class WatcherError extends Error {
  override readonly name: string = 'WatcherError';
}

/**
 * A journal entry is still `in-flight`: a previous poll wrote its intent, called
 * the driver, and never came back to record the result.
 *
 * This is refused rather than retried **and** rather than skipped, because the
 * two obvious recoveries are the two wrong answers. Retrying re-calls
 * `prCommentRework()` on a round that may already have been counted, and the
 * driver's own note on `#countReworkRound` says why that direction hurts: a cap
 * that miscounts strictly "escalates tickets that were owed another round".
 * Skipping drops a decision that may be the stop-the-line one. The ticket's
 * checkpoint is the truth about what actually landed, and reading it is a
 * human's call.
 */
export class InterruptedDecisionError extends WatcherError {
  override readonly name = 'InterruptedDecisionError';
  constructor(
    readonly ticketKey: string,
    readonly decisionId: string,
    readonly kind: string,
  ) {
    super(
      `${ticketKey}: decision ${decisionId} (${kind}) was recorded as in-flight and never completed. ` +
        `Compare the driver checkpoint for ${ticketKey} against this journal entry and resolve it by hand — ` +
        `re-applying it may double-count a rework round, and dropping it may drop a false-pass report.`,
    );
  }
}

/**
 * The ticket has a parked decision nobody has resolved. Polling stops here.
 *
 * Acting on a later comment while an earlier one is unread would state something
 * false about the thread: the driver would be told the thread's meaning is
 * whatever the newest comment says, when the newest comment may be a reply to
 * the one that could not be read.
 */
export class BlockedByPendingReviewError extends WatcherError {
  override readonly name = 'BlockedByPendingReviewError';
  constructor(
    readonly ticketKey: string,
    readonly decisionId: string,
    readonly reason: string,
  ) {
    super(
      `${ticketKey}: parked at decision ${decisionId} — ${reason}. ` +
        `Resolve it with resolvePark() before this ticket polls again.`,
    );
  }
}

/**
 * A source could not produce a snapshot: `gh` was missing, the API errored, the
 * notes directory is gone.
 *
 * Fails the poll instead of returning an empty snapshot. An empty snapshot and
 * an unreachable surface must never share a representation — the whole value of
 * this component is that "no new comments" is a real observation, and it stops
 * being one the moment an outage can produce it.
 */
export class SourceUnavailableError extends WatcherError {
  override readonly name = 'SourceUnavailableError';
  constructor(
    readonly surface: string,
    readonly detail: string,
  ) {
    super(`${surface} surface is unreadable: ${detail}. No decision was taken.`);
  }
}

export class MalformedJournalError extends WatcherError {
  override readonly name = 'MalformedJournalError';
  constructor(detail: string) {
    super(`watch journal is malformed: ${detail}`);
  }
}

/**
 * Mirrors `UnknownCheckpointVersionError` in the driver, for the same reason it
 * exists there: a journal written by a schema this build does not know says
 * nothing reliable about which rework rounds were already spent.
 */
export class UnknownJournalVersionError extends WatcherError {
  override readonly name = 'UnknownJournalVersionError';
  constructor(
    readonly found: unknown,
    readonly expected: number,
  ) {
    super(
      `watch journal schemaVersion ${JSON.stringify(found)} is not ${expected}. ` +
        `Migrate the journal or start this ticket's watch from an empty one — a journal from an ` +
        `unknown schema cannot be read as "no decisions applied yet".`,
    );
  }
}

export class InvalidWatchConfigError extends WatcherError {
  override readonly name = 'InvalidWatchConfigError';
}
