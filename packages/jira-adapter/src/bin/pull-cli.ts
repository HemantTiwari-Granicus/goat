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
import { jiraIssueToTicket } from '../mapping.js';
import { toJiraRawRef } from '../issue.js';

export interface PullCliIo {
  out(text: string): void;
  err(text: string): void;
}

export const consolePullIo: PullCliIo = {
  out: (t) => process.stdout.write(t),
  err: (t) => process.stderr.write(t.endsWith('\n') ? t : `${t}\n`),
};

export const USAGE = `wcag-jira-pull — fetch one Jira issue from a fixtures directory and emit a
runner-ready ticket fragment. No network: reads FileJiraTransport fixtures only.

  node dist/bin/pull.js --fixtures <dir> --key <ISSUE> --base-url <url> [--out <file>]

  --fixtures <dir>   Directory of <KEY>.json issue fixtures (e.g. eval/phase1/tickets).
  --key <ISSUE>      Issue key to fetch, e.g. DMSMVR-4569.
  --base-url <url>   Jira site root for the browse link, e.g. https://jira.granicus.com.
  --out <file>       Write the JSON fragment here. Default: stdout.

Emits { ticket, rawRef }: "ticket" is the {ticket} part of a RunTicketInput,
"rawRef" points back at the source issue (key/id/self).

Exit codes: 0 ok · 1 refusal (issue not found / malformed fixture) · 2 usage.
`;

interface ParsedArgs {
  readonly fixtures?: string;
  readonly key?: string;
  readonly out?: string;
  readonly baseUrl?: string;
}

function parseArgs(argv: readonly string[]): ParsedArgs {
  const flags: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const arg = argv[i]!;
    if (!arg.startsWith('--')) continue;
    const eq = arg.indexOf('=');
    if (eq > 0) {
      flags[arg.slice(2, eq)] = arg.slice(eq + 1);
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
    ...(flags['key'] !== undefined ? { key: flags['key'] } : {}),
    ...(flags['out'] !== undefined ? { out: flags['out'] } : {}),
    ...(flags['base-url'] !== undefined ? { baseUrl: flags['base-url'] } : {}),
  };
}

export async function runPullCli(argv: readonly string[], io: PullCliIo): Promise<number> {
  const args = parseArgs(argv);
  if (!args.fixtures || !args.key || !args.baseUrl) {
    io.err(USAGE);
    return 2;
  }

  // Read-only: no journalPath, so a stray transitionIssue/addComment call
  // here would itself refuse loudly rather than silently invent a location.
  const transport = new FileJiraTransport({ issuesDir: args.fixtures });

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
