/**
 * **Spawning Claude Code's CLI — the second binary-backed provider.**
 *
 * Same product decision as `cursor.ts`, and for the same reason: the bot holds
 * no API key and never will. The `claude` CLI owns its credential (an OAuth
 * login established on the host); this file starts a process. Nothing here
 * reads, writes, prompts for or stores one. That is why `anthropic-api` — the
 * raw-key provider — stays deliberately unbuilt in `provider-select.ts` while
 * this one ships.
 *
 * The process lifecycle is not re-implemented here. It lives in
 * `spawn-invoker.ts` and its reasoning lives in `cursor.ts`'s header. This file
 * is the vendor adapter and nothing else: which flags, how to unwrap stdout,
 * and what to say when the binary is missing.
 *
 * ## The flags, each verified against `claude --help` at v2.1.237
 *
 * - `--print` — non-interactive. Without it the CLI opens a session.
 * - `--output-format json` — one envelope carrying `result`, `usage` and
 *   `total_cost_usd`. Cursor's envelope has no USD field at all, so this is the
 *   first provider from which a dollar figure is derivable at the seam.
 * - `--tools ""` — **no tools whatsoever.** This provider produces DATA: a
 *   patch as text, which the caller applies and checks. `--tools ""` is a
 *   stronger grant than cursor's `--mode ask` (read-only): there is no tool to
 *   read *with*. Combined with the freshly-created empty `cwd` the caller
 *   asserts empty afterwards, a write is both unavailable and visible.
 * - `--safe-mode` — **the determinism flag, and it is load-bearing for every
 *   number this repository prints.** It disables CLAUDE.md discovery, skills,
 *   plugins, hooks, MCP servers, custom agents and output styles. Without it
 *   the host developer's personal configuration is prepended to the bot's
 *   prompt, so two hosts measure two different prompts and call the difference
 *   a model result. Auth, model selection and permissions are unaffected.
 * - `--strict-mcp-config`, with no `--mcp-config` — no MCP server is reachable
 *   even if `--safe-mode` ever stops covering them. Two locks, one door, same
 *   reasoning as `--tools ""` beside an empty cwd.
 * - `--no-session-persistence` — a measurement seat leaves no resumable session
 *   on disk. A ticket is re-run from its prompt, never from a stored context.
 * - `--model` — always stated explicitly, never inherited. See
 *   `resolveClaudeModel`.
 *
 * ## The prompt is the LAST argv element, and that is a constraint, not a style
 *
 * `--tools` is variadic in the CLI's own parser: it keeps consuming arguments
 * until it meets one starting with `-`. A bare prompt placed after `--tools ""`
 * would be swallowed as a tool name, and the model would then be asked to
 * answer an empty prompt while a tool called "write me a patch" was politely
 * ignored. So every flag comes first and the prompt goes last, after a flag
 * that is not variadic.
 *
 * **That applies to the read-only seat. The write seat does not use argv at
 * all.** Measured 2026-09-01, and it cost a round: `--add-dir <directories...>`
 * has the same variadic shape, and the write seat needs it to reach the bot's
 * own `scripts/fix-oracle.mjs` from inside the target worktree. Two variadic
 * flags and one trailing prompt is a rule nobody can hold, and the failure is
 * silent in the worst way — `claude` exits 1 with *"Input must be provided
 * either through stdin or as a prompt argument"*, no model call, no spend, and
 * an empty envelope every downstream reader must treat as "produced nothing".
 * So `createClaudeWriteInvoker` puts the prompt on **stdin** and its argument
 * vector contains no prompt at all.
 *
 * ## The write seat's two extra flags
 *
 * - `--permission-mode` — **required, with no default.** See
 *   `ClaudeWriteSpawnOptions`. Without it the seat cannot edit a file, and a
 *   seat that cannot edit still returns a well-formed reply naming files.
 * - `--add-dir` — the one directory outside the worktree the seat may reach:
 *   this repository, so it can run the bounded oracle itself.
 *
 * `--safe-mode` does not conflict with `bypassPermissions`; the flag that
 * refuses that mode is `--restricted`, which this seat does not pass.
 */
import { type ObservedOutput, createSpawnInvoker } from './spawn-invoker.js';
import {
  DRAIN_GRACE_MS,
  KILL_GRACE_MS,
  type ModelInvocation,
  type ModelInvokeResult,
  type ModelInvoker,
  unavailableCostUsd,
  unavailableInvocationTelemetry,
  unavailableRawTokens,
} from './types.js';

/** Env: override the binary name. Mirrors `WCAG_BOT_CURSOR_BIN`. */
export const CLAUDE_BIN_ENV = 'WCAG_BOT_CLAUDE_BIN';
export const DEFAULT_CLAUDE_BIN = 'claude';

/** Env: which model this seat runs. Mirrors the ladder in `CLAUDE_MODEL_LADDER`. */
export const CLAUDE_MODEL_ENV = 'WCAG_BOT_CLAUDE_MODEL';

/**
 * **There is no default model, and that is on purpose.**
 *
 * An unstated `--model` means "whatever this host's config happens to select",
 * which is a different model on a different machine and a different model next
 * month. Every token count, every dollar figure and every pass rate would then
 * be a statement about an unnamed model. So the model is always stated, and the
 * constant that states it is a full model id rather than an alias: `sonnet`
 * silently re-points when a new Sonnet ships, and a provenance stamp that moves
 * under a frozen measurement window is not provenance.
 */
export const DEFAULT_CLAUDE_MODEL = 'claude-haiku-4-5-20251001';

/**
 * The cost ladder — cheapest first, and the *only* sanctioned escalation order.
 *
 * The campaign's cost lever is to spend the smallest model that can produce an
 * accepted fix, and to pay for a larger one only where the verifier proved the
 * smaller one insufficient. Escalation is therefore driven by a **gate verdict**
 * and never by the model's own confidence: a model asked whether it needs a
 * bigger model is being asked to grade itself, which is the failure mode
 * `learning.md` already refuses for the verifier.
 *
 * Full ids, never aliases, for the reason in `DEFAULT_CLAUDE_MODEL`.
 */
export const CLAUDE_MODEL_LADDER = [
  'claude-haiku-4-5-20251001',
  'claude-sonnet-5',
  'claude-opus-5',
] as const;

export type ClaudeModel = (typeof CLAUDE_MODEL_LADDER)[number];

/**
 * The next rung, or `null` at the top.
 *
 * `null` is the honest answer at the top of the ladder and callers must treat
 * it as "this ticket is out of escalations", never as "try again". A model id
 * outside the ladder also returns `null`: an operator who pinned a model this
 * ladder does not know about has not asked for an escalation policy, and
 * guessing one would move their spend without their say.
 */
export function nextModelUp(current: string): ClaudeModel | null {
  const idx = CLAUDE_MODEL_LADDER.indexOf(current as ClaudeModel);
  if (idx < 0) return null;
  return CLAUDE_MODEL_LADDER[idx + 1] ?? null;
}

export const CLAUDE_BASE_ARGS = [
  '--print',
  '--output-format',
  'json',
  '--tools',
  '',
  '--safe-mode',
  '--strict-mcp-config',
  '--no-session-persistence',
] as const;

const RESULT_ENVELOPE_TYPE = 'result';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

interface ClaudeEnvelope {
  readonly result: unknown;
  readonly usage: unknown;
  readonly modelUsage: unknown;
  readonly totalCostUsd: unknown;
  readonly isError: unknown;
}

function asEnvelope(parsed: unknown): ClaudeEnvelope | null {
  if (!isRecord(parsed)) return null;
  if (parsed['type'] !== RESULT_ENVELOPE_TYPE) return null;
  return {
    result: parsed['result'],
    usage: parsed['usage'],
    modelUsage: parsed['modelUsage'],
    totalCostUsd: parsed['total_cost_usd'],
    isError: parsed['is_error'],
  };
}

type EnvelopeScan =
  | { readonly kind: 'envelope'; readonly envelope: ClaudeEnvelope }
  | { readonly kind: 'plain-text' }
  | { readonly kind: 'unrecognised'; readonly detail: string };

/**
 * Same two-pass scan as `cursor.ts`: whole-buffer first for a pretty-printed
 * value, then line-by-line from the end for `--output-format stream-json`,
 * where the result envelope is the last of many lines.
 */
function scanEnvelope(stdout: string): EnvelopeScan {
  let sawJson = 0;
  let sawRecord = 0;

  const whole = stdout.trim();
  if (whole !== '') {
    try {
      const parsed: unknown = JSON.parse(whole);
      sawJson += 1;
      if (isRecord(parsed)) sawRecord += 1;
      const envelope = asEnvelope(parsed);
      if (envelope) return { kind: 'envelope', envelope };
    } catch {
      // Not one JSON value. Fall through to the line scan.
    }
  }

  const lines = stdout
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line !== '');
  for (let idx = lines.length - 1; idx >= 0; idx -= 1) {
    const line = lines[idx];
    if (line === undefined) continue;
    let parsed: unknown;
    try {
      parsed = JSON.parse(line);
    } catch {
      continue;
    }
    sawJson += 1;
    if (isRecord(parsed)) sawRecord += 1;
    const envelope = asEnvelope(parsed);
    if (envelope) return { kind: 'envelope', envelope };
  }

  if (sawJson === 0) return { kind: 'plain-text' };
  return {
    kind: 'unrecognised',
    detail:
      `--output-format json was requested and stdout carried ${sawJson} JSON value(s) ` +
      `(${sawRecord} object(s)), none of them a \`"type":"${RESULT_ENVELOPE_TYPE}"\` envelope. ` +
      `This harness could not unwrap the reply; nothing here is a statement about what the ` +
      `model said.`,
  };
}

/**
 * Token counters, from `modelUsage` — the measured authority for both tokens and
 * dollars.
 *
 * **Measured 2026-08-21 (ADR 0005 Appendix A):** top-level `usage` misses one
 * auxiliary `claude-haiku-4-5` call in safe mode, so token totals from it are
 * 17%-76% low. `modelUsage` is exact for both dimensions:
 * `total_cost_usd === sum(modelUsage[*].costUSD)` in every captured envelope.
 *
 * A missing or all-zero `modelUsage` is still unavailable. The not-logged-in
 * envelope carries `usage` and `total_cost_usd` fields too; none of those can
 * turn "the model was not reached" into measured spend.
 */
function readTokens(
  modelUsage: unknown,
): ReturnType<typeof unavailableRawTokens> | { status: 'measured'; value: { inputTokens: number; outputTokens: number; cacheReadTokens: number; cacheWriteTokens: number } } {
  const record = isRecord(modelUsage) ? modelUsage : null;
  if (record === null) {
    return unavailableRawTokens('claude JSON envelope omitted `modelUsage`');
  }
  const entries = Object.entries(record);
  if (entries.length === 0) {
    return unavailableRawTokens('claude JSON `modelUsage` had no model rows');
  }
  let inputTokens = 0;
  let outputTokens = 0;
  let cacheReadTokens = 0;
  let cacheWriteTokens = 0;
  for (const [model, row] of entries) {
    if (!isRecord(row)) {
      return unavailableRawTokens(`claude JSON modelUsage.${model} was not an object`);
    }
    const input =
      toNumber(row['inputTokens']) ??
      toNumber(row['input_tokens']);
    const output =
      toNumber(row['outputTokens']) ??
      toNumber(row['output_tokens']);
    const cacheRead =
      toNumber(row['cacheReadInputTokens']) ??
      toNumber(row['cacheReadTokens']) ??
      toNumber(row['cache_read_input_tokens']) ??
      toNumber(row['cache_read_tokens']);
    const cacheWrite =
      toNumber(row['cacheCreationInputTokens']) ??
      toNumber(row['cacheWriteTokens']) ??
      toNumber(row['cache_creation_input_tokens']) ??
      toNumber(row['cache_write_tokens']);
    if (input === null || output === null || cacheRead === null || cacheWrite === null) {
      return unavailableRawTokens(
        `claude JSON modelUsage.${model} was missing one or more token fields`,
      );
    }
    inputTokens += input;
    outputTokens += output;
    cacheReadTokens += cacheRead;
    cacheWriteTokens += cacheWrite;
  }

  if (inputTokens + outputTokens + cacheReadTokens + cacheWriteTokens === 0) {
    return unavailableRawTokens(
      'claude JSON `modelUsage` declared every counter zero. A call that reached the model always ' +
        'spends input tokens, so this is an absent measurement, not a measurement of zero.',
    );
  }
  return {
    status: 'measured',
    value: { inputTokens, outputTokens, cacheReadTokens, cacheWriteTokens },
  };
}

export function observeClaudeStdout(stdout: string): ObservedOutput {
  const scan = scanEnvelope(stdout);
  if (scan.kind === 'plain-text') {
    return {
      reply: stdout,
      telemetry: unavailableInvocationTelemetry(
        'claude stdout was not JSON; usage telemetry unavailable',
      ),
    };
  }
  if (scan.kind === 'unrecognised') {
    return {
      reply: stdout,
      fault: scan.detail,
      telemetry: unavailableInvocationTelemetry(
        `claude stdout carried no \`"type":"${RESULT_ENVELOPE_TYPE}"\` envelope; usage telemetry unavailable`,
      ),
    };
  }

  const envelope = scan.envelope;
  const rawTokens = readTokens(envelope.modelUsage);

  const costNumber = toNumber(envelope.totalCostUsd);
  const costUsd =
    costNumber === null
      ? unavailableCostUsd('claude JSON envelope omitted `total_cost_usd`')
      : rawTokens.status === 'unavailable'
        ? unavailableCostUsd(
            'claude reported `total_cost_usd` beside an uncredible `modelUsage`; a cost with no ' +
              'token count behind it is not accounted spend',
          )
        : { status: 'measured' as const, value: costNumber };

  const telemetry = { rawTokens, costUsd };

  /**
   * **`is_error` decides, and `subtype` never does.** Measured 2026-08-20: the
   * not-logged-in envelope carries `is_error: true` alongside
   * `subtype: "success"`. A parser keying on `subtype` reads a call that never
   * reached the model as a successful answer, and hands `"Not logged in ·
   * Please run /login"` on as the model's reply — which then reaches the patch
   * parser as an unparseable fix and gets blamed on the model.
   */
  if (envelope.isError === true) {
    return {
      reply: typeof envelope.result === 'string' ? envelope.result : stdout,
      fault:
        `claude reported \`is_error: true\`. The envelope's \`result\` is an error message, ` +
        `not an answer` +
        (typeof envelope.result === 'string' ? `: ${envelope.result}` : '') +
        `. Telemetry is reported separately: an errored turn may still have spent tokens.`,
      telemetry,
    };
  }

  if (typeof envelope.result !== 'string') {
    return {
      reply: stdout,
      fault:
        `the \`"type":"${RESULT_ENVELOPE_TYPE}"\` envelope carried no string \`result\` field ` +
        `(got ${envelope.result === undefined ? 'nothing' : typeof envelope.result}). This ` +
        `harness could not unwrap the reply.`,
      telemetry,
    };
  }

  return { reply: envelope.result, telemetry };
}

export function resolveClaudeBinary(
  configured: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const fromEnv = env[CLAUDE_BIN_ENV]?.trim();
  return configured?.trim() || (fromEnv && fromEnv !== '' ? fromEnv : DEFAULT_CLAUDE_BIN);
}

export function resolveClaudeModel(
  configured: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const fromEnv = env[CLAUDE_MODEL_ENV]?.trim();
  return configured?.trim() || (fromEnv && fromEnv !== '' ? fromEnv : DEFAULT_CLAUDE_MODEL);
}

export interface ClaudeSpawnOptions {
  /** Defaults to `$WCAG_BOT_CLAUDE_BIN`, then `claude`. */
  readonly binary?: string;
  /** Defaults to `$WCAG_BOT_CLAUDE_MODEL`, then `DEFAULT_CLAUDE_MODEL`. */
  readonly model?: string;
  /**
   * A hard ceiling the CLI enforces itself (`--max-budget-usd`), in addition to
   * the driver's own token budget. Omitted means no CLI-side ceiling — stated
   * as an explicit absence, because a default ceiling nobody chose would abort
   * real tickets and look like a model failure.
   */
  readonly maxBudgetUsd?: number;
  readonly env?: NodeJS.ProcessEnv;
  readonly killGraceMs?: number;
  readonly drainGraceMs?: number;
}

/**
 * Write-enabled invocation for the driver's fixer seat.
 *
 * This shape is separate from `ModelInvocation` on purpose: read-only seats
 * keep the empty-cwd guarantee, while fixer seats run inside the ticket
 * worktree. The replacement guard is structural and checked by the driver:
 * the fixer must report `written[]`, and that claim must match `git status`.
 */
export interface WriteEnabledModelInvocation {
  readonly prompt: string;
  readonly worktreeCwd: string;
  readonly timeoutMs: number;
  readonly signal?: AbortSignal;
}

export type WriteEnabledModelInvoker = (invocation: WriteEnabledModelInvocation) => Promise<ModelInvokeResult>;

/**
 * The permission modes `claude --permission-mode` accepts, verified against
 * `claude --help` at v2.1.252.
 *
 * Listed rather than typed as `string` so a typo is a compile error here
 * instead of a non-zero exit and an empty envelope two minutes into a run.
 */
export const CLAUDE_PERMISSION_MODES = [
  'acceptEdits',
  'auto',
  'bypassPermissions',
  'manual',
  'dontAsk',
  'plan',
] as const;

export type ClaudePermissionMode = (typeof CLAUDE_PERMISSION_MODES)[number];

/**
 * **There is no default permission mode, and that is the point of this type.**
 *
 * Measured 2026-09-01: the write seat as it stood carried no `--permission-mode`
 * at all. A hand-spawned seat needed `bypassPermissions` before it would edit a
 * file, and nothing in `drive.ts` had ever asserted a file changed on disk. So
 * the seat could return a well-formed reply naming files it had not written,
 * `parseFixReply` would accept the claim, the diff would be empty, and the
 * driver would record a fix that did not happen.
 *
 * That is CLAUDE.md's "optional, with a safe-looking default" shape in its worst
 * position — the fixer reporting on itself. The answer is not a better default.
 * It is a caller who states which grant this seat runs under, in the same place
 * they state the model and the dollar cap.
 */
export interface ClaudeWriteSpawnOptions extends ClaudeSpawnOptions {
  readonly permissionMode: ClaudePermissionMode;
  /**
   * Extra directories the seat may reach, beyond its cwd. The fix seat runs
   * inside the target worktree and has to reach `scripts/fix-oracle.mjs` in the
   * bot's own repository, which is the only reason this exists.
   *
   * Absolute paths. `--add-dir` is variadic, which is why the prompt is on
   * stdin — see `createClaudeWriteInvoker`.
   */
  readonly addDirs?: readonly string[];
}

/**
 * Refuse a permission mode this CLI does not have, at construction time.
 *
 * TypeScript alone is not the guard: `drive.ts` reads this from an environment
 * variable, and an env var is a string on any machine.
 */
export function resolveWritePermissionMode(mode: unknown): ClaudePermissionMode {
  if (typeof mode !== 'string' || !CLAUDE_PERMISSION_MODES.includes(mode as ClaudePermissionMode)) {
    throw new Error(
      `the write-enabled seat needs an explicit --permission-mode, one of ` +
        `${CLAUDE_PERMISSION_MODES.join(', ')}; got ${JSON.stringify(mode)}. There is no default: ` +
        'a seat that cannot write still returns a well-formed reply naming files it did not write.',
    );
  }
  return mode as ClaudePermissionMode;
}

/** Absolute, de-duplicated, order-preserved. A relative `--add-dir` means a different directory per cwd. */
function normalizeAddDirs(dirs: readonly string[]): readonly string[] {
  const out: string[] = [];
  for (const dir of dirs) {
    const trimmed = dir.trim();
    if (trimmed === '') continue;
    if (!isAbsolutePath(trimmed)) {
      throw new Error(`--add-dir needs an absolute path, got ${JSON.stringify(dir)}`);
    }
    if (!out.includes(trimmed)) out.push(trimmed);
  }
  return out;
}

function isAbsolutePath(path: string): boolean {
  return path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path);
}

export const CLAUDE_WRITE_BASE_ARGS = [
  '--print',
  '--output-format',
  'json',
  '--safe-mode',
  '--strict-mcp-config',
  '--no-session-persistence',
] as const;

export function createClaudeInvoker(options: ClaudeSpawnOptions = {}): ModelInvoker {
  const env = options.env ?? process.env;
  const binary = resolveClaudeBinary(options.binary, env);
  const model = resolveClaudeModel(options.model, env);
  const budgetArgs =
    options.maxBudgetUsd === undefined
      ? []
      : ['--max-budget-usd', String(options.maxBudgetUsd)];

  return createSpawnInvoker({
    binary,
    // The prompt is last. See the header: `--tools` is variadic and would eat it.
    buildArgs: (invocation: ModelInvocation) => [
      ...CLAUDE_BASE_ARGS,
      '--model',
      model,
      ...budgetArgs,
      invocation.prompt,
    ],
    // This seat's prompt travels in argv, so stdin stays closed. Measured and
    // unchanged since 2026-08-20; the write seat below is the one that moved.
    stdin: { mode: 'closed' },
    observe: observeClaudeStdout,
    describeSpawnFailure: (error) =>
      error.code === 'ENOENT'
        ? `${binary} is not on PATH. Install Claude Code's CLI ` +
          `(\`npm i -g @anthropic-ai/claude-code\`), or set ${CLAUDE_BIN_ENV} to the name this ` +
          `host uses. (${error.message})`
        : `${binary} could not be started: ${error.message}`,
    describeSpawnTelemetryGap: (error) =>
      unavailableInvocationTelemetry(
        `claude process failed before usage could be observed (${error.code ?? 'spawn-error'})`,
      ),
    env,
    killGraceMs: options.killGraceMs ?? KILL_GRACE_MS,
    drainGraceMs: options.drainGraceMs ?? DRAIN_GRACE_MS,
  });
}

export function createClaudeWriteInvoker(options: ClaudeWriteSpawnOptions): WriteEnabledModelInvoker {
  const env = options.env ?? process.env;
  const binary = resolveClaudeBinary(options.binary, env);
  const model = resolveClaudeModel(options.model, env);
  const permissionMode = resolveWritePermissionMode(options.permissionMode);
  const budgetArgs =
    options.maxBudgetUsd === undefined
      ? []
      : ['--max-budget-usd', String(options.maxBudgetUsd)];
  const addDirs = normalizeAddDirs(options.addDirs ?? []);
  const addDirArgs = addDirs.length === 0 ? [] : ['--add-dir', ...addDirs];

  const invokeReadOnly = createSpawnInvoker({
    binary,
    // No `invocation.prompt` anywhere in here, and that is the point. `--add-dir`
    // is variadic, so a trailing prompt would be read as one more directory and
    // the CLI would exit 1 having called no model. The prompt goes on stdin.
    buildArgs: () => [
      ...CLAUDE_WRITE_BASE_ARGS,
      '--model',
      model,
      '--permission-mode',
      permissionMode,
      ...budgetArgs,
      ...addDirArgs,
    ],
    stdin: { mode: 'prompt' },
    observe: observeClaudeStdout,
    describeSpawnFailure: (error) =>
      error.code === 'ENOENT'
        ? `${binary} is not on PATH. Install Claude Code's CLI ` +
          `(\`npm i -g @anthropic-ai/claude-code\`), or set ${CLAUDE_BIN_ENV} to the name this ` +
          `host uses. (${error.message})`
        : `${binary} could not be started: ${error.message}`,
    describeSpawnTelemetryGap: (error) =>
      unavailableInvocationTelemetry(
        `claude process failed before usage could be observed (${error.code ?? 'spawn-error'})`,
      ),
    env,
    killGraceMs: options.killGraceMs ?? KILL_GRACE_MS,
    drainGraceMs: options.drainGraceMs ?? DRAIN_GRACE_MS,
  });

  return (invocation: WriteEnabledModelInvocation) =>
    invokeReadOnly({
      prompt: invocation.prompt,
      cwd: invocation.worktreeCwd,
      timeoutMs: invocation.timeoutMs,
      ...(invocation.signal === undefined ? {} : { signal: invocation.signal }),
    });
}
