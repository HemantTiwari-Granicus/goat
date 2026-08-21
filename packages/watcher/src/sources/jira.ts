import { SourceUnavailableError } from '../errors.js';
import { digestOf, observationId, type Observation, type SurfaceSnapshot, type WatchSource } from '../observation.js';

/**
 * The ticket surface — TICKET-CALIBRATION §3a's second of "both surfaces", and
 * the one that owns the §3b gate.
 *
 * §3b step 1 is explicit about what must be watched here: *"the watcher tracks
 * Jira **workflow-state transitions**, not just comments; a move into rework (or
 * a failing QE comment) re-opens the run."* So this source emits two kinds of
 * observation — the issue's current status, and its comments.
 *
 * **It takes a reader port and ships no HTTP client.** `@wcag-bot/jira-adapter`
 * already owns the Jira transport and its credential handling; wiring the two
 * together is the CLI's job. The port below has one method and it reads, so this
 * package structurally cannot post a comment or move a ticket — those are
 * publication, they need a `HumanAuthorization`, and they belong to the driver's
 * `PublicationPort`.
 */

/** The fields of a Jira issue this source reads. Nothing else is needed and nothing else is asked for. */
export interface JiraIssueView {
  readonly key: string;
  /** The workflow status name, as Jira reports it. */
  readonly status: string;
  readonly comments: readonly JiraCommentView[];
}

export interface JiraCommentView {
  readonly id: string;
  readonly author: string;
  readonly body: string;
  readonly createdAt: string;
  /** Present when the tracker reports an edit time. Used only for the digest. */
  readonly updatedAt?: string;
}

/** Read-only. One method, and it is a get. */
export interface JiraReader {
  issue(key: string): Promise<JiraIssueView>;
}

/**
 * Which workflow statuses mean what.
 *
 * **Required, not defaulted.** Every Jira project names its workflow differently
 * — "In Test", "QA Verification", "Ready for Testing" — so a built-in guess
 * would be right on somebody's board and wrong on this one, and being wrong here
 * means reading a rework transition as a pass. The operator states the mapping
 * for their board, and a status in neither list is unknown rather than
 * uninteresting.
 */
export interface JiraStatusMap {
  /** Statuses meaning QE tested it and failed it. §3b: "QE fails → the ticket transitions to the rework state". */
  readonly rework: readonly string[];
  /** Statuses meaning the ticket closed after the testing gate. §3b: "QE passes → the ticket closes". */
  readonly passed: readonly string[];
}

export interface JiraSourceConfig {
  readonly reader: JiraReader;
  readonly statusMap: JiraStatusMap;
}

function normalise(s: string): string {
  return s.trim().toLowerCase();
}

export function createJiraSource(config: JiraSourceConfig): WatchSource {
  const rework = new Set(config.statusMap.rework.map(normalise));
  const passed = new Set(config.statusMap.passed.map(normalise));

  // A status listed as both is a mapping that cannot be applied, and the first
  // symptom of it in the field would be a QE fail read as a QE pass. Caught at
  // construction, where the operator is still looking.
  const both = [...rework].filter((s) => passed.has(s));
  if (both.length > 0) {
    throw new SourceUnavailableError('ticket', `statusMap lists ${both.join(', ')} as both rework and passed`);
  }

  return {
    surface: 'ticket',
    async snapshot(ticketKey: string): Promise<SurfaceSnapshot> {
      let issue: JiraIssueView;
      try {
        issue = await config.reader.issue(ticketKey);
      } catch (err) {
        throw new SourceUnavailableError('ticket', err instanceof Error ? err.message : String(err));
      }
      if (typeof issue?.status !== 'string') {
        throw new SourceUnavailableError('ticket', `reader returned no status for ${ticketKey}`);
      }

      const observations: Observation[] = [];
      const status = normalise(issue.status);

      // The status observation's id carries the status itself, so *entering* a
      // status is a new observation while *sitting* in one is not. An id keyed
      // only on the issue would make a re-entry after a rework round invisible;
      // an id keyed on the poll would make every tick a new transition.
      const signal = rework.has(status) ? 'ticket-moved-to-rework' : passed.has(status) ? 'ticket-closed-passed' : null;
      if (signal !== null) {
        observations.push({
          surface: 'ticket',
          id: observationId('ticket', `${issue.key}#status/${status}`),
          at: '',
          author: '',
          signal,
          body: `${issue.key} is in status "${issue.status}"`,
          digest: digestOf(`status:${status}`),
        });
      }

      for (const comment of issue.comments ?? []) {
        const body = comment.body ?? '';
        observations.push({
          surface: 'ticket',
          id: observationId('ticket', `comment/${comment.id}`),
          at: comment.createdAt ?? '',
          author: comment.author ?? '',
          signal: null,
          body,
          // `updatedAt` joins the digest so a comment edited on the tracker
          // registers as edited even if the fetched body were somehow identical.
          digest: digestOf(`${comment.updatedAt ?? ''}\n${body}`),
        });
      }

      return { surface: 'ticket', observations };
    },
  };
}
