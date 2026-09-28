import { type AcceptanceDecision } from '@wcag-bot/assertion-spec';
import { acceptWithoutHostContext, adjudicateAcceptance, capAcceptanceDecision, getTrustedAcceptanceContext } from '@wcag-bot/acceptance';
import { BudgetLedger, type BudgetSnapshot, type CallCostReading } from './budget.js';
import {
  CHECKPOINT_SCHEMA_VERSION,
  parseCheckpoint,
  type Checkpoint,
  type CheckpointStore,
  type StageName,
  type TransitionRecord,
} from './checkpoint.js';
import {
  ITERATION_CAP,
  QE_CYCLE_CAP,
  resolveDriverConfig,
  type CallKind,
  type DriverConfig,
  type ResolvedDriverConfig,
} from './config.js';
import {
  BudgetExceededError,
  ConstantRationaleError,
  InvalidConfigError,
  StageContractViolationError,
  VacuousJudgmentError,
} from './errors.js';
import { cloneJson, deepFreeze, type JsonValue } from './json.js';
import {
  AdjudicationLog,
  validateJudgmentVerdict,
  type AdjudicationPacket,
  type GateExitCode,
  type JudgmentVerdict,
  type RefuteReport,
  type RefuterFinding,
} from './judgment.js';
import type {
  BriefInput,
  ClusterIndex,
  DiffPort,
  DriverPorts,
  EvidenceWriter,
  FixJobResult,
  GateRunner,
  HumanAuthorization,
  JobReportReader,
  OracleRunner,
  RefuteReportReader,
  RenderedBrief,
  SpecCompiler,
  TelemetrySink,
  TriageOutcome,
} from './ports.js';
import { projectStageView, putSlot, type SlotStore, type StageView } from './slots.js';
import { isAwaitingHuman, isTerminal, transition, type TicketState, type TransitionTrigger } from './states.js';
import type { Campaign, Clock, FalsePassEvidence } from './stopline.js';

export type DriverStatus =
  | 'escalated'
  | 'awaiting-pr-authorization'
  | 'stopped-after-evidence'
  | 'awaiting-human-at-pr'
  | 'awaiting-qe-gate'
  | 'closed';

export interface DriverOutcome {
  readonly acceptance: AcceptanceDecision | null;
  readonly readerEvidence: JsonValue;
  readonly state: TicketState;
  readonly status: DriverStatus;
  readonly reason: string;
  readonly iterations: number;
  readonly budget: BudgetSnapshot;
  /** `degraded` if any model call's cost could not be read. Do not publish a degraded total. */
  readonly accounting: 'exact' | 'degraded';
  readonly accountingStatus: 'COMPLETE' | 'INCOMPLETE';
}

export interface DriverSeed {
  readonly ticket: JsonValue;
  readonly catalogue: JsonValue;
  /** The refutation charter (CURSOR-PLAYBOOK §3). */
  readonly charter: JsonValue;
  /**
   * Campaign-wide history. Seeded so that "no stage can reach it" is a claim
   * about real data rather than about an empty field.
   */
  readonly batchHistory: JsonValue;
}

/** Read-only window on the two rework caps of TICKET-CALIBRATION §3a/§3b. */
export interface ReworkProbe {
  readonly prReworkRounds: number;
  readonly prReworkRoundCap: number;
  readonly qeCycles: number;
  readonly qeCycleCap: number;
}

/** Read-only window on the budget, for observability and for ordering tests. */
export interface BudgetProbe {
  readonly capTokens: number;
  readonly capUsd: number;
  readonly committedTokens: number;
  readonly committedDollars: number;
  readonly callCount: number;
  readonly unavailableTokenCount: number;
  readonly unavailableDollarCount: number;
  readonly openReservations: number;
  readonly reservedDollars: number;
  readonly accounting: 'exact' | 'degraded';
}

/**
 * The headless per-ticket driver: ARCHITECTURE §6's state machine, executed.
 *
 * **It sequences and executes. It never judges.** Every question of the form
 * "is this acceptable?" — an admitted gap, a refuter finding — leaves through
 * the `JudgmentCaller` port or escalates to a human. The driver's own decisions
 * are all mechanical: exit codes, counts, caps, and the transition table.
 *
 * Three properties are enforced structurally rather than by discipline, because
 * discipline is the thing going headless removes:
 *
 *  - **Stop-the-line** is a persisted latch on `Campaign` (see `stopline.ts`).
 *    Every public method here calls `assertRunnable()` first, so swallowing the
 *    abort buys nothing.
 *  - **Context scoping** is `projectStageView`: a stage is handed a fresh,
 *    frozen, null-prototype copy of exactly its contracted slots. The driver
 *    holds no method that passes a stage anything else.
 *  - **Budget-before-call**: the raw model-facing ports are captured in
 *    constructor closures and stored nowhere. Every one of them is reachable
 *    only through `#gatedCall`, which reserves budget before invoking and throws
 *    if the call cannot be afforded. There is no ungated path, including from
 *    inside this class.
 *
 * `run()` also contains no path that pushes or opens a PR — publication is
 * reachable only from `openPullRequest`, which demands a `HumanAuthorization`
 * (NORTH-STAR §9).
 */
export class TicketDriver {
  readonly #config: ResolvedDriverConfig;
  readonly #campaign: Campaign;
  readonly #clock: Clock;
  readonly #checkpoints: CheckpointStore;
  readonly #telemetry: TelemetrySink;
  readonly #cluster: ClusterIndex;
  readonly #compiler: SpecCompiler;
  readonly #oracle: OracleRunner;
  readonly #jobReports: JobReportReader;
  readonly #refuteReports: RefuteReportReader;
  readonly #gates: GateRunner;
  readonly #diff: DiffPort;
  readonly #evidence: EvidenceWriter;
  readonly #adjudicationLog = new AdjudicationLog();

  // --- gated model-call closures: the only references to the model ports ---
  readonly #callTriage: (view: StageView<'triage'>) => Promise<TriageOutcome>;
  readonly #callBrief: (input: BriefInput) => Promise<RenderedBrief>;
  readonly #callFixer: (view: StageView<'fixer'>) => Promise<FixJobResult>;
  readonly #callRefuter: (view: StageView<'refuter'>) => Promise<{ readonly jobId: string }>;
  readonly #callJudgment: (packet: AdjudicationPacket) => Promise<JudgmentVerdict>;

  // --- publication: reachable from openPullRequest and from nowhere else ---
  readonly #publish: (auth: HumanAuthorization) => Promise<{ readonly url: string }>;

  #ledger: BudgetLedger;
  #state: TicketState = 'INTAKE';
  #slots: SlotStore = {};
  #completed = new Set<StageName>();
  #iteration = 0;
  #fixCallsStarted = 0;
  #prReworkRounds = 0;
  #qeCycles = 0;
  #lastFailingCount: number | null = null;
  #history: TransitionRecord[] = [];
  #loaded = false;
  #seed: DriverSeed;

  constructor(args: {
    readonly config: DriverConfig;
    readonly ports: DriverPorts;
    readonly campaign: Campaign;
    readonly clock: Clock;
    readonly checkpoints: CheckpointStore;
    readonly seed: DriverSeed;
  }) {
    this.#config = resolveDriverConfig(args.config);
    this.#campaign = args.campaign;
    this.#clock = args.clock;
    this.#checkpoints = args.checkpoints;
    this.#seed = args.seed;
    this.#ledger = new BudgetLedger(this.#config.budgetCapTokens, this.#config.maxBudgetUsd);

    const ports = args.ports;
    this.#telemetry = ports.telemetry;
    this.#cluster = ports.cluster;
    this.#compiler = ports.compiler;
    this.#oracle = ports.oracle;
    this.#jobReports = ports.jobReports;
    this.#refuteReports = ports.refuteReports;
    this.#gates = ports.gates;
    this.#diff = ports.diff;
    this.#evidence = ports.evidence;

    // Capture the model-facing ports in closures. They are deliberately NOT
    // assigned to fields: a field is reachable from every method of this class,
    // and "call it without the gate" must not be reachable at all.
    const triagePort = ports.triage;
    const briefPort = ports.brief;
    const fixerPort = ports.fixer;
    const refuterPort = ports.refuter;
    const judgmentPort = ports.judgment;
    const publicationPort = ports.publication;

    this.#callTriage = (view) => this.#gatedCall('triage', () => triagePort.classify(view));
    this.#callBrief = (input) => this.#gatedCall('brief', () => briefPort.render(input));
    this.#callFixer = (view) => this.#gatedCall('fix', () => fixerPort.apply(view));
    this.#callRefuter = (view) => this.#gatedCall('refute', () => refuterPort.refute(view));
    this.#callJudgment = (packet) => this.#gatedCall('adjudicate', () => judgmentPort.adjudicate(packet));
    this.#publish = async (auth) => {
      await publicationPort.pushBranch(this.#config.branch, auth);
      return publicationPort.openPullRequest(this.#config.branch, this.#config.prTitle, auth);
    };
  }

  get state(): TicketState {
    return this.#state;
  }
  get iterations(): number {
    return this.#iteration;
  }
  get budgetProbe(): BudgetProbe {
    return {
      capTokens: this.#ledger.capTokens,
      capUsd: this.#ledger.capUsd,
      committedTokens: this.#ledger.committedTokens,
      committedDollars: this.#ledger.committedDollars,
      callCount: this.#ledger.callCount,
      unavailableTokenCount: this.#ledger.unavailableTokenCount,
      unavailableDollarCount: this.#ledger.unavailableDollarCount,
      openReservations: this.#ledger.openReservations,
      reservedDollars: this.#ledger.reservedDollars,
      accounting: this.#ledger.accounting,
    };
  }
  get transitionHistory(): readonly TransitionRecord[] {
    return this.#history;
  }
  /**
   * Read-only window on the two rework caps. `iterations` bounds the length of one
   * fix loop; these bound how many fix loops a ticket may be handed.
   */
  get reworkProbe(): ReworkProbe {
    return {
      prReworkRounds: this.#prReworkRounds,
      prReworkRoundCap: this.#config.prReworkRoundCap,
      qeCycles: this.#qeCycles,
      qeCycleCap: QE_CYCLE_CAP,
    };
  }

  // -------------------------------------------------------------------------
  // Budget gate — every model call in this class goes through here
  // -------------------------------------------------------------------------

  async #gatedCall<T>(kind: CallKind, invoke: () => Promise<T>): Promise<T> {
    const estimate = this.#config.callEstimates[kind];
    // Reserve BEFORE invoking. If the ticket cannot afford the call, the call is
    // never made — the throw propagates and the driver escalates.
    const reservation = this.#ledger.reserve(kind, estimate);

    // A fixer call is spent once it starts, even if the process is cancelled,
    // killed, or throws before producing telemetry. Persist that fact before
    // invocation so resume cannot grant it again.
    if (kind === 'fix') {
      this.#fixCallsStarted += 1;
      await this.#save();
    }

    let result: T | undefined;
    let threw = false;
    let thrown: unknown;
    try {
      result = await invoke();
    } catch (err) {
      threw = true;
      thrown = err;
    }

    let reading: CallCostReading;
    try {
      reading = await this.#telemetry.recordModelCall({
        ticketKey: this.#config.ticketKey,
        kind,
        reservationId: reservation.id,
        estimateTokens: estimate,
        estimateUsd: reservation.estimateUsd,
        at: this.#clock.now(),
      });
    } catch (err) {
      // Telemetry itself failed. That is an unavailable reading, not a free
      // call — the ledger charges the estimate.
      reading = {
        tokens: { available: false, reason: `telemetry threw: ${String(err)}` },
        dollars: { available: false, reason: `telemetry threw: ${String(err)}` },
      };
    }
    this.#ledger.settle(reservation, reading);

    // Persist the spend immediately, not at the next transition. Otherwise a
    // driver killed mid-stage and restarted repeatedly would spend without the
    // checkpoint ever recording it — the cap would bound each attempt but not
    // the ticket.
    await this.#save();

    if (threw) throw thrown;
    return result as T;
  }

  // -------------------------------------------------------------------------
  // Persistence
  // -------------------------------------------------------------------------

  async #load(): Promise<void> {
    if (this.#loaded) return;
    const raw = await this.#checkpoints.read(this.#config.ticketKey);
    if (raw === null) {
      putSlot(this.#slots, 'acceptanceContract', JSON.parse(JSON.stringify({ manifest: this.#config.acceptanceManifest, trust: this.#config.acceptanceTrust, verifierVersion: this.#config.acceptanceVerifierVersion, harnessIdentity: this.#config.acceptanceHarnessIdentity, uncoveredRequirements: this.#config.uncoveredRequirements })));
      putSlot(this.#slots, 'ticket', this.#seed.ticket);
      putSlot(this.#slots, 'catalogue', this.#seed.catalogue);
      putSlot(this.#slots, 'charter', this.#seed.charter);
      putSlot(this.#slots, 'batchHistory', this.#seed.batchHistory);
      this.#loaded = true;
      await this.#save();
      return;
    }
    const cp = parseCheckpoint(raw);
    const expectedContract = JSON.stringify({ manifest: this.#config.acceptanceManifest, trust: this.#config.acceptanceTrust, verifierVersion: this.#config.acceptanceVerifierVersion, harnessIdentity: this.#config.acceptanceHarnessIdentity, uncoveredRequirements: this.#config.uncoveredRequirements });
    if (JSON.stringify(cp.slots.acceptanceContract) !== expectedContract) {
      throw new InvalidConfigError('acceptance contract missing or changed on resume; start a fresh run with the complete frozen manifest');
    }
    this.#state = cp.state;
    this.#completed = new Set(cp.completedStages);
    this.#iteration = cp.iteration;
    this.#fixCallsStarted = cp.fixCallsStarted;
    if (cp.maxFixCalls !== this.#config.maxFixCalls) {
      throw new InvalidConfigError(
        `checkpoint maxFixCalls ${cp.maxFixCalls} does not match configured maxFixCalls ${this.#config.maxFixCalls}; ` +
          'the persisted fixer-call ceiling cannot change on resume',
      );
    }
    this.#prReworkRounds = cp.prReworkRounds;
    this.#qeCycles = cp.qeCycles;
    this.#lastFailingCount = cp.lastFailingCount;
    this.#history = [...cp.history];
    this.#slots = { ...cp.slots };
    // The cap comes from config (an operator may raise it between runs); the
    // spend to date comes from the checkpoint, so a resume can never reset it.
    this.#ledger = new BudgetLedger(this.#config.budgetCapTokens, this.#config.maxBudgetUsd, {
      ...cp.budget,
      capTokens: this.#config.budgetCapTokens,
      capUsd: this.#config.maxBudgetUsd,
    });
    this.#loaded = true;
  }

  async #save(): Promise<void> {
    const cp: Checkpoint = {
      schemaVersion: CHECKPOINT_SCHEMA_VERSION,
      ticketKey: this.#config.ticketKey,
      state: this.#state,
      completedStages: [...this.#completed],
      iteration: this.#iteration,
      fixCallsStarted: this.#fixCallsStarted,
      maxFixCalls: this.#config.maxFixCalls,
      lastFailingCount: this.#lastFailingCount,
      prReworkRounds: this.#prReworkRounds,
      qeCycles: this.#qeCycles,
      budget: this.#ledger.snapshot(),
      slots: { ...this.#slots },
      history: [...this.#history],
      updatedAt: this.#clock.now(),
    };
    await this.#checkpoints.write(this.#config.ticketKey, cp);
  }

  async #transition(trigger: TransitionTrigger, note: string | null = null): Promise<void> {
    const edge = transition(this.#state, trigger);
    this.#history.push({ from: edge.from, trigger: edge.trigger, to: edge.to, at: this.#clock.now(), note });
    this.#state = edge.to;
    await this.#save();
  }

  /** Re-entering the fix loop invalidates everything the previous pass produced. */
  #clearLoopStages(): void {
    this.#completed.delete('fix');
    this.#completed.delete('verify');
    this.#completed.delete('review');
  }

  // -------------------------------------------------------------------------
  // The run loop
  // -------------------------------------------------------------------------

  async run(): Promise<DriverOutcome> {
    this.#campaign.assertRunnable();
    await this.#load();

    for (;;) {
      this.#campaign.assertRunnable();

      if (isTerminal(this.#state)) return this.#outcome();
      if (isAwaitingHuman(this.#state)) return this.#outcome();
      if (this.#state === 'REVIEWING' && (this.#completed.has('review') || this.#config.stopAfterEvidence)) {
        return this.#outcome();
      }

      if (this.#ledger.overCap) {
        await this.#transition('budget-exhausted');
        continue;
      }

      try {
        await this.#step();
      } catch (err) {
        if (err instanceof BudgetExceededError) {
          await this.#transition('budget-exhausted');
          continue;
        }
        if (err instanceof VacuousJudgmentError || err instanceof ConstantRationaleError) {
          // The judgment seat did not produce a judgment. That is not something
          // the driver may substitute for; it goes to a human.
          await this.#transition('review-abstained');
          continue;
        }
        throw err;
      }
    }
  }

  #outcome(): DriverOutcome {
    // REVIEWING is reachable two ways: `#stepReview` actually ran G8 (gates,
    // refutation, adjudication) and cleared every finding, or `run()` stopped
    // BEFORE `#stepReview` ever executed because `stopAfterEvidence` is set.
    // Only `#completed.has('review')` distinguishes them — the state alone
    // does not — so status and reason both have to branch on it. Collapsing
    // the two is exactly the bug this guards: every `stopAfterEvidence` run
    // printed "G8 clean" though no gate, no refuter and no adjudicator call
    // had happened (docs/history/sessions/2026-09-09-pipeline-audit.md).
    const reviewRan = this.#completed.has('review');
    const status: DriverStatus =
      this.#state === 'ESCALATED'
        ? 'escalated'
        : this.#state === 'VERIFIED_CLOSED'
          ? 'closed'
          : this.#state === 'PR_OPEN'
            ? 'awaiting-human-at-pr'
            : this.#state === 'MERGED'
              ? 'awaiting-qe-gate'
              : this.#state === 'REVIEWING' && !reviewRan
                ? 'stopped-after-evidence'
                : 'awaiting-pr-authorization';
    const last = this.#history[this.#history.length - 1];
    const reason =
      this.#state === 'REVIEWING'
        ? reviewRan
          ? 'G8 clean — waiting for a human to authorize the PR (NORTH-STAR §9)'
          : 'stopped after evidence — G8 was NOT run: no gates, no refutation, no adjudication (stopAfterEvidence)'
        : (last === undefined ? 'no transitions recorded' : `${last.trigger}: ${transition(last.from, last.trigger).meaning}${last.note ? `; ${last.note}` : ''}`);
    const verification = this.#slots.verifyOracle;
    const acceptance = verification && typeof verification === 'object' && !Array.isArray(verification)
      ? verification['acceptance'] as unknown as AcceptanceDecision | undefined
      : undefined;
    return {
      acceptance: acceptance ?? null,
      readerEvidence: this.#slots.readerEvidence === undefined ? { status: 'unmeasured', reason: 'no trusted reader observation reports supplied' } : cloneJson(this.#slots.readerEvidence),
      state: this.#state,
      status,
      reason,
      iterations: this.#iteration,
      budget: this.#ledger.snapshot(),
      accounting: this.#ledger.accounting,
      accountingStatus: this.#ledger.accounting === 'exact' ? 'COMPLETE' : 'INCOMPLETE',
    };
  }

  async #step(): Promise<void> {
    switch (this.#state) {
      case 'INTAKE':
        return this.#stepTriage();
      case 'CLUSTERED':
        return this.#stepCluster();
      case 'COMPILING':
        return this.#stepCompile();
      case 'BASELINING':
        return this.#stepBaseline();
      case 'FIXING':
        return this.#stepFix();
      case 'VERIFYING':
        return this.#stepVerify();
      case 'REVIEWING':
        return this.#stepReview();
      default:
        throw new StageContractViolationError(this.#state, 'no stage runs in this state');
    }
  }

  async #withStage<T>(stage: StageName, body: () => Promise<T>): Promise<T> {
    const at = this.#clock.now();
    await this.#telemetry.recordStageStart({
      ticketKey: this.#config.ticketKey,
      stage,
      state: this.#state,
      at,
    });
    try {
      const out = await body();
      await this.#telemetry.recordStageEnd({
        ticketKey: this.#config.ticketKey,
        stage,
        state: this.#state,
        at: this.#clock.now(),
        outcome: 'ok',
      });
      return out;
    } catch (err) {
      await this.#telemetry.recordStageEnd({
        ticketKey: this.#config.ticketKey,
        stage,
        state: this.#state,
        at: this.#clock.now(),
        outcome: `error: ${String(err)}`,
      });
      throw err;
    }
  }

  // --- INTAKE -------------------------------------------------------------

  async #stepTriage(): Promise<void> {
    if (!this.#completed.has('triage')) {
      const outcome = await this.#withStage('triage', async () =>
        this.#callTriage(projectStageView('triage', this.#slots)),
      );
      putSlot(this.#slots, 'triageOutcome', {
        actRuleId: outcome.actRuleId,
        componentPath: outcome.componentPath,
        classified: outcome.classified,
        note: outcome.note,
      });
      this.#completed.add('triage');
    }
    await this.#transition('intake-complete');
  }

  // --- CLUSTERED ----------------------------------------------------------

  async #stepCluster(): Promise<void> {
    if (!this.#completed.has('cluster')) {
      const triage = this.#readTriageOutcome();
      await this.#withStage('cluster', async () => this.#cluster.assign(triage.componentPath));
      this.#completed.add('cluster');
    }
    await this.#transition('cluster-assigned');
  }

  // --- COMPILING ----------------------------------------------------------

  async #stepCompile(): Promise<void> {
    if (!this.#completed.has('compile')) {
      const triage = this.#readTriageOutcome();
      const result = await this.#withStage('compile', async () => this.#compiler.compile(triage));
      if (!result.ok) {
        await this.#transition('no-spec');
        return;
      }
      putSlot(this.#slots, 'spec', result.spec);
      this.#completed.add('compile');
    }
    await this.#transition('spec-compiled');
  }

  // --- BASELINING ---------------------------------------------------------

  /**
   * BASELINING fails open. If the baseline run PASSES, the ticket is not
   * reproducible on this substrate — stale, already fixed, or wrong substrate.
   * Escalate; **never attempt a fix**. There is no branch here that reaches
   * FIXING on a PASS.
   */
  async #stepBaseline(): Promise<void> {
    const spec = this.#requireSlot('spec');
    const result = await this.#withStage('baseline', async () => this.#oracle.baseline(spec));
    putSlot(this.#slots, 'baselineOracle', { verdict: result.verdict, failing: result.failing });

    if (result.verdict === 'PASS') {
      await this.#transition('baseline-passes');
      return;
    }
    if (result.verdict === 'INCONCLUSIVE') {
      await this.#transition('baseline-inconclusive');
      return;
    }
    if (result.failing.length === 0) {
      // ARCHITECTURE §5: what goes back to the fixer is the failing assertions,
      // never a count. A FAIL that names nothing cannot feed the loop.
      throw new StageContractViolationError('baseline', 'oracle returned FAIL with no failing assertions');
    }
    putSlot(this.#slots, 'failingAssertions', result.failing);
    this.#lastFailingCount = result.failing.length;
    this.#completed.add('baseline');
    await this.#transition('baseline-fails');
  }

  // --- FIXING -------------------------------------------------------------

  async #stepFix(): Promise<void> {
    // Completed iterations and started fixer calls are separate bounds. A
    // cancelled fixer never completes an iteration, but still consumes a call.
    if (this.#iteration >= ITERATION_CAP) {
      await this.#transition('iteration-cap-hit');
      return;
    }
    if (this.#fixCallsStarted >= this.#config.maxFixCalls) {
      await this.#transition('fix-call-cap-hit');
      return;
    }

    const result = await this.#withStage('fix', async () => {
      const brief = await this.#callBrief({
        ticket: this.#requireSlot('ticket'),
        spec: this.#requireSlot('spec'),
        failingAssertions: this.#requireSlot('failingAssertions'),
      });
      this.#assertBespokeBrief(brief.failureModeIFear, brief.whatNotToTouch);
      putSlot(this.#slots, 'brief', {
        markdown: brief.markdown,
        failureModeIFear: brief.failureModeIFear,
        whatNotToTouch: brief.whatNotToTouch,
      });
      return this.#callFixer(projectStageView('fixer', this.#slots));
    });

    // The report is read BEFORE the guard, because the guard's two rules have
    // different scopes and only one of them is about honesty.
    //
    // Reading it after was wrong in a way that mattered: a fixer that abstains
    // writes nothing, so "reported no written files" threw and the run died
    // with a contract violation. Abstention is a first-class answer —
    // north-star §5, "abstention is honest and free" — and an exception is not
    // a way to say it.
    const report = await this.#jobReports.read(this.#config.ticketKey, result.jobId);
    const admittedGap = report.couldNotVerify.length > 0;
    this.#assertFixerWriteGuard(result, await this.#diff.changedPaths(), admittedGap);
    putSlot(this.#slots, 'readerEvidence', report.readerEvidence === undefined || report.readerEvidence.length === 0 ? { status: 'unmeasured', reason: 'no trusted reader observation reports supplied' } : { status: 'recorded', reports: cloneJson(report.readerEvidence) });
    putSlot(this.#slots, 'diff', result.diff);
    putSlot(this.#slots, 'diffStat', result.diffStat);
    putSlot(this.#slots, 'fixJob', {
      jobId: result.jobId,
      diff: result.diff,
      diffStat: result.diffStat,
      written: result.written,
    });
    this.#iteration += 1;
    this.#completed.add('fix');

    if (admittedGap) {
      // The driver does not decide whether the gap is acceptable — that is
      // judgment, and judgment is never mechanized.
      await this.#transition('admitted-gap');
      return;
    }

    await this.#transition('fix-attempted');
  }

  #assertBespokeBrief(failureModeIFear: string, whatNotToTouch: string): void {
    if (failureModeIFear.trim().length === 0 || whatNotToTouch.trim().length === 0) {
      throw new StageContractViolationError(
        'fix',
        'the brief is missing a mandatory-bespoke field (failureModeIFear / whatNotToTouch)',
      );
    }
    const bp = this.#config.briefBoilerplate;
    if (bp === null) return;
    if (failureModeIFear.trim() === bp.failureModeIFear.trim() || whatNotToTouch.trim() === bp.whatNotToTouch.trim()) {
      throw new StageContractViolationError(
        'fix',
        'a mandatory-bespoke brief field still matches the template boilerplate ' +
          '(TICKET-CALIBRATION §9 lever 4: these two fields are lint-rejected when templated)',
      );
    }
  }

  /**
   * The fixer's `written[]` claim, checked against the worktree.
   *
   * Two rules, and they are separate on purpose.
   *
   * **The claim must match `git status`.** Always, including when both are
   * empty. This is the anti-lying rule: `written[]` is prose the model wrote
   * about itself, and a seat with no write grant returns a well-formed reply
   * naming files it never touched.
   *
   * **The claim must be non-empty** — only when the job did *not* admit a gap.
   * A fixer claiming success while naming nothing wrote nothing; a fixer that
   * abstained is telling the truth about having written nothing, and that is
   * an outcome, not a violation.
   */
  #assertFixerWriteGuard(
    result: FixJobResult,
    changedPaths: readonly string[],
    admittedGap: boolean,
  ): void {
    const reported = normalizePathSet(result.written);
    if (reported.length === 0 && !admittedGap) {
      throw new StageContractViolationError(
        'fix',
        'fixer reported success with no written files; write-enabled runs must name what changed',
      );
    }
    const observed = normalizePathSet(changedPaths);
    if (!samePathSet(reported, observed)) {
      throw new StageContractViolationError(
        'fix',
        `fixer-reported files [${reported.join(', ')}] do not match git status [${observed.join(', ')}]`,
      );
    }
  }

  // --- VERIFYING ----------------------------------------------------------

  async #stepVerify(): Promise<void> {
    const spec = this.#requireSlot('spec');
    const result = await this.#withStage('verify', async () => this.#oracle.check(spec));
    // The oracle can report observations only. Whole-task authority is an opaque
    // host result built before the fixer runs; it is deliberately neither
    // supplied by nor reconstructed from these observations.
    const measuredAcceptance = this.#config.hostAcceptanceContext
      ? adjudicateAcceptance(this.#config.hostAcceptanceContext, result.acceptanceEvidence ?? {})
      : acceptWithoutHostContext(
        { ...result.acceptanceEvidence, manifest: this.#config.acceptanceManifest },
        this.#config.acceptanceTrust ?? undefined,
      );
    const acceptanceManifest = getTrustedAcceptanceContext(this.#config.hostAcceptanceContext)?.manifest
      ?? this.#config.acceptanceManifest;
    const uncovered = this.#config.uncoveredRequirements.filter(quote => !acceptanceManifest?.requirements.some(r => r.source === 'ticket' && r.quote === quote));
    const candidateIdentity = result.acceptanceEvidence?.candidateIdentity;
    const identityVersion = candidateIdentity && typeof candidateIdentity === 'object' ? (candidateIdentity as { verifierVersion?: unknown }).verifierVersion : undefined;
    const legacyPinMismatch = !this.#config.hostAcceptanceContext
      && this.#config.acceptanceManifest
      && identityVersion !== this.#config.acceptanceVerifierVersion;
    const adapterIssues = [
      ...(legacyPinMismatch ? [{ code: 'HOST_CONTEXT_STALE' as const, message: 'verifier identity differs from the pre-fixer pin' }] : []),
      ...uncovered.map(subject => ({ code: 'COVERAGE_GAP' as const, message: `uncovered requirement: ${subject}`, subject })),
      ...(result.verdict === 'PASS' ? [] : result.verdict === 'FAIL'
        ? [{ code: 'PIPELINE_OBSERVED_FAILURE' as const, message: `narrow oracle ${result.verdict}` }]
        : [{ code: 'PIPELINE_INCOMPLETE' as const, message: `narrow oracle ${result.verdict}` }]),
    ];
    const acceptance: AcceptanceDecision = capAcceptanceDecision(
      measuredAcceptance,
      adapterIssues,
      result.verdict === 'FAIL' ? 'failed' : 'incomplete',
    );
    putSlot(this.#slots, 'verifyOracle', JSON.parse(JSON.stringify({ verdict: result.verdict, failing: result.failing, acceptance, acceptanceEvidence: result.acceptanceEvidence ?? null })));

    if (result.verdict === 'INCONCLUSIVE') {
      // Never a retry. Infrastructure failure must not be laundered into a FAIL
      // and burn an iteration (ARCHITECTURE §5).
      await this.#transition('verify-inconclusive');
      return;
    }

    if (result.verdict === 'PASS') {
      this.#lastFailingCount = 0;
      this.#completed.add('verify');
      await this.#writeEvidence();
      if (!acceptance.ready) {
        await this.#transition('partial-coverage', acceptance.reasons.join('; '));
        return;
      }
      await this.#transition('verify-all-green');
      return;
    }

    const failing = result.failing.length;
    if (failing === 0) {
      throw new StageContractViolationError('verify', 'oracle returned FAIL with no failing assertions');
    }
    // Monotonic progress: |failing| must strictly decrease. Enforced by the
    // driver, never by the model.
    if (this.#lastFailingCount !== null && failing >= this.#lastFailingCount) {
      await this.#transition('non-monotonic-progress');
      return;
    }
    this.#lastFailingCount = failing;
    putSlot(this.#slots, 'failingAssertions', result.failing);
    this.#clearLoopStages();
    await this.#transition('verify-failed');
  }

  async #writeEvidence(): Promise<void> {
    if (this.#slots['evidenceReceipt'] !== undefined) return;
    const fixJob = this.#readFixJob();
    const receipt = await this.#evidence.write({
      ticketKey: this.#config.ticketKey,
      readerEvidence: this.#requireSlot('readerEvidence'),
      generatedAt: this.#clock.now(),
      ticket: this.#requireSlot('ticket'),
      spec: this.#requireSlot('spec'),
      baseline: this.#requireSlot('baselineOracle'),
      verification: this.#requireSlot('verifyOracle'),
      fix: fixJob,
      budget: this.#ledger.snapshot(),
      accounting: this.#ledger.accounting,
    });
    putSlot(this.#slots, 'evidenceReceipt', {
      directory: receipt.directory,
      files: [...receipt.files],
    });
  }

  // --- REVIEWING (G8) -----------------------------------------------------

  async #stepReview(): Promise<void> {
    // 1. Gates first: exit codes are cheap and decisive, and a red gate makes
    //    the refute round pointless. Never pay a model to confirm an exit code.
    const exitCodes: GateExitCode[] = [];
    for (const gate of this.#config.gates) {
      exitCodes.push(await this.#withStage('review', async () => this.#gates.run(gate)));
    }
    putSlot(this.#slots, 'gateExitCodes', exitCodes);

    const red = exitCodes.filter((g) => g.exitCode !== 0);
    if (red.length > 0) {
      this.#clearLoopStages();
      await this.#transition('review-gate-failed');
      return;
    }

    // 2. `git diff --stat` — the adjudicator's second input, read fresh.
    const diffStat = await this.#withStage('review', async () => this.#diff.diffStat());
    putSlot(this.#slots, 'diffStat', diffStat);

    // 3. Different-family refutation. Read-only, and it sees diff + charter only.
    const { jobId } = await this.#withStage('review', async () =>
      this.#callRefuter(projectStageView('refuter', this.#slots)),
    );
    const refutation = await this.#refuteReports.read(this.#config.ticketKey, jobId);
    putSlot(this.#slots, 'refutation', {
      raw: refutation.raw,
      findings: refutation.findings.map((f) => ({
        id: f.id,
        file: f.file,
        line: f.line,
        severity: f.severity,
        scenario: f.scenario,
        claimsDefectAlive: f.claimsDefectAlive,
      })),
    });

    if (refutation.findings.length === 0) {
      this.#completed.add('review');
      await this.#save();
      return;
    }

    // 4. The adjudication packet — assembled from the adjudicator's contracted
    //    view and nothing else.
    const packet = toAdjudicationPacket(projectStageView('adjudicator', this.#slots));
    const verdict = await this.#callJudgment(packet);
    validateJudgmentVerdict(packet, verdict);
    this.#adjudicationLog.record(packet, verdict);

    if (verdict.abstained) {
      await this.#transition('review-abstained');
      return;
    }

    const upheld = new Set(verdict.decisions.filter((d) => d.decision === 'uphold').map((d) => d.findingId));

    // 5. STOP THE LINE. The verifier said PASS (REVIEWING is reachable only via
    //    verify-all-green) and adjudication has now upheld a finding that the
    //    defect is still alive. That is a false pass. It never returns.
    const aliveAndUpheld = refutation.findings.find((f) => f.claimsDefectAlive && upheld.has(f.id));
    if (aliveAndUpheld !== undefined) {
      await this.#haltOnFalsePass({
        ticketKey: this.#config.ticketKey,
        detectedBy: 'refuter-upheld-by-adjudication',
        finding: describeFinding(aliveAndUpheld),
      });
    }

    if (upheld.size > 0) {
      this.#clearLoopStages();
      await this.#transition('refuter-finding-upheld');
      return;
    }

    // Every finding overruled — the MOS-1917 shape. Proceed to the governance
    // gate, which is where the driver stops.
    this.#completed.add('review');
    await this.#save();
  }

  // -------------------------------------------------------------------------
  // Stop-the-line entry points
  // -------------------------------------------------------------------------

  async #haltOnFalsePass(evidence: FalsePassEvidence): Promise<never> {
    // Persist the halt on the ticket's own record too, so a post-mortem starts
    // from the checkpoint rather than only from the campaign sentinel.
    putSlot(this.#slots, 'batchHistory', {
      note: 'campaign halted — see the campaign halt record',
      falsePass: { ticketKey: evidence.ticketKey, detectedBy: evidence.detectedBy, finding: evidence.finding },
    });
    await this.#save();
    return this.#campaign.stopTheLine(evidence);
  }

  /**
   * TICKET-CALIBRATION §3a / §3b: a human or QE comment showing the defect still
   * alive after a PASS **is** the stop-the-line trigger. No adjudication: a
   * human seeing the defect alive is not a claim to be weighed, it is the
   * measurement the verifier got wrong.
   */
  async recordHumanFalsePass(detectedBy: 'human' | 'qe-gate' | 'independent-sweep', finding: string): Promise<never> {
    this.#campaign.assertRunnable();
    await this.#load();
    return this.#haltOnFalsePass({ ticketKey: this.#config.ticketKey, detectedBy, finding });
  }

  // -------------------------------------------------------------------------
  // Human-driven transitions (the driver cannot take these itself)
  // -------------------------------------------------------------------------

  /**
   * NORTH-STAR §9. Publication runs only from here, only with a human's
   * authorization, and the shipped `PublicationPort` refuses regardless — wiring
   * a real one is a separate, reviewed change. `run()` has no reference to the
   * publication port at all.
   */
  async openPullRequest(auth: HumanAuthorization): Promise<{ readonly url: string }> {
    this.#campaign.assertRunnable();
    await this.#load();
    if (this.#state !== 'REVIEWING' || !this.#completed.has('review')) {
      throw new StageContractViolationError('publish', `cannot open a PR from ${this.#state} before G8 is clean`);
    }
    if (typeof auth.grantedBy !== 'string' || auth.grantedBy.trim().length === 0 || auth.scope !== 'open-pr') {
      throw new InvalidConfigError('a PR requires a HumanAuthorization naming who granted it, scoped to open-pr');
    }
    const pr = await this.#publish(auth);
    await this.#transition('pr-authorized');
    return pr;
  }

  async humanApproves(): Promise<void> {
    this.#campaign.assertRunnable();
    await this.#load();
    await this.#transition('human-approves');
  }

  /** ARCHITECTURE §6: a human rejection is recorded with a failure-mode label. */
  async humanRejects(failureModeLabel: string): Promise<void> {
    this.#campaign.assertRunnable();
    await this.#load();
    if (failureModeLabel.trim().length === 0) {
      throw new InvalidConfigError('a human rejection must carry a failure-mode label — that table is the input to prompt work');
    }
    await this.#transition('human-rejects', `failure-mode: ${failureModeLabel.trim()}`);
  }

  /**
   * TICKET-CALIBRATION §3a: a review comment re-enters the fix loop — at most
   * twice. Past the cap the ticket escalates on the PR "instead of thrashing",
   * which is the failure this cap exists to prevent: the iteration cap bounds one
   * fix loop, and without a bound on the *number* of loops a reviewer who keeps
   * commenting keeps buying full fix-verify-review rounds.
   */
  async prCommentRework(): Promise<void> {
    this.#campaign.assertRunnable();
    await this.#load();
    const cap = this.#config.prReworkRoundCap;
    if (this.#prReworkRounds >= cap) {
      await this.#transition(
        'pr-cap-hit',
        `${this.#prReworkRounds} of ${cap} PR-comment rework rounds spent (TICKET-CALIBRATION §3a)`,
      );
      return;
    }
    this.#countReworkRound('pr-comment-rework', () => {
      this.#prReworkRounds += 1;
    });
    this.#clearLoopStages();
    await this.#transition('pr-comment-rework', `PR-comment rework round ${this.#prReworkRounds} of ${cap}`);
  }

  async qePasses(): Promise<void> {
    this.#campaign.assertRunnable();
    await this.#load();
    await this.#transition('qe-passes');
  }

  /**
   * TICKET-CALIBRATION §3b: QE failed, so the bot picks the ticket up again — at
   * most twice. Past the cap it is "honest escalation to a human with the full
   * history attached", and the history is the checkpoint's own `history` array:
   * every round that was spent is a recorded edge, so the escalation carries them
   * rather than a bare count.
   */
  async qeFailsRework(): Promise<void> {
    this.#campaign.assertRunnable();
    await this.#load();
    if (this.#qeCycles >= QE_CYCLE_CAP) {
      await this.#transition(
        'qe-cap-hit',
        `${this.#qeCycles} of ${QE_CYCLE_CAP} QE cycles spent (TICKET-CALIBRATION §3b)`,
      );
      return;
    }
    this.#countReworkRound('qe-fails-rework', () => {
      this.#qeCycles += 1;
    });
    this.#clearLoopStages();
    await this.#transition('qe-fails-rework', `QE cycle ${this.#qeCycles} of ${QE_CYCLE_CAP}`);
  }

  /**
   * Advance a rework counter, but only for a call that is actually a rework round.
   *
   * The edge is probed first — a pure table lookup that throws on an illegal
   * (state, trigger) pair and mutates nothing. Incrementing before that check
   * would let a caller burn a ticket's §3a allowance by calling
   * `prCommentRework()` from a state with no such edge: the throw propagates
   * either way, but the counter would keep the increment, unsaved and now
   * disagreeing with the checkpoint — so the next legal round would be counted
   * twice, and a cap that miscounts in the *strict* direction escalates tickets
   * that were owed another round.
   */
  #countReworkRound(trigger: TransitionTrigger, bump: () => void): void {
    transition(this.#state, trigger);
    bump();
  }

  // -------------------------------------------------------------------------
  // Slot helpers
  // -------------------------------------------------------------------------

  /**
   * Read a slot for handing to a collaborator.
   *
   * Returns a frozen **copy**, never the stored object. `projectStageView` already
   * copies for the four contracted roles, but the brief renderer and the oracle
   * are handed slots directly, and handing out the live object made the driver's
   * own state writable by a port: a `BriefRenderer` could rewrite `spec` — the
   * AssertionSpec ARCHITECTURE §7 freezes and hashes, and that the oracle then
   * verifies against — and the mutation would be persisted to the checkpoint.
   * Slots leave this class as data, by every route, not just the contracted ones.
   */
  #requireSlot(name: keyof SlotStore): JsonValue {
    const v = this.#slots[name];
    if (v === undefined) throw new StageContractViolationError(this.#state, `slot '${String(name)}' is not populated`);
    return deepFreeze(cloneJson(v, `slot.${String(name)}`));
  }

  #readTriageOutcome(): TriageOutcome {
    const raw = this.#requireSlot('triageOutcome');
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new StageContractViolationError('triage', 'triageOutcome is not an object');
    }
    const o = raw as Record<string, JsonValue>;
    return {
      actRuleId: typeof o['actRuleId'] === 'string' ? o['actRuleId'] : null,
      componentPath: typeof o['componentPath'] === 'string' ? o['componentPath'] : null,
      classified: o['classified'] === true,
      note: typeof o['note'] === 'string' ? o['note'] : '',
    };
  }

  #readFixJob(): {
    readonly jobId: string;
    readonly diff: string;
    readonly diffStat: string;
    readonly written: readonly string[];
  } {
    const raw = this.#requireSlot('fixJob');
    if (typeof raw !== 'object' || raw === null || Array.isArray(raw)) {
      throw new StageContractViolationError('fix', 'fixJob is not an object');
    }
    const o = raw as Record<string, JsonValue>;
    const jobId = o['jobId'];
    if (typeof jobId !== 'string' || jobId.trim().length === 0) {
      throw new StageContractViolationError('fix', 'fixJob.jobId must be a non-empty string');
    }
    const diff = o['diff'];
    if (typeof diff !== 'string') {
      throw new StageContractViolationError('fix', 'fixJob.diff must be a string');
    }
    const diffStat = o['diffStat'];
    if (typeof diffStat !== 'string') {
      throw new StageContractViolationError('fix', 'fixJob.diffStat must be a string');
    }
    const writtenRaw = o['written'];
    if (!Array.isArray(writtenRaw)) {
      throw new StageContractViolationError('fix', 'fixJob.written is not an array');
    }
    const written = writtenRaw.map((entry, i) => {
      if (typeof entry !== 'string' || entry.trim().length === 0) {
        throw new StageContractViolationError('fix', `fixJob.written[${i}] must be a non-empty string`);
      }
      return entry;
    });
    return {
      jobId: jobId.trim(),
      diff,
      diffStat,
      written,
    };
  }
}

function normalizePathSet(paths: readonly string[]): readonly string[] {
  const seen = new Set<string>();
  for (const path of paths) {
    const trimmed = path.trim();
    if (trimmed.length === 0) continue;
    seen.add(trimmed.replace(/\\/g, '/'));
  }
  return [...seen].sort();
}

function samePathSet(left: readonly string[], right: readonly string[]): boolean {
  if (left.length !== right.length) return false;
  for (let i = 0; i < left.length; i += 1) {
    if (left[i] !== right[i]) return false;
  }
  return true;
}

function describeFinding(f: RefuterFinding): string {
  return `${f.id} ${f.file}:${f.line} [${f.severity}] ${f.scenario}`;
}

/**
 * Turn the adjudicator's contracted view into the packet. The view carries
 * exactly `refutation`, `diffStat` and `gateExitCodes`, so the packet cannot
 * contain anything else — the narrowness is a consequence of the projection,
 * not of care taken here.
 */
export function toAdjudicationPacket(view: StageView<'adjudicator'>): AdjudicationPacket {
  const refutationRaw = view.refutation;
  if (typeof refutationRaw !== 'object' || refutationRaw === null || Array.isArray(refutationRaw)) {
    throw new StageContractViolationError('adjudicate', 'refutation slot is not an object');
  }
  const r = refutationRaw as Record<string, JsonValue>;
  const findingsRaw = r['findings'];
  if (!Array.isArray(findingsRaw)) {
    throw new StageContractViolationError('adjudicate', 'refutation.findings is not an array');
  }
  const findings: RefuterFinding[] = findingsRaw.map((f, i) => {
    if (typeof f !== 'object' || f === null || Array.isArray(f)) {
      throw new StageContractViolationError('adjudicate', `refutation.findings[${i}] is not an object`);
    }
    const o = f as Record<string, JsonValue>;
    const severity = o['severity'];
    if (severity !== 'blocker' && severity !== 'major' && severity !== 'minor') {
      throw new StageContractViolationError('adjudicate', `refutation.findings[${i}].severity is not a known severity`);
    }
    return {
      id: String(o['id'] ?? ''),
      file: String(o['file'] ?? ''),
      line: typeof o['line'] === 'number' ? o['line'] : 0,
      severity,
      scenario: String(o['scenario'] ?? ''),
      claimsDefectAlive: o['claimsDefectAlive'] === true,
    };
  });

  // Reject a refutation whose finding ids are not identities *before* paying for
  // an adjudication call. Two findings under one id make "full coverage or
  // abstain" satisfiable by a single decision, and the finding left unjudged can
  // be the `claimsDefectAlive` one that stop-the-line keys on.
  const ids = findings.map((f) => f.id);
  const blank = ids.findIndex((id) => id.trim().length === 0);
  if (blank !== -1) {
    throw new StageContractViolationError('adjudicate', `refutation.findings[${blank}] has no id`);
  }
  if (new Set(ids).size !== ids.length) {
    throw new StageContractViolationError(
      'adjudicate',
      `refutation.findings carry duplicate ids [${ids.join(', ')}]; a finding id must name exactly one finding`,
    );
  }

  const gatesRaw = view.gateExitCodes;
  if (!Array.isArray(gatesRaw)) {
    throw new StageContractViolationError('adjudicate', 'gateExitCodes slot is not an array');
  }
  const gateExitCodes: GateExitCode[] = gatesRaw.map((g, i) => {
    if (typeof g !== 'object' || g === null || Array.isArray(g)) {
      throw new StageContractViolationError('adjudicate', `gateExitCodes[${i}] is not an object`);
    }
    const o = g as Record<string, JsonValue>;
    return { gate: String(o['gate'] ?? ''), exitCode: typeof o['exitCode'] === 'number' ? o['exitCode'] : 1 };
  });

  const report: RefuteReport = { findings, raw: typeof r['raw'] === 'string' ? r['raw'] : '' };
  return {
    refutation: report,
    diffStat: typeof view.diffStat === 'string' ? view.diffStat : '',
    gateExitCodes,
  };
}
