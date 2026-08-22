import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { renderTicketChecklist } from './checklist.js';
import { CampaignError } from './errors.js';
import { renderSelection, parseBacklog, selectWindow, DEFAULT_WINDOW_TICKETS, type SelectedTicket } from './select.js';
import { STAGE_NAMES, createIncompleteScorecardRow, renderScorecard, type ScorecardRow, type StageTokens } from './scorecard.js';
import { ACTIVE_PRICE_SCHEDULE } from './price-schedule.js';
import { requireVisibleText } from './text.js';

export interface CampaignIo {
  out(line: string): void;
  err(line: string): void;
}

export const USAGE = `campaign — batch-two selection and scorecard scaffolding

  campaign select --backlog <file> [--max-tickets <n>] [--out <dir>]
      Order a backlog file easy -> medium -> hard, take the window, and emit the
      predicted-dollar column plus a scorecard whose rows are all INCOMPLETE
      because nothing has run yet. Reads a FILE. It never calls Jira.

  campaign checklist --backlog <file> --ticket <KEY> --ledger <dir>
                     --target-repo <slug> [--out <dir>]
      The per-ticket checklist of batch-two §5, with --ledger explicitly on.

Exit codes: 0 done · 1 refusal · 2 usage.`;

function parseFlags(argv: readonly string[]): Record<string, string> {
  const flags: Record<string, string> = {};
  for (let i = 0; i < argv.length; i += 1) {
    const token = argv[i] as string;
    if (!token.startsWith('--')) continue;
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      flags[token.slice(2)] = 'true';
      continue;
    }
    flags[token.slice(2)] = next;
    i += 1;
  }
  return flags;
}

const NOTHING_MEASURED: StageTokens = Object.fromEntries(STAGE_NAMES.map((s) => [s, null])) as StageTokens;

function skeletonRow(selected: SelectedTicket): ScorecardRow {
  return createIncompleteScorecardRow({
    ticketKey: selected.ticket.ticketKey,
    prediction: selected.ticket.prediction,
    predictedCost: selected.predictedCost,
    // The schedule in force when this row was opened. It is written once, here,
    // and never re-derived from whatever is active at read time.
    priceScheduleId: ACTIVE_PRICE_SCHEDULE.id,
    capEvents: [],
    effectiveTokensByStage: NOTHING_MEASURED,
    incompleteReason:
      'the ticket has not run. Every stage reads NOT RECORDED because nothing measured it yet, and ' +
      'classify has no accounting field until B4, so even a finished run prints INCOMPLETE until then.',
  });
}

function writeOut(dir: string, name: string, body: string, io: CampaignIo): void {
  mkdirSync(dir, { recursive: true });
  const path = join(dir, name);
  writeFileSync(path, body, 'utf8');
  io.out(`wrote ${path}`);
}

/**
 * The seam a ticket enters this package through.
 *
 * `scripts/campaign-select.mjs` is a three-line delegate to this function, so a
 * refusal reachable here is a refusal an operator reaches with a backlog file and
 * a terminal. That matters for one refusal in particular: the difficulty refusal
 * (finding 4) was unreachable through the real seam on the rejected branch, and
 * the test that claimed to cover it called the predictor directly.
 */
export async function runCampaignCli(argv: readonly string[], io: CampaignIo): Promise<number> {
  const [command, ...rest] = argv;
  const flags = parseFlags(rest);

  try {
    if (command === 'select') return cmdSelect(flags, io);
    if (command === 'checklist') return cmdChecklist(flags, io);
    io.err(USAGE);
    return 2;
  } catch (err) {
    if (err instanceof CampaignError) {
      io.err(`REFUSED: ${err.message}`);
      return 1;
    }
    throw err;
  }
}

function requireFlag(flags: Record<string, string>, name: string, io: CampaignIo): string | null {
  const value = flags[name];
  if (value === undefined || value === 'true') {
    io.err(`missing --${name}`);
    io.err(USAGE);
    return null;
  }
  return value;
}

function cmdSelect(flags: Record<string, string>, io: CampaignIo): number {
  const backlog = requireFlag(flags, 'backlog', io);
  if (backlog === null) return 2;

  const maxRaw = flags['max-tickets'];
  let maxTickets = DEFAULT_WINDOW_TICKETS;
  if (maxRaw !== undefined && maxRaw !== 'true') {
    maxTickets = Number(maxRaw);
    if (!Number.isInteger(maxTickets) || maxTickets <= 0) {
      io.err(`--max-tickets must be a positive integer, got ${JSON.stringify(maxRaw)}`);
      return 2;
    }
  }

  const selection = selectWindow(parseBacklog(readFileSync(backlog, 'utf8')), maxTickets);
  const selectionMd = renderSelection(selection);
  const scorecardMd = renderScorecard(selection.chosen.map(skeletonRow));

  const out = flags['out'];
  if (out === undefined || out === 'true') {
    io.out(selectionMd);
    io.out(scorecardMd);
    return 0;
  }
  writeOut(out, 'selection.md', selectionMd, io);
  writeOut(out, 'scorecard.md', scorecardMd, io);
  return 0;
}

function cmdChecklist(flags: Record<string, string>, io: CampaignIo): number {
  const backlog = requireFlag(flags, 'backlog', io);
  const ticket = requireFlag(flags, 'ticket', io);
  const ledger = requireFlag(flags, 'ledger', io);
  const targetRepo = requireFlag(flags, 'target-repo', io);
  if (backlog === null || ticket === null || ledger === null || targetRepo === null) return 2;

  const selection = selectWindow(parseBacklog(readFileSync(backlog, 'utf8')), DEFAULT_WINDOW_TICKETS);
  // Through the package's own blank check, not compared raw. Every `ticketKey`
  // on the other side of this comparison was normalised at parse time, so
  // comparing an un-normalised flag against them means `MOS-1909 ` — or a key
  // carrying one of the invisible codepoints `requireVisibleText` exists to
  // catch — reports "not in the window" for a ticket that is in it. It fails
  // closed, which is why it is a small defect rather than a large one, and it
  // was the one call site in the package that did not consult the single blank
  // check the rest of it goes to unusual lengths to keep single.
  const wanted = requireVisibleText('--ticket', ticket);
  const found = selection.chosen.find((c) => c.ticket.ticketKey === wanted);
  if (found === undefined) {
    io.err(
      `REFUSED: ${wanted} is not in the selected window. In it: ` +
        `${selection.chosen.map((c) => c.ticket.ticketKey).join(', ')}.`,
    );
    return 1;
  }

  const body = renderTicketChecklist({
    ticketKey: found.ticket.ticketKey,
    ledgerDir: ledger,
    targetRepo,
    prediction: found.ticket.prediction,
    predictedCost: found.predictedCost,
  });

  const out = flags['out'];
  if (out === undefined || out === 'true') {
    io.out(body);
    return 0;
  }
  writeOut(out, `${found.ticket.ticketKey}-checklist.md`, body, io);
  return 0;
}
