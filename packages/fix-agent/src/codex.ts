/** Codex CLI adapters for read-only patch generation and the write-enabled drive seat. */
import { type WriteEnabledModelInvocation, type WriteEnabledModelInvoker } from './claude.js';
import { type ObservedOutput, createSpawnInvoker } from './spawn-invoker.js';
import {
  DRAIN_GRACE_MS,
  KILL_GRACE_MS,
  type ModelInvocation,
  type ModelInvoker,
  unavailableCostUsd,
  unavailableInvocationTelemetry,
  unavailableRawTokens,
} from './types.js';

export const CODEX_BIN_ENV = 'WCAG_BOT_CODEX_BIN';
export const CODEX_MODEL_ENV = 'WCAG_BOT_CODEX_MODEL';
export const DEFAULT_CODEX_BIN = 'codex';
export const CODEX_READ_ONLY_SANDBOX_ARGS = ['--sandbox', 'read-only'] as const;
/** Classifier prompts run in an intentionally empty non-Git scratch directory. */
export const CODEX_SKIP_GIT_REPO_CHECK_ARGS = ['--skip-git-repo-check'] as const;

export interface CodexSpawnOptions {
  readonly binary?: string;
  /** Required. A measurement may not inherit a moving host default. */
  readonly model?: string;
  readonly env?: NodeJS.ProcessEnv;
  readonly killGraceMs?: number;
  readonly drainGraceMs?: number;
}

export interface CodexWriteSpawnOptions extends CodexSpawnOptions {
  /** Narrow extra roots required by the seat's own verification transcripts. */
  readonly writableDirs?: readonly string[];
  /** Required for local build servers/browser oracles; disabled unless explicit. */
  readonly networkAccess?: boolean;
}

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function finite(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0 ? value : null;
}

export function resolveCodexBinary(
  configured: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): string {
  return configured?.trim() || env[CODEX_BIN_ENV]?.trim() || DEFAULT_CODEX_BIN;
}

export function resolveCodexModel(
  configured: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): string | null {
  return configured?.trim() || env[CODEX_MODEL_ENV]?.trim() || null;
}

function requiredModel(options: CodexSpawnOptions, env: NodeJS.ProcessEnv): string {
  const model = resolveCodexModel(options.model, env);
  if (model === null) {
    throw new Error(
      `Codex model is required: pass model or set ${CODEX_MODEL_ENV}. ` +
        'The CLI host default is not stable enough to identify a calibration run.',
    );
  }
  return model;
}

interface CodexUsage {
  readonly inputTokens: number;
  readonly cachedInputTokens: number;
  readonly outputTokens: number;
}

function parseUsage(value: unknown): CodexUsage | null {
  if (!isRecord(value)) return null;
  const inputTokens = finite(value['input_tokens']);
  const cachedInputTokens = finite(value['cached_input_tokens']);
  const outputTokens = finite(value['output_tokens']);
  if (inputTokens === null || cachedInputTokens === null || outputTokens === null) return null;
  if (cachedInputTokens > inputTokens) return null;
  return { inputTokens, cachedInputTokens, outputTokens };
}

/** Parse the documented `codex exec --json` JSONL event stream. */
export function observeCodexStdout(stdout: string): ObservedOutput {
  const lines = stdout.split(/\r?\n/).map((line) => line.trim()).filter(Boolean);
  if (lines.length === 0) {
    return {
      reply: '',
      fault: 'codex --json emitted no JSONL events; this harness could not read a completed turn',
      telemetry: unavailableInvocationTelemetry('codex emitted no JSONL usage event'),
    };
  }

  let reply: string | null = null;
  const usages: CodexUsage[] = [];
  const terminalErrors: string[] = [];
  for (const [index, line] of lines.entries()) {
    let event: unknown;
    try {
      event = JSON.parse(line);
    } catch {
      return {
        reply: reply ?? stdout,
        fault: `codex --json stdout line ${index + 1} was not JSON; the JSONL stream is not machine-readable`,
        telemetry: unavailableInvocationTelemetry('codex JSONL stream was malformed'),
      };
    }
    if (!isRecord(event)) continue;
    const type = event['type'];
    if (type === 'item.completed') {
      const item = event['item'];
      if (isRecord(item) && item['type'] === 'agent_message' && typeof item['text'] === 'string') {
        reply = item['text'];
      }
    } else if (type === 'turn.completed') {
      const usage = parseUsage(event['usage']);
      if (usage !== null) usages.push(usage);
    } else if (type === 'turn.failed' || type === 'error') {
      terminalErrors.push(JSON.stringify(event));
    }
  }

  const rawTokens = usages.length === 0
    ? unavailableRawTokens('codex JSONL carried no complete `turn.completed.usage` counters')
    : {
        status: 'measured' as const,
        value: usages.reduce(
          (sum, usage) => ({
            // Codex input_tokens includes cached_input_tokens. Keep the raw tuple additive.
            inputTokens: sum.inputTokens + usage.inputTokens - usage.cachedInputTokens,
            outputTokens: sum.outputTokens + usage.outputTokens,
            cacheReadTokens: sum.cacheReadTokens + usage.cachedInputTokens,
            cacheWriteTokens: 0,
          }),
          { inputTokens: 0, outputTokens: 0, cacheReadTokens: 0, cacheWriteTokens: 0 },
        ),
      };
  const telemetry = {
    rawTokens,
    // Codex CLI JSONL publishes tokens but no dollar amount. Never infer pricing here.
    costUsd: unavailableCostUsd('codex CLI JSONL does not publish USD cost'),
  };

  if (terminalErrors.length > 0) {
    return {
      reply: reply ?? stdout,
      fault: `codex JSONL reported a failed turn: ${terminalErrors.join('; ')}`,
      telemetry,
    };
  }
  if (reply === null) {
    return {
      reply: stdout,
      fault: 'codex JSONL carried no completed agent_message; this harness could not unwrap the reply',
      telemetry,
    };
  }
  if (usages.length === 0) {
    return {
      reply,
      fault: 'codex JSONL carried an agent reply but no completed turn; completion could not be verified',
      telemetry,
    };
  }
  return { reply, telemetry };
}

function baseArgs(
  model: string,
  sandbox: 'read-only' | 'workspace-write',
  cwd: string,
  workspace: Pick<CodexWriteSpawnOptions, 'writableDirs' | 'networkAccess'> = {},
): string[] {
  return [
    '--ask-for-approval', 'never',
    'exec',
    '--json',
    '--ephemeral',
    '--ignore-user-config',
    '--ignore-rules',
    ...(sandbox === 'read-only' ? CODEX_READ_ONLY_SANDBOX_ARGS : ['--sandbox', sandbox]),
    ...(sandbox === 'read-only' ? CODEX_SKIP_GIT_REPO_CHECK_ARGS : []),
    ...(sandbox === 'workspace-write' && workspace.networkAccess === true
      ? ['--config', 'sandbox_workspace_write.network_access=true']
      : []),
    ...(sandbox === 'workspace-write'
      ? (workspace.writableDirs ?? []).flatMap((dir) => ['--add-dir', dir])
      : []),
    '--model', model,
    '--cd', cwd,
    '-',
  ];
}

function create(
  options: CodexSpawnOptions,
  sandbox: 'read-only' | 'workspace-write',
  workspace: Pick<CodexWriteSpawnOptions, 'writableDirs' | 'networkAccess'> = {},
): ModelInvoker {
  const env = options.env ?? process.env;
  const binary = resolveCodexBinary(options.binary, env);
  const model = requiredModel(options, env);
  return createSpawnInvoker({
    binary,
    buildArgs: (invocation: ModelInvocation) => baseArgs(model, sandbox, invocation.cwd, workspace),
    // Stdin avoids argv-size limits and shell interpretation for ticket prose.
    stdin: { mode: 'prompt' },
    observe: observeCodexStdout,
    describeSpawnFailure: (error) =>
      error.code === 'ENOENT'
        ? `${binary} is not on PATH. Install Codex CLI or set ${CODEX_BIN_ENV}. (${error.message})`
        : `${binary} could not be started: ${error.message}`,
    describeSpawnTelemetryGap: (error) =>
      unavailableInvocationTelemetry(
        `codex process failed before usage could be observed (${error.code ?? 'spawn-error'})`,
      ),
    env,
    killGraceMs: options.killGraceMs ?? KILL_GRACE_MS,
    drainGraceMs: options.drainGraceMs ?? DRAIN_GRACE_MS,
  });
}

export function createCodexInvoker(options: CodexSpawnOptions = {}): ModelInvoker {
  return create(options, 'read-only');
}

export function createCodexWriteInvoker(options: CodexWriteSpawnOptions = {}): WriteEnabledModelInvoker {
  const invoke = create(options, 'workspace-write', options);
  return (invocation: WriteEnabledModelInvocation) =>
    invoke({
      prompt: invocation.prompt,
      cwd: invocation.worktreeCwd,
      timeoutMs: invocation.timeoutMs,
      ...(invocation.signal === undefined ? {} : { signal: invocation.signal }),
    });
}
