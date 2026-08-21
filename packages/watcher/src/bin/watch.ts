#!/usr/bin/env node
import { DIRECTIVE_VERBS } from '../directive.js';
import { decide } from '../decide.js';
import { emptyJournal, seenDigests, seenIds, type WatchJournal } from '../journal.js';
import { createGitHubSource } from '../sources/github.js';
import { createNotesSource } from '../sources/notes.js';
import type { SurfaceSnapshot, WatchSource } from '../observation.js';
import type { TicketState } from '@wcag-bot/driver';

/**
 * `wcag-watch inspect` — the dry run, and deliberately the only thing this
 * binary does.
 *
 * It reads the surfaces and prints the decision the watcher *would* apply. It
 * takes no driver, moves no ticket and writes no journal, so it is safe to point
 * at a live PR before anything is wired to it. That matters right now for a
 * specific reason: the five reviewed sv-mosaic fixes are about to become five
 * real PRs, and B3 — which builds the driver wiring an applying watcher needs —
 * is not done. This gives the loop's reading half a use before its acting half
 * exists, rather than shipping a binary that pretends to have both.
 *
 * Applying is `TicketWatcher.poll()`, and it is reached from the driver wiring,
 * not from a shell.
 */

interface Args {
  readonly ticket: string;
  readonly notes: string | null;
  readonly repo: string | null;
  readonly pr: number | null;
  readonly state: TicketState;
  readonly bots: readonly string[];
}

const USAGE = `wcag-watch inspect --ticket <KEY> [--state <STATE>] [--notes <dir>] [--repo <owner/name> --pr <n>] [--bot <login>]

Reads the watched surfaces and prints the decision the watcher would apply.
It never moves a ticket and never writes a journal.

  --ticket  KEY          the ticket, e.g. MOS-1850                    (required)
  --state   STATE        the ticket's driver state; PR_OPEN or MERGED (default PR_OPEN)
  --notes   DIR          Phase-A notes directory
  --repo    owner/name   GitHub repository, with --pr
  --pr      N            pull request number, with --repo
  --bot     LOGIN        a comment author that is the bot itself (repeatable)

At least one surface is required. Directive verbs a human may type on a line of
its own: ${DIRECTIVE_VERBS.join(', ')}.

The Jira surface is not reachable from this binary: it needs a reader supplied by
the wiring, and this repo holds no credential (NORTH-STAR §9).`;

function parseArgs(argv: readonly string[]): Args {
  const get = (flag: string): string | null => {
    const i = argv.indexOf(flag);
    return i === -1 ? null : (argv[i + 1] ?? null);
  };
  const all = (flag: string): string[] => {
    const out: string[] = [];
    for (let i = 0; i < argv.length; i += 1) if (argv[i] === flag && argv[i + 1] !== undefined) out.push(argv[i + 1] as string);
    return out;
  };

  const ticket = get('--ticket');
  if (ticket === null || ticket.trim().length === 0) throw new Error('--ticket is required');

  const prRaw = get('--pr');
  const pr = prRaw === null ? null : Number.parseInt(prRaw, 10);
  if (prRaw !== null && !Number.isInteger(pr)) throw new Error(`--pr must be a number, got ${prRaw}`);

  const state = (get('--state') ?? 'PR_OPEN') as TicketState;

  return { ticket, notes: get('--notes'), repo: get('--repo'), pr, state, bots: all('--bot') };
}

function describe(snapshots: readonly SurfaceSnapshot[]): string {
  return snapshots
    .map((s) => `  ${s.surface}: ${s.observations.length} observation(s)`)
    .join('\n');
}

async function main(): Promise<number> {
  const argv = process.argv.slice(2);
  if (argv.length === 0 || argv.includes('--help') || argv.includes('-h')) {
    console.log(USAGE);
    return 0;
  }
  if (argv[0] !== 'inspect') {
    console.error(`unknown command '${String(argv[0])}'. This binary only inspects; applying is TicketWatcher.poll().\n\n${USAGE}`);
    return 2;
  }

  const args = parseArgs(argv);
  const sources: WatchSource[] = [];
  if (args.notes !== null) sources.push(createNotesSource({ dir: args.notes, author: 'human' }));
  if (args.repo !== null && args.pr !== null) {
    sources.push(createGitHubSource({ repo: args.repo, prNumber: args.pr, cwd: process.cwd() }));
  } else if (args.repo !== null || args.pr !== null) {
    throw new Error('--repo and --pr are used together');
  }
  if (sources.length === 0) throw new Error('at least one surface is required: --notes, or --repo with --pr');

  const snapshots: SurfaceSnapshot[] = [];
  for (const source of sources) snapshots.push(await source.snapshot(args.ticket));

  // No journal on disk: this is a dry run, so every observation reads as fresh.
  // The decision it prints is therefore "what a watcher starting today would do",
  // which is the question a human inspecting a live PR is actually asking.
  const journal: WatchJournal = emptyJournal(args.ticket);
  const decision = decide({
    state: args.state,
    snapshots,
    seen: seenIds(journal),
    seenDigests: seenDigests(journal),
    botIdentities: new Set(args.bots),
  });

  console.log(`${args.ticket} @ ${args.state}`);
  console.log(describe(snapshots));
  console.log(`\ndecision: ${decision.kind.toUpperCase()}`);
  console.log(`reason:   ${decision.reason}`);
  if (decision.label !== null) console.log(`label:    ${decision.label}`);
  if (decision.observationIds.length > 0) console.log(`consumes: ${decision.observationIds.join(', ')}`);
  console.log('\n(dry run — nothing was applied and no journal was written)');
  return 0;
}

main().then(
  (code) => {
    process.exitCode = code;
  },
  (err: unknown) => {
    console.error(err instanceof Error ? `${err.name}: ${err.message}` : String(err));
    process.exitCode = 1;
  },
);
