/**
 * `pullActionable` — step 1 of the goal: "a WCAG ticket enters the sprint and
 * triggers the bot".
 *
 * ROADMAP's Phase 5 design note is binding: no default JQL. "In Progress
 * usually signals a human started work — assign to a bot user or a dedicated
 * status, or you get collisions." Baking in a query would bake in that
 * collision. The caller states either a raw `jql` (for anything richer than
 * the two-field shorthand) or `{label, status}`, which this function turns
 * into JQL itself — the recommended value is documented in the README, not
 * hardcoded here.
 */
import { JiraConfigError } from './errors.js';
import { toJiraRawRef, type JiraRawRef } from './issue.js';
import { jqlQuote } from './mini-jql.js';
import { jiraIssueToTicket } from './mapping.js';
import type { JiraTransport } from './transport.js';
import type { RunnerTicket } from '@wcag-bot/runner';

export type PullConfig =
  | {
      /** A caller-authored JQL string, used verbatim. Always allowed, always wins over label/status. */
      readonly jql: string;
      /** The Jira site root for building browse links — see `jiraIssueToTicket`. */
      readonly baseUrl: string;
    }
  | {
      /** Matched via `labels = "<label>"`. */
      readonly label: string;
      /** Matched via `status = "<status>"`. Pair with a dedicated bot-only status — see the README. */
      readonly status: string;
      readonly baseUrl: string;
    };

export interface PulledTicket {
  readonly ticket: RunnerTicket;
  /** A pointer back to the source issue, not the full raw payload — see `JiraRawRef`. */
  readonly rawRef: JiraRawRef;
}

export interface PullActionableResult {
  /** The JQL that was actually run — caller-supplied verbatim, or built from `{label, status}`. */
  readonly jql: string;
  readonly tickets: readonly PulledTicket[];
}

export async function pullActionable(transport: JiraTransport, config: PullConfig): Promise<PullActionableResult> {
  const { jql, baseUrl } = resolveQuery(config);
  const issues = await transport.searchIssues(jql);
  const tickets: PulledTicket[] = issues.map((issue) => ({
    ticket: jiraIssueToTicket(issue, { baseUrl }),
    rawRef: toJiraRawRef(issue),
  }));
  return { jql, tickets };
}

function resolveQuery(config: PullConfig): { jql: string; baseUrl: string } {
  if (!config || typeof config !== 'object') {
    throw new JiraConfigError(
      'pullActionable requires explicit config: either { jql, baseUrl } or { label, status, baseUrl }.',
    );
  }
  if (!('baseUrl' in config) || typeof config.baseUrl !== 'string' || config.baseUrl.trim() === '') {
    throw new JiraConfigError('pullActionable requires config.baseUrl (explicit — there is no default Jira host).');
  }
  const baseUrl = config.baseUrl;

  if ('jql' in config) {
    if (typeof config.jql !== 'string' || config.jql.trim() === '') {
      throw new JiraConfigError('pullActionable: config.jql must be a non-empty string when supplied.');
    }
    return { jql: config.jql, baseUrl };
  }

  if ('label' in config && 'status' in config) {
    if (typeof config.label !== 'string' || config.label.trim() === '') {
      throw new JiraConfigError('pullActionable: config.label must be a non-empty string.');
    }
    if (typeof config.status !== 'string' || config.status.trim() === '') {
      throw new JiraConfigError('pullActionable: config.status must be a non-empty string.');
    }
    return { jql: `labels = ${jqlQuote(config.label)} AND status = ${jqlQuote(config.status)}`, baseUrl };
  }

  throw new JiraConfigError(
    'pullActionable requires explicit config: either { jql, baseUrl } or { label, status, baseUrl }. There ' +
      'is no default JQL — see ROADMAP "Phase 5": an unlabelled trigger collides with a human who started ' +
      'work on the same ticket.',
  );
}
