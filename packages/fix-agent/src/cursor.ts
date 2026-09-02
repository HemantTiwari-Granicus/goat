/**
 * Spawning Cursor's CLI — the only code here that leaves the process.
 *
 * **No LLM SDK and no credential.** The bot holds no API key and never will:
 * PHASE3 §6 is a product decision, *"the bot runs inside Claude Code and Cursor,
 * and must not require credentials of its own"*, and it holds for the fix step
 * exactly as it does for classification. Cursor owns the credential; this file
 * starts a process. Nothing in this repository reads, writes, prompts for or
 * stores one.
 *
 * PHASE3 §6 also decides the *direction* of the call. Over MCP, Cursor calls the
 * bot — that is the interactive path and it works today — but the server cannot
 * pull an answer back **out** of a host, because MCP sampling is unimplemented in
 * both hosts and deprecated in the current spec. So an unattended pipeline has to
 * invert control and drive the CLI, which is what this is.
 *
 * Every spawn detail below is load-bearing on some platform:
 *
 * - **args array, `shell: false`** — a prompt contains quotes, backticks, `$`
 *   and newlines. Through a shell that is an injection surface and a portability
 *   trap in one; there is no shell here to quote for.
 * - **resolved by name through `PATH`**, overridable with `WCAG_BOT_CURSOR_BIN`,
 *   never an absolute path baked in — the binary lives somewhere different on
 *   macOS, on Linux and inside WSL2.
 * - **SIGTERM, then SIGKILL after a grace period, to the process GROUP.** A
 *   timeout that only asks is a timeout that leaks a process per ticket — and a
 *   timeout that only asks *the child* leaks whatever the child backgrounded.
 * - **stdout and stderr are captured whole**, because on failure they are the
 *   evidence attached to the refusal, and an escalation without evidence sends a
 *   human to reproduce it by hand.
 *
 * ## The invocation settles on `exit`, never on `close`
 *
 * `close` fires when the child has exited **and** its stdio has reached EOF.
 * Those come apart the moment a launcher backgrounds a helper, because the
 * helper inherits the pipe and holds it open — and an agent CLI wrapper
 * backgrounding a helper is ordinary, not pathological. Measured on a fake
 * launcher of exactly that shape: `exit` at t+2005 ms after SIGTERM, `close`
 * never, the promise still pending at t+12 s with the helper alive. End to end
 * that was `wcag run` printing nothing until a watchdog killed it at 75 s,
 * leaving a zombie pair reparented to init — the 300 s budget was armed the
 * whole time and could never be *reported*, because reporting it was on the
 * event that never came.
 *
 * So: settle on `exit`, take whatever stdio arrived within `DRAIN_GRACE_MS`
 * after it, and kill the whole process group rather than one pid. `close` is
 * still honoured when it comes — it means EOF really was reached, which is every
 * well-behaved binary, and it skips the drain entirely.
 *
 * **Two consequences of `detached`, both deliberate and neither free:**
 *
 * - the child is no longer in the terminal's foreground process group, so a
 *   Ctrl-C at `wcag run` reaches this process and not the model. Our end of the
 *   pipe closing is what stops it, which is a slower answer than SIGINT was.
 *   The alternative is a `process.on('SIGINT')` handler, i.e. global state
 *   grabbed by a per-ticket library call — a worse trade than a documented one.
 * - a descendant of a **normally exiting** launcher is left alone. The group
 *   kill fires on timeout only. A CLI that deliberately daemonises something on
 *   its way out has a reason to, and killing it would be a new behaviour with
 *   its own failure mode; the leak this file exists to fix was the timeout one.
 */
import { type ObservedOutput, createSpawnInvoker } from './spawn-invoker.js';
import {
  CURSOR_BIN_ENV,
  DEFAULT_CURSOR_BIN,
  DRAIN_GRACE_MS,
  KILL_GRACE_MS,
  type ModelInvocation,
  type ModelInvoker,
  unavailableCostUsd,
  unavailableInvocationTelemetry,
  unavailableRawTokens,
} from './types.js';

/**
 * The flags, each measured rather than assumed.
 *
 * - `--output-format json` — one JSON object carrying both `result` and
 *   `usage`, so token telemetry can be measured at this seam.
 * - `--trust` — **required, and it is the narrow one.** A fresh `mkdtemp`
 *   directory has never been seen before, so the CLI stops with *"Workspace
 *   Trust Required"* and exits 1 without calling the model at all (measured:
 *   441 ms, exit 1, the prompt on stderr). Of the three flags it offers,
 *   `--trust` says only *"this workspace is trusted"*; `-f/--force` and
 *   `--yolo` mean *"force allow commands unless explicitly denied"*, which is a
 *   much larger grant for no benefit here. What is being trusted is an empty
 *   directory this process created a moment ago and deletes afterwards.
 * - `--mode ask` — read-only. `-p` otherwise *"has access to all tools,
 *   including write and shell"*, and this provider produces DATA. The scratch
 *   directory makes a write visible; this makes it unavailable. Both, because a
 *   guarantee that depends on a flag is worth having a check behind.
 */
export const CURSOR_ARGS = ['--output-format', 'json', '--trust', '--mode', 'ask'] as const;

interface CursorJsonEnvelope {
  readonly result?: unknown;
  readonly usage?: unknown;
  readonly costUsd?: unknown;
}

/**
 * `type: "result"` — the discriminator cursor stamps on its final envelope, and
 * the only thing that should select it.
 *
 * Selecting by *position* ("the last line that parses as JSON") was a guess that
 * happened to be right for a CLI that emits exactly one line. It is wrong the
 * moment anything is appended — and `--output-format stream-json` in the same
 * binary emits a line per event, so the appended line is not hypothetical.
 */
const RESULT_ENVELOPE_TYPE = 'result';

function isRecord(value: unknown): value is Record<string, unknown> {
  // Arrays are objects and `null` is an object; neither is an envelope. An array
  // admitted here read `result`/`usage` off it, found `undefined` for both, and
  // reported "no usage" for output that may well have carried some.
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

function toNumber(value: unknown): number | null {
  return typeof value === 'number' && Number.isFinite(value) ? value : null;
}

/**
 * What stdout turned out to be. Three answers, and the third is a harness fault.
 *
 * - `envelope` — a `type:"result"` record was found.
 * - `plain-text` — nothing on stdout parsed as JSON at all, which is what
 *   `--output-format text` and any non-cursor binary produce. The reply is the
 *   output, and that path is unchanged.
 * - `unrecognised` — JSON was there and no `type:"result"` envelope was in it.
 *   This code asked for JSON and cannot open what came back, so it fails closed
 *   rather than handing the raw envelope on as if it were the model's answer.
 */
type EnvelopeScan =
  | { readonly kind: 'envelope'; readonly envelope: CursorJsonEnvelope }
  | { readonly kind: 'plain-text' }
  | { readonly kind: 'unrecognised'; readonly detail: string };

function asEnvelope(parsed: unknown): CursorJsonEnvelope | null {
  if (!isRecord(parsed)) return null;
  if (parsed['type'] !== RESULT_ENVELOPE_TYPE) return null;
  return {
    result: parsed['result'],
    usage: parsed['usage'],
    costUsd: parsed['costUsd'],
  };
}

function scanEnvelope(stdout: string): EnvelopeScan {
  let sawJson = 0;
  let sawRecord = 0;

  // Pretty-printed output is one JSON value spread over many lines, so the
  // whole-buffer parse has to be tried before the per-line one. `cursor-agent`
  // emits one dense line today; `jq`-style formatting anywhere in the chain
  // turns that into a shape the line scanner alone could never see.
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
      continue; // Not JSON. Keep looking for the envelope.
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
      `${CURSOR_ARGS.join(' ')} was requested and stdout carried ${sawJson} JSON value(s) ` +
      `(${sawRecord} object(s)), none of them a \`"type":"${RESULT_ENVELOPE_TYPE}"\` envelope. ` +
      `This harness could not unwrap the reply; nothing here is a statement about what the model ` +
      `said.`,
  };
}

function telemetryFromStdout(stdout: string): ObservedOutput {
  const scan = scanEnvelope(stdout);
  if (scan.kind === 'plain-text') {
    return {
      reply: stdout,
      telemetry: unavailableInvocationTelemetry(
        'cursor-agent stdout was not JSON; usage telemetry unavailable',
      ),
    };
  }
  if (scan.kind === 'unrecognised') {
    return {
      reply: stdout,
      fault: scan.detail,
      telemetry: unavailableInvocationTelemetry(
        `cursor-agent stdout carried no \`"type":"${RESULT_ENVELOPE_TYPE}"\` envelope; usage telemetry unavailable`,
      ),
    };
  }

  const envelope = scan.envelope;
  // The envelope was found and its `result` is not a string. That is the same
  // class as no envelope at all: the answer is not where the contract says it
  // is, and falling back to raw stdout would hand a JSON blob on as prose.
  if (typeof envelope.result !== 'string') {
    return {
      reply: stdout,
      fault:
        `the \`"type":"${RESULT_ENVELOPE_TYPE}"\` envelope carried no string \`result\` field ` +
        `(got ${envelope.result === undefined ? 'nothing' : typeof envelope.result}). This ` +
        `harness could not unwrap the reply.`,
      telemetry: unavailableInvocationTelemetry(
        'cursor-agent result envelope carried no string `result`; usage telemetry not trusted',
      ),
    };
  }
  const reply = envelope.result;

  const usage = envelope.usage;
  const usageRecord = isRecord(usage) ? usage : null;
  const inputTokens = toNumber(usageRecord?.['inputTokens']);
  const outputTokens = toNumber(usageRecord?.['outputTokens']);
  const cacheReadTokens = toNumber(usageRecord?.['cacheReadTokens']);
  const cacheWriteTokens = toNumber(usageRecord?.['cacheWriteTokens']);

  const rawTokens =
    inputTokens === null ||
    outputTokens === null ||
    cacheReadTokens === null ||
    cacheWriteTokens === null
      ? unavailableRawTokens(
          usageRecord
            ? 'cursor-agent JSON usage was missing one or more token fields'
            : 'cursor-agent JSON output omitted usage',
        )
      : {
          status: 'measured' as const,
          value: {
            inputTokens,
            outputTokens,
            cacheReadTokens,
            cacheWriteTokens,
          },
        };

  // Cursor's JSON usage object currently carries token counters but no USD.
  const usageCost = usageRecord?.['costUsd'];
  const topLevelCost = envelope.costUsd;
  const costCandidate = usageCost ?? topLevelCost;
  const costNumber = toNumber(costCandidate);
  const costUsd =
    costNumber === null
      ? unavailableCostUsd('cursor-agent JSON output omitted costUsd')
      : { status: 'measured' as const, value: costNumber };

  return { reply, telemetry: { rawTokens, costUsd } };
}

export interface SpawnOptions {
  /** Defaults to `$WCAG_BOT_CURSOR_BIN`, then `cursor-agent`. */
  readonly binary?: string;
  readonly env?: NodeJS.ProcessEnv;
  /** SIGTERM → grace → SIGKILL. Exposed so a test does not wait 5 s. */
  readonly killGraceMs?: number;
  /** How long after `exit` stdio may still arrive. Defaults to `DRAIN_GRACE_MS`. */
  readonly drainGraceMs?: number;
}

export function resolveCursorBinary(
  configured: string | undefined,
  env: NodeJS.ProcessEnv = process.env,
): string {
  const fromEnv = env[CURSOR_BIN_ENV]?.trim();
  return configured?.trim() || (fromEnv && fromEnv !== '' ? fromEnv : DEFAULT_CURSOR_BIN);
}

export function createCursorInvoker(options: SpawnOptions = {}): ModelInvoker {
  const env = options.env ?? process.env;
  const binary = resolveCursorBinary(options.binary, env);

  return createSpawnInvoker({
    binary,
    buildArgs: (invocation: ModelInvocation) => ['-p', invocation.prompt, ...CURSOR_ARGS],
    // `-p` is not variadic, so the prompt sits safely in argv and stdin stays
    // closed — the lifecycle this file's header describes, unchanged.
    stdin: { mode: 'closed' },
    observe: telemetryFromStdout,
    describeSpawnFailure: (error) =>
      error.code === 'ENOENT'
        ? `${binary} is not on PATH. Install Cursor's CLI, or set ${CURSOR_BIN_ENV} to the ` +
          `name this host uses. (${error.message})`
        : `${binary} could not be started: ${error.message}`,
    describeSpawnTelemetryGap: (error) =>
      unavailableInvocationTelemetry(
        `cursor-agent process failed before usage could be observed (${error.code ?? 'spawn-error'})`,
      ),
    env,
    killGraceMs: options.killGraceMs ?? KILL_GRACE_MS,
    drainGraceMs: options.drainGraceMs ?? DRAIN_GRACE_MS,
  });
}
