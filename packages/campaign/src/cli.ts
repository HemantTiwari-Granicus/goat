#!/usr/bin/env node
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join, resolve } from 'node:path';
import { pathToFileURL } from 'node:url';
import { buildCampaignScaffolding, type BacklogTicket } from './select.js';
import type { TicketTier, PredictedCostProvenance } from './predicted-cost.js';
import type { VerificationPlane } from './scorecard.js';

type IO = {
  readonly out: (line: string) => void;
  readonly err: (line: string) => void;
};

const DEFAULT_SCORECARD_PATH = 'campaign/scorecard.json';
const DEFAULT_CHECKLIST_DIR = 'campaign/checklists';
const DEFAULT_MAX_TICKETS = 10;

export const USAGE = [
  'Usage:',
  '  wcag-campaign-select --backlog <path> --ledger-dir <path>',
  '      [--scorecard-out <path>] [--checklist-dir <path>] [--max-tickets <n>]',
  '',
  'Backlog file:',
  '  JSON array, or { "tickets": [...] }.',
  '  Each ticket must carry:',
  '    ticketKey, prediction.classifyVerdict, prediction.difficulty,',
  '    prediction.planes, prediction.fixLocation.',
  '',
  'This command does not call Jira. It reads only the supplied backlog file.',
].join('\n');

interface ParsedArgs {
  readonly backlogPath: string;
  readonly ledgerDir: string;
  readonly scorecardOut: string;
  readonly checklistDir: string;
  readonly maxTickets: number;
}

function parseArgs(argv: readonly string[]): ParsedArgs | null {
  let backlogPath: string | null = null;
  let ledgerDir: string | null = null;
  let scorecardOut = DEFAULT_SCORECARD_PATH;
  let checklistDir = DEFAULT_CHECKLIST_DIR;
  let maxTickets = DEFAULT_MAX_TICKETS;

  const nextValue = (idx: number, flag: string): string => {
    const value = argv[idx + 1];
    if (value === undefined || value.startsWith('--')) {
      throw new Error(`${flag} requires a value`);
    }
    return value;
  };

  for (let idx = 0; idx < argv.length; idx += 1) {
    const arg = argv[idx];
    if (arg === '--help' || arg === '-h') return null;
    if (arg === '--backlog') {
      backlogPath = nextValue(idx, arg);
      idx += 1;
      continue;
    }
    if (arg === '--ledger-dir') {
      ledgerDir = nextValue(idx, arg);
      idx += 1;
      continue;
    }
    if (arg === '--scorecard-out') {
      scorecardOut = nextValue(idx, arg);
      idx += 1;
      continue;
    }
    if (arg === '--checklist-dir') {
      checklistDir = nextValue(idx, arg);
      idx += 1;
      continue;
    }
    if (arg === '--max-tickets') {
      const raw = nextValue(idx, arg);
      const parsed = Number(raw);
      if (!Number.isInteger(parsed) || parsed <= 0) {
        throw new Error(`--max-tickets must be a positive integer, got '${raw}'`);
      }
      maxTickets = parsed;
      idx += 1;
      continue;
    }
    throw new Error(`Unknown argument '${arg}'`);
  }

  if (backlogPath === null) {
    throw new Error('--backlog is required');
  }
  if (ledgerDir === null) {
    throw new Error('--ledger-dir is required');
  }

  return {
    backlogPath,
    ledgerDir,
    scorecardOut,
    checklistDir,
    maxTickets,
  };
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function parseTier(value: unknown, label: string): TicketTier | undefined {
  if (value === undefined || value === null) return undefined;
  if (value === 'easy' || value === 'medium' || value === 'hard') return value;
  throw new Error(`${label} must be one of easy, medium, hard`);
}

function parseString(value: unknown, label: string): string {
  if (typeof value !== 'string' || value.trim().length === 0) {
    throw new Error(`${label} must be a non-empty string`);
  }
  return value.trim();
}

function parseOptionalString(value: unknown, label: string): string | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'string') {
    throw new Error(`${label} must be a string when present`);
  }
  const trimmed = value.trim();
  return trimmed.length === 0 ? undefined : trimmed;
}

function parseMeasuredPriorUsd(value: unknown): number | undefined {
  if (value === undefined || value === null) return undefined;
  if (typeof value !== 'number' || !Number.isFinite(value) || value < 0) {
    throw new Error('measuredPriorUsd must be a non-negative finite number when present');
  }
  return value;
}

function parsePlanes(value: unknown, label: string): readonly VerificationPlane[] {
  if (!Array.isArray(value) || value.length === 0) {
    throw new Error(`${label} must be a non-empty array`);
  }
  const parsed: VerificationPlane[] = [];
  for (const entry of value) {
    if (entry !== 'ARIA' && entry !== 'keyboard' && entry !== 'VoiceOver' && entry !== 'functionality') {
      throw new Error(`${label} contains invalid plane '${String(entry)}'`);
    }
    parsed.push(entry);
  }
  return parsed;
}

function parseTicket(raw: unknown, index: number): BacklogTicket {
  if (!isRecord(raw)) {
    throw new Error(`tickets[${index}] must be an object`);
  }

  const ticketKey = parseString(raw['ticketKey'] ?? raw['key'], `tickets[${index}].ticketKey`);
  const predictionRaw = raw['prediction'];
  const predictionRecord = isRecord(predictionRaw) ? predictionRaw : raw;

  const classifyVerdict = parseString(
    predictionRecord['classifyVerdict'] ?? predictionRecord['outcome'],
    `tickets[${index}].prediction.classifyVerdict`,
  );
  const difficulty = parseTier(
    predictionRecord['difficulty'] ?? raw['tier'],
    `tickets[${index}].prediction.difficulty`,
  );
  if (difficulty === undefined) {
    throw new Error(`tickets[${index}].prediction.difficulty is required`);
  }
  const planes = parsePlanes(predictionRecord['planes'], `tickets[${index}].prediction.planes`);
  const fixLocation = parseString(predictionRecord['fixLocation'], `tickets[${index}].prediction.fixLocation`);
  const tier = parseTier(raw['tier'], `tickets[${index}].tier`);
  const tierReason = parseOptionalString(raw['tierReason'], `tickets[${index}].tierReason`);
  const measuredPriorUsd = parseMeasuredPriorUsd(raw['measuredPriorUsd']);

  return {
    ticketKey,
    ...(tier !== undefined ? { tier } : {}),
    ...(tierReason !== undefined ? { tierReason } : {}),
    ...(measuredPriorUsd !== undefined ? { measuredPriorUsd } : {}),
    ...(raw['notCovered'] === true ? { notCovered: true } : {}),
    prediction: {
      classifyVerdict,
      difficulty,
      planes,
      fixLocation,
    },
  };
}

function parseBacklog(json: unknown): BacklogTicket[] {
  const tickets = Array.isArray(json)
    ? json
    : isRecord(json) && Array.isArray(json['tickets'])
      ? json['tickets']
      : null;

  if (tickets === null) {
    throw new Error('Backlog JSON must be an array or an object with a tickets[] array');
  }
  return tickets.map((ticket, idx) => parseTicket(ticket, idx));
}

function writeScorecard(path: string, scorecard: unknown): void {
  const absolute = resolve(path);
  mkdirSync(dirname(absolute), { recursive: true });
  writeFileSync(absolute, `${JSON.stringify(scorecard, null, 2)}\n`, 'utf8');
}

function writeChecklists(dir: string, checklistByTicket: Readonly<Record<string, string>>): void {
  const absoluteDir = resolve(dir);
  mkdirSync(absoluteDir, { recursive: true });
  for (const [ticketKey, content] of Object.entries(checklistByTicket)) {
    const filePath = join(absoluteDir, `${ticketKey}.md`);
    writeFileSync(filePath, `${content}\n`, 'utf8');
  }
}

function formatUsd(value: number): string {
  return value.toFixed(6);
}

function printSelection(
  io: IO,
  selectedTickets: readonly {
    ticketKey: string;
    tier: TicketTier;
    predictedCostUsd: number;
    predictedCostProvenance: PredictedCostProvenance;
    notCoveredSeat: boolean;
  }[],
): void {
  io.out('ticketKey\ttier\tpredictedUsd\tprovenance\tnotCoveredSeat');
  for (const row of selectedTickets) {
    io.out(
      [
        row.ticketKey,
        row.tier,
        formatUsd(row.predictedCostUsd),
        row.predictedCostProvenance,
        row.notCoveredSeat ? 'yes' : 'no',
      ].join('\t'),
    );
  }
}

export async function main(argv: readonly string[] = process.argv.slice(2), io?: IO): Promise<number> {
  const sink: IO = io ?? {
    out: (line: string) => process.stdout.write(`${line}\n`),
    err: (line: string) => process.stderr.write(`${line}\n`),
  };

  let args: ParsedArgs | null;
  try {
    args = parseArgs(argv);
  } catch (error) {
    sink.err(error instanceof Error ? error.message : String(error));
    sink.err('');
    sink.err(USAGE);
    return 2;
  }

  if (args === null) {
    sink.out(USAGE);
    return 0;
  }

  try {
    const backlogRaw = JSON.parse(readFileSync(resolve(args.backlogPath), 'utf8')) as unknown;
    const tickets = parseBacklog(backlogRaw);
    const result = buildCampaignScaffolding({
      tickets,
      ledgerDir: args.ledgerDir,
      scorecardPath: args.scorecardOut,
      maxTickets: args.maxTickets,
    });

    if (result.kind === 'refused') {
      if (result.refusal.kind === 'predict-cost-refused') {
        sink.err(
          `REFUSED ${result.refusal.ticketKey}: ${result.refusal.reason} ` +
            '(missing tier and no measured prior is a typed refusal).',
        );
      } else {
        sink.err(`REFUSED: ${result.refusal.reason}`);
      }
      return 1;
    }

    writeScorecard(args.scorecardOut, result.scorecard);
    writeChecklists(args.checklistDir, result.checklistByTicket);
    printSelection(sink, result.selectedTickets);
    return 0;
  } catch (error) {
    sink.err(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

const invoked = process.argv[1]
  ? import.meta.url === pathToFileURL(process.argv[1]).href
  : false;

if (invoked) {
  void main().then((code) => {
    process.exit(code);
  });
}
