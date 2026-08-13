import type { JiraIssue } from './issue.js';

/**
 * What a comment write actually posted. Echoes the caller's own `body` rather
 * than anything round-tripped from a server response — "a writer that reports
 * success must say what it wrote" (CLAUDE.md), and the one value guaranteed
 * to be exactly what was requested is the value we sent, not a re-parse of
 * whatever the far end handed back.
 */
export interface CommentResult {
  readonly key: string;
  readonly body: string;
  /** Server-assigned comment id, when the transport can report one. */
  readonly id?: string;
}

/**
 * What a transition write actually applied. `transition` is the workflow
 * transition's own name as the transport resolved it — for `HttpJiraTransport`
 * that is Jira's canonical name from its transitions list, which may differ
 * in case from what the caller passed; for `FileJiraTransport` it is the
 * caller's string, verbatim, since there is no workflow to resolve against.
 */
export interface TransitionResult {
  readonly key: string;
  readonly transition: string;
}

/**
 * The only host-aware surface in this package. Two implementations:
 * `HttpJiraTransport` (real Jira Server/DC REST API v2) and
 * `FileJiraTransport` (fixtures + a deterministic journal, for tests and the
 * demo). Everything else in this package — mapping, the trigger, the
 * write-back — is written against this interface and does not know which one
 * it is talking to.
 */
export interface JiraTransport {
  getIssue(key: string): Promise<JiraIssue>;
  searchIssues(jql: string): Promise<readonly JiraIssue[]>;
  transitionIssue(key: string, transition: string): Promise<TransitionResult>;
  addComment(key: string, body: string): Promise<CommentResult>;
}
