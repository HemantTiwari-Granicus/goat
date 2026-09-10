import { promises as fs } from 'node:fs';
import path from 'node:path';
import type { BudgetSnapshot } from './budget.js';
import { MalformedCheckpointError, UnknownCheckpointVersionError } from './errors.js';
import { cloneJson, type JsonValue } from './json.js';
import type { SlotName } from './slots.js';
import { TICKET_STATES, TRANSITION_TRIGGERS, type TicketState, type TransitionTrigger } from './states.js';
import type { HaltRecord, HaltStore } from './stopline.js';

/**
 * Checkpoints are why a headless driver is not a conversation. Every state
 * transition persists one; a driver killed at any point resumes from its last
 * checkpoint without redoing completed stages.
 *
 * **v2** added the two TICKET-CALIBRATION §3a/§3b rework counters.
 *
 * **v3** adds dollar-budget fields beside tokens. They are required for the
 * same reason the counters were: defaulting them would let an old checkpoint
 * claim an exact dollar total it never measured.
 *
 * They are **required**, and the version was bumped rather than accepting them as
 * optional-defaulting-to-0, because those are not the same thing on a cap. A v1
 * checkpoint was written by a build that let `prCommentRework()` run unbounded, so
 * its ticket may already have spent any number of rounds; reading the absent field
 * as 0 would hand exactly those tickets a fresh allowance — the cap failing open on
 * precisely the population it exists to bound, and silently, since a defaulted 0 is
 * byte-identical to a measured 0. `UnknownCheckpointVersionError` already tells the
 * operator the two honest ways out ("migrate the checkpoint or start the ticket from
 * INTAKE"); a wrong number does not announce itself at all.
 *
 * **v4** records both the configured fixer-call ceiling and every fixer call
 * started, before invocation. Older checkpoints cannot reveal whether a
 * cancelled FIXING call already started, so this build refuses them rather
 * than silently granting a fresh allowance.
 */
export const CHECKPOINT_SCHEMA_VERSION = 4;

/** The stages a driver can complete. Completion is recorded, so it is skipped on resume. */
export const STAGE_NAMES = ['triage', 'cluster', 'compile', 'baseline', 'fix', 'verify', 'review'] as const;
export type StageName = (typeof STAGE_NAMES)[number];

export interface TransitionRecord {
  readonly from: TicketState;
  readonly trigger: TransitionTrigger;
  readonly to: TicketState;
  readonly at: string;
  /**
   * Free text attached to the edge. ARCHITECTURE §6 requires one case in
   * particular: a human rejection at the PR is recorded with a failure-mode
   * label, and that table is the input to prompt and pattern-library work.
   */
  readonly note: string | null;
}

export interface Checkpoint {
  readonly schemaVersion: number;
  readonly ticketKey: string;
  readonly state: TicketState;
  /**
   * Stages completed *in the current pass*. A rework loop clears the stages it
   * re-enters, because "completed" must mean "its output is still valid".
   */
  readonly completedStages: readonly StageName[];
  readonly iteration: number;
  /** Fixer invocations started, including ones cancelled or failed before an iteration completed. */
  readonly fixCallsStarted: number;
  /** Frozen at ticket creation so resume cannot silently widen the allowance. */
  readonly maxFixCalls: number;
  /** `|failing|` at the last measurement. Monotonic progress is checked against it. */
  readonly lastFailingCount: number | null;
  /**
   * PR-comment rework rounds spent (TICKET-CALIBRATION §3a) and QE cycles spent
   * (§3b), counted separately because they are separate caps at separate gates.
   *
   * Per **ticket**, never per pass: unlike `completedStages`, a rework loop does
   * not clear them. They persist for the same reason `iteration` does — a cap a
   * restart resets is not a cap, and these two bound the number of fix loops
   * exactly as `iteration` bounds the length of one.
   */
  readonly prReworkRounds: number;
  readonly qeCycles: number;
  readonly budget: BudgetSnapshot;
  readonly slots: Partial<Record<SlotName, JsonValue>>;
  /**
   * The ticket's own transition history. It lives on the checkpoint and is not a
   * slot, so no stage projection can reach it — the same reason `batchHistory`
   * is not contractable.
   */
  readonly history: readonly TransitionRecord[];
  readonly updatedAt: string;
}

export interface CheckpointStore {
  /** Returns the raw parsed JSON, or null. Validation is the driver's job, not the store's. */
  read(ticketKey: string): Promise<unknown | null>;
  write(ticketKey: string, checkpoint: Checkpoint): Promise<void>;
}

const TICKET_STATE_SET: ReadonlySet<string> = new Set(TICKET_STATES);
const TRIGGER_SET: ReadonlySet<string> = new Set(TRANSITION_TRIGGERS);
const STAGE_SET: ReadonlySet<string> = new Set(STAGE_NAMES);

function isRecord(v: unknown): v is Record<string, unknown> {
  return typeof v === 'object' && v !== null && !Array.isArray(v);
}

/**
 * Parse a checkpoint. The version is checked **first**, before any field is
 * read, so a checkpoint from a schema this build does not know is refused for
 * that reason rather than failing later on a field that happens to differ.
 * There is no best-effort path: a driver that guesses at a foreign checkpoint
 * resumes a ticket into a state nobody wrote.
 */
export function parseCheckpoint(raw: unknown): Checkpoint {
  if (!isRecord(raw)) throw new MalformedCheckpointError('not a JSON object');
  const version = raw['schemaVersion'];
  if (version !== CHECKPOINT_SCHEMA_VERSION) {
    throw new UnknownCheckpointVersionError(version, CHECKPOINT_SCHEMA_VERSION);
  }

  const ticketKey = raw['ticketKey'];
  if (typeof ticketKey !== 'string' || ticketKey.length === 0) {
    throw new MalformedCheckpointError('ticketKey must be a non-empty string');
  }

  const state = raw['state'];
  if (typeof state !== 'string' || !TICKET_STATE_SET.has(state)) {
    throw new MalformedCheckpointError(`state ${JSON.stringify(state)} is not a known ticket state`);
  }

  const completedRaw = raw['completedStages'];
  if (!Array.isArray(completedRaw)) throw new MalformedCheckpointError('completedStages must be an array');
  const completedStages: StageName[] = [];
  for (const s of completedRaw) {
    if (typeof s !== 'string' || !STAGE_SET.has(s)) {
      throw new MalformedCheckpointError(`completedStages contains an unknown stage ${JSON.stringify(s)}`);
    }
    completedStages.push(s as StageName);
  }

  const iteration = raw['iteration'];
  if (typeof iteration !== 'number' || !Number.isInteger(iteration) || iteration < 0) {
    throw new MalformedCheckpointError('iteration must be a non-negative integer');
  }
  const fixCallsStarted = counterField(raw, 'fixCallsStarted');
  const maxFixCalls = counterField(raw, 'maxFixCalls');
  if (maxFixCalls < 1 || maxFixCalls > 3) {
    throw new MalformedCheckpointError('maxFixCalls must be an integer from 1 through 3');
  }
  if (fixCallsStarted > maxFixCalls) {
    throw new MalformedCheckpointError('fixCallsStarted may not exceed maxFixCalls');
  }

  const lastFailingRaw = raw['lastFailingCount'];
  let lastFailingCount: number | null;
  if (lastFailingRaw === null) {
    lastFailingCount = null;
  } else if (typeof lastFailingRaw === 'number' && Number.isInteger(lastFailingRaw) && lastFailingRaw >= 0) {
    lastFailingCount = lastFailingRaw;
  } else {
    throw new MalformedCheckpointError('lastFailingCount must be a non-negative integer or null');
  }

  const prReworkRounds = counterField(raw, 'prReworkRounds');
  const qeCycles = counterField(raw, 'qeCycles');

  const budgetRaw = raw['budget'];
  if (!isRecord(budgetRaw)) throw new MalformedCheckpointError('budget must be an object');
  const stageDollarsRaw = budgetRaw['stageDollars'];
  if (!isRecord(stageDollarsRaw)) throw new MalformedCheckpointError('budget.stageDollars must be an object');
  const stageDollars: Record<string, { committedUsd: number; unavailableCount: number }> = {};
  for (const [kind, row] of Object.entries(stageDollarsRaw)) {
    if (!isRecord(row)) throw new MalformedCheckpointError(`budget.stageDollars.${kind} must be an object`);
    stageDollars[kind] = {
      committedUsd: numberField(row, 'committedUsd'),
      unavailableCount: counterField(row, 'unavailableCount'),
    };
  }
  const budget: BudgetSnapshot = {
    capTokens: numberField(budgetRaw, 'capTokens'),
    capUsd: numberField(budgetRaw, 'capUsd'),
    committedTokens: numberField(budgetRaw, 'committedTokens'),
    committedDollars: numberField(budgetRaw, 'committedDollars'),
    callCount: numberField(budgetRaw, 'callCount'),
    unavailableTokenCount: counterField(budgetRaw, 'unavailableTokenCount'),
    unavailableDollarCount: counterField(budgetRaw, 'unavailableDollarCount'),
    stageDollars,
  };

  const slotsRaw = raw['slots'];
  if (!isRecord(slotsRaw)) throw new MalformedCheckpointError('slots must be an object');
  const slots: Partial<Record<SlotName, JsonValue>> = {};
  for (const [k, v] of Object.entries(slotsRaw)) {
    slots[k as SlotName] = cloneJson(v, `checkpoint.slots.${k}`);
  }

  const historyRaw = raw['history'];
  if (!Array.isArray(historyRaw)) throw new MalformedCheckpointError('history must be an array');
  const history: TransitionRecord[] = historyRaw.map((h, i) => {
    if (!isRecord(h)) throw new MalformedCheckpointError(`history[${i}] is not an object`);
    const from = h['from'];
    const to = h['to'];
    const trigger = h['trigger'];
    const at = h['at'];
    if (typeof from !== 'string' || !TICKET_STATE_SET.has(from)) {
      throw new MalformedCheckpointError(`history[${i}].from is not a known state`);
    }
    if (typeof to !== 'string' || !TICKET_STATE_SET.has(to)) {
      throw new MalformedCheckpointError(`history[${i}].to is not a known state`);
    }
    if (typeof trigger !== 'string' || !TRIGGER_SET.has(trigger)) {
      throw new MalformedCheckpointError(`history[${i}].trigger is not a known trigger`);
    }
    if (typeof at !== 'string') throw new MalformedCheckpointError(`history[${i}].at must be a string`);
    const note = h['note'];
    if (note !== null && typeof note !== 'string') {
      throw new MalformedCheckpointError(`history[${i}].note must be a string or null`);
    }
    return { from: from as TicketState, to: to as TicketState, trigger: trigger as TransitionTrigger, at, note };
  });

  const updatedAt = raw['updatedAt'];
  if (typeof updatedAt !== 'string') throw new MalformedCheckpointError('updatedAt must be a string');

  return {
    schemaVersion: CHECKPOINT_SCHEMA_VERSION,
    ticketKey,
    state: state as TicketState,
    completedStages,
    iteration,
    fixCallsStarted,
    maxFixCalls,
    lastFailingCount,
    prReworkRounds,
    qeCycles,
    budget,
    slots,
    history,
    updatedAt,
  };
}

/**
 * A rework counter. Missing is rejected rather than read as 0 — see the note on
 * `CHECKPOINT_SCHEMA_VERSION`. Within a v2 checkpoint the field is always written,
 * so an absent one means the file was hand-edited or truncated, and neither is a
 * reason to hand a ticket a fresh allowance.
 */
function counterField(o: Record<string, unknown>, key: string): number {
  const v = o[key];
  if (typeof v !== 'number' || !Number.isInteger(v) || v < 0) {
    throw new MalformedCheckpointError(`${key} must be a non-negative integer`);
  }
  return v;
}

function numberField(o: Record<string, unknown>, key: string): number {
  const v = o[key];
  if (typeof v !== 'number' || !Number.isFinite(v) || v < 0) {
    throw new MalformedCheckpointError(`budget.${key} must be a non-negative finite number`);
  }
  return v;
}

/** In-process checkpoint store. Real drivers use the file-backed one. */
export class InMemoryCheckpointStore implements CheckpointStore {
  readonly #byTicket = new Map<string, string>();
  /** How many times each ticket's checkpoint has been written — used in tests. */
  readonly writes: string[] = [];

  async read(ticketKey: string): Promise<unknown | null> {
    const raw = this.#byTicket.get(ticketKey);
    return raw === undefined ? null : (JSON.parse(raw) as unknown);
  }

  async write(ticketKey: string, checkpoint: Checkpoint): Promise<void> {
    this.#byTicket.set(ticketKey, JSON.stringify(checkpoint));
    this.writes.push(ticketKey);
  }

  /** Replace the stored JSON wholesale — for testing foreign-schema rejection. */
  poke(ticketKey: string, rawJson: string): void {
    this.#byTicket.set(ticketKey, rawJson);
  }
}

/**
 * Ticket keys become file names, so they are constrained to a portable set.
 * Cross-platform rule 5: no path separators, no drive letters, no reserved
 * characters, nothing that resolves upward.
 */
const SAFE_KEY = /^[A-Za-z0-9][A-Za-z0-9._-]{0,127}$/;

export function checkpointFileName(ticketKey: string): string {
  if (!SAFE_KEY.test(ticketKey) || ticketKey.includes('..')) {
    throw new MalformedCheckpointError(
      `ticket key ${JSON.stringify(ticketKey)} is not usable as a file name; ` +
        `expected [A-Za-z0-9][A-Za-z0-9._-]{0,127} with no '..'`,
    );
  }
  return `${ticketKey}.checkpoint.json`;
}

/** File-backed checkpoint store. Writes are temp-then-rename so a kill mid-write cannot corrupt one. */
export class FileCheckpointStore implements CheckpointStore {
  readonly #dir: string;

  constructor(dir: string) {
    this.#dir = dir;
  }

  async read(ticketKey: string): Promise<unknown | null> {
    const file = path.join(this.#dir, checkpointFileName(ticketKey));
    let text: string;
    try {
      text = await fs.readFile(file, 'utf8');
    } catch (err) {
      if (isNotFound(err)) return null;
      throw err;
    }
    return JSON.parse(stripBom(text)) as unknown;
  }

  async write(ticketKey: string, checkpoint: Checkpoint): Promise<void> {
    const file = path.join(this.#dir, checkpointFileName(ticketKey));
    const tmp = `${file}.tmp`;
    await fs.mkdir(this.#dir, { recursive: true });
    await fs.writeFile(tmp, `${JSON.stringify(checkpoint, null, 2)}\n`, 'utf8');
    await fs.rename(tmp, file);
  }
}

/**
 * File-backed halt store. The halt sentinel is what makes stop-the-line survive
 * a process restart: a new driver in a new process still finds it and refuses.
 */
export class FileHaltStore implements HaltStore {
  readonly #file: string;

  constructor(dir: string, fileName = 'HALT.json') {
    this.#file = path.join(dir, fileName);
  }

  async readHalt(): Promise<HaltRecord | null> {
    let text: string;
    try {
      text = await fs.readFile(this.#file, 'utf8');
    } catch (err) {
      if (isNotFound(err)) return null;
      throw err;
    }
    let raw: unknown;
    try {
      raw = JSON.parse(stripBom(text));
    } catch {
      raw = null;
    }
    if (!isRecord(raw)) {
      // A halt file that will not parse is still a halt. Reading it as "no halt"
      // would be the logs-and-continues failure by another route: the sentinel
      // exists, so the line is stopped, whatever its contents say.
      return {
        haltedAt: 'unknown',
        ticketKey: 'unknown',
        detectedBy: 'human',
        verifierVerdict: 'PASS',
        finding: `the halt record at ${this.#file} is unreadable; treating the line as stopped`,
        reason: 'unreadable halt record',
      };
    }
    return raw as unknown as HaltRecord;
  }

  async writeHalt(record: HaltRecord): Promise<void> {
    await fs.mkdir(path.dirname(this.#file), { recursive: true });
    // `wx` — never overwrite an existing halt. The first false pass owns the record.
    try {
      await fs.writeFile(this.#file, `${JSON.stringify(record, null, 2)}\n`, { encoding: 'utf8', flag: 'wx' });
    } catch (err) {
      if ((err as NodeJS.ErrnoException).code === 'EEXIST') return;
      throw err;
    }
  }
}

function isNotFound(err: unknown): boolean {
  return (err as NodeJS.ErrnoException | null)?.code === 'ENOENT';
}

/** Files written on Windows can arrive with a BOM; JSON.parse rejects one. */
function stripBom(text: string): string {
  return text.charCodeAt(0) === 0xfeff ? text.slice(1) : text;
}
