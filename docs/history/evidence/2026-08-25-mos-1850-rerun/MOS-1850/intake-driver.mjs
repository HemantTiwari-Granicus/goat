/**
 * Stage 1 intake driver — MOS-1850.
 *
 * `wcag jira-pull` has no live path (pull-cli.ts:90 hardcodes FileJiraTransport),
 * so this swaps in the bot's own HttpJiraTransport and applies the bot's own
 * jiraIssueToTicket mapping. Only the transport differs. Same shape the
 * 2026-08-14 e2e-walk session used.
 */
const dist = '/Users/shrinivas.shah/goat/packages/jira-adapter/dist/index.js';
const { HttpJiraTransport, jiraIssueToTicket } = await import(dist);

const BASE_URL = 'https://jira.granicus.com';
const key = process.argv[2];
if (!key) {
  process.stderr.write('usage: node intake.mjs <ISSUE-KEY>\n');
  process.exit(2);
}

const transport = new HttpJiraTransport({ baseUrl: BASE_URL });
const issue = await transport.getIssue(key);
const ticket = jiraIssueToTicket(issue, { baseUrl: BASE_URL });
process.stdout.write(JSON.stringify(ticket, null, 2) + '\n');
