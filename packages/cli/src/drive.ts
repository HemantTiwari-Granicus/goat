import { execFile } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdtemp, mkdir, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  Campaign,
  FileCheckpointStore,
  FileHaltStore,
  TicketDriver,
  governanceDeniedPublication,
  type AdjudicationPacket,
  type BudgetSnapshot,
  type BriefRenderer,
  type CallCostReading,
  type CheckpointStore,
  type ClusterIndex,
  type CompileResult,
  type DiffPort,
  type DriverOutcome,
  type DriverPorts,
  type EvidenceWriteInput,
  type EvidenceWriteResult,
  type EvidenceWriter,
  type FixJobResult,
  type FixerPort,
  type GateExitCode,
  type GateRunner,
  type JobReport,
  type JobReportReader,
  type JsonValue,
  type JudgmentCaller,
  type JudgmentVerdict,
  type OracleResult,
  type OracleRunner,
  type RefuteReport,
  type RefuteReportReader,
  type RefuterPort,
  type RenderedBrief,
  type SpecCompiler,
  type TelemetrySink,
  type TriageOutcome,
  type TriagePort,
} from '@wcag-bot/driver';
import {
  createClaudeWriteInvoker,
  type ModelInvocationTelemetry,
  type ModelInvokeResult,
  type WriteEnabledModelInvoker,
} from '@wcag-bot/fix-agent';

const execFileAsync = promisify(execFile);
const REPO_ROOT = resolvePath(dirname(fileURLToPath(import.meta.url)), '../../..');

const DEFAULT_BUDGET_CAP_TOKENS = 2_000_000;
const DEFAULT_FIX_TIMEOUT_MS = 300_000;
const DEFAULT_BASELINE_REF = 'develop';
const DEFAULT_ORACLE_PORT = 10021;
const EVIDENCE_SUFFIX = 'batch-two';
const FIX_REPORT_CONTRACT = Object.freeze({
  format:
    'Return JSON only: {"written":["path/you/edited"],"summary":"one sentence"}.\n' +
    'No markdown fences, no prose before or after JSON.',
});

export interface DriveIo {
  out(text: string): void;
  err(text: string): void;
}

export interface DriveInputs {
  readonly ticketKey: string;
  readonly ledgerDir: string;
}

interface DriveContext {
  readonly ticketKey: string;
  readonly ledgerDir: string;
  readonly targetRepo: string;
  readonly baselineRef: string;
  readonly story: string;
  readonly storyArgs: string | null;
  readonly storybookPort: number;
  readonly spec: JsonValue;
  readonly specPath: string;
  readonly ticket: JsonValue;
  readonly budgetCapTokens: number;
  readonly maxBudgetUsd: number;
  readonly fixTimeoutMs: number;
  readonly claudeModel: string | undefined;
  readonly checkpointStore: CheckpointStore;
}

interface AcceptanceOutcome {
  readonly baseline: AcceptanceArm;
  readonly fix: AcceptanceArm;
  readonly code: number;
}

interface AcceptanceArm {
  readonly ok: boolean;
  readonly verdict?: string;
  readonly evidence?: string;
  readonly raw?: unknown;
  readonly error?: string;
}

interface AcceptanceModule {
  readonly EXIT_CODES: Readonly<Record<string, number>>;
  runAcceptance(opts: Record<string, unknown>, deps: unknown): Promise<AcceptanceOutcome>;
  createDefaultDeps(options: { readonly log: (line: string) => void }): unknown;
}

class DriveTelemetry implements TelemetrySink {
  #queuedFixReadings: CallCostReading[] = [];

  queueFixReading(reading: CallCostReading): void {
    this.#queuedFixReadings.push(reading);
  }

  async recordStageStart(): Promise<void> {}

  async recordStageEnd(): Promise<void> {}

  async recordModelCall(event: { readonly kind: string }): Promise<CallCostReading> {
    if (event.kind === 'fix') {
      return (
        this.#queuedFixReadings.shift() ?? {
          tokens: { available: false, reason: 'fix seat produced no telemetry row' },
          dollars: { available: false, reason: 'fix seat produced no telemetry row' },
        }
      );
    }
    // B3-minimal triage and brief are deterministic local transforms in this
    // command. They do not call a model.
    return {
      tokens: { available: true, tokens: 0 },
      dollars: { available: true, usd: 0 },
    };
  }
}

class StaticTriage implements TriagePort {
  async classify(): Promise<TriageOutcome> {
    return {
      actRuleId: null,
      componentPath: null,
      classified: true,
      note: 'B3-minimal static triage for drive ticket',
    };
  }
}

class StaticCluster implements ClusterIndex {
  async assign(componentPath: string | null): Promise<string> {
    return componentPath ?? 'ungrouped';
  }
}

class StaticCompiler implements SpecCompiler {
  readonly #spec: JsonValue;

  constructor(spec: JsonValue) {
    this.#spec = spec;
  }

  async compile(): Promise<CompileResult> {
    return { ok: true, spec: this.#spec };
  }
}

class DriveBriefRenderer implements BriefRenderer {
  async render(input: {
    readonly ticket: JsonValue;
    readonly spec: JsonValue;
    readonly failingAssertions: JsonValue;
    readonly dossier?: JsonValue;
  }): Promise<RenderedBrief> {
    const ticket = asObject(input.ticket);
    const key = typeof ticket['key'] === 'string' ? ticket['key'] : 'UNKNOWN';
    const title = typeof ticket['title'] === 'string' ? ticket['title'] : '';
    return {
      markdown: [
        `# ${key}`,
        '',
        title !== '' ? title : '(no title supplied)',
        '',
        '## Failing assertions',
        '',
        JSON.stringify(input.failingAssertions, null, 2),
      ].join('\n'),
      failureModeIFear: `Applying a change that hides the defect without satisfying ${key}'s assertions.`,
      whatNotToTouch: 'Do not edit files outside the ticket worktree and do not disable assertions.',
    };
  }
}

class InMemoryJobReports implements JobReportReader {
  readonly #rows = new Map<string, JobReport>();

  store(jobId: string, report: JobReport): void {
    this.#rows.set(jobId, report);
  }

  async read(_ticketKey: string, jobId: string): Promise<JobReport> {
    const report = this.#rows.get(jobId);
    if (!report) throw new Error(`job report missing for ${jobId}`);
    return report;
  }
}

class StubRefuteReports implements RefuteReportReader {
  async read(): Promise<RefuteReport> {
    throw new Error('wcag drive B3-minimal does not run refute report reads');
  }
}

class StubGates implements GateRunner {
  async run(_gate: string): Promise<GateExitCode> {
    throw new Error('wcag drive B3-minimal does not run review gates');
  }
}

class StubRefuter implements RefuterPort {
  async refute(): Promise<{ readonly jobId: string }> {
    throw new Error('wcag drive B3-minimal does not run refutation');
  }
}

class StubJudgment implements JudgmentCaller {
  async adjudicate(_packet: AdjudicationPacket): Promise<JudgmentVerdict> {
    throw new Error('wcag drive B3-minimal does not run adjudication');
  }
}

class GitDiffPort implements DiffPort {
  readonly #targetRepo: string;

  constructor(targetRepo: string) {
    this.#targetRepo = targetRepo;
  }

  async diffStat(): Promise<string> {
    return gitText(this.#targetRepo, ['diff', '--stat', '--no-color', 'HEAD']);
  }

  async changedPaths(): Promise<readonly string[]> {
    const porcelain = await gitText(this.#targetRepo, ['status', '--porcelain']);
    if (porcelain.trim() === '') return [];
    const paths: string[] = [];
    for (const line of porcelain.split(/\r?\n/)) {
      if (line.trim().length === 0) continue;
      const payload = line.slice(3).trim();
      if (payload.includes(' -> ')) {
        const split = payload.split(' -> ');
        const renamedTo = split[split.length - 1];
        if (renamedTo) paths.push(toPosix(renamedTo));
      } else {
        paths.push(toPosix(payload));
      }
    }
    return uniqSorted(paths);
  }
}

class FilesystemEvidenceWriter implements EvidenceWriter {
  readonly #batchSlug: string;

  constructor(batchDate: string) {
    this.#batchSlug = `${batchDate}-${EVIDENCE_SUFFIX}`;
  }

  async write(input: EvidenceWriteInput): Promise<EvidenceWriteResult> {
    const directory = resolvePath(
      REPO_ROOT,
      'docs',
      'history',
      'evidence',
      this.#batchSlug,
      input.ticketKey,
    );
    await mkdir(directory, { recursive: true });
    const files = new Map<string, unknown>([
      ['ticket.json', input.ticket],
      ['spec.json', input.spec],
      ['baseline.json', input.baseline],
      ['verification.json', input.verification],
      ['fix.json', input.fix],
      [
        'accounting.json',
        {
          accounting: input.accounting,
          budget: input.budget,
          generatedAt: input.generatedAt,
        },
      ],
    ]);
    for (const [file, payload] of files) {
      await writeFile(join(directory, file), `${JSON.stringify(payload, null, 2)}\n`, 'utf8');
    }
    return { directory, files: [...files.keys()] };
  }
}

class MosaicOracleRunner implements OracleRunner {
  readonly #context: DriveContext;

  constructor(context: DriveContext) {
    this.#context = context;
  }

  async baseline(spec: JsonValue): Promise<OracleResult> {
    const run = await this.#runAcceptance(spec, this.#context.baselineRef);
    return mapOracleArm({
      armName: 'baseline',
      arm: run.baseline,
      code: run.code,
      exitCodes: run.exitCodes,
      forCheck: false,
    });
  }

  async check(spec: JsonValue): Promise<OracleResult> {
    const run = await this.#runAcceptance(spec, undefined);
    return mapOracleArm({
      armName: 'fix',
      arm: run.fix,
      code: run.code,
      exitCodes: run.exitCodes,
      forCheck: true,
    });
  }

  async #runAcceptance(
    spec: JsonValue,
    fixRef: string | undefined,
  ): Promise<{ readonly baseline: AcceptanceArm; readonly fix: AcceptanceArm; readonly code: number; readonly exitCodes: Readonly<Record<string, number>> }> {
    // @ts-expect-error eval/mosaic is a JS harness with no .d.ts.
    const module = (await import('../../../eval/mosaic/lib.mjs')) as unknown as AcceptanceModule;
    const tmpDir = await mkdtemp(join(tmpdir(), 'wcag-drive-spec-'));
    const specPath = join(tmpDir, 'spec.json');
    try {
      await writeFile(specPath, `${JSON.stringify(spec, null, 2)}\n`, 'utf8');
      const opts: Record<string, unknown> = {
        targetRepo: this.#context.targetRepo,
        story: this.#context.story,
        baselineRef: this.#context.baselineRef,
        port: this.#context.storybookPort,
        specPath,
      };
      if (this.#context.storyArgs !== null) opts['args'] = this.#context.storyArgs;
      if (fixRef !== undefined) opts['fixRef'] = fixRef;

      const deps = module.createDefaultDeps({ log: () => {} });
      const result = await module.runAcceptance(opts, deps);
      return {
        baseline: result.baseline,
        fix: result.fix,
        code: result.code,
        exitCodes: module.EXIT_CODES,
      };
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  }
}

class ClaudeWorktreeFixer implements FixerPort {
  readonly #targetRepo: string;
  readonly #timeoutMs: number;
  readonly #invoker: WriteEnabledModelInvoker;
  readonly #telemetry: DriveTelemetry;
  readonly #reports: InMemoryJobReports;

  constructor(args: {
    readonly targetRepo: string;
    readonly timeoutMs: number;
    readonly invoker: WriteEnabledModelInvoker;
    readonly telemetry: DriveTelemetry;
    readonly reports: InMemoryJobReports;
  }) {
    this.#targetRepo = args.targetRepo;
    this.#timeoutMs = args.timeoutMs;
    this.#invoker = args.invoker;
    this.#telemetry = args.telemetry;
    this.#reports = args.reports;
  }

  async apply(view: { readonly brief: JsonValue; readonly spec: JsonValue; readonly failingAssertions: JsonValue }): Promise<FixJobResult> {
    const invocation = await this.#invoker({
      prompt: renderFixPrompt(view),
      worktreeCwd: this.#targetRepo,
      timeoutMs: this.#timeoutMs,
    });
    this.#telemetry.queueFixReading(readingFromTelemetry(invocation.telemetry));
    if (!invocation.ok) {
      throw new Error(renderInvocationFailure(invocation));
    }

    const reply = invocation.reply ?? invocation.stdout;
    const parsed = parseFixReply(reply);
    const jobId = randomUUID();
    const diff = await gitText(this.#targetRepo, ['diff', '--no-color', 'HEAD']);
    const diffStat = await gitText(this.#targetRepo, ['diff', '--stat', '--no-color', 'HEAD']);
    this.#reports.store(jobId, {
      gates: [],
      claims: parsed.summary === undefined ? [] : [parsed.summary],
      couldNotVerify: [],
      filesTouched: [...parsed.written],
      prose: reply,
    });
    return { jobId, diff, diffStat, written: parsed.written };
  }
}

export async function runDrive(inputs: DriveInputs, io: DriveIo): Promise<number> {
  const context = await resolveDriveContext(inputs);
  if (context.ok === false) {
    io.err(context.reason);
    return 2;
  }

  try {
    const result = await runDriver(context.value);
    io.out(
      `drive ${result.outcome.status} — state ${result.outcome.state}, accounting ${result.outcome.accountingStatus}`,
    );
    if (result.evidenceDirectory !== null) {
      io.out(`evidence: ${result.evidenceDirectory}`);
    }
    if (result.outcome.state === 'REVIEWING') return 0;
    if (result.outcome.reason.toLowerCase().includes('inconclusive')) return 3;
    return 1;
  } catch (error) {
    io.err(error instanceof Error ? error.message : String(error));
    return 1;
  }
}

async function runDriver(context: DriveContext): Promise<{ readonly outcome: DriverOutcome; readonly evidenceDirectory: string | null }> {
  const telemetry = new DriveTelemetry();
  const reports = new InMemoryJobReports();
  const evidence = new FilesystemEvidenceWriter(todayIsoDate());
  const invokerOptions = {
    maxBudgetUsd: context.maxBudgetUsd,
    ...(context.claudeModel === undefined ? {} : { model: context.claudeModel }),
  };
  const fixer = new ClaudeWorktreeFixer({
    targetRepo: context.targetRepo,
    timeoutMs: context.fixTimeoutMs,
    invoker: createClaudeWriteInvoker(invokerOptions),
    telemetry,
    reports,
  });
  const ports: DriverPorts = {
    telemetry,
    triage: new StaticTriage(),
    cluster: new StaticCluster(),
    compiler: new StaticCompiler(context.spec),
    oracle: new MosaicOracleRunner(context),
    brief: new DriveBriefRenderer(),
    fixer,
    refuter: new StubRefuter(),
    jobReports: reports,
    refuteReports: new StubRefuteReports(),
    gates: new StubGates(),
    diff: new GitDiffPort(context.targetRepo),
    evidence,
    judgment: new StubJudgment(),
    publication: governanceDeniedPublication(),
  };
  const campaign = await Campaign.open(new FileHaltStore(context.ledgerDir), utcClock);
  const driver = new TicketDriver({
    config: {
      ticketKey: context.ticketKey,
      budgetCapTokens: context.budgetCapTokens,
      maxBudgetUsd: context.maxBudgetUsd,
      stopAfterEvidence: true,
    },
    ports,
    campaign,
    clock: utcClock,
    checkpoints: context.checkpointStore,
    seed: {
      ticket: context.ticket,
      catalogue: { source: 'wcag drive static context' },
      charter: { source: 'wcag drive B3-minimal' },
      batchHistory: [],
    },
  });
  const outcome = await driver.run();
  const evidenceReceipt = await context.checkpointStore.read(context.ticketKey);
  const evidenceDirectory = readEvidenceDirectory(evidenceReceipt);
  return { outcome, evidenceDirectory };
}

async function resolveDriveContext(inputs: DriveInputs): Promise<{ ok: true; value: DriveContext } | { ok: false; reason: string }> {
  if (inputs.ticketKey.trim().length === 0) {
    return { ok: false, reason: 'drive requires --ticket <KEY>' };
  }
  if (inputs.ledgerDir.trim().length === 0) {
    return { ok: false, reason: 'drive requires --ledger <dir>; ledger may not be empty or "off"' };
  }
  const ledgerDir = resolvePath(inputs.ledgerDir);
  if (/^(false|off|0)$/i.test(inputs.ledgerDir.trim())) {
    return { ok: false, reason: '--ledger false/off/0 disables ledger; drive requires ledger ON' };
  }

  const specPathRaw = process.env['WCAG_DRIVE_SPEC_PATH']?.trim();
  if (!specPathRaw) {
    return {
      ok: false,
      reason:
        'drive requires WCAG_DRIVE_SPEC_PATH to point to a compiled AssertionSpec JSON file for this ticket',
    };
  }
  const targetRepoRaw = process.env['WCAG_DRIVE_TARGET_REPO']?.trim();
  if (!targetRepoRaw) {
    return { ok: false, reason: 'drive requires WCAG_DRIVE_TARGET_REPO (absolute path to ticket worktree)' };
  }
  const story = process.env['WCAG_DRIVE_STORY']?.trim();
  if (!story) {
    return { ok: false, reason: 'drive requires WCAG_DRIVE_STORY (storybook id)' };
  }

  const specPath = resolvePath(specPathRaw);
  let parsedSpec: unknown;
  try {
    parsedSpec = JSON.parse(await readFile(specPath, 'utf8')) as unknown;
  } catch (error) {
    return {
      ok: false,
      reason: `could not read WCAG_DRIVE_SPEC_PATH ${specPath}: ${error instanceof Error ? error.message : String(error)}`,
    };
  }

  const ticketTitle = process.env['WCAG_DRIVE_TICKET_TITLE']?.trim() ?? inputs.ticketKey;
  const ticketUrl =
    process.env['WCAG_DRIVE_TICKET_URL']?.trim() ?? `https://jira.example.invalid/browse/${inputs.ticketKey}`;
  const ticketBody = process.env['WCAG_DRIVE_TICKET_BODY'] ?? '';
  const budgetCapTokens = parsePositiveNumber(
    process.env['WCAG_DRIVE_BUDGET_CAP_TOKENS'],
    DEFAULT_BUDGET_CAP_TOKENS,
    'WCAG_DRIVE_BUDGET_CAP_TOKENS',
  );
  if (!budgetCapTokens.ok) return budgetCapTokens;
  const maxBudgetUsd = parsePositiveNumber(
    process.env['WCAG_DRIVE_MAX_BUDGET_USD'],
    5,
    'WCAG_DRIVE_MAX_BUDGET_USD',
  );
  if (!maxBudgetUsd.ok) return maxBudgetUsd;
  const fixTimeoutMs = parsePositiveNumber(
    process.env['WCAG_DRIVE_FIX_TIMEOUT_MS'],
    DEFAULT_FIX_TIMEOUT_MS,
    'WCAG_DRIVE_FIX_TIMEOUT_MS',
  );
  if (!fixTimeoutMs.ok) return fixTimeoutMs;
  const storybookPort = parsePositiveNumber(
    process.env['WCAG_DRIVE_PORT'],
    DEFAULT_ORACLE_PORT,
    'WCAG_DRIVE_PORT',
  );
  if (!storybookPort.ok) return storybookPort;
  const baselineRef = process.env['WCAG_DRIVE_BASELINE_REF']?.trim() || DEFAULT_BASELINE_REF;
  const storyArgs = process.env['WCAG_DRIVE_ARGS']?.trim() || null;

  return {
    ok: true,
    value: {
      ticketKey: inputs.ticketKey,
      ledgerDir,
      targetRepo: resolvePath(targetRepoRaw),
      baselineRef,
      story,
      storyArgs,
      storybookPort: storybookPort.value,
      spec: parsedSpec as JsonValue,
      specPath,
      ticket: {
        key: inputs.ticketKey,
        title: ticketTitle,
        url: ticketUrl,
        body: ticketBody,
      },
      budgetCapTokens: budgetCapTokens.value,
      maxBudgetUsd: maxBudgetUsd.value,
      fixTimeoutMs: fixTimeoutMs.value,
      claudeModel: process.env['WCAG_BOT_CLAUDE_MODEL']?.trim() || undefined,
      checkpointStore: new FileCheckpointStore(join(ledgerDir, 'driver-checkpoints')),
    },
  };
}

function mapOracleArm(args: {
  readonly armName: 'baseline' | 'fix';
  readonly arm: AcceptanceArm;
  readonly code: number;
  readonly exitCodes: Readonly<Record<string, number>>;
  readonly forCheck: boolean;
}): OracleResult {
  const { armName, arm, code, exitCodes, forCheck } = args;
  if (code === exitCodes['USAGE']) {
    throw new Error('acceptance runner rejected drive arguments as usage-invalid');
  }
  if (forCheck && code === exitCodes['BASELINE_VACUOUS']) {
    return {
      verdict: 'INCONCLUSIVE',
      failing: [
        {
          kind: 'oracle-inconclusive',
          reason: 'verify run became baseline-vacuous; refusing to treat this as PASS',
          acceptanceCode: code,
        },
      ],
    };
  }
  if (code === exitCodes['INCONCLUSIVE'] || code === exitCodes['CLEANUP_FAILED']) {
    return {
      verdict: 'INCONCLUSIVE',
      failing: [
        {
          kind: 'oracle-inconclusive',
          reason: arm.error ?? arm.evidence ?? 'acceptance harness could not decide',
          acceptanceCode: code,
        },
      ],
    };
  }
  if (!arm.ok) {
    return {
      verdict: 'INCONCLUSIVE',
      failing: [
        {
          kind: 'oracle-inconclusive',
          reason: arm.error ?? `${armName} arm errored before verdict`,
        },
      ],
    };
  }
  if (arm.verdict === 'PASS') return { verdict: 'PASS', failing: [] };
  if (arm.verdict === 'INCONCLUSIVE') {
    return {
      verdict: 'INCONCLUSIVE',
      failing: [
        {
          kind: 'oracle-inconclusive',
          reason: arm.evidence ?? `${armName} arm returned INCONCLUSIVE`,
        },
      ],
    };
  }
  if (arm.verdict !== 'FAIL') {
    return {
      verdict: 'INCONCLUSIVE',
      failing: [
        {
          kind: 'oracle-inconclusive',
          reason: `${armName} arm returned unrecognized verdict ${String(arm.verdict)}`,
        },
      ],
    };
  }
  const failing = extractStructuredFailing(arm, armName);
  return { verdict: 'FAIL', failing };
}

function extractStructuredFailing(arm: AcceptanceArm, armName: string): readonly JsonValue[] {
  if (arm.raw === undefined || arm.raw === null) {
    return [
      {
        kind: 'structured-failures-unavailable',
        arm: armName,
        reason: 'acceptance arm omitted raw verify result',
        evidence: arm.evidence ?? '',
      },
    ];
  }
  const raw = asObject(arm.raw);
  const target = raw['target'];
  if (!Array.isArray(target)) {
    return [
      {
        kind: 'structured-failures-unavailable',
        arm: armName,
        reason: 'raw verify result omitted target assertions',
      },
    ];
  }
  const failing = target.filter((candidate) => {
    const row = asObject(candidate);
    const status = row['status'];
    return status === 'fail' || status === 'inconclusive';
  }) as JsonValue[];
  if (failing.length > 0) return failing;
  return [
    {
      kind: 'structured-failures-unavailable',
      arm: armName,
      reason: 'raw verify result reported FAIL but no failing assertions were present',
    },
  ];
}

function renderFixPrompt(view: { readonly brief: JsonValue; readonly spec: JsonValue; readonly failingAssertions: JsonValue }): string {
  return [
    'You are fixing one accessibility ticket in this git worktree.',
    'Edit files directly in this worktree. Keep changes minimal and scoped to the failing assertions.',
    '',
    FIX_REPORT_CONTRACT.format,
    '',
    'Brief:',
    JSON.stringify(view.brief, null, 2),
    '',
    'Spec:',
    JSON.stringify(view.spec, null, 2),
    '',
    'Failing assertions:',
    JSON.stringify(view.failingAssertions, null, 2),
  ].join('\n');
}

function parseFixReply(reply: string): { readonly written: readonly string[]; readonly summary?: string } {
  const trimmed = reply.trim();
  const jsonText = unwrapJsonFence(trimmed);
  let parsed: unknown;
  try {
    parsed = JSON.parse(jsonText) as unknown;
  } catch (error) {
    throw new Error(`fixer reply was not valid JSON: ${error instanceof Error ? error.message : String(error)}`);
  }
  const row = asObject(parsed);
  const writtenRaw = row['written'];
  if (!Array.isArray(writtenRaw) || writtenRaw.length === 0) {
    throw new Error('fixer reply must include non-empty written[]');
  }
  const written = writtenRaw.map((entry, i) => {
    if (typeof entry !== 'string' || entry.trim().length === 0) {
      throw new Error(`fixer reply written[${i}] must be a non-empty string`);
    }
    return toPosix(entry.trim());
  });
  const summary = typeof row['summary'] === 'string' && row['summary'].trim().length > 0 ? row['summary'].trim() : undefined;
  return { written: uniqSorted(written), ...(summary === undefined ? {} : { summary }) };
}

function unwrapJsonFence(text: string): string {
  if (!text.startsWith('```')) return text;
  const firstNewline = text.indexOf('\n');
  const lastFence = text.lastIndexOf('```');
  if (firstNewline < 0 || lastFence <= firstNewline) return text;
  return text.slice(firstNewline + 1, lastFence).trim();
}

function readingFromTelemetry(telemetry: ModelInvocationTelemetry | undefined): CallCostReading {
  if (!telemetry) {
    return {
      tokens: { available: false, reason: 'invoker returned no telemetry block' },
      dollars: { available: false, reason: 'invoker returned no telemetry block' },
    };
  }
  const tokens =
    telemetry.rawTokens.status === 'measured'
      ? {
          available: true as const,
          tokens:
            telemetry.rawTokens.value.inputTokens +
            telemetry.rawTokens.value.outputTokens +
            telemetry.rawTokens.value.cacheReadTokens +
            telemetry.rawTokens.value.cacheWriteTokens,
        }
      : {
          available: false as const,
          reason: telemetry.rawTokens.reasons.join('; ') || 'raw token usage unavailable',
        };
  const dollars =
    telemetry.costUsd.status === 'measured'
      ? { available: true as const, usd: telemetry.costUsd.value }
      : { available: false as const, reason: telemetry.costUsd.reasons.join('; ') || 'cost unavailable' };
  return { tokens, dollars };
}

function renderInvocationFailure(result: Exclude<ModelInvokeResult, { readonly ok: true }>): string {
  switch (result.kind) {
    case 'spawn-failed':
      return `claude fixer failed to start: ${result.detail}`;
    case 'timeout':
      return `claude fixer timed out after ${result.timeoutMs}ms (${result.killedWith})`;
    case 'output-unwrappable':
      return `claude fixer output could not be unwrapped: ${result.detail}`;
    case 'nonzero-exit':
      return `claude fixer exited non-zero (code ${String(result.code)}, signal ${String(result.signal)})`;
    default:
      return 'claude fixer failed';
  }
}

async function gitText(repo: string, args: readonly string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', ['-C', repo, ...args], { encoding: 'utf8' });
  return stdout.replace(/\r\n/g, '\n').trimEnd();
}

function todayIsoDate(now = new Date()): string {
  const year = now.getUTCFullYear();
  const month = String(now.getUTCMonth() + 1).padStart(2, '0');
  const day = String(now.getUTCDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

function readEvidenceDirectory(checkpointRaw: unknown): string | null {
  const root = asObject(checkpointRaw);
  const slots = asObject(root['slots']);
  const receipt = asObject(slots['evidenceReceipt']);
  const directory = receipt['directory'];
  return typeof directory === 'string' ? directory : null;
}

function asObject(value: unknown): Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value) ? (value as Record<string, unknown>) : {};
}

function toPosix(path: string): string {
  return path.replace(/\\/g, '/');
}

function uniqSorted(values: readonly string[]): readonly string[] {
  return [...new Set(values)].sort();
}

function parsePositiveNumber(
  raw: string | undefined,
  fallback: number,
  label: string,
): { ok: true; value: number } | { ok: false; reason: string } {
  if (raw === undefined || raw.trim() === '') return { ok: true, value: fallback };
  const numeric = Number(raw);
  if (!Number.isFinite(numeric) || numeric <= 0) {
    return { ok: false, reason: `${label} must be a positive finite number, got ${JSON.stringify(raw)}` };
  }
  return { ok: true, value: numeric };
}

const utcClock = {
  now(): string {
    return new Date().toISOString();
  },
};

