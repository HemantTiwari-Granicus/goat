import { acceptanceManifestId, type AcceptanceManifest } from '@wcag-bot/assertion-spec';
import type { CallCostReading } from './budget.js';
import type { JsonValue } from './json.js';
import type { AdjudicationPacket, JudgmentCaller, JudgmentVerdict, RefuteReport } from './judgment.js';
import {
  governanceDeniedPublication,
  type BriefInput,
  type BriefRenderer,
  type ClusterIndex,
  type CompileResult,
  type DiffPort,
  type DriverPorts,
  type EvidenceWriteInput,
  type EvidenceWriteResult,
  type EvidenceWriter,
  type FixJobResult,
  type FixerPort,
  type GateExitCode,
  type GateName,
  type GateRunner,
  type JobReport,
  type JobReportReader,
  type ModelCallEvent,
  type OracleResult,
  type OracleRunner,
  type PublicationPort,
  type RefuteReportReader,
  type RefuterPort,
  type RenderedBrief,
  type SpecCompiler,
  type StageEvent,
  type TelemetrySink,
  type TriageOutcome,
  type TriagePort,
} from './ports.js';
import type { StageView } from './slots.js';
import type { Clock } from './stopline.js';

/**
 * In-memory fakes. Every collaborator of the driver is a port, so the whole
 * state machine is exercisable with no process, no network, and no model call.
 *
 * These are exported from the package on purpose: the follow-up integration
 * ticket wires real implementations against exactly these shapes, and a
 * side-by-side test of real-vs-fake is the cheapest way to prove the wiring.
 */

export class FakeClock implements Clock {
  #tick = 0;
  readonly base: string;
  constructor(base = '2026-08-15T00:00:00.000Z') {
    this.base = base;
  }
  now(): string {
    this.#tick += 1;
    return `${this.base}#${String(this.#tick).padStart(4, '0')}`;
  }
}

export class FakeTelemetry implements TelemetrySink {
  readonly stageStarts: StageEvent[] = [];
  readonly stageEnds: (StageEvent & { outcome: string })[] = [];
  readonly modelCalls: ModelCallEvent[] = [];
  /** Consumed in order; when empty, `defaultReading` is used. */
  readonly scriptedReadings: CallCostReading[] = [];
  defaultReading: CallCostReading = {
    tokens: { available: true, tokens: 1_000 },
    dollars: { available: true, usd: 0.01 },
  };
  /** When set, `recordModelCall` throws — the telemetry-is-down case. */
  throwOnCall = false;

  async recordStageStart(event: StageEvent): Promise<void> {
    this.stageStarts.push(event);
  }
  async recordStageEnd(event: StageEvent & { outcome: string }): Promise<void> {
    this.stageEnds.push(event);
  }
  async recordModelCall(event: ModelCallEvent): Promise<CallCostReading> {
    this.modelCalls.push(event);
    if (this.throwOnCall) throw new Error('telemetry backend unreachable');
    return this.scriptedReadings.shift() ?? this.defaultReading;
  }
}

export class FakeTriage implements TriagePort {
  calls = 0;
  readonly views: StageView<'triage'>[] = [];
  outcome: TriageOutcome = {
    actRuleId: '97a4e1',
    componentPath: 'src/components/Tooltip.tsx',
    classified: true,
    note: 'fake triage',
  };
  /** Called at invocation time — used to prove the budget was reserved first. */
  onCall: (() => void) | null = null;

  async classify(view: StageView<'triage'>): Promise<TriageOutcome> {
    this.calls += 1;
    this.views.push(view);
    this.onCall?.();
    return this.outcome;
  }
}

export class FakeCluster implements ClusterIndex {
  calls = 0;
  async assign(componentPath: string | null): Promise<string> {
    this.calls += 1;
    return componentPath ?? 'unclustered';
  }
}

export class FakeCompiler implements SpecCompiler {
  calls = 0;
  result: CompileResult = { ok: true, spec: { specId: 'fake-spec', assertions: 1 } };
  async compile(): Promise<CompileResult> {
    this.calls += 1;
    return this.result;
  }
}

export class FakeOracle implements OracleRunner {
  baselineCalls = 0;
  checkCalls = 0;
  baselineResult: OracleResult = { verdict: 'FAIL', failing: [{ assertionId: 'nameNotEmpty', node: 2 }] };
  /** Consumed in order. Running out is an error, not a silent repeat. */
  readonly checkResults: OracleResult[] = [];
  /** Test rigs may replace this with observations matching a real host context. */
  acceptanceEvidence = FAKE_ACCEPTANCE_EVIDENCE;

  async baseline(): Promise<OracleResult> {
    this.baselineCalls += 1;
    return this.baselineResult;
  }
  async check(): Promise<OracleResult> {
    this.checkCalls += 1;
    const next = this.checkResults.shift();
    if (next === undefined) {
      throw new Error(`FakeOracle.check() called ${this.checkCalls} times but only scripted fewer results`);
    }
    return next.verdict === 'PASS' && next.acceptanceEvidence === undefined ? { ...next, acceptanceEvidence: this.acceptanceEvidence } : next;
  }
}

export class FakeBrief implements BriefRenderer {
  calls = 0;
  readonly inputs: BriefInput[] = [];
  rendered: RenderedBrief = {
    markdown: '# brief',
    failureModeIFear: 'a fix that passes the oracle by removing the element under test',
    whatNotToTouch: 'packages/a11y-verify/** and every *.spec.json',
  };
  async render(input: BriefInput): Promise<RenderedBrief> {
    this.calls += 1;
    this.inputs.push(input);
    return this.rendered;
  }
}

export class FakeFixer implements FixerPort {
  calls = 0;
  readonly views: StageView<'fixer'>[] = [];
  result: FixJobResult = {
    jobId: 'job-1',
    diff: '--- a\n+++ b\n',
    diffStat: ' 1 file changed, 2 insertions(+)',
    written: ['src/components/Tooltip.tsx'],
  };
  /** Throw on the Nth call (1-based) — how a "killed driver" is simulated. */
  throwOnCall: number | null = null;
  onCall: (() => void) | null = null;

  async apply(view: StageView<'fixer'>): Promise<FixJobResult> {
    this.calls += 1;
    this.views.push(view);
    this.onCall?.();
    if (this.throwOnCall === this.calls) throw new FakeKillSignal(`fixer killed on call ${this.calls}`);
    return this.result;
  }
}

/** A non-budget, non-judgment error, so it propagates out of `run()` like a crash. */
export class FakeKillSignal extends Error {}

export class FakeRefuter implements RefuterPort {
  calls = 0;
  readonly views: StageView<'refuter'>[] = [];
  jobId = 'refute-1';
  onCall: (() => void) | null = null;
  async refute(view: StageView<'refuter'>): Promise<{ readonly jobId: string }> {
    this.calls += 1;
    this.views.push(view);
    this.onCall?.();
    return { jobId: this.jobId };
  }
}

export class FakeJobReports implements JobReportReader {
  calls = 0;
  report: JobReport = { gates: [], claims: ['fixed the accessible name'], couldNotVerify: [], filesTouched: ['a.tsx'], prose: '' };
  async read(): Promise<JobReport> {
    this.calls += 1;
    return this.report;
  }
}

export class FakeRefuteReports implements RefuteReportReader {
  calls = 0;
  report: RefuteReport = { findings: [], raw: 'no findings' };
  async read(): Promise<RefuteReport> {
    this.calls += 1;
    return this.report;
  }
}

export class FakeGates implements GateRunner {
  readonly ran: GateName[] = [];
  exitCodes = new Map<GateName, number>();
  async run(gate: GateName): Promise<GateExitCode> {
    this.ran.push(gate);
    return { gate, exitCode: this.exitCodes.get(gate) ?? 0 };
  }
}

export class FakeDiff implements DiffPort {
  calls = 0;
  changedPathsCalls = 0;
  stat = ' packages/x/src/Tooltip.tsx | 4 +++-\n 1 file changed, 3 insertions(+), 1 deletion(-)';
  paths: readonly string[] = ['src/components/Tooltip.tsx'];
  async diffStat(): Promise<string> {
    this.calls += 1;
    return this.stat;
  }
  async changedPaths(): Promise<readonly string[]> {
    this.changedPathsCalls += 1;
    return this.paths;
  }
}

export class FakeEvidenceWriter implements EvidenceWriter {
  calls = 0;
  readonly inputs: EvidenceWriteInput[] = [];
  result: EvidenceWriteResult = {
    directory: '/tmp/evidence/MOS-1917',
    files: ['evidence.json'],
  };

  async write(input: EvidenceWriteInput): Promise<EvidenceWriteResult> {
    this.calls += 1;
    this.inputs.push(input);
    return this.result;
  }
}

/**
 * A judgment caller driven by a script.
 *
 * It is deliberately **not** a default-accept fake. Running out of script is an
 * error, because a fake that answers "uphold" forever is precisely the
 * implementation the `JudgmentCaller` doc comment warns about, and a test suite
 * built on one would prove the driver safe against a defect it had quietly
 * adopted.
 */
export class ScriptedJudgmentCaller implements JudgmentCaller {
  calls = 0;
  readonly packets: AdjudicationPacket[] = [];
  readonly script: ((packet: AdjudicationPacket) => JudgmentVerdict)[] = [];
  onCall: (() => void) | null = null;

  async adjudicate(packet: AdjudicationPacket): Promise<JudgmentVerdict> {
    this.calls += 1;
    this.packets.push(packet);
    this.onCall?.();
    const next = this.script.shift();
    if (next === undefined) {
      throw new Error(`ScriptedJudgmentCaller: call ${this.calls} has no scripted verdict. Judgment is never a default.`);
    }
    return next(packet);
  }
}

export interface FakePortSet extends DriverPorts {
  readonly telemetry: FakeTelemetry;
  readonly triage: FakeTriage;
  readonly cluster: FakeCluster;
  readonly compiler: FakeCompiler;
  readonly oracle: FakeOracle;
  readonly brief: FakeBrief;
  readonly fixer: FakeFixer;
  readonly refuter: FakeRefuter;
  readonly jobReports: FakeJobReports;
  readonly refuteReports: FakeRefuteReports;
  readonly gates: FakeGates;
  readonly diff: FakeDiff;
  readonly evidence: FakeEvidenceWriter;
  readonly judgment: ScriptedJudgmentCaller;
  readonly publication: PublicationPort;
}

/** A complete port set whose publication port is the shipped governance refusal. */
export function makeFakePorts(publication: PublicationPort = governanceDeniedPublication()): FakePortSet {
  return {
    telemetry: new FakeTelemetry(),
    triage: new FakeTriage(),
    cluster: new FakeCluster(),
    compiler: new FakeCompiler(),
    oracle: new FakeOracle(),
    brief: new FakeBrief(),
    fixer: new FakeFixer(),
    refuter: new FakeRefuter(),
    jobReports: new FakeJobReports(),
    refuteReports: new FakeRefuteReports(),
    gates: new FakeGates(),
    diff: new FakeDiff(),
    evidence: new FakeEvidenceWriter(),
    judgment: new ScriptedJudgmentCaller(),
    publication,
  };
}

/** A publication port that succeeds — for exercising the post-PR states only. */
export function fakeAuthorizedPublication(): PublicationPort & { pushes: number; prs: number } {
  const state = { pushes: 0, prs: 0 };
  return {
    get pushes() {
      return state.pushes;
    },
    get prs() {
      return state.prs;
    },
    async pushBranch() {
      state.pushes += 1;
    },
    async openPullRequest() {
      state.prs += 1;
      return { url: 'https://example.invalid/pr/1' };
    },
    async commentOnTicket() {
      /* no-op */
    },
  };
}

export const FAKE_SEED: {
  ticket: JsonValue;
  catalogue: JsonValue;
  charter: JsonValue;
  batchHistory: JsonValue;
} = {
  ticket: { key: 'MOS-1917', title: 'Tooltip has no accessible name', body: '…' },
  catalogue: { rules: ['97a4e1', 'c487ae'] },
  charter: 'You are trying to REFUTE this work, not assess it.',
  batchHistory: {
    tickets: ['MOS-1850', 'MOS-1908', 'MOS-1917'],
    secret: 'NOBODY-SEES-THE-BATCH-HISTORY',
  },
};

/** Explicit measured task contract for state-machine test rigs. */
export const FAKE_ACCEPTANCE_MANIFEST: AcceptanceManifest = {
  version: 1, ticketKey: 'MOS-1917',
  requirements: [{ id: 'name', source: 'ticket', quote: 'control has a name', assertionIds: ['nameNotEmpty'], scenarioIds: ['control'] }],
  scenarios: [{ id: 'control', caller: 'fixture control', initialState: 'unnamed control', setup: [], actions: ['inspect control'], expectedResult: 'name present', verificationMethod: 'browser', evidenceIdentity: 'fake-spec', assertionIds: ['nameNotEmpty'] }],
  affectedCallers: ['fixture control'], coverageGaps: [], requiredProjectChecks: ['test'],
};
export const FAKE_ACCEPTANCE_EVIDENCE = {
  candidateIdentity: { candidateCommit: 'fixture-candidate', verifierVersion: 'fixture-verifier', acceptancePolicyHash: 'a'.repeat(64) }, scenarioResults: [{ phase: 'candidate', identity: { candidateCommit: 'fixture-candidate', verifierVersion: 'fixture-verifier', acceptancePolicyHash: 'a'.repeat(64) }, manifestId: acceptanceManifestId(FAKE_ACCEPTANCE_MANIFEST), scenarioId: 'control', caller: 'fixture control', evidenceIdentity: 'fake-spec', verificationMethod: 'browser', evidence: 'scripted browser observation', assertions: [{ assertionId: 'nameNotEmpty', verdict: 'PASS', evidence: 'scripted name present' }] }],
  projectChecks: [{ phase: 'candidate', identity: { candidateCommit: 'fixture-candidate', verifierVersion: 'fixture-verifier', acceptancePolicyHash: 'a'.repeat(64) }, id: 'test', verdict: 'PASS', evidence: 'scripted project check' }],
  nonRegression: { phase: 'candidate', identity: { candidateCommit: 'fixture-candidate', verifierVersion: 'fixture-verifier', acceptancePolicyHash: 'a'.repeat(64) }, id: 'non-regression', verdict: 'PASS', evidence: 'scripted baseline/candidate comparison' },
};
