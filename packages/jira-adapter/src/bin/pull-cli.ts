/**
 * The testable half of `wcag-jira-pull`. `bin/pull.ts` is the three-line
 * process boundary (argv in, `process.exit` out); everything with a decision
 * in it lives here so a test can drive it with a fake `Io` instead of
 * spawning a process and grepping stdout — same split as
 * `packages/cli/src/commands.ts`.
 *
 * Exit codes (matches the main CLI's convention, `packages/cli/README.md`):
 *   0  the fragment was fetched and mapped
 *   1  a refusal — the operation was attempted and failed for a stated reason
 *      (no fixture for that key, a malformed fixture)
 *   2  the command was used wrongly
 */
import { resolve as resolvePath } from 'node:path';
import { writeFile } from 'node:fs/promises';
import { JiraAdapterError } from '../errors.js';
import { FileJiraTransport } from '../file-transport.js';
import { HttpJiraTransport, type FetchLike } from '../http-transport.js';
import { jiraIssueToTicket } from '../mapping.js';
import { toJiraRawRef } from '../issue.js';
import type { JiraTransport } from '../transport.js';

export interface PullCliIo {
  out(text: string): void;
  err(text: string): void;
}

export const consolePullIo: PullCliIo = {
  out: (t) => process.stdout.write(t),
  err: (t) => process.stderr.write(t.endsWith('\n') ? t : `${t}\n`),
};

export const USAGE = `wcag-jira-pull — fetch one Jira issue and emit a runner-ready ticket
fragment, either from FileJiraTransport fixtures or, with --live, from a real
Jira Server/DC instance over HTTP (HttpJiraTransport).

  node dist/bin/pull.js --fixtures <dir> --key <ISSUE> --base-url <url> [--out <file>]
  node dist/bin/pull.js --live --key <ISSUE> --base-url <url> [--out <file>]

  --fixtures <dir>   Directory of <KEY>.json issue fixtures (e.g. eval/phase1/tickets).
                      Mutually exclusive with --live; exactly one of the two is required.
  --live             Fetch over HTTP instead of fixtures, via HttpJiraTransport. Requires
                      JIRA_TOKEN (Bearer) or JIRA_EMAIL + JIRA_TOKEN (Basic) in the
                      environment, read at call time only — refuses before any network
                      call if neither is set. Mutually exclusive with --fixtures.
  --key <ISSUE>      Issue key to fetch, e.g. DMSMVR-4569.
  --base-url <url>   Jira site root, e.g. https://jira.granicus.com — used for the browse
                      link always, and as the API host when --live is given.
  --out <file>       Write the JSON fragment here. Default: stdout.

Emits { ticket, rawRef }: "ticket" is the {ticket} part of a RunTicketInput,
"rawRef" points back at the source issue (key/id/self).

Exit codes: 0 ok · 1 refusal (issue not found / malformed fixture / missing credential)
          · 2 usage (missing flags, or both/neither of --fixtures and --live).
`;

interface ParsedArgs {
  readonly fixtures?: string;
  readonly live?: boolean;
  readonly liveEqAssigned?: boolean;
  readonly key?: string;
  readonly out?: string;
  readonly baseUrl?: string;
}

function parseArgs(argv: readonly string[]): ParsedArgs {
  const flags: Record<string, string> = {};
  let liveEqAssigned = false;
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq > 0) {
      const name = arg.slice(2, eq);
      if (name === 'live') liveEqAssigned = true;
      flags[name] = arg.slice(eq + 1);
      continue;
    }
    const name = arg.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags[name] = next;
      i++;
    } else {
      flags[name] = 'true';
    }
  }
  return {
    ...(flags['fixtures'] !== undefined ? { fixtures: flags['fixtures'] } : {}),
    ...(flags['live'] === 'true' && !liveEqAssigned ? { live: true } : {}),
    ...(liveEqAssigned ? { liveEqAssigned: true } : {}),
    ...(flags['key'] !== undefined ? { key: flags['key'] } : {}),
    ...(flags['out'] !== undefined ? { out: flags['out'] } : {}),
    ...(flags['base-url'] !== undefined ? { baseUrl: flags['base-url'] } : {}),
  };
}

export interface PullCliDeps {
  /**
   * Injected for tests only — never set by `bin/pull.ts`. Passed straight
   * through to `HttpJiraTransport`, which itself defaults to the real global
   * `fetch` when this is undefined. This is the only way `--live` can be
   * exercised in a test without the real network: see `http-transport.test.ts`.
   */
  readonly fetch?: FetchLike;
}

export async function runPullCli(
  argv: readonly string[],
  io: PullCliIo,
  deps: PullCliDeps = {},
): Promise<number> {
  const args = parseArgs(argv);
  if (!args.key || !args.baseUrl) {
    io.err(USAGE);
    return 2;
  }
  if (args.liveEqAssigned) {
    io.err(USAGE);
    return 2;
  }
  if (args.fixtures !== undefined && args.fixtures === '') {
    io.err(USAGE);
    return 2;
  }
  if (args.live && args.fixtures !== undefined) {
    io.err(USAGE);
    return 2;
  }
  if (!args.live && args.fixtures === undefined) {
    io.err(USAGE);
    return 2;
  }

  // Read-only: no journalPath on FileJiraTransport, so a stray
  // transitionIssue/addComment call here would itself refuse loudly rather
  // than silently invent a location. HttpJiraTransport reads its credential
  // from process.env inside getIssue itself, at call time — a missing
  // credential surfaces as a JiraAuthError below, before any fetch happens.
  const transport: JiraTransport = args.live
    ? new HttpJiraTransport({ baseUrl: args.baseUrl, ...(deps.fetch ? { fetch: deps.fetch } : {}) })
    : new FileJiraTransport({ issuesDir: args.fixtures as string });

  const issue = await transport.getIssue(args.key).catch((err: unknown) => {
    if (err instanceof JiraAdapterError) return err;
    throw err;
  });
  if (issue instanceof JiraAdapterError) {
    io.err(`REFUSED — ${issue.message}`);
    return 1;
  }

  let fragment: string;
  try {
    const ticket = jiraIssueToTicket(issue, { baseUrl: args.baseUrl });
    const rawRef = toJiraRawRef(issue);
    fragment = `${JSON.stringify({ ticket, rawRef }, null, 2)}\n`;
  } catch (err) {
    if (err instanceof JiraAdapterError) {
      io.err(`REFUSED — ${err.message}`);
      return 1;
    }
    throw err;
  }

  if (args.out) {
    const outPath = resolvePath(args.out);
    await writeFile(outPath, fragment, 'utf8');
    io.err(`WROTE — ${outPath}`);
  } else {
    io.out(fragment);
  }
  return 0;
}
