/**
 * `@wcag-bot/jira-adapter` — step 1 of the goal ("a WCAG ticket enters the
 * sprint and triggers the bot") and the refusal write-back path.
 *
 * `JiraTransport` is the only host-aware surface: `HttpJiraTransport` (real
 * Jira Server/DC REST API v2) and `FileJiraTransport` (fixtures + a
 * deterministic journal, for tests and the demo). Everything else —
 * `jiraIssueToTicket`, `pullActionable`, `reportOutcome` — is written against
 * the interface and does not know which one it is talking to.
 */
export * from './errors.js';
export * from './issue.js';
export * from './transport.js';
export * from './http-transport.js';
export * from './file-transport.js';
export * from './mini-jql.js';
export * from './mapping.js';
export * from './pull.js';
export * from './report.js';
export * from './stable-json.js';
