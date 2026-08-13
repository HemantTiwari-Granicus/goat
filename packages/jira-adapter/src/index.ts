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
/**
 * `runPullCli` / `consolePullIo` / `PullCliIo` / `USAGE` — re-exported so
 * `packages/cli` can delegate `wcag jira-pull` to the same function
 * `bin/pull.js` calls, rather than keeping a second copy. Mirrors
 * `@wcag-bot/scm-adapter`'s `index.ts`, which already re-exports its own
 * `cli.js` for the identical reason.
 */
export * from './bin/pull-cli.js';
