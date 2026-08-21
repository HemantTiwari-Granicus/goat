import { CampaignHaltedError, type TicketState } from '@wcag-bot/driver';
import { decide, type Decision } from './decide.js';
import {
  BlockedByPendingReviewError,
  InterruptedDecisionError,
  InvalidWatchConfigError,
  SourceUnavailableError,
} from './errors.js';
import type { TicketGateway } from './gateway.js';
import {
  decisionIdOf,
  emptyJournal,
  interruptedEntry,
  openPark,
  parseJournal,
  seenDigests,
  seenIds,
  type JournalEntry,
  type JournalStore,
  type WatchJournal,
} from './journal.js';
import type { SurfaceSnapshot, WatchSource } from './observation.js';

/**
 * The poll loop, one ticket at a time.
 *
 * TICKET-CALIBRATION §7 requires this component before the first real PR opens,
 * and §3b says why in one sentence: *"no interactive session can sit at a QE gate
 * that fires days after merge."* Everything else in the pipeline runs inside a
 * session. This runs on a timer, so it is the only part that has to be safe when
 * nobody is watching it.
 *
 * It does exactly three things per poll: read every surface, derive one decision,
 * apply it. It authors nothing, publishes nothing, and holds no credential.
 */

export interface WatcherConfig {
  readonly ticketKey: string;
  /**
   * Comment authors that are the bot itself. Their comments never park a ticket.
   *
   * Omitting it excludes nobody, so the watcher parks more rather than less —
   * see `DecideInput.botIdentities` for why that is the only direction a default
   * may point here.
   */
  readonly botIdentities?: readonly string[];
}

export interface PollResult {
  readonly ticketKey: string;
  readonly stateBefore: TicketState;
  readonly decision: Decision;
  /**
   * What the gateway did about it. `'none'` for `idle` and `park`, which move no
   * ticket, and for a decision whose gateway call was refused.
   *
   * `'recordHumanFalsePass'` is in the union because `#call` produces it, but it
   * is never seen on a *returned* result: a stop-the-line poll re-throws the
   * halt rather than returning. That is the whole point — see `#apply`.
   */
  readonly applied: 'none' | 'prCommentRework' | 'qeFailsRework' | 'humanApproves' | 'humanRejects' | 'qePasses' | 'recordHumanFalsePass';
  /** Present when the gateway refused the call. The ticket did not move. */
  readonly refusal: string | null;
}

export interface WatcherDeps {
  readonly gateway: TicketGateway;
  readonly sources: readonly WatchSource[];
  readonly store: JournalStore;
  /** Injected so tests are deterministic and journals are reproducible. */
  readonly now: () => Date;
}

export class TicketWatcher {
  readonly #config: WatcherConfig;
  readonly #deps: WatcherDeps;
  readonly #botIdentities: ReadonlySet<string>;

  constructor(config: WatcherConfig, deps: WatcherDeps) {
    if (typeof config.ticketKey !== 'string' || config.ticketKey.trim().length === 0) {
      throw new InvalidWatchConfigError('ticketKey must be a non-empty string');
    }
    if (deps.sources.length === 0) {
      // A watcher with no sources would report `idle` forever, which is
      // indistinguishable from a watched ticket on which nothing is happening.
      // The two must never share a representation.
      throw new InvalidWatchConfigError('a watcher needs at least one source; one with none reports idle forever');
    }
    const surfaces = deps.sources.map((s) => s.surface);
    const duplicate = surfaces.find((s, i) => surfaces.indexOf(s) !== i);
    if (duplicate !== undefined) {
      // Two sources on one surface would emit the same observation ids twice.
      // The second copy would be filtered as already-seen, so one of the two
      // surfaces would be silently invisible.
      throw new InvalidWatchConfigError(`two sources both claim the '${duplicate}' surface`);
    }
    this.#config = config;
    this.#deps = deps;
    this.#botIdentities = new Set(config.botIdentities ?? []);
  }

  /**
   * Read the surfaces and, if anything changed, move the ticket exactly once.
   *
   * Throws rather than returning on the three conditions a timer must not paper
   * over: an unreadable surface, an interrupted decision, and an open park.
   */
  async poll(): Promise<PollResult> {
    // First line, before the journal and before any surface is read. A halted
    // campaign is not a quiet ticket, and a timer is exactly the caller that
    // would otherwise report it as one, once a minute, forever.
    await this.#deps.gateway.assertRunnable();

    const journal = await this.#loadJournal();

    // An interrupted decision is checked before anything is read. Reading first
    // would spend a `gh` call and an API round-trip on a ticket that cannot move.
    const interrupted = interruptedEntry(journal);
    if (interrupted !== null) {
      throw new InterruptedDecisionError(this.#config.ticketKey, interrupted.decisionId, interrupted.kind);
    }
    const parked = openPark(journal);
    if (parked !== null) {
      throw new BlockedByPendingReviewError(this.#config.ticketKey, parked.decisionId, parked.reason);
    }

    const stateBefore = await this.#deps.gateway.currentState();
    const snapshots = await this.#readAll();

    const decision = decide({
      state: stateBefore,
      snapshots,
      seen: seenIds(journal),
      seenDigests: seenDigests(journal),
      botIdentities: this.#botIdentities,
    });

    return this.#apply(journal, stateBefore, decision, snapshots);
  }

  /**
   * Read the surfaces and report the decision **without applying it**.
   *
   * The honest dry run: it takes no gateway, moves no ticket and writes no
   * journal, so a human can see what the watcher makes of a live PR before
   * anything is wired to it. It still refuses on an unreadable surface — a dry
   * run that invented an empty snapshot would be a dry run of a different
   * watcher.
   */
  async inspect(): Promise<{ readonly stateBefore: TicketState; readonly decision: Decision; readonly snapshots: readonly SurfaceSnapshot[] }> {
    await this.#deps.gateway.assertRunnable();
    const journal = await this.#loadJournal();
    const stateBefore = await this.#deps.gateway.currentState();
    const snapshots = await this.#readAll();
    const decision = decide({
      state: stateBefore,
      snapshots,
      seen: seenIds(journal),
      seenDigests: seenDigests(journal),
      botIdentities: this.#botIdentities,
    });
    return { stateBefore, decision, snapshots };
  }

  /**
   * Settle a parked decision so the ticket can poll again.
   *
   * Resolving records who decided and what they decided; it does **not** re-run
   * the decision. A human who parks on "I cannot read this comment" resolves it
   * by reading the comment and, if it needs an action, saying so on the surface
   * in a form the watcher can read. That keeps the record of what moved a ticket
   * on the surface the humans use, rather than in a private override.
   */
  async resolvePark(decisionId: string, by: string, note: string): Promise<void> {
    if (by.trim().length === 0) {
      throw new InvalidWatchConfigError('resolving a park must name who resolved it');
    }
    const journal = await this.#loadJournal();
    const entry = journal.entries.find((e) => e.decisionId === decisionId);
    if (entry === undefined) {
      throw new InvalidWatchConfigError(`no journal entry ${decisionId} on ${this.#config.ticketKey}`);
    }
    if (entry.kind !== 'park') {
      throw new InvalidWatchConfigError(`entry ${decisionId} is a '${entry.kind}' decision, not a park`);
    }
    if (entry.parkResolution !== null) {
      throw new InvalidWatchConfigError(`entry ${decisionId} was already resolved by ${entry.parkResolution.by}`);
    }
    await this.#write({
      ...journal,
      entries: journal.entries.map((e) =>
        e.decisionId === decisionId
          ? { ...e, parkResolution: { by, note, at: this.#deps.now().toISOString() } }
          : e,
      ),
    });
  }

  /** Every decision this ticket's watcher has taken, oldest first. */
  async history(): Promise<readonly JournalEntry[]> {
    return (await this.#loadJournal()).entries;
  }

  // -------------------------------------------------------------------------

  async #loadJournal(): Promise<WatchJournal> {
    const raw = await this.#deps.store.read(this.#config.ticketKey);
    if (raw === null) return emptyJournal(this.#config.ticketKey);
    return parseJournal(raw);
  }

  async #write(journal: WatchJournal): Promise<void> {
    await this.#deps.store.write(this.#config.ticketKey, journal);
  }

  async #readAll(): Promise<readonly SurfaceSnapshot[]> {
    const out: SurfaceSnapshot[] = [];
    for (const source of this.#deps.sources) {
      const snapshot = await source.snapshot(this.#config.ticketKey);
      if (snapshot.surface !== source.surface) {
        // A source that mislabels its own snapshot would put its observations
        // under another surface's id space, where a collision silently marks
        // them seen.
        throw new SourceUnavailableError(
          source.surface,
          `returned a snapshot labelled '${snapshot.surface}'`,
        );
      }
      out.push(snapshot);
    }
    return out;
  }

  /**
   * Write intent, call the gateway, record the result.
   *
   * The `in-flight` entry lands **before** the call and is rewritten after. See
   * `journal.ts` for why neither single-phase order is safe.
   */
  async #apply(
    journal: WatchJournal,
    stateBefore: TicketState,
    decision: Decision,
    snapshots: readonly SurfaceSnapshot[],
  ): Promise<PollResult> {
    const base = {
      ticketKey: this.#config.ticketKey,
      stateBefore,
      decision,
    } as const;

    // `idle` with nothing new writes no entry at all. An empty poll is the
    // common case and a journal that grew a row per tick would bury the rows
    // that matter.
    if (decision.kind === 'idle' && decision.observationIds.length === 0) {
      return { ...base, applied: 'none', refusal: null };
    }

    const decisionId = decisionIdOf(decision);
    const digests = new Map<string, string>();
    for (const snapshot of snapshots) {
      for (const obs of snapshot.observations) {
        if (decision.observationIds.includes(obs.id)) digests.set(obs.id, obs.digest);
      }
    }

    const entry: JournalEntry = {
      decisionId,
      kind: decision.kind,
      status: 'in-flight',
      at: this.#deps.now().toISOString(),
      reason: decision.reason,
      observationIds: decision.observationIds,
      digests: Object.fromEntries(digests),
      parkResolution: null,
    };
    const withIntent: WatchJournal = { ...journal, entries: [...journal.entries, entry] };

    // `park` and `idle` call no gateway method, so their intent and their result
    // are the same write. They are recorded `applied` in one step rather than
    // going through the two-phase dance, which exists only to bracket a call
    // that can crash in the middle.
    if (decision.kind === 'park' || decision.kind === 'idle') {
      await this.#write({ ...journal, entries: [...journal.entries, { ...entry, status: 'applied' }] });
      return { ...base, applied: 'none', refusal: null };
    }

    await this.#write(withIntent);

    const finish = async (status: 'applied' | 'refused'): Promise<void> => {
      await this.#write({
        ...journal,
        entries: [...journal.entries, { ...entry, status }],
      });
    };

    try {
      const applied = await this.#call(stateBefore, decision);
      await finish('applied');
      return { ...base, applied, refusal: null };
    } catch (err) {
      // A stop-the-line call is the one that must never be caught.
      //
      // `recordHumanFalsePass` is typed `Promise<never>`: reaching this handler
      // IS its success path, and `CampaignHaltedError` is the halt in force.
      // Recording it as a refusal and returning a normal `PollResult` would be
      // precisely the defect `stopline.ts` names — *"a headless loop that
      // logs-and-continues past a false pass converts the campaign's strongest
      // safety property into a dashboard entry."* This watcher IS that headless
      // loop, so the halt is recorded and re-thrown, and the timer dies with it.
      if (decision.kind === 'stop-the-line') {
        if (err instanceof CampaignHaltedError) {
          await finish('applied');
          throw err;
        }
        // Any other error means the halt did NOT land. The journal is rolled
        // back to before the intent so the next poll re-derives the same
        // decision and tries again — safe here and nowhere else in this method,
        // because a halt is a latch and re-halting is idempotent, where
        // re-applying a rework round is not.
        await this.#write(journal);
        throw err;
      }

      // Every other gateway refusal — an illegal transition, a cap the driver
      // spent itself. The entry is closed `refused` so the next poll is not
      // blocked by a phantom crash, and the observations stay seen so a refusal
      // is not retried on a timer forever.
      await finish('refused');
      const refusal = err instanceof Error ? `${err.name}: ${err.message}` : String(err);
      return { ...base, applied: 'none', refusal };
    }
  }

  /**
   * Route a decision to the driver method for the gate the ticket is sitting at.
   *
   * This is the only place that knows a rework at `PR_OPEN` is §3a and a rework
   * at `MERGED` is §3b. `decide` names the intent; the state chooses the gate.
   */
  async #call(state: TicketState, decision: Decision): Promise<PollResult['applied']> {
    const gateway = this.#deps.gateway;
    switch (decision.kind) {
      case 'stop-the-line': {
        // `detectedBy` is the gate the report arrived at, not a guess about who
        // wrote it: at `PR_OPEN` the reviewer is an engineer, at `MERGED` it is
        // QE, and the driver's halt record carries that distinction into the
        // incident.
        await gateway.recordHumanFalsePass(state === 'MERGED' ? 'qe-gate' : 'human', decision.reason);
        return 'recordHumanFalsePass';
      }
      case 'rework': {
        if (state === 'MERGED') {
          await gateway.qeFailsRework();
          return 'qeFailsRework';
        }
        await gateway.prCommentRework();
        return 'prCommentRework';
      }
      case 'accept': {
        if (state === 'MERGED') {
          await gateway.qePasses();
          return 'qePasses';
        }
        await gateway.humanApproves();
        return 'humanApproves';
      }
      case 'reject': {
        // `decide` never emits `reject` without a label; this restates it at the
        // boundary because the driver refuses a blank one and the resulting
        // throw would be read as a driver bug rather than as a missing label.
        const label = decision.label;
        if (label === null || label.trim().length === 0) {
          throw new InvalidWatchConfigError('a reject decision reached the gateway with no failure-mode label');
        }
        await gateway.humanRejects(label);
        return 'humanRejects';
      }
      case 'park':
      case 'idle':
        return 'none';
    }
  }
}
