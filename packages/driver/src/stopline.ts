import { CampaignHaltedError } from './errors.js';

/**
 * STOP THE LINE.
 *
 * SESSION-REPORT-cost-critique §3.9 — the do-not-cut list: *"a headless loop
 * that logs-and-continues past a false pass converts the campaign's strongest
 * safety property into a dashboard entry."*
 *
 * A false pass is: the verifier said PASS, and a human, QE, the sweep, or an
 * adjudicated refuter finding shows the defect still alive (TICKET-CALIBRATION
 * §3a, §3b). When that happens the campaign stops. Not this ticket — the
 * campaign.
 *
 * Why this is a latch and not a flag:
 *
 *  - There is no `resume()`, no `clear()`, no constructor option, and no config
 *    key anywhere in this package that suppresses it. Grep for one; the absence
 *    is the point.
 *  - `stopTheLine` is typed `Promise<never>`. It has no normal return, so a
 *    caller cannot write `if (await halt(...)) continue`.
 *  - The halt is persisted through `HaltStore` **before** it is thrown, and
 *    `Campaign.open` refuses to return a Campaign when a halt record exists. A
 *    caller who swallows the thrown error and restarts the process gets the
 *    refusal again, from disk. Clearing it is a deliberate act outside this
 *    code — which is exactly what "a human must come and look" means.
 *  - Every public driver entry point calls `assertRunnable()` first, so
 *    swallowing the abort and calling the next method throws the same error.
 */
export interface HaltRecord {
  readonly haltedAt: string;
  readonly ticketKey: string;
  readonly detectedBy: FalsePassSource;
  readonly verifierVerdict: 'PASS';
  readonly finding: string;
  readonly reason: string;
}

/**
 * Who found the defect alive after a PASS.
 *
 * `refuter` appears here only after adjudication *upheld* the finding. An
 * un-adjudicated refuter claim never halts the campaign: refuters err toward
 * strictness (the MOS-1917 rest-state finding was overruled and was wrong), and
 * a driver that halted on an unreviewed refuter claim would be the same
 * auto-accept defect wearing a safety badge.
 */
export type FalsePassSource = 'human' | 'qe-gate' | 'independent-sweep' | 'refuter-upheld-by-adjudication';

export interface FalsePassEvidence {
  readonly ticketKey: string;
  readonly detectedBy: FalsePassSource;
  /** What was seen. Must be non-empty: a halt with no evidence cannot be reviewed. */
  readonly finding: string;
}

export interface HaltStore {
  /** The persisted halt, or null. Must survive process restart. */
  readHalt(): Promise<HaltRecord | null>;
  /** Persist the halt. Called before the error is thrown, never after. */
  writeHalt(record: HaltRecord): Promise<void>;
}

export interface Clock {
  now(): string;
}

export class Campaign {
  #halt: HaltRecord | null = null;
  readonly #store: HaltStore;
  readonly #clock: Clock;

  private constructor(store: HaltStore, clock: Clock, halt: HaltRecord | null) {
    this.#store = store;
    this.#clock = clock;
    this.#halt = halt;
  }

  /**
   * Open a campaign. Throws `CampaignHaltedError` if the store already holds a
   * halt — a previous run's stop-the-line, possibly from a previous process.
   */
  static async open(store: HaltStore, clock: Clock): Promise<Campaign> {
    const existing = await store.readHalt();
    if (existing !== null) {
      throw new CampaignHaltedError(existing.haltedAt, existing.reason, formatEvidence(existing));
    }
    return new Campaign(store, clock, null);
  }

  get halted(): boolean {
    return this.#halt !== null;
  }

  /** Called at the top of every public driver entry point. */
  assertRunnable(): void {
    const h = this.#halt;
    if (h !== null) {
      throw new CampaignHaltedError(h.haltedAt, h.reason, formatEvidence(h));
    }
  }

  /**
   * Trip the latch. Persists first, then throws. Never returns.
   *
   * There is no counterpart that untrips it.
   */
  async stopTheLine(evidence: FalsePassEvidence): Promise<never> {
    if (evidence.finding.trim().length === 0) {
      // Still halts — an evidence-less halt is worse than a halt, not better —
      // but the record says so plainly rather than looking like a clean stop.
      evidence = { ...evidence, finding: '(no evidence text supplied by the detector — investigate the detector too)' };
    }
    const record: HaltRecord = {
      haltedAt: this.#clock.now(),
      ticketKey: evidence.ticketKey,
      detectedBy: evidence.detectedBy,
      verifierVerdict: 'PASS',
      finding: evidence.finding,
      reason: `false pass on ${evidence.ticketKey}: the verifier said PASS and ${evidence.detectedBy} found the defect alive`,
    };
    if (this.#halt === null) {
      this.#halt = record;
      await this.#store.writeHalt(record);
    }
    const h = this.#halt;
    throw new CampaignHaltedError(h.haltedAt, h.reason, formatEvidence(h));
  }
}

function formatEvidence(r: HaltRecord): string {
  return [
    `  ticket:      ${r.ticketKey}`,
    `  detected by: ${r.detectedBy}`,
    `  verifier:    ${r.verifierVerdict}`,
    `  finding:     ${r.finding}`,
  ].join('\n');
}

/** An in-process halt store. Real campaigns use the file-backed one. */
export class InMemoryHaltStore implements HaltStore {
  #record: HaltRecord | null = null;
  async readHalt(): Promise<HaltRecord | null> {
    return this.#record;
  }
  async writeHalt(record: HaltRecord): Promise<void> {
    this.#record ??= record;
  }
}
