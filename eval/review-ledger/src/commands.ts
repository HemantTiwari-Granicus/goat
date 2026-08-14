/**
 * `review-ledger` — the two operations this instrument supports, as
 * functions of (argv, io) → exit code, so tests can drive real commands
 * against a fake `io` instead of spawning a process and grepping stdout.
 *
 * There is deliberately no third operation: no `--edit`, no `--amend`, no
 * `--fix`. A correction is a new record.
 *
 * Exit codes: 0 success, 1 refused (malformed input; nothing written),
 * 2 usage, 3 stats ran but the ledger has zero recorded verdicts (not a
 * failure — an empty ledger is a legitimate, if uninteresting, state — but
 * distinct from 0 so a script cannot mistake "ran, saw nothing" for
 * "ran, and computed a rate over observations").
 */
import { readFile } from 'node:fs/promises';
import { resolve as resolvePath } from 'node:path';
import { createReviewLedger } from './writer.js';
import { fillReviewVerdictDefaults } from './record.js';
import { collectReviewLedgerStats, formatReviewLedgerStats } from './stats.js';
import { InvalidReviewVerdictError } from './types.js';

export interface Io {
  out(text: string): void;
  err(text: string): void;
}

export const consoleIo: Io = {
  out: (t) => process.stdout.write(t.endsWith('\n') ? t : `${t}\n`),
  err: (t) => process.stderr.write(t.endsWith('\n') ? t : `${t}\n`),
};

export const USAGE = `review-ledger — record a human review verdict; report precision-at-merge

  review-ledger record --input <file|-> --ledger <path> [--json]
      Validate the JSON object in <file> (or stdin, with "-") against the
      verdict schema and append it. Recording a rejection takes exactly the
      same shape as recording an acceptance: only failureMode differs, and
      that follows from the verdict, not from extra flags.
      schemaVersion, verdictId, and recordedAt are filled in when absent.
      Refused input (missing field, unknown verdict, bad failureMode
      pairing, ...) writes nothing and exits 1.

  review-ledger stats --ledger <path> [--json]
      Total verdicts, counts per verdict, counts per failureMode, and
      precision-at-merge (accepted / total). Refuses (does not print 0%)
      when the ledger has no recorded verdicts. Exit 3 when it does.

There is no --edit, --amend, or --fix. Corrections are new records.`;

export function parseFlags(argv: readonly string[]): Record<string, string> {
  const flags: Record<string, string> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i]!;
    if (!a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    if (eq > 0) {
      flags[a.slice(2, eq)] = a.slice(eq + 1);
    } else {
      const name = a.slice(2);
      const next = argv[i + 1];
      flags[name] = next !== undefined && !next.startsWith('--') ? (i++, next) : 'true';
    }
  }
  return flags;
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}

export async function cmdRecord(argv: readonly string[], io: Io): Promise<number> {
  const flags = parseFlags(argv);
  const ledgerPath = flags['ledger'];
  const inputPath = flags['input'];
  if (!ledgerPath || ledgerPath === 'true') {
    io.err('record requires --ledger <path>');
    return 2;
  }
  if (!inputPath) {
    io.err('record requires --input <file|-> (a JSON object matching the verdict schema)');
    return 2;
  }

  let raw: string;
  try {
    raw = inputPath === '-' ? await readStdin() : await readFile(resolvePath(inputPath), 'utf8');
  } catch (err) {
    io.err(`could not read --input: ${err instanceof Error ? err.message : String(err)}`);
    return 2;
  }

  let candidate: unknown;
  try {
    candidate = JSON.parse(raw);
  } catch (err) {
    io.err(`--input is not valid JSON: ${err instanceof Error ? err.message : String(err)}`);
    return 2;
  }

  const ledger = createReviewLedger(resolvePath(ledgerPath));
  try {
    const stored = await ledger.append(fillReviewVerdictDefaults(candidate));
    if (flags['json'] === 'true') {
      io.out(JSON.stringify(stored, null, 2));
    } else {
      io.out(`RECORDED — ${stored.verdictId} (${stored.verdict}) -> ${ledger.path}`);
    }
    return 0;
  } catch (err) {
    if (err instanceof InvalidReviewVerdictError) {
      io.err(err.message);
      return 1;
    }
    throw err;
  }
}

export async function cmdStats(argv: readonly string[], io: Io): Promise<number> {
  const flags = parseFlags(argv);
  const ledgerPath = flags['ledger'];
  if (!ledgerPath || ledgerPath === 'true') {
    io.err('stats requires --ledger <path>');
    return 2;
  }

  const ledger = createReviewLedger(resolvePath(ledgerPath));
  const { records, malformed } = await ledger.readAll();
  const stats = collectReviewLedgerStats(records, malformed);

  if (flags['json'] === 'true') {
    io.out(JSON.stringify(stats, null, 2));
  } else {
    io.out(formatReviewLedgerStats(stats));
  }
  return stats.total === 0 ? 3 : 0;
}

export async function run(argv: readonly string[], io: Io = consoleIo): Promise<number> {
  const [command, ...rest] = argv;
  switch (command) {
    case 'record':
      return cmdRecord(rest, io);
    case 'stats':
      return cmdStats(rest, io);
    case 'help':
    case undefined:
      io.out(USAGE);
      return 0;
    default:
      io.err(USAGE);
      return 2;
  }
}
