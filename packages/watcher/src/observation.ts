import { createHash } from 'node:crypto';

/**
 * What the watcher reads, and the only vocabulary the rest of this package
 * speaks. A source's whole job is to turn its own API shape into these.
 */

/**
 * The three surfaces of TICKET-CALIBRATION §3a ("the bot watches **both
 * surfaces** — the PR thread and the Jira ticket") plus the §3a Phase-A parity
 * channel ("the clone has no real PR thread, so Phase-A rework requests arrive
 * as comment-shaped notes from Shri and run the identical loop").
 */
export type ObservationSurface = 'pr' | 'ticket' | 'notes';

export const OBSERVATION_SURFACES: readonly ObservationSurface[] = ['pr', 'ticket', 'notes'];

/**
 * A fact the surface reported *structurally* — a review state, a merge, a
 * workflow transition — or a directive a human typed on purpose.
 *
 * The distinction that matters: nothing here is inferred from prose. A review
 * whose state is `CHANGES_REQUESTED` is a fact GitHub records in a field; a
 * comment reading "hmm, not sure about the focus order" is not. Keyword-reading
 * the second into the first is how a watcher becomes confidently wrong in both
 * directions at once — missing a defect report it did not phrase-match, and
 * re-opening a run over a compliment. Prose that carries no directive is
 * `null` here and is handled as unreadable, which is the honest answer.
 */
export type ObservationSignal =
  /** GitHub review state CHANGES_REQUESTED. */
  | 'pr-changes-requested'
  /** GitHub review state APPROVED. */
  | 'pr-approved'
  /** The PR is merged. */
  | 'pr-merged'
  /** The PR is closed and was never merged. */
  | 'pr-closed-unmerged'
  /** The Jira issue moved into a rework/reopened status. */
  | 'ticket-moved-to-rework'
  /** The Jira issue moved into a done/closed status after the testing gate. */
  | 'ticket-closed-passed'
  /**
   * A human stated the defect is still alive. NORTH-STAR rule 4's trigger.
   * There is no tracker field for this, so it arrives only as an explicit
   * directive (see `directive.ts`) — never as a phrase match.
   */
  | 'defect-alive'
  /**
   * A human marked this comment as chatter. The one directive whose effect is
   * to make an observation *stop* mattering, so an ordinary thread does not
   * park the ticket on every "thanks, will do".
   */
  | 'no-action';

export interface Observation {
  readonly surface: ObservationSurface;
  /**
   * Stable across polls and unique across surfaces. Re-polling the same comment
   * must produce the same id, or every poll re-counts it as new — and the thing
   * being counted is a rework round against a cap.
   */
  readonly id: string;
  readonly at: string;
  /** Who wrote it, as the surface reports it. Used only to exclude the bot's own comments. */
  readonly author: string;
  readonly signal: ObservationSignal | null;
  /** The comment text, verbatim. Carried for the escalation and for §4 lesson candidates. */
  readonly body: string;
  /**
   * Digest of the content this observation was read from. An id identifies a
   * comment; this identifies its *text*. A comment edited after the watcher
   * acted on it is neither the same observation nor a new one, and this is how
   * that third case is detected rather than silently collapsed into one of the
   * first two.
   */
  readonly digest: string;
}

export interface SurfaceSnapshot {
  readonly surface: ObservationSurface;
  /**
   * Every observation the surface currently shows, not just the new ones. The
   * watcher decides what is new by comparing against its journal, because a
   * source that filtered by "new" would need its own memory of what it had
   * already returned — a second watermark that can disagree with the first.
   */
  readonly observations: readonly Observation[];
}

/**
 * A source of observations. Deliberately one method: a source reads, and there
 * is no method here that could write to the surface it reads. TICKET-CALIBRATION
 * §3a step 4 does require the bot to reply on the PR and the ticket — that is
 * publication, it needs a `HumanAuthorization`, and it belongs to the driver's
 * `PublicationPort`. Giving the watcher a write method "for convenience" would
 * put a posting path behind a component that runs unattended on a timer.
 */
export interface WatchSource {
  readonly surface: ObservationSurface;
  /** Rejects with `SourceUnavailableError` rather than returning an empty snapshot. */
  snapshot(ticketKey: string): Promise<SurfaceSnapshot>;
}

/** Content digest. Short, hex, and stable — it goes in a journal a human reads. */
export function digestOf(text: string): string {
  return createHash('sha256').update(text, 'utf8').digest('hex').slice(0, 16);
}

/**
 * Compose an observation id. The surface is part of the id because comment
 * numbering is per-surface: GitHub comment 12 and Jira comment 12 are different
 * comments, and an id space that let them collide would let a Jira reply mark a
 * PR comment as already handled.
 */
export function observationId(surface: ObservationSurface, native: string): string {
  return `${surface}:${native}`;
}
