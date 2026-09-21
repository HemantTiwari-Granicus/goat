import { readVerifierVersion } from '@wcag-bot/mcp-server';
import { freezeAcceptanceManifest, freezeAcceptanceTrust, readAcceptanceHarnessIdentity, RequirementCoverageListSchema, parseSpec, verifySpecId, type AcceptanceInput, type AcceptanceManifest, type AcceptanceTrust, type AssertionSpec } from '@wcag-bot/assertion-spec';
/**
 * `wcag drive` — the driver, wired to real ports.
 *
 * `@wcag-bot/driver` is 3,188 lines of state machine that, until this file
 * existed, **nothing called**. This is its consumer: intake → triage → locate →
 * fix → verify → evidence, on a real budget, stopping at a human gate.
 *
 * ## What this file must not do, and why each one is a rule
 *
 * 1. **It must not rebuild what already exists.** The write-enabled seat's
 *    prompt is `renderFixBrief` in `@wcag-bot/fix-agent`; the reply contract is
 *    `parseReport` beside it; the project's port, rebuild command and story
 *    index are `@wcag-bot/project-profile`. An earlier draft of this file had
 *    its own sixteen-line prompt builder and its own JSON reply parser, and the
 *    two disagreed with the pieces next door — the seat was given the
 *    `REPORT / END REPORT` contract by one and read as `{"written":[…]}` by the
 *    other, which fails to parse every time.
 * 2. **No `DEFAULT_*` constant may name a project-specific value.** The draft
 *    hardcoded `DEFAULT_BASELINE_REF = 'develop'` and
 *    `DEFAULT_ORACLE_PORT = 10021`. The port belongs to the profile. The
 *    baseline ref belongs to the ticket and has **no default at all**: a guessed
 *    ref grades the fix against the wrong tree and reports a confident, wrong
 *    verdict. `substrate.watchesSource` is refused a default for the same reason
 *    one layer down — see `@wcag-bot/project-profile`.
 * 3. **`run()` reaches no publication path.** `PublicationPort` stays
 *    `governanceDeniedPublication()`. North-star §9, and it is a structural
 *    property this package tests for, not a convenience.
 *
 * ## The seat runs the oracle itself
 *
 * The fix seat's cwd is the target worktree; `scripts/fix-oracle.mjs` lives in
 * this repository. So the seat gets `--add-dir <this repo>` and the `WCAG_FIX_*`
 * environment the wrapper reads. Without that pair, every verdict reaches the
 * seat as text a human pastes into the next round — which is what happened on
 * 2026-08-25, and round 2 of that run left its component change byte-identical
 * because it could not see a verdict while it was working.
 */
import { execFile, spawn, spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { mkdtemp, mkdir, readFile, realpath, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, isAbsolute, join, relative, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import { promisify } from 'node:util';
import {
  Campaign,
  FileCheckpointStore,
  FileHaltStore,
  TicketDriver,
  governanceDeniedPublication,
  type AdjudicationPacket,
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
  captureProviderIdentity,
  createClaudeWriteInvoker,
  createCodexWriteInvoker,
  nextInstructions,
  parseReport,
  renderFixBrief,
  resolveClaudeBinary,
  resolveCodexBinary,
  resolveWritePermissionMode,
  type AcceptedKey,
  type ClaudePermissionMode,
  type GateVerdict,
  type ModelInvocationTelemetry,
  type ModelInvokeResult,
  type RoundHistory,
  type TicketProse,
  type WriteEnabledModelInvoker,
} from '@wcag-bot/fix-agent';
import {
  buildStoryIndex,
  candidatesFromText,
  loadProfile,
  type ComponentStories,
  type ProjectProfile,
} from '@wcag-bot/project-profile';

const execFileAsync = promisify(execFile);
const REPO_ROOT = resolvePath(dirname(fileURLToPath(import.meta.url)), '../../..');
export { readAcceptanceHarnessIdentity } from '@wcag-bot/assertion-spec';
const ORACLE_SCRIPT = join(REPO_ROOT, 'scripts', 'fix-oracle.mjs');
const HYGIENE_SCRIPT = join(REPO_ROOT, 'scripts', 'check-diff-hygiene.mjs');

const DEFAULT_BUDGET_CAP_TOKENS = 2_000_000;

/**
 * The measured ceiling for one oracle run: it builds and serves both arms.
 * 60–95 s, so 95 is the number a budget has to survive.
 */
const ORACLE_RUN_CEILING_MS = 95_000;

/**
 * What the seat needs on top of its oracle runs — reading the source, editing,
 * running the host repo's own tests, writing the report.
 */
const SEAT_WORKING_ALLOWANCE_MS = 600_000;
const PROJECT_TEST_OUTPUT_LIMIT = 64 * 1024 * 1024;

/**
 * **Derived from the cap it must accommodate, not picked.**
 *
 * It was 300_000 — five minutes — and the first live run died on it
 * (2026-09-02, MOS-1914). That number made the brief's own instructions
 * impossible to follow: `renderFixBrief` tells the seat it may run the oracle
 * `maxOracleRuns` times, and four runs at the measured ceiling is 6m20s of
 * oracle before a single line is read.
 *
 * A timeout that cannot accommodate the loop the prompt prescribes is not a
 * safety bound. It is a guaranteed kill, and it arrives looking like a model
 * failure rather than a configuration one.
 */
function defaultFixTimeoutMs(maxOracleRuns: number): number {
  return maxOracleRuns * ORACLE_RUN_CEILING_MS + SEAT_WORKING_ALLOWANCE_MS;
}
/**
 * Four, because batch one used four rounds. Not project-specific: it bounds
 * wall-clock — each oracle run rebuilds both arms and takes 60–95 s — and
 * `scripts/fix-oracle.mjs` defaults to the same number for the same reason.
 */
const DEFAULT_MAX_ORACLE_RUNS = 4;
const EVIDENCE_SUFFIX = 'batch-two';

/**
 * **The inner loop's memory: what each round's gates said, verbatim.**
 *
 * Exported, with `DriveContext` and `DriveBriefRenderer`, so the round loop can
 * be tested without building a storybook: an end-to-end `runDrive` would spend
 * 60–95 s per oracle arm, and the claim under test is what round 2's prompt
 * contains, not whether storybook boots.
 *
 * The driver already owns `FIXING ⇄ VERIFYING` and already caps it at
 * `ITERATION_CAP`. What it did not own was the thing that makes a second round
 * worth paying for — the seat seeing the first round's verdict *while it is
 * working*.
 *
 * Measured 2026-08-25 on MOS-1850: across three rounds the seat never once saw
 * a verdict during a round. Every one reached it as text a human pasted into
 * the next prompt after the round had ended. Round 2 is the proof — handed a
 * verdict saying its run had proved nothing, it left the component change
 * byte-identical and invented a new story instead.
 *
 * So gate verdicts are recorded here as they happen, and folded into the next
 * round's prompt **unedited**. A summary would be a second claim about a
 * measurement, and the seat is entitled to the measurement.
 */
export class RoundLog {
  /** 1 during the first attempt. */
  round = 1;
  #history: RoundHistory[] = [];
  /** Verdicts of the round currently in flight. */
  #pending: GateVerdict[] = [];
  readonly #path: string;

  /**
   * Restores itself from disk, because the driver survives a restart and this
   * must too.
   *
   * Found by the intra-family refutation, 2026-09-02, and it defeated the whole
   * of phase 3. `TicketDriver` checkpoints `state`, `iteration` and the rest, so
   * a halted or crashed run resumes where it stopped. This log did not, so the
   * resumed run started at round 1 with no history: `roundDir(c, 1)` overwrote
   * the real round 1's transcripts, and the seat was told "nothing has failed
   * yet" when a round had already run and failed. Silent — no error, no exit
   * code, just a run behaving as though the ticket were new.
   */
  constructor(runDir: string) {
    this.#path = join(runDir, 'round-log.json');
    const restored = readRoundLogFile(this.#path);
    if (restored !== null) {
      this.round = restored.round;
      this.#history = [...restored.history];
      this.#pending = [...restored.pending];
    }
  }

  record(verdict: GateVerdict): void {
    this.#pending.push(verdict);
    this.#persist();
  }

  /**
   * Fold the finished round into history and open the next one.
   *
   * Called lazily, from the brief renderer, rather than from a driver
   * transition. The driver can leave `FIXING` by several edges — verify failed,
   * an admitted gap, the cap — and a close hooked to one of them would silently
   * not happen on the others.
   */
  openNextRound(): void {
    if (this.#pending.length === 0) return;
    this.#history.push({
      round: this.round,
      verdicts: this.#pending,
      instructions: nextInstructions(this.#pending),
    });
    this.#pending = [];
    this.round += 1;
    this.#persist();
  }

  get history(): readonly RoundHistory[] {
    return this.#history;
  }

  /**
   * Written after every mutation, not at the end.
   *
   * A log flushed only on a clean exit is exactly the log a crash loses, and a
   * crash is the case this file exists for.
   */
  #persist(): void {
    mkdirSync(dirname(this.#path), { recursive: true });
    writeFileSync(
      this.#path,
      `${JSON.stringify({ round: this.round, history: this.#history, pending: this.#pending }, null, 2)}\n`,
      'utf8',
    );
  }
}

interface RoundLogFile {
  readonly round: number;
  readonly history: readonly RoundHistory[];
  readonly pending: readonly GateVerdict[];
}

/**
 * Read a persisted log, or `null` when there is none.
 *
 * A malformed file **throws** rather than being ignored. Silently starting from
 * round 1 because the log would not parse is the same defect the log exists to
 * fix, reached by a different road: the run would overwrite its own history and
 * tell the seat nothing had happened.
 */
function readRoundLogFile(path: string): RoundLogFile | null {
  let text: string;
  try {
    text = readFileSync(path, 'utf8');
  } catch {
    return null;
  }
  const raw = JSON.parse(text) as unknown;
  const row = asObject(raw);
  const round = row['round'];
  if (typeof round !== 'number' || !Number.isInteger(round) || round < 1) {
    throw new Error(`${path} is not a usable round log: \`round\` must be a positive integer`);
  }
  if (!Array.isArray(row['history']) || !Array.isArray(row['pending'])) {
    throw new Error(`${path} is not a usable round log: \`history\` and \`pending\` must be arrays`);
  }
  return {
    round,
    history: row['history'] as readonly RoundHistory[],
    pending: row['pending'] as readonly GateVerdict[],
  };
}

export interface DriveIo {
  out(text: string): void;
  err(text: string): void;
}

export interface DriveInputs {
  readonly ticketKey: string;
  readonly ledgerDir: string;
  readonly profileId: string;
  readonly providerId?: string;
  readonly model?: string;
  readonly fixTimeoutMs?: string;
  readonly maxOracleRuns?: string;
  readonly maxFixCalls?: string;
  readonly budgetCapTokens?: string;
  readonly maxBudgetUsd?: string;
  readonly signal?: AbortSignal;
}

export interface DriveContext {
  readonly acceptanceTrust?: AcceptanceTrust;
  /** Captured once before baseline/authoring; checked against every later oracle. */
  readonly acceptanceVerifierVersion?: string;
  readonly acceptanceHarnessIdentity?: string;
  readonly ticketKey: string;
  readonly ledgerDir: string;
  readonly runDir: string;
  readonly targetRepo: string;
  readonly goatRepo: string;
  /** The ref the defect must reproduce on. Never defaulted. */
  readonly baselineRef: string;
  readonly profile: ProjectProfile;
  readonly accepted: AcceptedKey;
  readonly candidates: readonly ComponentStories[];
  readonly story: string;
  readonly storyArgs: string | null;
  readonly spec: JsonValue;
  readonly specPath: string;
  readonly ticket: TicketProse;
  readonly budgetCapTokens: number;
  readonly maxBudgetUsd: number;
  readonly maxOracleRuns: number;
  readonly maxFixCalls: number;
  readonly fixTimeoutMs: number;
  readonly providerId: 'claude-code' | 'codex-cli';
  readonly model: string | undefined;
  readonly permissionMode: ClaudePermissionMode | null;
  /** True on the public route; unit seams may disable the expensive project suite. */
  readonly runProjectTests: boolean;
  readonly signal?: AbortSignal;
  readonly checkpointStore: CheckpointStore;
}

interface AcceptanceOutcome {
  readonly acceptanceEvidence?: Omit<AcceptanceInput, 'manifest'>;
  readonly baseline: AcceptanceArm;
  readonly fix: AcceptanceArm;
  readonly code: number;
  /** The harness's own headline for this run; on a regression it names the new findings. */
  readonly message?: string;
  /** Cross-arm regression evidence, present only when the harness ran the check. */
  readonly regression?: unknown;
}

interface AcceptanceArm {
  readonly scenarios?: readonly { readonly scenarioId: string; readonly verdict: string; readonly evidence?: string; readonly raw?: unknown }[];
  readonly ok: boolean;
  readonly verdict?: string;
  readonly evidence?: string;
  readonly raw?: unknown;
  readonly error?: string;
}

interface AcceptanceModule {
  readonly EXIT_CODES: Readonly<Record<string, number>>;
  runAcceptance(opts: Record<string, unknown>, deps: unknown): Promise<AcceptanceOutcome>;
  createDefaultDeps(options: { readonly log: (line: string) => void; readonly profile: ProjectProfile }): unknown;
}

export class DriveTelemetry implements TelemetrySink {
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
    // Triage, brief and compile are deterministic local transforms in this
    // command. They call no model, and saying so is a claim this file is
    // entitled to make — unlike a missing reading, which is not.
    return {
      tokens: { available: true, tokens: 0 },
      dollars: { available: true, usd: 0 },
    };
  }
}

class StaticTriage implements TriagePort {
  readonly #accepted: AcceptedKey;

  constructor(accepted: AcceptedKey) {
    this.#accepted = accepted;
  }

  async classify(): Promise<TriageOutcome> {
    // The key was accepted before this command was invoked — `wcag drive` takes
    // it as input rather than re-deciding it. Reported as the classification it
    // is, so a reader of the checkpoint sees which key the run was graded on.
    return {
      actRuleId: this.#accepted.key,
      componentPath: null,
      classified: true,
      note: `accepted key ${this.#accepted.key} — target ${JSON.stringify(this.#accepted.target)}`,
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

/**
 * The fix seat's prompt, rendered by `renderFixBrief` and by nothing else.
 *
 * The driver re-enters this port on every fix iteration, so the round counter
 * lives here. On round 1 there is no history; from round 2 the previous rounds'
 * gate verdicts travel in verbatim.
 */
export class DriveBriefRenderer implements BriefRenderer {
  readonly #context: DriveContext;
  readonly #log: RoundLog;

  constructor(context: DriveContext, log: RoundLog) {
    this.#context = context;
    this.#log = log;
  }

  async render(): Promise<RenderedBrief> {
    const c = this.#context;
    // Close the round that just finished before rendering the next one. Every
    // path out of FIXING lands back here, so nothing is lost on the edges the
    // driver takes that this file does not name.
    this.#log.openNextRound();
    const markdown = renderFixBrief({
      ticket: c.ticket,
      accepted: c.accepted,
      profile: c.profile,
      baselineRef: c.baselineRef,
      candidates: c.candidates,
      oracle: {
        command: `node ${ORACLE_SCRIPT}`,
        maxRuns: c.maxOracleRuns,
        ...(c.providerId === 'codex-cli' ? { hostOwned: true } : {}),
      },
      hygiene: { command: hygieneCommand(c) },
      round: this.#log.round,
      history: this.#log.history,
    });
    // The prompt and the round's transcripts live together. `renderFixBrief`
    // promises "same input, same bytes"; it embeds absolute paths because the
    // seat has to actually run the oracle, so keeping the rendered prompt is
    // what makes a round regenerable.
    await writeFile(join(roundDir(c, this.#log.round), 'fix-prompt.txt'), markdown, 'utf8');
    return {
      markdown,
      // Both fields are lint-rejected by the driver when they match template
      // boilerplate, so both are built from this ticket's own accepted key.
      failureModeIFear:
        `Editing ${c.profile.id} so that ${c.accepted.key} stops reporting on ` +
        `${c.accepted.target} without the asserted property actually holding: ` +
        `${c.accepted.asserts}.`,
      whatNotToTouch:
        `Nothing outside ${c.targetRepo}. Do not weaken or disable the assertion behind ` +
        `${c.accepted.key}, and do not add a story to make the baseline arm render — the ` +
        'baseline contains only stories that exist on ' +
        `${c.baselineRef}.`,
    };
  }
}

export class InMemoryJobReports implements JobReportReader {
  readonly #rows = new Map<string, JobReport>();

  store(jobId: string, report: JobReport): void {
    // Copy JSON values so a later adapter mutation cannot rewrite stored evidence.
    this.#rows.set(jobId, JSON.parse(JSON.stringify(report)) as JobReport);
  }

  /** Trusted adapters can preserve validated observations without using model REPORT prose. */
  attachReaderEvidence(jobId: string, evidence: readonly JsonValue[]): void {
    const report = this.#rows.get(jobId);
    if (!report) throw new Error(`job report missing for ${jobId}`);
    this.store(jobId, { ...report, readerEvidence: evidence });
  }

  async read(_ticketKey: string, jobId: string): Promise<JobReport> {
    const report = this.#rows.get(jobId);
    if (!report) throw new Error(`job report missing for ${jobId}`);
    return report;
  }
}

class StubRefuteReports implements RefuteReportReader {
  async read(): Promise<RefuteReport> {
    throw new Error('wcag drive does not run refute report reads');
  }
}

class StubGates implements GateRunner {
  async run(_gate: string): Promise<GateExitCode> {
    throw new Error('wcag drive does not run review gates');
  }
}

/**
 * Refutation is stubbed for the duration of the cursor suspension.
 *
 * This repository holds no API credential, so cursor was the only non-Claude
 * path and cross-family refutation is unavailable. See ADR 0006. A same-family
 * refuter is a weaker bar and every such verdict is labelled `intra-family`;
 * none is produced here.
 */
class StubRefuter implements RefuterPort {
  async refute(): Promise<{ readonly jobId: string }> {
    throw new Error('wcag drive does not run refutation — cursor is suspended, see ADR 0006');
  }
}

class StubJudgment implements JudgmentCaller {
  async adjudicate(_packet: AdjudicationPacket): Promise<JudgmentVerdict> {
    throw new Error('wcag drive does not run adjudication');
  }
}

/**
 * What changed, from the driver's point of view.
 *
 * `changedPaths` answers "what did **this round's** fixer touch", and it has to
 * span both sides of the round commit. The fix loop commits each round before
 * the hygiene gate runs — the gate diffs two refs and is blind to a dirty
 * worktree, so without the commit it could not fail, and a check that cannot
 * fail is worse than no check.
 *
 * So the answer is the union of two things: what has been committed since the
 * round opened, and what is still uncommitted. `git status` alone would report
 * an empty set right after the round commit and turn the driver's write guard
 * into a check that always passes.
 */
export class GitDiffPort implements DiffPort {
  readonly #targetRepo: string;
  readonly #baselineRef: string;
  /** The commit this round started from. Set by the fixer before the seat runs. */
  roundStart: string;

  constructor(targetRepo: string, baselineRef: string) {
    this.#targetRepo = targetRepo;
    this.#baselineRef = baselineRef;
    this.roundStart = baselineRef;
  }

  async diffStat(): Promise<string> {
    return gitText(this.#targetRepo, ['diff', '--stat', '--no-color', this.#baselineRef]);
  }

  async changedPaths(): Promise<readonly string[]> {
    const committed = await gitText(this.#targetRepo, [
      'diff',
      '--name-only',
      // `--no-renames` so this answer is THIS file's choice rather than
      // whatever `diff.renames` is set to on the host. With detection on, a
      // rename reports one path and the seat must guess which; with it off it
      // reports both, and a reviewer reading the guard sees both too — a moved
      // file is two changed paths, which is what it is.
      '--no-renames',
      `${this.roundStart}..HEAD`,
    ]);
    const paths = committed
      .split(/\r?\n/)
      .map((line) => line.trim())
      .filter((line) => line.length > 0)
      .map(toPosix);

    const porcelain = await gitText(this.#targetRepo, ['status', '--porcelain']);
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
      ['reader-evidence.json', input.readerEvidence],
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
  readonly #log: RoundLog;

  constructor(context: DriveContext, log: RoundLog) {
    this.#context = context;
    this.#log = log;
  }

  async baseline(spec: JsonValue): Promise<OracleResult> {
    const run = await this.#runAcceptance(spec, this.#context.baselineRef);
    // Recorded for the same reason `check()` records: an INCONCLUSIVE baseline
    // ESCALATES, and an escalation routes to a human CARRYING ITS REASON.
    //
    // Measured 2026-09-08. A `baseline-inconclusive` run left a three-line log
    // and an empty run directory, and the one sentence that explained it —
    // `.Mos-FieldControl matched no element` — existed only inside this
    // function and was discarded on return. Working out why took a hand-run of
    // the same oracle.
    //
    // Written to the run directory, NOT to the round log. The round log is
    // rendered into the next round's prompt, and this run grades the baseline
    // against itself — both arms are `baselineRef` — so its exit code is 4,
    // "FIX-STILL-FAILS", whenever the defect reproduces. Replaying that to a
    // seat that has not written a line yet would tell it that its fix failed.
    // The evidence a human needs and the evidence the next round needs are
    // different things, and only the second belongs in the prompt.
    // Baselining runs before the brief renderer opens round-01, so nothing has
    // created the run directory yet.
    mkdirSync(this.#context.runDir, { recursive: true });
    writeFileSync(
      join(this.#context.runDir, 'baseline-oracle.txt'),
      `${[
        `story:   ${this.#context.story}`,
        `args:    ${this.#context.storyArgs ?? 'NONE'}`,
        `ref:     ${this.#context.baselineRef} (both arms — this run asks only whether the defect reproduces)`,
        '',
        describeAcceptanceRun(run),
      ].join('\n')}\n`,
      'utf8',
    );
    const mapped = mapOracleArm({
      armName: 'baseline',
      arm: run.baseline,
      code: run.code,
      exitCodes: run.exitCodes,
      forCheck: false,
      message: run.message,
    });
    const demonstrated = baselineFailureDemonstratesAcceptedKey(
      this.#context.accepted.key,
      { target: mapped.failing },
    );
    if (mapped.verdict === 'FAIL' && !demonstrated.ok) {
      return {
        verdict: 'INCONCLUSIVE',
        failing: [{
          kind: 'baseline-failure-does-not-demonstrate-accepted-property',
          reason:
            `the baseline failed, but not for the accepted ticket property: ${demonstrated.reason}. ` +
            'Refusing to launch a fix seat against a red result caused by scope or contract setup.',
        }],
      };
    }
    return mapped;
  }

  async check(spec: JsonValue): Promise<OracleResult> {
    const fixRef = await gitText(this.#context.targetRepo, ['rev-parse', 'HEAD']);
    const run = await this.#runAcceptance(spec, fixRef);
    // The verify verdict is what round N+1 has to answer for, so it is recorded
    // under the gate name `nextInstructions` reads. Its transcript is the
    // harness's own evidence string, unedited.
    this.#log.record({
      gate: 'the acceptance oracle',
      subject: `story: ${this.#context.story}\nargs:  ${this.#context.storyArgs ?? 'NONE'}`,
      exitCode: run.code,
      transcript: describeAcceptanceRun(run),
    });
    const mapped = mapOracleArm({
      armName: 'fix',
      arm: run.fix,
      code: run.code,
      exitCodes: run.exitCodes,
      forCheck: true,
      message: run.message,
    });
    return { ...mapped, ...(run.acceptanceEvidence ? { acceptanceEvidence: run.acceptanceEvidence } : {}) };
  }

  async #runAcceptance(
    spec: JsonValue,
    fixRef: string | undefined,
  ): Promise<{
    readonly acceptanceEvidence?: Omit<AcceptanceInput, 'manifest'>;
    readonly baseline: AcceptanceArm;
    readonly fix: AcceptanceArm;
    readonly code: number;
    readonly exitCodes: Readonly<Record<string, number>>;
    readonly message?: string;
  }> {
    // @ts-expect-error eval/mosaic is a JS harness with no .d.ts.
    const module = (await import('../../../eval/mosaic/lib.mjs')) as unknown as AcceptanceModule;
    if (this.#context.accepted.acceptanceManifest && (this.#context.acceptanceVerifierVersion !== readVerifierVersion() || this.#context.acceptanceHarnessIdentity !== readAcceptanceHarnessIdentity(REPO_ROOT, this.#context.profile))) {
      const error = 'verifier-identity-changed: the current verifier or acceptance policy differs from the sources pinned before the fixer';
      return { baseline: { ok: false, error }, fix: { ok: false, error }, code: module.EXIT_CODES['INCONCLUSIVE']!, exitCodes: module.EXIT_CODES, message: error };
    }
    const tmpDir = await mkdtemp(join(tmpdir(), 'wcag-drive-spec-'));
    const specPath = join(tmpDir, 'spec.json');
    try {
      await writeFile(specPath, `${JSON.stringify(spec, null, 2)}\n`, 'utf8');
      const opts: Record<string, unknown> = {
        targetRepo: this.#context.targetRepo,
        story: this.#context.story,
        baselineRef: this.#context.baselineRef,
        // From the profile. A hardcoded port here would be a second answer to a
        // question the profile already answers, and the two would drift.
        port: this.#context.profile.ui.port,
        specPath,
        profile: this.#context.profile,
        acceptanceManifest: this.#context.accepted.acceptanceManifest,
        acceptanceScenarios: this.#context.accepted.acceptanceScenarios,
        acceptanceTrust: this.#context.acceptanceTrust,
      };
      if (this.#context.storyArgs !== null) opts['args'] = this.#context.storyArgs;
      if (fixRef !== undefined) opts['fixRef'] = fixRef;

      const deps = module.createDefaultDeps({ log: () => {}, profile: this.#context.profile });
      const result = await module.runAcceptance(opts, deps);
      // Teardown and result aggregation execute after the harness's final
      // candidate capture. Recheck the pre-fixer pins before publishing results.
      if (this.#context.accepted.acceptanceManifest && (this.#context.acceptanceVerifierVersion !== readVerifierVersion() || this.#context.acceptanceHarnessIdentity !== readAcceptanceHarnessIdentity(REPO_ROOT, this.#context.profile))) {
        const error = 'verifier-identity-changed: verifier or acceptance policy changed during the acceptance run';
        return { baseline: { ok: false, error }, fix: { ok: false, error }, code: module.EXIT_CODES['INCONCLUSIVE']!, exitCodes: module.EXIT_CODES, message: error };
      }
      return {
        ...(result.acceptanceEvidence ? { acceptanceEvidence: result.acceptanceEvidence } : {}),
        baseline: result.baseline,
        fix: result.fix,
        code: result.code,
        exitCodes: module.EXIT_CODES,
        // The harness headline — on a REGRESSED run it names the new findings,
        // which no arm's own evidence carries. Threaded into the escalation
        // reason and the next round's prompt.
        ...(typeof result.message === 'string' ? { message: result.message } : {}),
      };
    } finally {
      await rm(tmpDir, { recursive: true, force: true });
    }
  }
}

/**
 * A red baseline is useful only when it demonstrates the accepted property.
 * Most current keys have a single failure mode and keep their established
 * behavior. The failed-submit scenario has several contract/scope failures
 * that are red but say nothing about focus movement; only its exact-focus
 * failure is a reproduction of the ticket this pattern states.
 */
export function baselineFailureDemonstratesAcceptedKey(
  acceptedKey: string,
  raw: unknown,
): { readonly ok: true } | { readonly ok: false; readonly reason: string } {
  if (acceptedKey !== 'pattern:failed-submit-focuses-first-error') return { ok: true };
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) {
    return { ok: false, reason: 'the failed-submit baseline published no structured gate result' };
  }
  const target = (raw as Record<string, unknown>)['target'];
  if (!Array.isArray(target)) {
    return { ok: false, reason: 'the failed-submit baseline published no target outcomes' };
  }
  const outcome = target.find((item) => {
    if (!item || typeof item !== 'object' || Array.isArray(item)) return false;
    return (item as Record<string, unknown>)['assertionId'] === 'failed-submit-focus';
  });
  if (!outcome || typeof outcome !== 'object' || Array.isArray(outcome)) {
    return { ok: false, reason: 'the failed-submit assertion outcome is absent' };
  }
  const outcomeRow = outcome as Record<string, unknown>;
  if (outcomeRow['status'] !== 'fail') {
    return { ok: false, reason: 'the failed-submit assertion outcome was not a failure' };
  }
  const actual = outcomeRow['actual'];
  if (typeof actual !== 'string') {
    return { ok: false, reason: 'the failed-submit assertion published no actual observation' };
  }
  if (/was invalid after activation, but exact focus did not remain on it$/.test(actual)) {
    return { ok: true };
  }
  return { ok: false, reason: actual };
}

export class ClaudeWorktreeFixer implements FixerPort {
  readonly #context: DriveContext;
  readonly #log: RoundLog;
  readonly #telemetry: DriveTelemetry;
  readonly #reports: InMemoryJobReports;
  readonly #diff: GitDiffPort;

  constructor(args: {
    readonly context: DriveContext;
    readonly log: RoundLog;
    readonly telemetry: DriveTelemetry;
    readonly reports: InMemoryJobReports;
    readonly diff: GitDiffPort;
  }) {
    this.#context = args.context;
    this.#log = args.log;
    this.#telemetry = args.telemetry;
    this.#reports = args.reports;
    this.#diff = args.diff;
  }

  async apply(view: { readonly brief: JsonValue }): Promise<FixJobResult> {
    const c = this.#context;
    const round = this.#log.round;
    const dir = roundDir(c, round);

    // Where this round starts. The write guard measures against it, so a round
    // is scored on what it changed rather than on everything since baseline.
    this.#diff.roundStart = await gitText(c.targetRepo, ['rev-parse', 'HEAD']);

    const invocation = await this.#invoke(view, dir);
    this.#telemetry.queueFixReading(readingFromTelemetry(invocation.telemetry));

    // **Persist first, unconditionally — before any not-ok branch runs.**
    //
    // Whatever bytes the seat produced land on disk for EVERY outcome: ok,
    // timeout, non-zero exit. Measured 2026-09-08 (run 3): the seat timed out,
    // `if (!invocation.ok)` threw before a single write, and the round
    // directory held only `fix-prompt.txt`. The seat's own oracle log — the
    // one record that the fix it had just finished PASSED — was discarded with
    // it. A round that ran is a round that leaves evidence, whether or not it
    // finished.
    //
    // `spawn-failed` carries no streams (the process never started), so read
    // both defensively; every other outcome has them.
    const stdout = 'stdout' in invocation ? invocation.stdout : '';
    const stderr = 'stderr' in invocation ? invocation.stderr : '';
    const reply = invocation.reply ?? stdout;
    await writeFile(join(dir, 'reply.txt'), `${reply}\n`, 'utf8');
    // The raw envelope, kept because the reply cannot explain an accounting
    // gap. Measured 2026-09-02: a live run reported `unavailableTokenCount: 1`
    // and there was nothing on disk to say which call it was or why — the
    // usage block lives in the envelope, and only `reply.txt` was saved. An
    // instrument that reports INCOMPLETE without keeping what would diagnose it
    // has told you half of something.
    await writeFile(join(dir, 'envelope.json'), `${stdout}\n`, 'utf8');
    if (stderr.trim() !== '') {
      await writeFile(join(dir, 'seat-stderr.txt'), `${stderr}\n`, 'utf8');
    }

    if (!invocation.ok) {
      // A timeout is not a crash. The seat ran, edited the worktree, and was
      // killed by the wall clock — the tree it left may be a real, passing fix
      // (it was, on 2026-09-08). Throwing it away leaves that fix uncommitted,
      // so the next `wcag drive` is refused by the dirty-tree guard and the
      // only way past it (`git clean`) would delete the fix. So a timeout is
      // committed into a real round and escalated carrying its evidence.
      //
      // The other not-ok kinds — spawn-failed, non-zero exit, unwrappable
      // output — have nothing worth preserving: the process never started,
      // exited on its own error, or produced output this harness could not
      // read. They throw, now WITH their streams rendered (see
      // `renderInvocationFailure`).
      if (invocation.kind === 'timeout') {
        return this.#surviveTimeout({ invocation, round, dir, reply });
      }
      throw new Error(renderInvocationFailure(invocation, c.providerId));
    }

    const report = parseReport(reply);
    if (report === null) {
      // A missing REPORT block is not an abstention. It is a seat that did not
      // follow the output contract, and collapsing the two would file a
      // formatting slip as a considered refusal.
      throw new Error(
        'the fix seat returned no REPORT block. That is a contract failure, not an abstention: ' +
          'an abstention says `story: NONE` and carries `unreachable-reason`.',
      );
    }

    // The round is committed before it is gated, and that is not a convenience.
    //
    // `check-diff-hygiene.mjs` diffs two refs — `base...head`, head defaulting
    // to HEAD — so it is **blind to an uncommitted worktree**. Run against a
    // seat that followed its own prompt's "leave the change in the working
    // tree", it reports `all 0 file(s)` and exits 0 every time. That is a check
    // that cannot fail, which CLAUDE.md rates worse than no check at all.
    //
    // Committing here also makes `renderFixBrief`'s history block true: it
    // tells round N+1 that "your previous work is already committed in this
    // worktree. Read the git log and the diff before you start."
    await this.#commitRound(round, report.summary);

    // Hygiene always runs, whatever the seat reported. It takes ~2 s, it needs
    // no story, and on MOS-1850 it was defeated three times on one ticket by
    // not being called: `git diff --check`, which the prompt did ask for, reads
    // trailing whitespace and **not line endings**, and passed every time while
    // all 58 lines of a CRLF file re-rendered as changed.
    const hygiene = this.#runHygiene(dir);
    this.#log.record(hygiene);
    const functional = c.runProjectTests
      ? await runProjectFunctionalTest({
          command: c.profile.commands.test,
          cwd: c.targetRepo,
          outputPath: join(dir, 'project-tests.log'),
          timeoutMs: c.fixTimeoutMs,
          ...(c.signal === undefined ? {} : { signal: c.signal }),
        })
      : null;
    if (functional !== null) this.#log.record(functional);
    if (functional?.cancelled) {
      throw new Error('project functional tests were cancelled');
    }

    const jobId = randomUUID();
    const diff = await gitText(c.targetRepo, ['diff', '--no-color', c.baselineRef]);
    const diffStat = await gitText(c.targetRepo, ['diff', '--stat', '--no-color', c.baselineRef]);
    // What the seat says about the rest of the class it changed. A stated
    // answer is a claim a reviewer can check; silence is an admitted gap.
    //
    // Added 2026-09-07. On sv-mosaic#998 the oracle and the hygiene gate were
    // both green over a fix that repaired one of twenty-one field types, and
    // the first human to read it sent it back. Nothing in the loop had asked
    // what else implemented the contract, so nothing in the loop could tell.
    const siblingGap =
      report.siblings === null && !report.abstained
        ? [
            'the seat did not say whether anything else in the repository implements the contract ' +
              'it changed, so the fix is demonstrated for one instance and unmeasured for the class',
          ]
        : [];
    const gateGaps = [
      ...(c.accepted.acceptanceManifest && c.acceptanceVerifierVersion !== readVerifierVersion()
        ? ['verifier identity changed during the fixer round; the pre-fixer verification contract is no longer trusted']
        : []),
      ...(c.accepted.acceptanceManifest && c.acceptanceHarnessIdentity !== readAcceptanceHarnessIdentity(REPO_ROOT, c.profile)
        ? ['acceptance policy identity changed during the fixer round; the pre-fixer acceptance contract is no longer trusted']
        : []),
      ...(hygiene.exitCode === 0 ? [] : [`diff hygiene exited ${hygiene.exitCode}`]),
      ...(functional === null || functional.exitCode === 0
        ? []
        : [`project functional tests exited ${functional.exitCode}; see ${join(dir, 'project-tests.log')}`]),
    ];

    this.#reports.store(jobId, {
      gates: [
        { gate: hygiene.gate, exitCode: hygiene.exitCode },
        ...(functional === null
          ? []
          : [{ gate: functional.gate, exitCode: functional.exitCode }]),
      ],
      claims: [
        ...(report.summary === '' ? [] : [report.summary]),
        ...(report.siblings === null ? [] : [`other implementations of this contract: ${report.siblings}`]),
      ],
      // An abstention is an admitted gap, and the driver routes admitted gaps
      // to a human. Its reason travels with it — that reason is now graded,
      // never believed on sight (`gradeAbstention`).
      couldNotVerify: report.abstained
        ? [
            report.unreachableReason ??
              'the seat abstained and gave no reason, so nothing about this ticket was demonstrated',
            ...gateGaps,
          ]
        : [...siblingGap, ...gateGaps],
      filesTouched: [...report.files],
      prose: reply,
    });
    return { jobId, diff, diffStat, written: uniqSorted(report.files.map(toPosix)) };
  }

  /**
   * **A seat killed by the wall clock still leaves a worktree — turn it into a
   * real round instead of throwing it away.**
   *
   * Measured 2026-09-08 (run 3). The timeout arm threw before any write and
   * before `#commitRound`, so a completed and passing fix sat uncommitted in
   * the target worktree. The dirty-tree guard then refused the next run, and
   * the only obvious way past it — `git clean` — would have deleted the fix.
   *
   * The seat's bytes are already on disk by the time this runs (see `apply`).
   * Here the surviving tree is committed into a numbered round, gated for
   * hygiene the same way the ok path is, and reported as an ADMITTED GAP so the
   * driver escalates it to a human (`FIXING -admitted-gap-> ESCALATED`).
   *
   * **It is never reported as a PASS, even when the tree looks perfect.** A run
   * stopped at the wall clock did not finish the seat's own contract and has
   * verified nothing itself, so the honest outcome is "here is a committed,
   * inspectable fix that a human must check", not "verified". The goal is a
   * human accepting a passing-but-unclaimed fix in a minute; a run that reads
   * as a clean pass over a fix nobody checked is the defect this guards.
   */
  async #surviveTimeout(args: {
    readonly invocation: Extract<ModelInvokeResult, { readonly kind: 'timeout' }>;
    readonly round: number;
    readonly dir: string;
    readonly reply: string;
  }): Promise<FixJobResult> {
    const c = this.#context;
    const { invocation, round, dir, reply } = args;

    // A REPORT block may have been flushed before the kill, or may not have.
    // Its summary, when one survived, is a partial claim from an interrupted
    // run: fine as a commit message, never trusted as a verdict.
    const report = parseReport(reply);
    const survivedSummary = report !== null && report.summary.trim() !== '';
    const summary = survivedSummary
      ? report!.summary
      : '(the seat was stopped by the wall clock before it reported)';

    // Commit whatever survived, so the round becomes an inspectable committed
    // round and the worktree is no longer dirty — which is what stops the next
    // run being refused. `#commitRound` no-ops on an empty index, so a timeout
    // that wrote nothing is simply an empty round, not an error.
    await this.#commitRound(round, summary);

    // Hygiene always runs, on the committed tree, exactly as the ok path runs
    // it: ~2 s, no story needed, and part of what a human reads.
    const hygiene = this.#runHygiene(dir);
    this.#log.record(hygiene);

    // Ground truth, not the seat's claim. After the commit the guard measures
    // `roundStart..HEAD`, so `written` is whatever actually landed on disk. The
    // seat's own `files:` line was written by a process that was then killed
    // and is not trusted to be complete; using git keeps the driver's write
    // guard satisfied because it computes the same set the same way.
    const written = await this.#diff.changedPaths();

    const jobId = randomUUID();
    const diff = await gitText(c.targetRepo, ['diff', '--no-color', c.baselineRef]);
    const diffStat = await gitText(c.targetRepo, ['diff', '--stat', '--no-color', c.baselineRef]);

    // The typed gap, and it is NEVER empty on a timeout. A non-empty
    // `couldNotVerify` is exactly how the driver routes a job to a human, so
    // this is what turns a killed round into an escalation rather than a pass.
    //
    // TODO(step 4 — nice-to-have, not landed): a driver-owned oracle re-run on
    // this committed tree, outside the seat's own oracle cap, would hand the
    // human a fresh PASS/FAIL rather than only the seat's interrupted one. It
    // is not wired because setting `couldNotVerify` is precisely what makes the
    // driver escalate (`admitted-gap`), and that edge deliberately routes
    // around VERIFYING — so the driver will not run the oracle for this job,
    // and running it here would mean this seam building and serving two
    // storybooks (a measured 60–95 s) on a path no cheap unit test can
    // exercise. The human still has the committed diff, the hygiene verdict,
    // and the seat's own surviving oracle transcripts in this round directory,
    // and can run the oracle by hand.
    const timeoutGap =
      `the fix seat was stopped by the wall clock after ${invocation.timeoutMs}ms ` +
      `(${invocation.killedWith}) before it finished its own contract. ` +
      (report === null
        ? 'It left no REPORT block, so it made no claim about the tree it left. '
        : 'Its surviving REPORT is a partial claim from an interrupted run, not a completed one. ') +
      'The surviving tree is committed and inspectable in this round, but THIS run did not ' +
      'verify it — a human must read the round before accepting the fix.';

    this.#reports.store(jobId, {
      gates: [{ gate: hygiene.gate, exitCode: hygiene.exitCode }],
      // The seat's summary, if one survived, offered as a claim a reviewer can
      // check — never promoted to a verified result.
      claims: survivedSummary ? [report!.summary] : [],
      couldNotVerify: [timeoutGap],
      filesTouched: [...written],
      prose: reply,
    });
    return { jobId, diff, diffStat, written };
  }

  /**
   * One round's model call.
   *
   * The invoker is built per round rather than once, because its environment
   * carries `WCAG_FIX_RUN_DIR` — the directory the seat's own oracle runs write
   * their transcripts and their run counter into. One directory for the whole
   * ticket would make the counter global, and `renderFixBrief` promises the
   * seat N runs **this round**; round 2 would then open with the budget already
   * spent and every run refused at exit 7.
   */
  async #invoke(view: { readonly brief: JsonValue }, dir: string) {
    const c = this.#context;
    const env = seatEnv(c, dir);
    const invoke: WriteEnabledModelInvoker = c.providerId === 'codex-cli'
      ? createCodexWriteInvoker({
          env,
          ...(c.model === undefined ? {} : { model: c.model }),
          // The inner oracle stores its bounded transcripts outside the target
          // worktree and starts loopback build servers. Grant only this round's
          // directory, and enable network only for the write seat.
          writableDirs: [dir],
          networkAccess: true,
        })
      : createClaudeWriteInvoker({
          maxBudgetUsd: c.maxBudgetUsd,
          permissionMode: c.permissionMode!,
          // Claude needs this explicit read grant. Codex workspace-write can read
          // the bot checkout and gets only the round transcript directory writable.
          addDirs: [c.goatRepo],
          env,
          ...(c.model === undefined ? {} : { model: c.model }),
        });
    return invoke({
      // The brief slot IS the prompt. The driver rendered it through
      // `renderFixBrief` one call earlier; re-rendering it here would be the
      // two-prompts-that-disagree defect this file's header describes.
      prompt: briefMarkdown(view.brief),
      worktreeCwd: c.targetRepo,
      timeoutMs: c.fixTimeoutMs,
      ...(c.signal === undefined ? {} : { signal: c.signal }),
    });
  }

  /**
   * Commit whatever the seat left behind, under the bot's own identity.
   *
   * A round with nothing to commit is not an error — that is an abstention, and
   * `git commit` exiting non-zero on an empty index is the expected shape. The
   * driver's write guard is what decides whether an empty round was honest.
   */
  async #commitRound(round: number, summary: string): Promise<void> {
    const c = this.#context;
    await gitText(c.targetRepo, ['add', '-A']);
    const staged = await gitText(c.targetRepo, ['diff', '--cached', '--name-only']);
    if (staged.trim() === '') return;
    const message = [
      `${c.ticketKey} round ${round}`,
      '',
      summary.trim() === '' ? '(the seat reported no summary)' : summary.trim(),
      '',
      `accepted-key: ${c.accepted.key}`,
      `baseline-ref: ${c.baselineRef}`,
      `provider: ${c.providerId}`,
      `model: ${c.model ?? 'provider-default'}`,
    ].join('\n');
    await gitText(c.targetRepo, [
      '-c',
      'user.name=wcag-bot',
      '-c',
      'user.email=wcag-bot@invalid',
      'commit',
      '--quiet',
      '--no-verify',
      '-m',
      message,
    ]);
  }

  #runHygiene(dir: string): GateVerdict {
    const c = this.#context;
    const args = [HYGIENE_SCRIPT, '--repo', c.targetRepo, '--base', c.baselineRef];
    const r = spawnSync('node', args, {
      cwd: c.goatRepo,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
    const verdict: GateVerdict = {
      gate: 'diff hygiene',
      subject: `${c.targetRepo}, base ${c.baselineRef}`,
      // `status` is null for a child killed by a signal. 2 is this gate's own
      // usage code, and "the gate did not reach a verdict" must never read as 0.
      exitCode: r.status ?? 2,
      transcript: `${r.stdout ?? ''}${r.stderr ?? ''}`.replace(/\s+$/, ''),
    };
    writeFileSync(join(dir, 'hygiene.log'), `${verdict.transcript}\n`, 'utf8');
    return verdict;
  }
}

export async function runDrive(inputs: DriveInputs, io: DriveIo): Promise<number> {
  const context = await resolveDriveContext(inputs);
  if (context.ok === false) {
    io.err(context.reason);
    return 2;
  }

  const finished = await refuseFinishedTicket(context.value);
  if (finished !== null) {
    io.err(finished);
    return 2;
  }

  try {
    const providerRecord = await writeDriveProviderRecord(context.value);
    io.out(
      `provider: ${providerRecord.providerId}, model ${providerRecord.model ?? 'provider default'}, ` +
        `binary ${providerRecord.identity.absolutePath ?? providerRecord.identity.binary}, ` +
        `fix-call cap ${providerRecord.maxFixCalls}`,
    );
  } catch (error) {
    io.err(
      `could not record drive provider provenance: ${error instanceof Error ? error.message : String(error)}`,
    );
    return 2;
  }

  const controller = inputs.signal === undefined ? new AbortController() : null;
  const signal = inputs.signal ?? controller!.signal;
  let receivedSignal: NodeJS.Signals | null = null;
  const onSigint = (): void => { receivedSignal = 'SIGINT'; controller?.abort(); };
  const onSigterm = (): void => { receivedSignal = 'SIGTERM'; controller?.abort(); };
  if (controller !== null) {
    process.once('SIGINT', onSigint);
    process.once('SIGTERM', onSigterm);
  }
  try {
    if (context.value.runProjectTests) {
      const baselineFunctional = await runProjectFunctionalTest({
        command: context.value.profile.commands.test,
        cwd: context.value.targetRepo,
        outputPath: join(context.value.runDir, 'baseline-project-tests.log'),
        timeoutMs: context.value.fixTimeoutMs,
        signal,
      });
      io.out(
        `baseline project tests: exit ${baselineFunctional.exitCode}; ` +
          `evidence ${join(context.value.runDir, 'baseline-project-tests.log')}`,
      );
      if (baselineFunctional.cancelled) {
        throw new Error('baseline project functional tests were cancelled');
      }
      const reason = baselineFunctionalRefusal(baselineFunctional, context.value.fixTimeoutMs);
      if (reason !== null) {
        io.err(reason);
        return 3;
      }
    }
    const result = await runDriver({ ...context.value, signal });
    io.out(
      `drive ${result.outcome.status} — state ${result.outcome.state}, accounting ${result.outcome.accountingStatus}`,
    );
    io.out(`reason: ${result.outcome.reason}`);
    if (result.outcome.acceptance) io.out(`task acceptance: ${result.outcome.acceptance.disposition} — ${result.outcome.acceptance.reasons.join("; ")}`);
    if (result.evidenceDirectory !== null) {
      io.out(`evidence: ${result.evidenceDirectory}`);
    }
    // An INCOMPLETE total is not a total. Saying so beside the number is the
    // whole point of the accounting split — a reader who takes a degraded
    // figure for a measured one publishes a cost claim nobody measured.
    if (result.outcome.accountingStatus === 'INCOMPLETE') {
      io.out(
        'accounting is INCOMPLETE: at least one model call\u2019s cost could not be read. ' +
          'Do not publish this run\u2019s spend as a measurement.',
      );
    }
    if (result.outcome.state === 'REVIEWING') {
      // The human gate. The driver stops here by construction: `pr-authorized`
      // is the only edge out of REVIEWING and only a person can supply it.
      // Nothing is pushed and no PR is opened — north-star §9.
      io.out(
        'stopped at the human gate. Nothing was pushed and no PR was opened. ' +
          'Read the evidence directory, then authorize a PR yourself if you accept the fix.',
      );
      return 0;
    }
    if (result.outcome.reason.toLowerCase().includes('inconclusive')) return 3;
    return 1;
  } catch (error) {
    io.err(error instanceof Error ? error.message : String(error));
    if (receivedSignal === 'SIGINT' || inputs.signal?.aborted) return 130;
    if (receivedSignal === 'SIGTERM') return 143;
    return 1;
  } finally {
    if (controller !== null) {
      process.removeListener('SIGINT', onSigint);
      process.removeListener('SIGTERM', onSigterm);
    }
  }
}

export interface DriveProviderRecord {
  readonly providerId: DriveContext['providerId'];
  readonly model: string | null;
  readonly maxFixCalls: number;
  readonly identity: Awaited<ReturnType<typeof captureProviderIdentity>>;
}

/** Persist the exact executable and model before the first paid drive call. */
export async function writeDriveProviderRecord(
  context: Pick<DriveContext, 'providerId' | 'model' | 'runDir' | 'maxFixCalls'>,
  env: NodeJS.ProcessEnv = process.env,
): Promise<DriveProviderRecord> {
  const binary = context.providerId === 'codex-cli'
    ? resolveCodexBinary(undefined, env)
    : resolveClaudeBinary(undefined, env);
  const identity = await captureProviderIdentity({ binary, env });
  const record: DriveProviderRecord = {
    providerId: context.providerId,
    model: context.model ?? null,
    maxFixCalls: context.maxFixCalls,
    identity,
  };
  await writeFile(join(context.runDir, 'provider.json'), `${JSON.stringify(record, null, 2)}\n`, 'utf8');
  return record;
}

/**
 * **Refuse to re-run a ticket that already finished.**
 *
 * Measured 2026-09-02, and it wasted a run. `TicketDriver.run()` loads its
 * checkpoint, sees a terminal state, and returns the stored outcome without
 * doing any work — which is correct: a terminal ticket is terminal. But
 * `runDrive` then printed that outcome in exactly the same words it uses for a
 * run that just happened.
 *
 * So an operator who raised the budget cap tenfold and re-ran got a
 * byte-identical message reporting the OLD cap's exhaustion, and every sign
 * pointed at "the raise had no effect". Nothing said the seat was never called.
 *
 * A stored answer replayed as a fresh one is this repository's standing defect
 * shape wearing new clothes: a reassuring output with nothing behind it.
 */
async function refuseFinishedTicket(context: DriveContext): Promise<string | null> {
  const raw = await context.checkpointStore.read(context.ticketKey);
  if (raw === null || raw === undefined) return null;
  const state = asObject(raw)['state'];
  if (typeof state !== 'string') return null;
  if (!FINISHED_STATES.has(state)) return null;
  const file = join(context.ledgerDir, 'driver-checkpoints', `${context.ticketKey}.checkpoint.json`);
  return (
    `${context.ticketKey} already finished at ${state}, and this checkpoint is what a re-run would ` +
    'replay — no model call, no oracle run, and an outcome that reads exactly like a fresh one.\n' +
    `Its recorded budget is capTokens ${readCapTokens(raw)}, which is the cap that run used, not the ` +
    'one you just passed.\n' +
    'To start this ticket over, remove the checkpoint or point --ledger at a different directory:\n' +
    `  ${file}`
  );
}

/**
 * States `run()` returns from without working: terminal, or waiting on a human.
 * `REVIEWING` is deliberately absent — a stopped-at-evidence run is resumable.
 */
const FINISHED_STATES: ReadonlySet<string> = new Set([
  'VERIFIED_CLOSED',
  'ESCALATED',
  'PR_OPEN',
  'MERGED',
]);

function readCapTokens(raw: unknown): string {
  const budget = asObject(asObject(raw)['budget']);
  const cap = budget['capTokens'];
  return typeof cap === 'number' ? String(cap) : 'unrecorded';
}

export interface ProjectFunctionalTestInput {
  readonly command: string;
  readonly cwd: string;
  readonly outputPath: string;
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
}

export interface ProjectFunctionalTestResult extends GateVerdict {
  readonly timedOut: boolean;
  readonly cancelled: boolean;
}

export function baselineFunctionalRefusal(
  result: ProjectFunctionalTestResult,
  timeoutMs: number,
): string | null {
  if (result.exitCode === 0) return null;
  if (result.timedOut) {
    return `baseline project tests timed out after ${timeoutMs}ms; baseline is not measured`;
  }
  if (result.exitCode === 127) {
    return 'baseline project test command was unavailable; baseline is not measured';
  }
  return `baseline already fails project tests (exit ${result.exitCode}); refusing before the fixer so a preexisting failure is not blamed on its change`;
}

/** Run the trusted profile command with host-owned timeout, cancellation, and evidence. */
export async function runProjectFunctionalTest(
  input: ProjectFunctionalTestInput,
): Promise<ProjectFunctionalTestResult> {
  return new Promise((resolve, reject) => {
    let stdout = '';
    let stderr = '';
    let settled = false;
    let timedOut = false;
    let cancelled = input.signal?.aborted ?? false;
    let spawnError: Error | null = null;
    const child = spawn('/bin/sh', ['-lc', input.command], {
      cwd: input.cwd,
      env: process.env,
      detached: process.platform !== 'win32',
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    const append = (current: string, chunk: Buffer | string): string => {
      if (Buffer.byteLength(current) >= PROJECT_TEST_OUTPUT_LIMIT) return current;
      const combined = current + String(chunk);
      return Buffer.byteLength(combined) <= PROJECT_TEST_OUTPUT_LIMIT
        ? combined
        : combined.slice(0, PROJECT_TEST_OUTPUT_LIMIT);
    };
    child.stdout?.on('data', (chunk: Buffer | string) => { stdout = append(stdout, chunk); });
    child.stderr?.on('data', (chunk: Buffer | string) => { stderr = append(stderr, chunk); });

    const killTree = (signal: NodeJS.Signals): void => {
      if (child.pid === undefined) return;
      try {
        if (process.platform !== 'win32') process.kill(-child.pid, signal);
        else child.kill(signal);
      } catch {
        // It may have exited between the status check and kill.
      }
    };
    const timeout = setTimeout(() => {
      timedOut = true;
      killTree('SIGTERM');
      setTimeout(() => killTree('SIGKILL'), 1_000).unref?.();
    }, input.timeoutMs);
    timeout.unref?.();
    const abort = (): void => {
      cancelled = true;
      killTree('SIGTERM');
      setTimeout(() => killTree('SIGKILL'), 1_000).unref?.();
    };
    input.signal?.addEventListener('abort', abort, { once: true });
    if (cancelled) abort();
    child.on('error', (error) => { spawnError = error; });
    child.on('close', (code, signal) => {
      if (settled) return;
      settled = true;
      clearTimeout(timeout);
      input.signal?.removeEventListener('abort', abort);
      const exitCode = cancelled ? 130 : timedOut ? 124 : spawnError !== null ? 127 : code ?? 128;
      const transcript = [
        `$ ${input.command}`,
        `cwd: ${input.cwd}`,
        `exit: ${exitCode}${signal === null ? '' : ` (${signal})`}`,
        ...(spawnError === null ? [] : [`spawn error: ${spawnError.message}`]),
        '',
        'stdout:',
        stdout,
        'stderr:',
        stderr,
      ].join('\n').replace(/\s+$/, '');
      void writeFile(input.outputPath, `${transcript}\n`, 'utf8').then(
        () => resolve({
          gate: 'project functional tests',
          subject: input.command,
          exitCode,
          transcript,
          timedOut,
          cancelled,
        }),
        reject,
      );
    });
  });
}

async function runDriver(
  context: DriveContext,
): Promise<{ readonly outcome: DriverOutcome; readonly evidenceDirectory: string | null }> {
  const telemetry = new DriveTelemetry();
  const reports = new InMemoryJobReports();
  const evidence = new FilesystemEvidenceWriter(todayIsoDate());
  // One log, shared by the three ports that write to it and the one that reads
  // it. This is the FIXING ⇄ VERIFYING edge's memory.
  const log = new RoundLog(context.runDir);
  const diff = new GitDiffPort(context.targetRepo, context.baselineRef);
  const fixer = new ClaudeWorktreeFixer({ context, log, telemetry, reports, diff });
  const ports: DriverPorts = {
    telemetry,
    triage: new StaticTriage(context.accepted),
    cluster: new StaticCluster(),
    compiler: new StaticCompiler(context.spec),
    oracle: new MosaicOracleRunner(context, log),
    brief: new DriveBriefRenderer(context, log),
    fixer,
    refuter: new StubRefuter(),
    jobReports: reports,
    refuteReports: new StubRefuteReports(),
    gates: new StubGates(),
    diff,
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
      maxFixCalls: context.maxFixCalls,
      stopAfterEvidence: true,
      ...(context.acceptanceVerifierVersion ? { acceptanceVerifierVersion: context.acceptanceVerifierVersion } : {}),
      ...(context.acceptanceHarnessIdentity ? { acceptanceHarnessIdentity: context.acceptanceHarnessIdentity } : {}),
      ...(context.acceptanceTrust ? { acceptanceTrust: context.acceptanceTrust } : {}),
      ...(context.accepted.acceptanceManifest ? { acceptanceManifest: context.accepted.acceptanceManifest } : {}),
      uncoveredRequirements: context.accepted.requirements.filter(r => !r.covered).map(r => r.quote),
    },
    ports,
    campaign,
    clock: utcClock,
    checkpoints: context.checkpointStore,
    seed: {
      ticket: ticketJson(context.ticket),
      catalogue: { acceptedKey: context.accepted.key, asserts: context.accepted.asserts },
      charter: { source: 'wcag drive', refutation: 'not run — cursor suspended, ADR 0006' },
      batchHistory: [],
    },
  });
  const outcome = await driver.run();
  const evidenceReceipt = await context.checkpointStore.read(context.ticketKey);
  const evidenceDirectory = readEvidenceDirectory(evidenceReceipt);
  return { outcome, evidenceDirectory };
}

/**
 * What `scripts/fix-oracle.mjs` reads when the seat runs it.
 *
 * Every one is stated. The wrapper refuses at exit 2 on a missing variable and
 * infers none of them — a guessed baseline ref grades a fix against the wrong
 * tree and reports a confident, wrong verdict.
 */
function seatEnv(context: DriveContext, roundRunDir: string): NodeJS.ProcessEnv {
  return {
    ...process.env,
    WCAG_FIX_GOAT_REPO: context.goatRepo,
    WCAG_FIX_TARGET_REPO: context.targetRepo,
    WCAG_FIX_BASELINE_REF: context.baselineRef,
    WCAG_FIX_KEY: context.accepted.key,
    // The same compiled spec the baseline arm was graded on. Measured on the
    // first live run (2026-09-02, MOS-1914): without it the wrapper passes
    // `--key`, and every `pattern:` key declares params, so the seat's oracle
    // returns a usage error instead of a verdict and burns a run saying so.
    WCAG_FIX_SPEC_PATH: context.specPath,
    // The args that spec was compiled against. Without them the seat guesses,
    // and a guess that disagrees with `substrate.harnessUrl` is refused — one
    // wasted run of a cap of four, measured on the first successful live run.
    ...(context.storyArgs === null ? {} : { WCAG_FIX_ARGS: context.storyArgs }),
    WCAG_FIX_RUN_DIR: roundRunDir,
    WCAG_FIX_MAX_ORACLE_RUNS: String(context.maxOracleRuns),
    WCAG_FIX_PORT: String(context.profile.ui.port),
  };
}

/**
 * One directory per round, created on demand.
 *
 * Per round rather than per ticket because `scripts/fix-oracle.mjs` keeps its
 * run counter in a file inside this directory and numbers its transcripts from
 * 1. Sharing one directory across rounds would spend the whole ticket's oracle
 * budget in round 1 and overwrite round 1's transcripts in round 2.
 */
function roundDir(context: DriveContext, round: number): string {
  const dir = join(context.runDir, `round-${String(round).padStart(2, '0')}`);
  mkdirSync(dir, { recursive: true });
  return dir;
}

/** The hygiene command, identical in the prompt and in what the bot runs. */
function hygieneCommand(context: DriveContext): string {
  return `node ${HYGIENE_SCRIPT} --repo ${context.targetRepo} --base ${context.baselineRef}`;
}

type ContextResult = { ok: true; value: DriveContext } | { ok: false; reason: string };

/** Resolve existing ancestors too: a not-yet-created checkpoint under a symlink is writable there. */
export async function acceptanceControlPathViolation(targetRepo: string, controls: Readonly<Record<string, string>>): Promise<string | null> {
  const canonicalPath = async (path: string): Promise<string> => {
    try { return await realpath(path); }
    catch (error) {
      if ((error as NodeJS.ErrnoException).code !== 'ENOENT') throw error;
      const parent = dirname(path);
      if (parent === path) throw error;
      return join(await canonicalPath(parent), relative(parent, path));
    }
  };
  const target = await canonicalPath(resolvePath(targetRepo));
  for (const [label, path] of Object.entries(controls)) {
    const location = relative(target, await canonicalPath(resolvePath(path)));
    if (location === '' || (!isAbsolute(location) && location !== '..' && !location.startsWith(`..${process.platform === 'win32' ? '\\' : '/'}`)))
      return `manifest mode requires ${label} outside the writable target repository`;
  }
  return null;
}

async function resolveDriveContext(inputs: DriveInputs): Promise<ContextResult> {
  if (inputs.ticketKey.trim().length === 0) {
    return { ok: false, reason: 'drive requires --ticket <KEY>' };
  }
  if (inputs.ledgerDir.trim().length === 0) {
    return { ok: false, reason: 'drive requires --ledger <dir>; ledger may not be empty or "off"' };
  }
  if (/^(false|off|0)$/i.test(inputs.ledgerDir.trim())) {
    return { ok: false, reason: '--ledger false/off/0 disables ledger; drive requires ledger ON' };
  }
  const ledgerDir = resolvePath(inputs.ledgerDir);

  if (inputs.profileId.trim().length === 0) {
    return { ok: false, reason: 'drive requires --profile <id> (a file in @wcag-bot/project-profile)' };
  }
  let profile: ProjectProfile;
  try {
    profile = loadProfile(inputs.profileId.trim());
  } catch (error) {
    return { ok: false, reason: error instanceof Error ? error.message : String(error) };
  }

  const specPathRaw = required('WCAG_DRIVE_SPEC_PATH');
  if (!specPathRaw.ok) return specPathRaw;
  const targetRepoRaw = required('WCAG_DRIVE_TARGET_REPO');
  if (!targetRepoRaw.ok) return targetRepoRaw;
  const story = required('WCAG_DRIVE_STORY');
  if (!story.ok) return story;
  // No default, and this is the field finding 5 is about: `'develop'` is a
  // plausible answer for one project and grades the fix against the wrong tree
  // for the next.
  const baselineRef = required('WCAG_DRIVE_BASELINE_REF');
  if (!baselineRef.ok) return baselineRef;
  const acceptedPath = required('WCAG_DRIVE_ACCEPTED_PATH');
  if (!acceptedPath.ok) return acceptedPath;

  const providerRaw = inputs.providerId?.trim() || 'claude-code';
  if (providerRaw !== 'claude-code' && providerRaw !== 'codex-cli') {
    return {
      ok: false,
      reason: `drive --provider must be claude-code or codex-cli, got ${JSON.stringify(providerRaw)}`,
    };
  }
  const providerId: 'claude-code' | 'codex-cli' = providerRaw;
  let permissionMode: ClaudePermissionMode | null = null;
  if (providerId === 'claude-code') {
    try {
      permissionMode = resolveWritePermissionMode(process.env['WCAG_DRIVE_PERMISSION_MODE']?.trim());
    } catch (error) {
      return {
        ok: false,
        reason: `WCAG_DRIVE_PERMISSION_MODE: ${error instanceof Error ? error.message : String(error)}`,
      };
    }
  }
  const model = inputs.model?.trim() ||
    (providerId === 'codex-cli'
      ? process.env['WCAG_BOT_CODEX_MODEL']?.trim()
      : process.env['WCAG_BOT_CLAUDE_MODEL']?.trim()) || undefined;
  if (providerId === 'codex-cli' && model === undefined) {
    return {
      ok: false,
      reason: 'drive with --provider codex-cli requires --model <id> or WCAG_BOT_CODEX_MODEL',
    };
  }

  const specPath = resolvePath(specPathRaw.value);
  const spec = await readJson(specPath, 'WCAG_DRIVE_SPEC_PATH');
  if (!spec.ok) return spec;
  const acceptedRaw = await readJson(resolvePath(acceptedPath.value), 'WCAG_DRIVE_ACCEPTED_PATH');
  if (!acceptedRaw.ok) return acceptedRaw;
  const accepted = parseAccepted(acceptedRaw.value);
  if (!accepted.ok) return accepted;

  const budgetCapTokens = positive(
    inputs.budgetCapTokens ?? process.env['WCAG_DRIVE_BUDGET_CAP_TOKENS'],
    DEFAULT_BUDGET_CAP_TOKENS,
    'WCAG_DRIVE_BUDGET_CAP_TOKENS',
  );
  if (!budgetCapTokens.ok) return budgetCapTokens;
  const maxBudgetUsd = positive(inputs.maxBudgetUsd ?? process.env['WCAG_DRIVE_MAX_BUDGET_USD'], 5, 'WCAG_DRIVE_MAX_BUDGET_USD');
  if (!maxBudgetUsd.ok) return maxBudgetUsd;
  const maxOracleRuns = positive(
    inputs.maxOracleRuns ?? process.env['WCAG_DRIVE_MAX_ORACLE_RUNS'],
    DEFAULT_MAX_ORACLE_RUNS,
    'WCAG_DRIVE_MAX_ORACLE_RUNS',
  );
  if (!maxOracleRuns.ok) return maxOracleRuns;
  const maxFixCalls = parseDriveMaxFixCalls(
    inputs.maxFixCalls ?? process.env['WCAG_DRIVE_MAX_FIX_CALLS'],
  );
  if (!maxFixCalls.ok) return maxFixCalls;
  if (!Number.isInteger(maxFixCalls.value) || maxFixCalls.value > 3) {
    return { ok: false, reason: 'WCAG_DRIVE_MAX_FIX_CALLS must be an integer from 1 through 3' };
  }
  // Read after the oracle cap, because the default is derived from it.
  const fixTimeoutMs = positive(
    inputs.fixTimeoutMs ?? process.env['WCAG_DRIVE_FIX_TIMEOUT_MS'],
    defaultFixTimeoutMs(maxOracleRuns.value),
    'WCAG_DRIVE_FIX_TIMEOUT_MS',
  );
  if (!fixTimeoutMs.ok) return fixTimeoutMs;

  const targetRepo = resolvePath(targetRepoRaw.value);
  const ticket: TicketProse = {
    key: inputs.ticketKey,
    title: process.env['WCAG_DRIVE_TICKET_TITLE']?.trim() ?? inputs.ticketKey,
    body: process.env['WCAG_DRIVE_TICKET_BODY'] ?? '',
    url:
      process.env['WCAG_DRIVE_TICKET_URL']?.trim() ??
      `https://jira.example.invalid/browse/${inputs.ticketKey}`,
  };

  // The Locate stage: candidate components from the ticket's own words, through
  // an index derived mechanically from the stories directory. The title AND the
  // classifier's target, because they disagree usefully — on MOS-1850 the title
  // said `FormFieldCheckbox` and only the target's `checkboxes` reached the
  // standalone `Checkbox` that could reproduce the defect.
  let candidates: readonly ComponentStories[];
  try {
    const index = buildStoryIndex({
      repoRoot: targetRepo,
      storiesRoot: profile.ui.storiesRoot,
      libraryPrefixes: profile.ui.libraryPrefixes,
    });
    candidates = candidatesFromText(index, `${ticket.title} ${accepted.value.target}`);
  } catch (error) {
    return {
      ok: false,
      reason:
        `could not index ${join(targetRepo, profile.ui.storiesRoot)}: ` +
        `${error instanceof Error ? error.message : String(error)}`,
    };
  }

  // **The worktree must be clean before the first round, and this is checked.**
  //
  // Found by the intra-family refutation, 2026-09-02. `#commitRound` runs
  // `git add -A`, so anything already dirty in the target is swept into the
  // round commit and then reported by `changedPaths()` as "what this round
  // changed". Two ways that goes wrong, and both are silent:
  //
  //  - An honest abstention (`written: []`) collides with somebody else's
  //    leftover files and the guard throws a contract violation on a run that
  //    did nothing wrong.
  //  - A leftover path happens to match what the seat claimed, and the guard
  //    validates a change the seat never made.
  //
  // Scoping the commit to `profile.sourceRoots` would not fix it: a real fix
  // legitimately touches tests outside those roots. The honest precondition is
  // that the bot starts from a tree it can account for.
  const dirty = await worktreeDirtyPaths(targetRepo);
  if (dirty.length > 0) {
    return {
      ok: false,
      reason:
        `${targetRepo} has ${dirty.length} uncommitted path(s), and drive commits each round with ` +
        '`git add -A`. It would commit work it did not do, and then be graded on it. Commit, stash ' +
        'or clean them first, or point --ticket at a dedicated worktree:\n' +
        dirty.map((p) => `  ${p}`).join('\n'),
    };
  }

  const runDir = process.env['WCAG_DRIVE_RUN_DIR']?.trim()
    ? resolvePath(process.env['WCAG_DRIVE_RUN_DIR']!.trim())
    : join(ledgerDir, 'drive-runs', inputs.ticketKey);
  // Operator evidence pins are separate from model input and oracle results.
  const trustPath = process.env['WCAG_ACCEPTANCE_TRUST_PATH']?.trim();
  let acceptanceTrust: AcceptanceTrust | undefined;
  if (trustPath) {
    const raw = await readJson(resolvePath(trustPath), 'WCAG_ACCEPTANCE_TRUST_PATH');
    if (!raw.ok) return raw;
    try { acceptanceTrust = freezeAcceptanceTrust(raw.value); }
    catch (error) { return { ok: false, reason: `invalid acceptance trust: ${error instanceof Error ? error.message : String(error)}` }; }
  }
  if (accepted.value.acceptanceManifest) {
    try {
      const violation = await acceptanceControlPathViolation(targetRepo, { 'accepted manifest input': acceptedPath.value, 'primary spec input': specPath, 'ledger and checkpoints': ledgerDir, 'run evidence': runDir, ...(trustPath ? { 'acceptance trust': trustPath } : {}), ...(acceptanceTrust?.artifactRoot ? { 'trusted artifacts': acceptanceTrust.artifactRoot } : {}) });
      if (violation) return { ok: false, reason: violation };
    } catch (error) { return { ok: false, reason: `acceptance control path check failed: ${error instanceof Error ? error.message : String(error)}` }; }
  }
  await mkdir(runDir, { recursive: true });

  return {
    ok: true,
    value: {
      ticketKey: inputs.ticketKey,
      ledgerDir,
      runDir,
      targetRepo,
      goatRepo: REPO_ROOT,
      baselineRef: baselineRef.value,
      profile,
      ...(accepted.value.acceptanceManifest ? { acceptanceVerifierVersion: readVerifierVersion(), acceptanceHarnessIdentity: readAcceptanceHarnessIdentity(REPO_ROOT, profile) } : {}),
      ...(acceptanceTrust ? { acceptanceTrust } : {}),
      accepted: accepted.value,
      candidates,
      story: story.value,
      storyArgs: process.env['WCAG_DRIVE_ARGS']?.trim() || null,
      spec: spec.value as JsonValue,
      specPath,
      ticket,
      budgetCapTokens: budgetCapTokens.value,
      maxBudgetUsd: maxBudgetUsd.value,
      maxOracleRuns: maxOracleRuns.value,
      maxFixCalls: maxFixCalls.value,
      fixTimeoutMs: fixTimeoutMs.value,
      providerId,
      model,
      permissionMode,
      runProjectTests: true,
      checkpointStore: new FileCheckpointStore(join(ledgerDir, 'driver-checkpoints')),
    },
  };
}

/** Parse the public fixer-call ceiling without rounding or widening it. */
export function parseDriveMaxFixCalls(
  raw: string | undefined,
): { ok: true; value: number } | { ok: false; reason: string } {
  const parsed = positive(raw, 3, 'WCAG_DRIVE_MAX_FIX_CALLS');
  if (!parsed.ok) return parsed;
  if (!Number.isInteger(parsed.value) || parsed.value > 3) {
    return { ok: false, reason: 'WCAG_DRIVE_MAX_FIX_CALLS must be an integer from 1 through 3' };
  }
  return parsed;
}

function required(name: string): { ok: true; value: string } | { ok: false; reason: string } {
  const raw = process.env[name]?.trim();
  if (!raw) return { ok: false, reason: `drive requires ${name}; nothing about a run is inferred` };
  return { ok: true, value: raw };
}

async function readJson(
  path: string,
  label: string,
): Promise<{ ok: true; value: unknown } | { ok: false; reason: string }> {
  try {
    return { ok: true, value: JSON.parse(await readFile(path, 'utf8')) as unknown };
  } catch (error) {
    return {
      ok: false,
      reason: `could not read ${label} ${path}: ${error instanceof Error ? error.message : String(error)}`,
    };
  }
}

export function parseAccepted(
  raw: unknown,
): { ok: true; value: AcceptedKey } | { ok: false; reason: string } {
  const row = asObject(raw);
  for (const field of ['key', 'target', 'asserts'] as const) {
    const value = row[field];
    if (typeof value !== 'string' || value.trim().length === 0) {
      return {
        ok: false,
        reason: `WCAG_DRIVE_ACCEPTED_PATH JSON needs a non-empty string \`${field}\``,
      };
    }
  }
  const coverage = RequirementCoverageListSchema.safeParse(row['requirements']);
  if (!coverage.success || coverage.data.length === 0) return { ok: false, reason: 'WCAG_DRIVE_ACCEPTED_PATH needs a non-empty requirements array of {quote,covered}; covered:true alone cannot establish readiness' };
  let acceptanceManifest: AcceptanceManifest | undefined;
  let acceptanceScenarios: readonly { scenarioId: string; spec: AssertionSpec }[] | undefined;
  try {
    if (row['acceptanceManifest'] !== undefined) {
      acceptanceManifest = freezeAcceptanceManifest(row['acceptanceManifest']);
      const rawScenarios = row['acceptanceScenarios'];
      if (!Array.isArray(rawScenarios)) throw new Error('acceptanceScenarios must bind each scenario to a compiled spec');
      acceptanceScenarios = rawScenarios.map((raw: unknown) => {
        const item = asObject(raw);
        const spec = parseSpec(item['spec']);
        const scenario = acceptanceManifest!.scenarios.find(s => s.id === item['scenarioId']);
        if (!scenario || scenario.evidenceIdentity !== spec.specId || !verifySpecId(spec)) throw new Error('scenario spec identity does not match frozen manifest');
        if (spec.ticket.key !== acceptanceManifest!.ticketKey) throw new Error('scenario spec ticket differs from manifest');
        if (scenario.assertionIds.some(id => !spec.assertions.some(a => a.id === id))) throw new Error('scenario names an assertion absent from its compiled spec');
        return Object.freeze({ scenarioId: scenario.id, spec });
      });
      if (new Set(acceptanceScenarios.map(s => s.scenarioId)).size !== acceptanceScenarios.length || acceptanceManifest.scenarios.some(s => !acceptanceScenarios!.some(r => r.scenarioId === s.id))) throw new Error('each required scenario needs exactly one compiled spec');
      for (const requirement of coverage.data) {
        if (!acceptanceManifest.requirements.some(r => r.source === 'ticket' && r.quote === requirement.quote)) throw new Error('ticket outcome missing from acceptance manifest');
      }
    }
  } catch (error) { return { ok: false, reason: `acceptance manifest refused: ${error instanceof Error ? error.message : String(error)}` }; }
  return {
    ok: true,
    value: {
      requirements: coverage.data,
      ...(acceptanceManifest ? { acceptanceManifest } : {}),
      ...(acceptanceScenarios ? { acceptanceScenarios } : {}),
      key: String(row['key']).trim(),
      target: String(row['target']).trim(),
      asserts: String(row['asserts']).trim(),
    },
  };
}

export function mapOracleArm(args: {
  readonly armName: 'baseline' | 'fix';
  readonly arm: AcceptanceArm;
  readonly code: number;
  readonly exitCodes: Readonly<Record<string, number>>;
  readonly forCheck: boolean;
  readonly message?: string | undefined;
}): OracleResult {
  const { armName, arm, code, exitCodes, forCheck, message } = args;
  if (code === exitCodes['USAGE']) {
    throw new Error('acceptance runner rejected drive arguments as usage-invalid');
  }
  // A cross-arm accessibility regression: the fix arm PASSed its own target but
  // introduced a NEW violation elsewhere on the page that the baseline arm did
  // not have. The arm's OWN verdict is 'PASS', so this MUST be caught by exit
  // code before the `arm.verdict === 'PASS'` branch below — otherwise the
  // regression the harness exists to detect would be laundered straight into a
  // PASS at the consumer, which is exactly the false-pass this whole change
  // closes. It is INCONCLUSIVE, not FAIL: nothing ships, and a human sees the
  // named findings rather than the loop retrying blind.
  if (exitCodes['REGRESSED'] !== undefined && code === exitCodes['REGRESSED']) {
    return {
      verdict: 'INCONCLUSIVE',
      failing: [
        {
          kind: 'regression-introduced',
          reason:
            message ??
            'the fix arm PASSed its target but introduced a new accessibility violation outside ' +
              'the target subtree; refusing to treat this as PASS',
          acceptanceCode: code,
        },
      ],
    };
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
          // The arm can PASS while cross-arm G5 remains incomplete. In that
          // case arm.evidence is reassuring but does not explain the aggregate
          // refusal; preserve the harness headline that does.
          reason: message ?? arm.error ?? arm.evidence ?? 'acceptance harness could not decide',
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
  const scenarioFailing = (arm.scenarios ?? [])
    .filter(scenario => scenario.verdict === 'FAIL' || scenario.verdict === 'INCONCLUSIVE')
    .flatMap(scenario => extractStructuredFailing({ ok: true, verdict: scenario.verdict, ...(scenario.raw === undefined ? {} : { raw: scenario.raw }), ...(scenario.evidence === undefined ? {} : { evidence: scenario.evidence }) }, `${armName}/${scenario.scenarioId}`)
      .map(outcome => ({ ...asObject(outcome), scenarioId: scenario.scenarioId }) as JsonValue));
  const primaryRaw = asObject(arm.raw);
  const primaryFailing = Array.isArray(primaryRaw['target']) && primaryRaw['target'].some(outcome => asObject(outcome)['status'] === 'fail' || asObject(outcome)['status'] === 'inconclusive')
    ? extractStructuredFailing(arm, armName) : [];
  const combined = [...primaryFailing, ...scenarioFailing];
  const failing = combined.length > 0 ? combined : extractStructuredFailing(arm, armName);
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

/**
 * What one acceptance run said, for the next round's prompt.
 *
 * Built from the arms' own fields rather than summarised. The seat is entitled
 * to the measurement: a paraphrase of a verdict is a second claim about it, and
 * the seat cannot check a paraphrase against anything.
 */
function describeAcceptanceRun(run: {
  readonly baseline: AcceptanceArm;
  readonly fix: AcceptanceArm;
  readonly code: number;
  readonly message?: string;
}): string {
  const arm = (name: string, a: AcceptanceArm): string =>
    [
      `${name} arm:`,
      `  ok:       ${a.ok}`,
      `  verdict:  ${a.verdict ?? 'NONE'}`,
      `  evidence: ${a.evidence ?? 'NONE'}`,
      ...(a.error === undefined ? [] : [`  error:    ${a.error}`]),
    ].join('\n');
  return [
    `acceptance exit ${run.code}`,
    // The harness headline. A cross-arm regression names the new findings HERE
    // and nowhere else — neither arm's own evidence carries them, because the
    // regression is a delta BETWEEN the two arms, not a fact about either — so
    // the next round's prompt would lose them without this line.
    ...(run.message === undefined ? [] : ['', run.message]),
    '',
    arm('baseline', run.baseline),
    '',
    arm('fix', run.fix),
  ].join('\n');
}

/** The brief slot's markdown, refusing anything that is not a rendered brief. */
function briefMarkdown(brief: JsonValue): string {
  const markdown = asObject(brief)['markdown'];
  if (typeof markdown !== 'string' || markdown.trim().length === 0) {
    throw new Error('the brief slot carried no markdown; the fix seat has no prompt to run');
  }
  return markdown;
}

function ticketJson(ticket: TicketProse): JsonValue {
  return { key: ticket.key, title: ticket.title, body: ticket.body, url: ticket.url };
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

/**
 * How much of a failed process's own output travels with its refusal.
 *
 * Same bound as `provider.ts`'s, for the same reason: enough to name the cause,
 * bounded so one runaway stream cannot bury the rest of the message. The
 * remainder is counted rather than dropped silently.
 */
const EVIDENCE_LIMIT = 2000;

function truncateEvidence(text: string): string {
  const trimmed = text.trim();
  return trimmed.length <= EVIDENCE_LIMIT
    ? trimmed
    : `${trimmed.slice(0, EVIDENCE_LIMIT)}… [${trimmed.length - EVIDENCE_LIMIT} more chars]`;
}

/**
 * The two evidence lines a failed seat's own streams become.
 *
 * **One helper, used by every arm that has streams**, because the reason a seat
 * failed lives in stdout/stderr and nowhere else — and the arms kept drifting
 * apart. Measured 2026-09-08, twice: `nonzero-exit` printed the exit code alone
 * while stdout held "Failed to authenticate: OAuth session expired"; `timeout`
 * printed the elapsed ms alone while stdout held a completed REPORT and a
 * passing oracle line — the very evidence that the killed run had produced a
 * real fix. Two arms of one contract, the first repaired and the second left
 * behind. Routing them through this renderer is what stops a future third arm
 * from silently omitting the streams again.
 *
 * `provider.ts`'s refusal for the read-only seat has rendered both streams all
 * along, under its own comment that they ARE the evidence.
 */
function renderSeatStreams(streams: { readonly stdout: string; readonly stderr: string }): readonly string[] {
  return [
    `stderr: ${truncateEvidence(streams.stderr) || '(empty)'}`,
    `stdout: ${truncateEvidence(streams.stdout) || '(empty)'}`,
  ];
}

function renderInvocationFailure(
  result: Exclude<ModelInvokeResult, { readonly ok: true }>,
  providerId: string,
): string {
  switch (result.kind) {
    case 'spawn-failed':
      // No streams to render: the process never started.
      return `${providerId} fixer failed to start: ${result.detail}`;
    case 'timeout':
      return [
        `${providerId} fixer timed out after ${result.timeoutMs}ms (${result.killedWith})`,
        ...renderSeatStreams(result),
      ].join('\n');
    case 'cancelled':
      return [
        `${providerId} fixer was cancelled (${result.killedWith})`,
        ...renderSeatStreams(result),
      ].join('\n');
    case 'output-unwrappable':
      return [
        `${providerId} fixer output could not be unwrapped: ${result.detail}`,
        ...renderSeatStreams(result),
      ].join('\n');
    case 'nonzero-exit':
      return [
        `${providerId} fixer exited non-zero (code ${String(result.code)}, signal ${String(result.signal)})`,
        ...renderSeatStreams(result),
      ].join('\n');
    default:
      return `${providerId} fixer failed`;
  }
}

async function gitText(repo: string, args: readonly string[]): Promise<string> {
  const { stdout } = await execFileAsync('git', ['-C', repo, ...args], { encoding: 'utf8' });
  return stdout.replace(/\r\n/g, '\n').trimEnd();
}

/** Every path `git status --porcelain` reports, ignored files excluded. */
async function worktreeDirtyPaths(repo: string): Promise<readonly string[]> {
  const porcelain = await gitText(repo, ['status', '--porcelain']);
  return porcelain
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0);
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
  return typeof value === 'object' && value !== null && !Array.isArray(value)
    ? (value as Record<string, unknown>)
    : {};
}

function toPosix(path: string): string {
  return path.replace(/\\/g, '/');
}

function uniqSorted(values: readonly string[]): readonly string[] {
  return [...new Set(values)].sort();
}

function positive(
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
