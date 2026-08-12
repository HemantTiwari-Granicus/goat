/**
 * `wcag-infer` — the small runner.
 *
 * Three things, no more:
 *
 *   prompt                        print the classifier prompt (what the MCP tool returns)
 *   classify --tickets <dir>      run the deterministic baseline over a directory
 *   ingest   --answers <dir>      validate answers produced by the host/subagent arm
 *
 * There is no arm here that calls a model over the network, because there is no
 * credential and there is not going to be one: the host classifies, this server
 * validates. `ingest` is how a host-driven arm gets scored — the answers land
 * as files and go through the same validator the MCP path uses.
 */
import { CLASSIFIER_PROMPT, buildClassificationRequest } from './prompt.js';
import { createKeywordBaseline } from './baseline.js';
import { loadTickets, runArm, runFromAnswers, writeRun } from './runner.js';

interface Args {
  readonly command: string;
  readonly flags: Readonly<Record<string, string>>;
}

function parse(argv: readonly string[]): Args {
  const [command = 'help', ...rest] = argv;
  const flags: Record<string, string> = {};
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (!a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    if (eq > 0) flags[a.slice(2, eq)] = a.slice(eq + 1);
    else {
      const next = rest[i + 1];
      flags[a.slice(2)] = next && !next.startsWith('--') ? (i++, next) : 'true';
    }
  }
  return { command, flags };
}

const USAGE = `wcag-infer — ticket prose to a compile key

  wcag-infer prompt [--ticket-file <path>]
      Print the classifier prompt. With --ticket-file, print prompt + that
      ticket, which is what one isolated subagent in the model arm receives.

  wcag-infer classify --tickets <dir> --out <file> [--condition full|prose]
      Run the deterministic keyword baseline. No credentials, no network.

  wcag-infer ingest --answers <dir> --out <file> --arm <name> [--tickets <dir>]
      Validate answers produced elsewhere (host model, subagents) into the same
      predictions shape. --tickets, if given, is used only to notice tickets
      that got no answer.

Predictions are written as { ticketKey: { key, params, abstained, reason } };
run metadata goes to <out>.meta.json.`;

async function main(): Promise<number> {
  const { command, flags } = parse(process.argv.slice(2));

  if (command === 'prompt') {
    const file = flags['ticket-file'];
    if (file) {
      const { readFile } = await import('node:fs/promises');
      process.stdout.write(buildClassificationRequest(await readFile(file, 'utf8')));
    } else {
      process.stdout.write(CLASSIFIER_PROMPT);
    }
    process.stdout.write('\n');
    return 0;
  }

  if (command === 'classify') {
    const ticketsDir = flags['tickets'];
    const out = flags['out'];
    if (!ticketsDir || !out) {
      process.stderr.write(`${USAGE}\n`);
      return 2;
    }
    const run = await runArm({
      client: createKeywordBaseline(),
      ticketsDir,
      ...(flags['condition'] ? { condition: flags['condition'] } : {}),
    });
    await writeRun(out, run);
    process.stderr.write(`${JSON.stringify(run.meta.counts)}\n`);
    return 0;
  }

  if (command === 'ingest') {
    const answersDir = flags['answers'];
    const out = flags['out'];
    const arm = flags['arm'];
    if (!answersDir || !out || !arm) {
      process.stderr.write(`${USAGE}\n`);
      return 2;
    }
    const expected = flags['tickets'] ? (await loadTickets(flags['tickets'])).map((t) => t.ticketKey) : [];
    const run = await runFromAnswers({
      arm,
      answersDir,
      expectedTicketKeys: expected,
      ...(flags['condition'] ? { condition: flags['condition'] } : {}),
    });
    await writeRun(out, run);
    process.stderr.write(`${JSON.stringify(run.meta.counts)}\n`);
    return 0;
  }

  process.stdout.write(`${USAGE}\n`);
  return command === 'help' ? 0 : 2;
}

main().then(
  (code) => process.exit(code),
  (err: unknown) => {
    process.stderr.write(`${err instanceof Error ? err.stack : String(err)}\n`);
    process.exit(1);
  },
);
