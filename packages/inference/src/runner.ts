/**
 * Run one arm over a directory of ticket texts and write a predictions file.
 *
 * The output file is EXACTLY the Phase 3 contract and nothing else:
 *
 *     { "<ticketKey>": { "key", "params", "abstained", "reason", … } }
 *
 * Run metadata goes to a sidecar rather than into the object, because the
 * scorer is being built against that shape by another track and a stray
 * top-level `_meta` entry would read as a ticket.
 *
 * The runner is condition-agnostic on purpose. PHASE3 §2 reports every number
 * twice — `full` (verbatim) and `prose` (Technical Requirements block stripped)
 * — and those are simply two input directories. Stripping is `eval/phase3`'s
 * job; doing it here would hide the control inside the thing being controlled.
 */
import { readdir, readFile, writeFile, mkdir } from 'node:fs/promises';
import { basename, extname, join, dirname } from 'node:path';
import type { InferenceClient } from './client.js';
import { classifyFromAnswer } from './client.js';
import type { Prediction } from './validate.js';

export interface LoadedTicket {
  readonly ticketKey: string;
  readonly text: string;
  readonly sourceFile: string;
}

const TEXT_EXT = new Set(['.txt', '.md', '.markdown', '.text']);

/**
 * Read every ticket in a directory.
 *
 * Deliberately permissive about field names: this package must not encode any
 * knowledge of how the eval set happens to be shaped. A `.json` ticket is read
 * through a list of plausible title/body spellings, including the Jira export's
 * nested `fields`, and the ticket key comes from an explicit `key` field or
 * from the filename.
 */
export async function loadTickets(dir: string): Promise<LoadedTicket[]> {
  const names = (await readdir(dir)).filter((n) => !n.startsWith('.')).sort();
  const out: LoadedTicket[] = [];
  for (const name of names) {
    const ext = extname(name).toLowerCase();
    const path = join(dir, name);
    if (ext === '.json') {
      const raw = JSON.parse(await readFile(path, 'utf8')) as unknown;
      const t = fromJson(raw, basename(name, ext));
      if (t) out.push({ ...t, sourceFile: path });
      continue;
    }
    if (TEXT_EXT.has(ext)) {
      const text = await readFile(path, 'utf8');
      out.push({ ticketKey: basename(name, ext), text, sourceFile: path });
    }
  }
  return out;
}

function fromJson(raw: unknown, fallbackKey: string): { ticketKey: string; text: string } | undefined {
  if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) return undefined;
  const o = raw as Record<string, unknown>;
  const fields = (typeof o['fields'] === 'object' && o['fields'] !== null ? o['fields'] : {}) as Record<
    string,
    unknown
  >;
  const pick = (...names: string[]): string => {
    for (const n of names) {
      const v = o[n] ?? fields[n];
      if (typeof v === 'string' && v.trim() !== '') return v;
    }
    return '';
  };
  const ticketKey = pick('key', 'ticketKey', 'id') || fallbackKey;
  const title = pick('title', 'summary', 'name');
  const body = pick('body', 'description', 'text', 'content');
  const text = [title, body].filter(Boolean).join('\n\n');
  return text.trim() === '' ? undefined : { ticketKey, text };
}

export type Predictions = Record<string, Prediction>;

export interface RunMeta {
  readonly arm: string;
  readonly condition: string;
  readonly ticketsDir: string;
  readonly ticketCount: number;
  readonly generatedAt: string;
  readonly counts: {
    readonly emitted: number;
    readonly abstained: number;
    readonly refused: number;
    readonly byAbstentionCode: Record<string, number>;
  };
}

export interface RunResult {
  readonly predictions: Predictions;
  readonly meta: RunMeta;
}

export interface RunOptions {
  readonly client: InferenceClient;
  readonly ticketsDir: string;
  /** Free-text label, e.g. `full` or `prose`. Recorded, never interpreted. */
  readonly condition?: string;
}

export async function runArm(opts: RunOptions): Promise<RunResult> {
  const tickets = await loadTickets(opts.ticketsDir);
  const predictions: Predictions = {};
  for (const t of tickets) {
    predictions[t.ticketKey] = await opts.client.classify({ ticketKey: t.ticketKey, text: t.text });
  }
  return {
    predictions,
    meta: summarise(predictions, {
      arm: opts.client.name,
      condition: opts.condition ?? 'unspecified',
      ticketsDir: opts.ticketsDir,
    }),
  };
}

/**
 * Build predictions from answers produced somewhere else.
 *
 * This is how the model arm runs with no credentials: PHASE3 §6 drives it with
 * isolated subagents, one per ticket, each given only the prompt and that
 * ticket's text. Their replies land in a directory as `<ticketKey>.json` (or
 * `.txt` holding the raw reply) and come through the SAME validator the
 * production MCP path uses — so a hallucinated key is refused identically in
 * both, and the two arms are scored on one namespace.
 */
export async function runFromAnswers(opts: {
  readonly arm: string;
  readonly answersDir: string;
  readonly condition?: string;
  /** Tickets with no answer file. Recorded as a server refusal, never as an abstention. */
  readonly expectedTicketKeys?: readonly string[];
}): Promise<RunResult> {
  const names = (await readdir(opts.answersDir)).filter((n) => !n.startsWith('.')).sort();
  const predictions: Predictions = {};
  for (const name of names) {
    const ext = extname(name).toLowerCase();
    if (ext !== '.json' && !TEXT_EXT.has(ext)) continue;
    const ticketKey = basename(name, ext);
    const raw = await readFile(join(opts.answersDir, name), 'utf8');
    predictions[ticketKey] = classifyFromAnswer(raw);
  }
  for (const k of opts.expectedTicketKeys ?? []) {
    if (!(k in predictions)) {
      predictions[k] = {
        key: null,
        params: {},
        abstained: true,
        reason: `refused: no answer file for ${k} in ${opts.answersDir}`,
        abstainKey: null,
        abstentionCode: 'refused',
        requirements: [],
        uncoveredRequirements: [],
      };
    }
  }
  return {
    predictions,
    meta: summarise(predictions, { arm: opts.arm, condition: opts.condition ?? 'unspecified', ticketsDir: opts.answersDir }),
  };
}

function summarise(
  predictions: Predictions,
  base: { arm: string; condition: string; ticketsDir: string },
): RunMeta {
  const byAbstentionCode: Record<string, number> = {};
  let emitted = 0;
  let abstained = 0;
  let refused = 0;
  for (const p of Object.values(predictions)) {
    if (p.abstained) {
      abstained += 1;
      const code = p.abstentionCode ?? 'unspecified';
      byAbstentionCode[code] = (byAbstentionCode[code] ?? 0) + 1;
      if (code === 'refused') refused += 1;
    } else {
      emitted += 1;
    }
  }
  return {
    ...base,
    ticketCount: Object.keys(predictions).length,
    generatedAt: new Date().toISOString(),
    counts: { emitted, abstained, refused, byAbstentionCode },
  };
}

/** Write the predictions file plus its metadata sidecar. */
export async function writeRun(outFile: string, run: RunResult): Promise<void> {
  await mkdir(dirname(outFile), { recursive: true });
  await writeFile(outFile, `${JSON.stringify(run.predictions, null, 2)}\n`, 'utf8');
  const meta = outFile.replace(/\.json$/, '') + '.meta.json';
  await writeFile(meta, `${JSON.stringify(run.meta, null, 2)}\n`, 'utf8');
}
