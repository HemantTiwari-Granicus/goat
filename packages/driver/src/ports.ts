import type { AcceptanceInput } from '@wcag-bot/assertion-spec';
import type { BudgetSnapshot, CallCostReading } from './budget.js';
import { GovernanceRefusalError } from './errors.js';
import type { JsonValue } from './json.js';
import type { AdjudicationPacket, GateExitCode, JudgmentCaller, JudgmentVerdict, RefuteReport } from './judgment.js';
import type { StageView } from './slots.js';

/**
 * Every collaborator is an injected port. Nothing in this package imports the
 * telemetry, job-report, dossier or brief-template packages — they are being
 * built concurrently and do not exist on this branch. Wiring the real
 * implementations is a deliberate follow-up ticket; each interface below states
 * exactly what it expects so that ticket is mechanical.
 */

// ---------------------------------------------------------------------------
// Telemetry (packages/runner, concurrent job)
// ---------------------------------------------------------------------------

export interface StageEvent {
  readonly ticketKey: string;
  readonly stage: string;
  readonly state: string;
  readonly at: string;
}

export interface ModelCallEvent {
  readonly ticketKey: string;
  /** Which seat made the call: 'triage' | 'fix' | 'refute' | 'adjudicate' | … */
  readonly kind: string;
  /** The reservation this call was pre-authorised against. */
  readonly reservationId: number;
  readonly estimateTokens: number;
  readonly estimateUsd: number;
  readonly at: string;
}

export interface TelemetrySink {
  recordStageStart(event: StageEvent): Promise<void>;
  recordStageEnd(event: StageEvent & { readonly outcome: string }): Promise<void>;
  /**
   * Record a completed model call and return what it cost.
   *
   * **Must return `{ available: false, reason }` when the engine reported no
   * usage.** Returning `{ available: true, tokens: 0 }` for an unmeasured call
   * is the one implementation that breaks the budget: it is indistinguishable
   * from a free call. The ledger charges the reservation's estimate for an
   * unavailable reading and marks the run's accounting `degraded`.
   */
  recordModelCall(event: ModelCallEvent): Promise<CallCostReading>;
}

// ---------------------------------------------------------------------------
// Reports (packages/job-report, concurrent job)
// ---------------------------------------------------------------------------

/** cost-critique §2.3 — typed JSON, so "Fixed. / Left open:" becomes a field. */
export interface JobReport {
  /** Supplied by a trusted observation adapter; never parsed from fixer REPORT prose. */
  readonly readerEvidence?: readonly JsonValue[];
  readonly gates: readonly GateExitCode[];
  readonly claims: readonly string[];
  /** Non-empty means the job knows something is unproven. The driver never ignores it. */
  readonly couldNotVerify: readonly string[];
  readonly filesTouched: readonly string[];
  readonly prose: string;
}

export interface JobReportReader {
  /** Reads the typed report a build job emitted. Rejects if absent or malformed. */
  read(ticketKey: string, jobId: string): Promise<JobReport>;
}

export interface RefuteReportReader {
  /** Reads the typed findings a refuter emitted. Rejects if absent or malformed. */
  read(ticketKey: string, jobId: string): Promise<RefuteReport>;
}

// ---------------------------------------------------------------------------
// Brief (scripts/brief, concurrent job)
// ---------------------------------------------------------------------------

export interface BriefInput {
  readonly ticket: JsonValue;
  readonly spec: JsonValue;
  readonly failingAssertions: JsonValue;
  /** Component dossier, when one exists and is fresh. Authoring only, never the verifier. */
  readonly dossier?: JsonValue;
}

export interface RenderedBrief {
  readonly markdown: string;
  /**
   * TICKET-CALIBRATION §9 lever 4 guardrail: these two fields stay
   * mandatory-bespoke and are lint-rejected when they match template
   * boilerplate. The driver checks them because a headless loop cannot write
   * bespoke prose and must not pretend it did.
   */
  readonly failureModeIFear: string;
  readonly whatNotToTouch: string;
}

export interface BriefRenderer {
  render(input: BriefInput): Promise<RenderedBrief>;
}

// ---------------------------------------------------------------------------
// Execution ports
// ---------------------------------------------------------------------------

export type GateName = string;

export interface GateRunner {
  /** Runs one gate and reports its exit code. 0 is pass; anything else is not. */
  run(gate: GateName): Promise<GateExitCode>;
}

export type OracleVerdict = 'PASS' | 'FAIL' | 'INCONCLUSIVE';

export interface OracleResult {
  /** Measured acceptance observations. The driver supplies the frozen manifest. */
  readonly acceptanceEvidence?: Omit<AcceptanceInput, 'manifest'>;
  readonly verdict: OracleVerdict;
  /**
   * ARCHITECTURE §5's feedback contract: the failing assertions themselves —
   * id, expected vs actual, selector, AX subtree — never a violation count.
   * Empty on PASS. On INCONCLUSIVE it carries whatever was measured, which may
   * be nothing.
   */
  readonly failing: readonly JsonValue[];
}

export interface OracleRunner {
  /** `a11y-verify baseline`. Must FAIL for the ticket to be reproducible. */
  baseline(spec: JsonValue): Promise<OracleResult>;
  /** `a11y-verify check` against the frozen baseline. */
  check(spec: JsonValue): Promise<OracleResult>;
}

export interface TriageOutcome {
  readonly actRuleId: string | null;
  readonly componentPath: string | null;
  /** False routes the ticket to Gate 0, which refuses and escalates. */
  readonly classified: boolean;
  readonly note: string;
}

export interface TriagePort {
  classify(view: StageView<'triage'>): Promise<TriageOutcome>;
}

export type CompileResult =
  | { readonly ok: true; readonly spec: JsonValue }
  | { readonly ok: false; readonly reason: string };

export interface SpecCompiler {
  /** Gate 0. Refusing is a first-class outcome, not an error. */
  compile(triage: TriageOutcome): Promise<CompileResult>;
}

export interface ClusterIndex {
  /**
   * ARCHITECTURE §6 clustering. During the ten-ticket ladder this is
   * deliberately identity-shaped — the ladder is sequential by design
   * (cost-critique §2.6); real clustering is post-graduation.
   */
  assign(componentPath: string | null): Promise<string>;
}

export interface FixJobResult {
  readonly jobId: string;
  readonly diff: string;
  readonly diffStat: string;
  /** The files the fixer claims it wrote in this worktree, never optional. */
  readonly written: readonly string[];
}

export interface FixerPort {
  /** Receives the fixer's *view*, never the run. */
  apply(view: StageView<'fixer'>): Promise<FixJobResult>;
}

export interface RefuterPort {
  /** Receives the refuter's *view*, never the run. Different model family. */
  refute(view: StageView<'refuter'>): Promise<{ readonly jobId: string }>;
}

export interface DiffPort {
  /** `git diff --stat`, verbatim. Read-only. */
  diffStat(): Promise<string>;
  /**
   * Every path the current fix round touched, committed or not.
   *
   * Deliberately not "what `git status` says": a harness that commits a round
   * before gating it — which it must, since the diff-hygiene gate compares two
   * refs and cannot see a dirty worktree — would report an empty set here and
   * turn the driver's write guard into a check that always passes.
   */
  changedPaths(): Promise<readonly string[]>;
}

export interface EvidenceWriteInput {
  readonly readerEvidence: JsonValue;
  readonly ticketKey: string;
  readonly generatedAt: string;
  readonly ticket: JsonValue;
  readonly spec: JsonValue;
  readonly baseline: JsonValue;
  readonly verification: JsonValue;
  readonly fix: {
    readonly jobId: string;
    readonly diff: string;
    readonly diffStat: string;
    readonly written: readonly string[];
  };
  readonly budget: BudgetSnapshot;
  readonly accounting: 'exact' | 'degraded';
}

export interface EvidenceWriteResult {
  readonly directory: string;
  readonly files: readonly string[];
}

export interface EvidenceWriter {
  write(input: EvidenceWriteInput): Promise<EvidenceWriteResult>;
}

// ---------------------------------------------------------------------------
// Governance — deliberately unimplemented
// ---------------------------------------------------------------------------

export interface HumanAuthorization {
  /** Who granted it. Non-empty, and it is never the driver. */
  readonly grantedBy: string;
  readonly grantedAt: string;
  readonly scope: 'open-pr';
}

/**
 * NORTH-STAR §9: *nothing is pushed and no PR is opened without the user's
 * authorization.* This port has no implementation in this package and the
 * driver's `run()` contains no path that reaches it — publication is a separate,
 * explicitly-called method that requires a `HumanAuthorization`.
 */
export interface PublicationPort {
  pushBranch(branch: string, auth: HumanAuthorization): Promise<void>;
  openPullRequest(branch: string, title: string, auth: HumanAuthorization): Promise<{ readonly url: string }>;
  commentOnTicket(ticketKey: string, body: string, auth: HumanAuthorization): Promise<void>;
}

/** The shipped implementation: a typed refusal at every method. */
export function governanceDeniedPublication(): PublicationPort {
  return {
    async pushBranch() {
      throw new GovernanceRefusalError('pushBranch');
    },
    async openPullRequest() {
      throw new GovernanceRefusalError('openPullRequest');
    },
    async commentOnTicket() {
      throw new GovernanceRefusalError('commentOnTicket');
    },
  };
}

// ---------------------------------------------------------------------------
// The full port set
// ---------------------------------------------------------------------------

export interface DriverPorts {
  readonly telemetry: TelemetrySink;
  readonly triage: TriagePort;
  readonly cluster: ClusterIndex;
  readonly compiler: SpecCompiler;
  readonly oracle: OracleRunner;
  readonly brief: BriefRenderer;
  readonly fixer: FixerPort;
  readonly refuter: RefuterPort;
  readonly jobReports: JobReportReader;
  readonly refuteReports: RefuteReportReader;
  readonly gates: GateRunner;
  readonly diff: DiffPort;
  readonly evidence: EvidenceWriter;
  readonly judgment: JudgmentCaller;
  readonly publication: PublicationPort;
}

export type { AdjudicationPacket, JudgmentCaller, JudgmentVerdict, RefuteReport, GateExitCode };
