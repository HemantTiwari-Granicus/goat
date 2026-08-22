import { DIFFICULTIES, type Difficulty } from './difficulty.js';
import { BacklogFormatError, InvalidFieldError, MissingFieldError, SelectionRefusedError } from './errors.js';
import { parseFrozenPrediction, rejectTier, type FrozenPrediction } from './prediction.js';
import { predictCost, type MeasuredPrior, type PredictedCost } from './predicted-cost.js';
import type { PriceSchedule } from './price-schedule.js';
import { requireVisibleText } from './text.js';

/** Batch two is ten tickets (batch-two §2). Overridable, because the queue may be shallower. */
export const DEFAULT_WINDOW_TICKETS = 10;

export interface BacklogTicket {
  readonly ticketKey: string;
  readonly prediction: FrozenPrediction;
  /** Required; `null` says there is no prior. See `MeasuredPrior`. */
  readonly measuredPrior: MeasuredPrior | null;
}

export interface SelectedTicket {
  readonly ticket: BacklogTicket;
  readonly predictedCost: PredictedCost;
}

export interface Selection {
  readonly chosen: readonly SelectedTicket[];
  readonly deferred: readonly BacklogTicket[];
  readonly byDifficulty: Readonly<Record<Difficulty, number>>;
}

const TICKET_KEYS: ReadonlySet<string> = new Set(['ticketKey', 'prediction', 'measuredPrior']);
const PRIOR_KEYS: ReadonlySet<string> = new Set(['usd', 'priceScheduleId', 'source']);

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/**
 * Read a backlog file. **This reads a file. It never calls Jira** — the intake
 * pull is a separate, human-authorised step, and there is no HTTP client
 * anywhere in this package.
 *
 * The shape is `{"tickets": [...]}`. Anything else is refused rather than
 * coerced: a backlog is the boundary the whole campaign's work comes through, and
 * a guessed shape here is a guessed ticket list.
 */
export function parseBacklog(text: string): readonly BacklogTicket[] {
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch (err) {
    throw new BacklogFormatError(`not valid JSON — ${err instanceof Error ? err.message : String(err)}`);
  }
  if (!isRecord(parsed)) {
    throw new BacklogFormatError('expected a top-level object of the form {"tickets": [...]}');
  }
  const list = parsed['tickets'];
  if (!Array.isArray(list)) {
    throw new BacklogFormatError('expected a "tickets" array at the top level');
  }
  return list.map((entry, i) => parseTicket(`tickets[${i}]`, entry));
}

function parseTicket(path: string, raw: unknown): BacklogTicket {
  if (!isRecord(raw)) throw new InvalidFieldError(path, raw, 'expected a ticket object');

  rejectTier(path, raw);
  const unknown = Object.keys(raw).filter((k) => !TICKET_KEYS.has(k));
  if (unknown.length > 0) {
    // A backlog is a closed set for the same reason driver config is: an
    // unrecognised key reads like a field that took effect.
    throw new InvalidFieldError(
      path,
      unknown.sort(),
      `unrecognised key(s). A ticket carries exactly ${[...TICKET_KEYS].join(', ')}`,
    );
  }

  return {
    ticketKey: requireVisibleText(`${path}.ticketKey`, raw['ticketKey']),
    prediction: parseFrozenPrediction(`${path}.prediction`, raw['prediction']),
    measuredPrior: parsePrior(`${path}.measuredPrior`, raw['measuredPrior']),
  };
}

function parsePrior(path: string, raw: unknown): MeasuredPrior | null {
  if (raw === undefined) {
    throw new MissingFieldError(
      path,
      'write null to say this ticket has no measured prior. Omitting it and declaring none are ' +
        'different claims, and only one of them is auditable.',
    );
  }
  if (raw === null) return null;
  if (!isRecord(raw)) throw new InvalidFieldError(path, raw, 'expected null, or {usd, priceScheduleId, source}');
  const unknown = Object.keys(raw).filter((k) => !PRIOR_KEYS.has(k));
  if (unknown.length > 0) {
    throw new InvalidFieldError(path, unknown.sort(), `unrecognised key(s); a prior carries ${[...PRIOR_KEYS].join(', ')}`);
  }
  const usd = raw['usd'];
  if (typeof usd !== 'number') throw new InvalidFieldError(`${path}.usd`, usd, 'expected a number of dollars');
  return {
    usd,
    // The prior's own schedule, never the active one. Finding 9.
    priceScheduleId: requireVisibleText(`${path}.priceScheduleId`, raw['priceScheduleId']),
    source: requireVisibleText(`${path}.source`, raw['source']),
  };
}

/**
 * The window: easy → medium → hard, sequential, with at least one deliberately
 * NOT_COVERED ticket inside it so the batch is not cherry-picked (batch-two §2
 * step 3, the T5/MOS-1917 principle).
 */
export function selectWindow(
  tickets: readonly BacklogTicket[],
  maxTickets: number = DEFAULT_WINDOW_TICKETS,
  schedule?: PriceSchedule,
): Selection {
  if (!Number.isInteger(maxTickets) || maxTickets <= 0) {
    throw new InvalidFieldError('maxTickets', maxTickets, 'expected a positive integer window size');
  }
  if (tickets.length === 0) {
    throw new SelectionRefusedError('empty-backlog', 'the backlog file lists no tickets, so there is nothing to order');
  }

  const ordered = DIFFICULTIES.flatMap((d) => tickets.filter((t) => t.prediction.difficulty === d));
  const window = ordered.slice(0, maxTickets);

  // The seat check, split in two. Finding 13: the rejected branch ran one check
  // after the slice, so a ticket that *was* marked but sorted outside the window
  // was told "mark a candidate with notCovered: true" — the thing the operator had
  // already done. These are different problems with different fixes.
  const markedAnywhere = ordered.filter((t) => t.prediction.classifyVerdict === 'NOT_COVERED');
  if (markedAnywhere.length === 0) {
    throw new SelectionRefusedError(
      'no-candidate-marked',
      `none of the ${tickets.length} backlog tickets carries prediction.classifyVerdict "NOT_COVERED". ` +
        `Mark the deliberately-uncovered candidate so the batch is not cherry-picked.`,
    );
  }
  const markedInWindow = window.filter((t) => t.prediction.classifyVerdict === 'NOT_COVERED');
  if (markedInWindow.length === 0) {
    const positions = markedAnywhere.map((t) => `${t.ticketKey} at position ${ordered.indexOf(t) + 1}`);
    throw new SelectionRefusedError(
      'marked-candidate-outside-window',
      `${markedAnywhere.length} ticket(s) are marked NOT_COVERED, so the marking is not the problem — ` +
        `they sort outside the ${maxTickets}-ticket window: ${positions.join(', ')} of ${ordered.length}. ` +
        `Widen the window to ${Math.min(...markedAnywhere.map((t) => ordered.indexOf(t) + 1))}, or drop a ` +
        `ticket that sorts ahead of one of them. Do not re-mark anything; it is already marked.`,
    );
  }

  return {
    chosen: window.map((ticket) => ({
      ticket,
      predictedCost: predictCost({ difficulty: ticket.prediction.difficulty, measuredPrior: ticket.measuredPrior }, schedule),
    })),
    deferred: ordered.slice(maxTickets),
    byDifficulty: {
      easy: window.filter((t) => t.prediction.difficulty === 'easy').length,
      medium: window.filter((t) => t.prediction.difficulty === 'medium').length,
      hard: window.filter((t) => t.prediction.difficulty === 'hard').length,
    },
  };
}

/** The selection table, with the predicted-$ column the plan asks B5 to add (§6). */
export function renderSelection(selection: Selection): string {
  const lines: string[] = [
    '# Batch-two selection — easy \u2192 medium \u2192 hard',
    '',
    `${selection.chosen.length} in the window, ${selection.deferred.length} deferred ` +
      `(easy ${selection.byDifficulty.easy} / medium ${selection.byDifficulty.medium} / hard ${selection.byDifficulty.hard}).`,
    '',
    'Predicted dollars are **list-price-equivalent** (ADR 0005 §A.4) and carry the ceilings printed below.',
    '',
    '| # | Ticket | Difficulty | Frozen verdict | Predicted $ | Provenance | Schedule |',
    '|---:|---|---|---|---:|---|---|',
  ];
  selection.chosen.forEach(({ ticket, predictedCost }, i) => {
    lines.push(
      `| ${i + 1} | ${ticket.ticketKey} | ${ticket.prediction.difficulty} | ` +
        `${ticket.prediction.classifyVerdict} | $${predictedCost.usd.toFixed(4)} | ` +
        `${predictedCost.provenance} | ${predictedCost.priceScheduleId} |`,
    );
  });
  if (selection.deferred.length > 0) {
    lines.push('', '## Deferred', '');
    for (const t of selection.deferred) lines.push(`- ${t.ticketKey} (${t.prediction.difficulty})`);
  }
  const ceilings = new Set(selection.chosen.flatMap((c) => c.predictedCost.ceilings));
  lines.push('', '## Ceilings on every predicted dollar above', '');
  for (const c of ceilings) lines.push(`- ${c}`);
  return lines.join('\n') + '\n';
}
