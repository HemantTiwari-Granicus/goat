/**
 * The commands, as functions of (args, io) → exit code.
 *
 * Separated from `cli.ts` so the tests drive real commands with a fake `io`
 * rather than spawning a process and grepping stdout — a test that greps stdout
 * passes when the exit code is wrong, and the exit code is what a CI job reads.
 *
 * ## Exit codes, and why there are five
 *
 *   0  the operation completed with its positive outcome — accepted, compiled,
 *      PASS, pipeline ran
 *   1  a definite negative outcome the caller should act on — a refused
 *      classification, a Gate 0 refusal, a FAIL verdict
 *   3  the oracle could not look, or the pipeline was not there: INCONCLUSIVE,
 *      a substrate that would not load, Track A's runner missing
 *   2  the command was used wrongly
 *   4  `wcag run` only: the pipeline itself would have exited 0 (PR-READY),
 *      but a ledger write failed. Never overrides 1/2/3 — those are already
 *      not-success, and `1` keeps meaning "not PR-READY" on its own. Without
 *      this, `$?` reads success while the experience ledger silently has zero
 *      rows for the run (F3) — `git commit` has an analogous "nothing to
 *      commit" vs "commit succeeded" split; the ledger deserves the same.
 *
 * 3 is separate from 1 deliberately. "I could not look" is never a pass and it
 * is also never a fail — collapsing INCONCLUSIVE into a non-zero "failure" is
 * how an infrastructure problem gets attributed to the code, which is the
 * mistake `computeVerdict` refuses to make one layer down.
 */
import { readFile, writeFile } from 'node:fs/promises';
import { dirname, resolve as resolvePath } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
  CLASSIFIER_PROMPT,
  buildClassificationRequest,
  MAX_ATTEMPTS,
} from '@wcag-bot/inference';
import {
  checkProviderReadiness,
  classifyLive,
  probeProviderCapabilities,
  PROVIDERS,
} from '@wcag-bot/fix-agent';
import {
  SessionStore,
  catalogueSummary,
  classifyTicket,
  compileSpec,
  renderRunResult,
  runTicket,
  submitClassification,
  verifySpec,
  type CompileSpecInput,
  type EngineName,
  type RunTicketInput,
} from '@wcag-bot/mcp-server';
import { freezeAcceptanceTrust, type AssertionSpec, type Substrate } from '@wcag-bot/assertion-spec';
import { createHostAcceptanceContext } from '@wcag-bot/acceptance';
import {
  collectLedgerStats,
  createLedgerSink,
  formatLedgerStats,
  isExplicitLedgerOff,
  ledgerOutcomeLine,
  resolveLedgerActivation,
  type LedgerActivation,
  type LedgerTally,
} from '@wcag-bot/ledger';
// `runPullCli` / `runCli` already parse their own argv and speak this file's
// exit-code scheme (a subset: 0/1/2, no INCONCLUSIVE) — see `cmdJiraPull` /
// `cmdPreparePr` below for why they take raw argv instead of this file's own
// `Args`. Aliased so neither collides with this file's own `run` (the
// dispatcher) or its own `USAGE` / `Io` / `consoleIo`, which are unrelated
// same-named exports on the other two packages.
import { runPullCli } from '@wcag-bot/jira-adapter';
import { runCli as runPrepareCli } from '@wcag-bot/scm-adapter';
import { renderTelemetrySummary, telemetryOf } from './telemetry.js';

const GOAT_REPOSITORY = resolvePath(dirname(fileURLToPath(import.meta.url)), '../../..');

export interface Io {
  out(text: string): void;
  err(text: string): void;
}

export const consoleIo: Io = {
  out: (t) => process.stdout.write(t.endsWith('\n') ? t : `${t}\n`),
  err: (t) => process.stderr.write(t.endsWith('\n') ? t : `${t}\n`),
};

export interface Args {
  readonly command: string;
  readonly flags: Readonly<Record<string, string>>;
  /** Repeated `--param a=b` flags, in order. */
  readonly params: readonly string[];
}

/** Mirrors `packages/inference/src/cli.ts`'s parser — same repo, same shape. */
export function parseArgs(argv: readonly string[]): Args {
  const [command = 'help', ...rest] = argv;
  const flags: Record<string, string> = {};
  const params: string[] = [];
  for (let i = 0; i < rest.length; i++) {
    const a = rest[i]!;
    if (!a.startsWith('--')) continue;
    const eq = a.indexOf('=');
    const name = eq > 0 ? a.slice(2, eq) : a.slice(2);
    let value: string;
    if (eq > 0) {
      value = a.slice(eq + 1);
    } else {
      const next = rest[i + 1];
      value = next !== undefined && !next.startsWith('--') ? (i++, next) : 'true';
    }
    if (name === 'param') params.push(value);
    else flags[name] = value;
  }
  return { command, flags, params };
}

export const USAGE = `wcag — WCAG fix bot, from a terminal

  wcag keys [--json]
      The 39-key namespace: 23 act:*, 13 pattern:*, 3 abstain:*.

  wcag prompt [--ticket <file>]
      Print the classifier prompt — the exact text the MCP tool hands to the
      host's model. With --ticket, append that ticket, fenced as untrusted data.

  wcag classify --ticket-key <id> --answer <file|-> [--ticket <file>] [--json]
      Validate one classifier answer server-side, with the real retry budget
      (${MAX_ATTEMPTS} attempts, and only an unreadable envelope buys the second).
      An abstain:* answer is ACCEPTED — it is a correct answer, not a failure.

  wcag classify --live --ticket-key <id> --ticket <file>
                [--param-facts <file>] [--json]
      Invoke the host model in-process via the same createCursorInvoker seam the
      fix path uses: --mode ask (read-only), timeout + process-group kill, empty
      scratch cwd (never this checkout). Ticket prose stays fenced as data. The
      retry budget is consumed in this process — exhausting it refuses.
      --param-facts supplies separately measured, typed Gate 0 bindings for one
      candidate key. The model still chooses the key or abstains independently;
      invalid facts refuse before any model call.

  wcag compile --input <file> [--out <file>] [--json]
  wcag compile --key <k> --param <name=value> ... --ticket-key <id>
               --ticket-url <url> --ticket-title <t> [--ticket-body <text>]
               --url <substrate url> [--kind page|component]
               [--component <c>] [--fixture <f>] [--target <selector>]
               [--out <file>] [--json]
      Compile a key into a frozen AssertionSpec. Params are SELECTORS here, not
      the prose phrases classification produced — resolving one to the other is
      a separate step and is never guessed.

  wcag verify --spec <file> [--engine chromium|firefox|webkit] [--headed] [--json]
      Run the oracle against the spec's substrate. Every applicable gate except
      G5, which needs a before/after pair a single run does not have.

  wcag run --input <file> [--fixer <module>] [--ledger <dir>] [--target-repo <slug>] [--json]
      The full 12-step pipeline (packages/runner, owned by Track A). The input
      carries {ticket, substrate, intendedScope, classification, ...}. The fixer
      is injected, has no default, and can also come from WCAG_BOT_FIXER.
      --ledger / WCAG_BOT_LEDGER records the outcome under ledger/<targetRepo>/;
      absent means off (prints "ledger: off"). Never defaulted on.
      Without --json it also prints the run's token/cost accounting, including
      how many segments of the run nobody measured and why.

  wcag drive --ticket <KEY> --ledger <dir> --profile <id>
             [--provider claude-code|codex-cli] [--model <id>]
             [--timeout-ms <ms>] [--max-oracle-runs <n>]
             [--max-fix-calls <n>]
             [--budget-cap-tokens <n>] [--max-budget-usd <n>]
      Runs intake -> triage -> locate -> fix -> verify -> evidence and stops at
      the human gate. No refutation, no judgment, and no path to a push or a PR.
      --ledger is mandatory and must be ON. --profile names a file in
      @wcag-bot/project-profile; the storybook port, the rebuild command and
      whether the substrate watches source all come from it.

      Required in the environment, none of them inferred:
        WCAG_DRIVE_TARGET_REPO     absolute path to the ticket worktree
        WCAG_DRIVE_SPEC_PATH       compiled AssertionSpec JSON
        WCAG_DRIVE_ACCEPTED_PATH   JSON {key,target,asserts} the classifier accepted
        WCAG_ACCEPTANCE_TRUST_PATH Operator-owned JSON pins for independent caller/reader artifacts
        WCAG_DRIVE_BASELINE_REF    the ref the defect must reproduce on
        WCAG_DRIVE_STORY           the storybook id the baseline arm loads
        WCAG_DRIVE_PERMISSION_MODE Claude write seat only: its --permission-mode

      Codex runs use saved CLI authentication, \`--sandbox workspace-write\`,
      stdin prompt transport, JSONL output, and ephemeral sessions (no resume).
      Codex JSONL reports tokens but not dollars, so dollar accounting stays
      INCOMPLETE; --max-budget-usd remains a driver reservation stop, not a
      measured or guaranteed Codex spend bound.

  wcag ledger stats [--ledger <dir>] [--target-repo <slug>] [--json]
      Read-only counts by ruleKey / outcome / provenance. Same activation as run.

  wcag telemetry --input <file> [--json]
      Read the token/cost accounting back off a stored \`wcag run --json\`
      artifact: effective tokens, the measured/unavailable split, the per-model-
      call rows, and the unmeasured-segment count with its reasons. The count is
      never omitted — a total printed without it reads as complete when it is
      not. Exit 0 = every segment measured, 1 = incomplete (a partial subtotal,
      printed with \`≥\`), 3 = the file carries no telemetry block at all.

  wcag jira-pull --fixtures <dir> --key <ISSUE> --base-url <url> [--out <file>]
  wcag jira-pull --live --key <ISSUE> --base-url <url> [--out <file>]
      Fetch one Jira issue and emit a runner-ready {ticket, rawRef} fragment —
      the "ticket" part of a RunTicketInput for wcag run. Exactly one of
      --fixtures/--live is required: --fixtures reads FileJiraTransport
      fixtures (no network); --live fetches over HTTP from the Jira site at
      --base-url and requires JIRA_TOKEN or JIRA_EMAIL+JIRA_TOKEN in the
      environment. Thin delegate to @wcag-bot/jira-adapter's
      own runPullCli; its flags, not this file's. Exit codes 0/1/2 only — this
      adapter has no INCONCLUSIVE-shaped outcome.

  wcag prepare-pr --outcome <file> --repo <dir> --out <file> [--publish]
                  [--base-ref <ref>] [--remote <name>] [--base <branch>]
      Turn a PR-READY outcome (wrap wcag run --json's result as
      {outcome, ticket: {key, title?, url?, wcagSc?}}) into a branch + commit +
      local PR markdown artifact. --publish additionally pushes and opens a
      draft PR (never non-draft). Thin delegate to @wcag-bot/scm-adapter's own
      runCli; its flags, not this file's. Exit codes 0/1/2 only.

  wcag provider [--json]
      Which model provider is configured, where that choice came from, and
      whether it is actually installed. Costs nothing — it resolves the
      selection and reads the binary's --version; it does NOT call the model.
      Prints what it verified and, separately, what it did not: a version
      string proves the tool is present and says nothing about credentials,
      network, or the read-only guarantee. Run this before a batch.
      Exit 0=pass, 1=fail (unknown/unbuilt provider, or binary not installed),
      3=unknown (a binary is there but would not identify itself).

  wcag provider-probe [--json] [--timeout <ms>]
      Empirically verify the host provider is read-only: attempt a write and a
      shell command in an empty scratch cwd, assert both are refused, and record
      the provider identity (binary path + version). Exit 0=pass, 1=fail,
      3=unknown (could not reach the provider — never treated as pass).
      Requires the real cursor-agent binary; not part of the default unit suite.

  wcag mcp
      Start the stdio MCP server on this process. Same operations, for an editor.

Exit codes: 0 positive outcome · 1 refusal or FAIL · 3 INCONCLUSIVE / unavailable
            · 2 usage · 4 (wcag run only) PR-READY but a ledger write failed.
            (jira-pull and prepare-pr use only 0/1/2 — see above.)`;

/* ------------------------------------------------------------------------- *
 * commands
 * ------------------------------------------------------------------------- */

export async function cmdKeys(args: Args, io: Io): Promise<number> {
  const rows = catalogueSummary();
  if (args.flags['json'] === 'true') {
    io.out(JSON.stringify(rows, null, 2));
    return 0;
  }
  for (const row of rows) {
    const slots = row.params.map((p) => (p.required ? p.name : `${p.name}?`)).join(', ');
    io.out(`${row.key.padEnd(38)} ${slots ? `[${slots}] ` : ''}${row.asserts}`);
  }
  io.out(`\n${rows.length} keys. An abstain:* key is a correct answer, not an error path.`);
  return 0;
}

export async function cmdPrompt(args: Args, io: Io): Promise<number> {
  const file = args.flags['ticket'];
  if (!file) {
    io.out(CLASSIFIER_PROMPT);
    return 0;
  }
  const text = await readFile(resolvePath(file), 'utf8');
  io.out(buildClassificationRequest(text));
  return 0;
}

export async function cmdClassify(args: Args, io: Io, store = new SessionStore()): Promise<number> {
  const ticketKey = args.flags['ticket-key'];
  if (!ticketKey) {
    io.err('classify requires --ticket-key');
    return 2;
  }

  if (args.flags['live'] === 'true') {
    return cmdClassifyLive(args, io);
  }

  if (args.flags['param-facts'] !== undefined) {
    io.err('classify --param-facts is supported only with --live');
    return 2;
  }

  const answerPath = args.flags['answer'];
  if (!answerPath) {
    io.err('classify requires --answer <file|-> (or --live --ticket <file>)');
    return 2;
  }

  const ticketFile = args.flags['ticket'];
  const ticketText = ticketFile ? await readFile(resolvePath(ticketFile), 'utf8') : undefined;
  const started = classifyTicket(store, {
    ticketKey,
    ...(ticketText === undefined ? {} : { ticketText }),
  });
  if (started.status === 'closed') {
    io.err(`CLOSED — ${started.reason}`);
    return 1;
  }

  // The answer arrives as TEXT, deliberately, and goes to the validator
  // unparsed. A CLI that JSON.parses it first would turn "the model wrapped its
  // answer in prose" into a crash here instead of a malformed envelope there —
  // and the malformed-envelope path is the only one that buys a retry.
  const raw = answerPath === '-' ? await readStdin() : await readFile(resolvePath(answerPath), 'utf8');
  const result = submitClassification(store, { ticketKey, answer: raw });

  if (args.flags['json'] === 'true') {
    io.out(JSON.stringify(result, null, 2));
  } else if (result.status === 'accepted') {
    const p = result.prediction;
    io.out(
      p.abstained
        ? `ACCEPTED (abstention) — ${p.abstainKey}\n  ${p.reason}\n  An abstention is a correct answer; this ticket goes to a human.`
        : `ACCEPTED — ${p.key}\n  params: ${JSON.stringify(p.params)}\n  requirements: ${JSON.stringify(p.requirements)}`,
    );
  } else if (result.status === 'retry') {
    io.err(`UNREADABLE — ${result.reason}\n\n${result.retryInstruction}`);
  } else {
    io.err(
      `REFUSED (terminal) — ${result.reason}\n  Escalate. Re-answering until the key lands in the ` +
        `catalogue converts an abstention into compliance.`,
    );
  }

  return result.status === 'accepted' ? 0 : 1;
}

/**
 * In-process live classification: one Session / one budget / one hardened spawn.
 *
 * The `--answer` path cannot enforce the retry budget across headless retries
 * because each `wcag classify` process constructs a fresh SessionStore. `--live`
 * keeps the budget in this process and reuses `createCursorInvoker`.
 */
async function cmdClassifyLive(args: Args, io: Io): Promise<number> {
  const ticketKey = args.flags['ticket-key']!;
  const ticketFile = args.flags['ticket'];
  if (!ticketFile) {
    io.err('classify --live requires --ticket <file>');
    return 2;
  }
  if (args.flags['answer'] !== undefined) {
    io.err('classify --live obtains the answer from the model; do not pass --answer');
    return 2;
  }

  const ticketText = await readFile(resolvePath(ticketFile), 'utf8');
  const factsFile = args.flags['param-facts'];
  if (factsFile === 'true') {
    io.err('classify --param-facts requires a file path');
    return 2;
  }
  const parameterFacts = factsFile
    ? await readParameterFactsFile(resolvePath(factsFile))
    : undefined;
  const result = await classifyLive({
    ticketKey,
    ticketText,
    ...(parameterFacts ? { parameterFacts } : {}),
  });

  if (args.flags['json'] === 'true') {
    io.out(JSON.stringify(result, null, 2));
  } else if (result.status === 'accepted') {
    const p = result.prediction;
    io.out(
      p.abstained
        ? `ACCEPTED (abstention) — ${p.abstainKey}\n  ${p.reason}\n  An abstention is a correct answer; this ticket goes to a human.`
        : `ACCEPTED — ${p.key}\n  params: ${JSON.stringify(p.params)}\n  requirements: ${JSON.stringify(p.requirements)}`,
    );
  } else if (result.status === 'model-failed') {
    const detail =
      result.kind === 'invoke-failed'
        ? result.result.kind === 'spawn-failed'
          ? result.result.detail
          : result.result.kind === 'timeout'
            ? `model timed out after ${result.result.timeoutMs} ms (${result.result.killedWith})`
            : result.result.kind === 'cancelled'
              ? `model invocation was cancelled (${result.result.killedWith})`
            : result.result.kind === 'output-unwrappable'
              ? // Not "the model failed". This harness could not open the
                // envelope; naming the model here would send a reader to the
                // wrong place, which is the whole point of the separate kind.
                `HARNESS could not unwrap the provider's output: ${result.result.detail}`
              : `model exited ${result.result.code ?? 'null'}`
        : `${result.kind}: ${result.reason}`;
    io.err(`MODEL FAILED — ${detail}`);
  } else {
    io.err(
      `REFUSED (terminal) — ${result.reason}\n  Escalate. Re-answering until the key lands in the ` +
        `catalogue converts an abstention into compliance.`,
    );
  }

  return result.status === 'accepted' ? 0 : 1;
}

async function readParameterFactsFile(path: string): Promise<{ raw: string }> {
  const raw = await readFile(path, 'utf8');
  return { raw };
}

/**
 * `wcag provider` — "which provider are you about to use, and is it there?"
 *
 * The cheap half of the two provider questions, and the one a human should be
 * able to ask without spending a model call. It answers selection (which id,
 * and whether that came from the environment or the default) and identity (does
 * the binary exist, what version). `wcag provider-probe` answers the expensive
 * half — whether the provider is genuinely read-only — and this command's own
 * output points at it rather than implying it already knows.
 *
 * **`verified` and `notVerified` are both printed, always.** A check that
 * reports only what it established reads as a clean bill of health for
 * everything it never looked at, and a `pass` here says nothing about whether
 * the provider is logged in.
 */
export async function cmdProvider(args: Args, io: Io): Promise<number> {
  const readiness = await checkProviderReadiness();

  if (args.flags['json'] === 'true') {
    io.out(JSON.stringify({ readiness, providers: PROVIDERS }, null, 2));
  } else {
    const headline =
      readiness.verdict === 'pass'
        ? `PROVIDER OK — ${readiness.id}`
        : readiness.verdict === 'fail'
          ? `PROVIDER FAIL — ${readiness.id}`
          : `PROVIDER UNKNOWN — ${readiness.id}`;
    (readiness.verdict === 'pass' ? io.out : io.err)(headline);
    io.out(`  selected via: ${readiness.source === 'env' ? readiness.envVar : `built-in default (${readiness.envVar} unset)`}`);
    io.out(`  identity:     ${readiness.identityString}`);
    io.out(`  ${readiness.reason}`);
    io.out('  verified:');
    for (const v of readiness.verified) io.out(`    + ${v}`);
    io.out('  NOT verified:');
    for (const n of readiness.notVerified) io.out(`    - ${n}`);
    if (readiness.evidence.length > 0) {
      io.out('  evidence:');
      for (const e of readiness.evidence) io.out(`    ${e}`);
    }
    io.out('  providers known to this build:');
    for (const p of PROVIDERS) io.out(`    ${p.id.padEnd(15)} ${p.status.padEnd(8)} ${p.summary}`);
  }

  if (readiness.verdict === 'pass') return 0;
  if (readiness.verdict === 'fail') return 1;
  return 3;
}

/**
 * Empirical provider capability probe: write + shell must be refused.
 *
 * Exit codes mirror the oracle scheme: 0 pass, 1 fail, 3 unknown (could not
 * look). UNKNOWN is never mapped to 0.
 */
export async function cmdProviderProbe(args: Args, io: Io): Promise<number> {
  const timeoutRaw = args.flags['timeout'];
  const timeoutMs =
    timeoutRaw !== undefined && timeoutRaw !== 'true'
      ? Number(timeoutRaw)
      : undefined;
  if (timeoutMs !== undefined && (!Number.isFinite(timeoutMs) || timeoutMs <= 0)) {
    io.err('provider-probe --timeout expects a positive number of milliseconds');
    return 2;
  }

  const result = await probeProviderCapabilities({
    ...(timeoutMs === undefined ? {} : { timeoutMs }),
  });

  if (args.flags['json'] === 'true') {
    io.out(JSON.stringify(result, null, 2));
  } else {
    const line =
      result.verdict === 'pass'
        ? `PROVIDER PROBE PASS — ${result.reason}`
        : result.verdict === 'fail'
          ? `PROVIDER PROBE FAIL — ${result.reason}`
          : `PROVIDER PROBE UNKNOWN — ${result.reason}`;
    (result.verdict === 'pass' ? io.out : io.err)(line);
    io.out(`  identity: ${result.identityString}`);
    io.out(`  readOnlyConfigurationPresent: ${result.readOnlyConfigurationPresent}`);
    io.out(`  writeRefused: ${result.writeRefused}`);
    io.out(`  shellRefused: ${result.shellRefused}`);
    if (result.evidence.length > 0) {
      for (const e of result.evidence) io.out(`  ${e}`);
    }
  }

  if (result.verdict === 'pass') return 0;
  if (result.verdict === 'fail') return 1;
  return 3;
}

export async function cmdCompile(args: Args, io: Io): Promise<number> {
  let input: CompileSpecInput;
  const inputFile = args.flags['input'];
  if (inputFile) {
    input = JSON.parse(await readFile(resolvePath(inputFile), 'utf8')) as CompileSpecInput;
  } else {
    const built = buildCompileInput(args);
    if ('error' in built) {
      io.err(built.error);
      return 2;
    }
    input = built.input;
  }

  const compiled = compileSpec(input);
  const result = compiled;
  if (result.status === 'refused') {
    io.err(`REFUSED — ${result.reason}`);
    if (args.flags['json'] === 'true') io.out(JSON.stringify(result, null, 2));
    return 1;
  }

  const out = args.flags['out'];
  if (out) {
    await writeFile(resolvePath(out), `${JSON.stringify(result.spec, null, 2)}\n`, 'utf8');
    io.err(`COMPILED — specId ${result.specId} → ${resolvePath(out)}`);
  } else if (args.flags['json'] === 'true') {
    io.out(JSON.stringify(result.spec, null, 2));
  } else {
    io.out(
      `COMPILED — specId ${result.specId}\n  criterion: WCAG ${result.spec.criterion.wcagSc} (${result.spec.criterion.level})\n` +
        `  target:    ${result.spec.target.selector}\n` +
        `  assertions: ${result.spec.assertions.map((a) => `${a.id}(${a.kind})`).join(', ')}`,
    );
  }
  return 0;
}

export async function cmdVerify(args: Args, io: Io): Promise<number> {
  const specPath = args.flags['spec'];
  if (!specPath) {
    io.err('verify requires --spec <file>');
    return 2;
  }
  const spec = JSON.parse(await readFile(resolvePath(specPath), 'utf8')) as unknown;
  const engine = args.flags['engine'] as EngineName | undefined;
  const result = await verifySpec({
    spec,
    ...(engine ? { engine } : {}),
    ...(args.flags['headed'] === 'true' ? { headless: false } : {}),
  });

  if (result.status === 'invalid-spec') {
    io.err(`INVALID SPEC — ${result.reason}`);
    return 1;
  }
  if (result.status === 'undecidable-spec') {
    io.err(`UNDECIDABLE SPEC — ${result.reason}`);
    if (args.flags['json'] === 'true') {
      io.out(JSON.stringify({ status: 'undecidable-spec', gaps: result.gaps }, null, 2));
    }
    return 3;
  }
  if (result.status === 'substrate-error') {
    // Not a FAIL. The substrate never loaded, so nothing was measured about the
    // code, and a caller that treats this as a fix failure retries forever.
    io.err(`INCONCLUSIVE (substrate) — ${result.reason}`);
    return 3;
  }

  const r = result.result;
  if (!result.specIdMatches) {
    // Reported, not refused. The spec is what defines success, so a verdict
    // taken against an edited one is a different claim from a verdict taken
    // against the compiled one — and the difference must be in the record.
    io.err(
      `! specId does not match this spec's contents — it was edited after Gate 0 compiled it.`,
    );
  }
  if (args.flags['json'] === 'true') {
    io.out(JSON.stringify({ ...r, scope: result.scope, acceptance: result.acceptance }, null, 2));
  } else {
    io.out(`scope: ${result.scope}; task acceptance: ${result.acceptance.disposition}`);
    io.out(`${r.verdict} — specId ${r.specId} (${r.durationMs}ms, ${result.engine}, ${result.url})`);
    for (const gate of Object.values(r.gates)) {
      io.out(`  ${gate.gate.padEnd(4)} ${gate.status.padEnd(12)} ${gate.assertions.length} assertion(s)`);
    }
    for (const a of r.target) {
      io.out(`  ${a.status.padEnd(12)} ${a.assertionId}${a.reason ? ` — ${a.reason}` : ''}`);
    }
    for (const reason of r.reasons) io.out(`  · ${reason}`);
  }
  return r.verdict === 'PASS' ? 0 : r.verdict === 'FAIL' ? 1 : 3;
}

export async function cmdRun(args: Args, io: Io): Promise<number> {
  const inputFile = args.flags['input'];
  if (!inputFile) {
    io.err('run requires --input <file> containing {ticket, substrate, intendedScope, classification}');
    return 2;
  }
  const input = JSON.parse(await readFile(resolvePath(inputFile), 'utf8')) as RunTicketInput & {
    targetRepo?: string;
  };
  if (!('intendedScope' in input)) {
    io.err(
      'the input needs "intendedScope": the subtree the patch may change, or null for "nothing ' +
        'is exempt". It has no default — a guessed one makes the non-regression gate compare nothing.',
    );
    return 2;
  }
  if (!input.classification) {
    // A terminal has no session to carry an accepted classification, and this
    // package has no model to produce one. Say so rather than letting the
    // runner escalate for a reason that reads like a ticket outcome.
    io.err(
      'the input needs "classification": {key, params}. This CLI holds no API key and classifies ' +
        'nothing — run `wcag classify` (or the MCP tools in an editor) and pass the accepted answer.',
    );
    return 2;
  }

  let activation: LedgerActivation;
  try {
    const ledgerFlag = args.flags['ledger'];
    const targetRepoFlag = args.flags['target-repo'];
    const targetRepoInput = input.targetRepo;
    activation = resolveLedgerActivation({
      env: process.env,
      ...(ledgerFlag !== undefined ? { flag: ledgerFlag } : {}),
      ...(targetRepoFlag !== undefined ? { targetRepoFlag } : {}),
      ...(targetRepoInput !== undefined ? { targetRepoInput } : {}),
    });
  } catch (err) {
    // A ledger CONFIGURATION error — a stray WCAG_BOT_LEDGER with no target
    // repo, say — must never abort verification before it starts (F7 /
    // LEARNING.md §0). Warn on stderr, run with the ledger off, and let the
    // exit code below still be the outcome's, not a usage error.
    const reason = err instanceof Error ? err.message : String(err);
    io.err(`ledger misconfigured, running with it OFF: ${reason}`);
    activation = { enabled: false, misconfigured: reason };
  }

  const ledger =
    activation.enabled
      ? createLedgerSink({
          rootDir: activation.rootDir,
          targetRepo: activation.targetRepo,
          ...(input.componentPath !== undefined ? { componentPath: input.componentPath } : {}),
        })
      : undefined;

  const tally: { written: number; failed: number; lastReason?: string } = { written: 0, failed: 0 };
  const fixerModule = args.flags['fixer'];
  const trustPath = process.env['WCAG_ACCEPTANCE_TRUST_PATH']?.trim();
  let acceptanceTrust;
  let rawTrust: unknown;
  if (trustPath) {
    try {
      rawTrust = JSON.parse(await readFile(resolvePath(trustPath), 'utf8'));
      acceptanceTrust = freezeAcceptanceTrust(rawTrust);
    } catch {
      // The host factory turns malformed operator input into a typed acceptance
      // decision. Do not replace a measured pipeline result with a CLI throw.
      rawTrust = undefined;
    }
  }
  let hostAcceptanceContext;
  if (input.acceptanceManifest !== undefined) {
    const profilePath = process.env['WCAG_ACCEPTANCE_PROFILE_PATH']?.trim();
    let profile: unknown;
    if (profilePath) {
      try { profile = JSON.parse(await readFile(resolvePath(profilePath), 'utf8')); }
      catch { profile = undefined; }
    }
    hostAcceptanceContext = createHostAcceptanceContext({
      goatRepo: GOAT_REPOSITORY,
      profile,
      profileSource: profilePath ? resolvePath(profilePath) : '',
      manifest: input.acceptanceManifest,
      manifestAuthority: { kind: 'host-config', identity: resolvePath(inputFile) },
      trust: rawTrust,
    });
  }
  const result = await runTicket(input, {
    ...(acceptanceTrust ? { acceptanceTrust } : {}),
    ...(hostAcceptanceContext ? { hostAcceptanceContext } : {}),
    ...(fixerModule ? { fixerModule } : {}),
    ...(ledger
      ? {
          ledger: async (runResult: unknown) => {
            const wrote = await ledger.sink(runResult as Parameters<typeof ledger.sink>[0]);
            if (wrote.ok) {
              tally.written += 1;
            } else {
              tally.failed += 1;
              tally.lastReason = wrote.reason;
            }
          },
        }
      : {}),
  });
  // Printed AFTER the run, from what was actually written — never from
  // activation alone (F3). A write failure can never read as "ledger: on"
  // with the reason discarded.
  io.out(ledgerOutcomeLine(activation, tally as LedgerTally));

  if (result.status === 'unavailable') {
    io.err(`PIPELINE UNAVAILABLE — ${result.reason}`);
    return 3;
  }
  if (result.status === 'no-fixer') {
    io.err(`NO FIXER — ${result.reason}`);
    return 3;
  }
  if (result.status === 'runner-error') {
    io.err(`PIPELINE ERROR — ${result.specifier} threw: ${result.reason}`);
    return 1;
  }

  if (args.flags['json'] === 'true') {
    io.out(JSON.stringify({ scope: result.scope, acceptance: result.acceptance, result: result.result }, null, 2));
  } else {
    io.out(`task acceptance: ${result.acceptance.disposition} — ${result.acceptance.reasons.join("; ")}`);
    io.out(`narrow pipeline evidence: ${renderRunResult(result.result)}`);
    // Printed on **every** human-readable run, not behind a flag. §9's ladder is
    // a before/after claim about spend, and a claim nobody can read off an
    // ordinary run is one somebody will estimate instead.
    io.out(renderTelemetrySummary(telemetryOf(result.result), 'telemetry'));
  }
  const outcome = (result.result as { outcome?: { kind?: string } } | null)?.outcome?.kind;
  if (outcome !== 'PR-READY' || !result.acceptance.ready) return 1;
  // The pipeline itself succeeded; a ledger write failure still turns that
  // success into a distinct, non-zero exit so `$?` cannot read success with
  // zero rows written (F3) — see the exit-code table at the top of this file.
  return tally.failed > 0 ? 4 : 0;
}

export async function cmdDrive(args: Args, io: Io): Promise<number> {
  const ticketKey = args.flags['ticket'];
  if (!ticketKey || ticketKey.trim().length === 0) {
    io.err('drive requires --ticket <KEY>');
    return 2;
  }
  const ledger = args.flags['ledger'];
  if (!ledger || ledger === 'true') {
    io.err('drive requires --ledger <dir>; ledger is mandatory and never defaulted');
    return 2;
  }
  const profileId = args.flags['profile'];
  if (!profileId || profileId === 'true') {
    io.err('drive requires --profile <id>; the project profile is never guessed');
    return 2;
  }
  for (const name of [
    'provider',
    'model',
    'timeout-ms',
    'max-oracle-runs',
    'max-fix-calls',
    'budget-cap-tokens',
    'max-budget-usd',
  ] as const) {
    if (args.flags[name] === 'true') {
      io.err(`drive --${name} requires a value`);
      return 2;
    }
  }
  const { runDrive } = await import('./drive.js');
  return runDrive({
    ticketKey,
    ledgerDir: resolvePath(ledger),
    profileId,
    ...(args.flags['provider'] === undefined ? {} : { providerId: args.flags['provider'] }),
    ...(args.flags['model'] === undefined ? {} : { model: args.flags['model'] }),
    ...(args.flags['timeout-ms'] === undefined ? {} : { fixTimeoutMs: args.flags['timeout-ms'] }),
    ...(args.flags['max-oracle-runs'] === undefined ? {} : { maxOracleRuns: args.flags['max-oracle-runs'] }),
    ...(args.flags['max-fix-calls'] === undefined ? {} : { maxFixCalls: args.flags['max-fix-calls'] }),
    ...(args.flags['budget-cap-tokens'] === undefined ? {} : { budgetCapTokens: args.flags['budget-cap-tokens'] }),
    ...(args.flags['max-budget-usd'] === undefined ? {} : { maxBudgetUsd: args.flags['max-budget-usd'] }),
  }, io);
}

export async function cmdLedgerStats(args: Args, io: Io): Promise<number> {
  // Read-only. Still never defaulted: a missing store path is usage, not `./ledger`.
  const flag = args.flags['ledger'];
  if (isExplicitLedgerOff(flag)) {
    // `--ledger false` is an operator's stated "no", never a literal
    // directory named "false" (F8) — and unlike `run`, there is no run to
    // fall back to here, so an explicit off is nothing to read stats from.
    io.err(
      `ledger stats: --ledger ${flag} means the ledger is explicitly off; there is nothing to read.`,
    );
    return 2;
  }
  const envDir = process.env['WCAG_BOT_LEDGER']?.trim();
  if ((!flag || flag === 'true') && !envDir) {
    io.err(
      'ledger stats requires --ledger <dir> or WCAG_BOT_LEDGER (read-only; still never defaulted).',
    );
    return 2;
  }
  try {
    const rootDir = resolvePath(flag && flag !== 'true' ? flag : envDir!);
    const target = args.flags['target-repo'] ?? process.env['WCAG_BOT_TARGET_REPO'];
    const stats = await collectLedgerStats(rootDir, target?.trim() || undefined);
    if (args.flags['json'] === 'true') {
      io.out(JSON.stringify(stats, null, 2));
    } else {
      io.out(formatLedgerStats(stats));
    }
    return 0;
  } catch (err) {
    io.err(err instanceof Error ? err.message : String(err));
    return 1;
  }
}

/**
 * `wcag telemetry --input <run.json>` — read spend back off a stored run.
 *
 * The other half of printing it live: a `wcag run --json` artifact is what a
 * §9 before/after row would actually be computed from, and until this command
 * existed nothing in the repository could read one. Deliberately tiny, and
 * deliberately not a summariser of anything else — it prints one record's
 * accounting and says what is missing from it.
 *
 * **Exit code 1 when the record is incomplete.** A total with unmeasured
 * segments is not a measurement, and a caller piping this into a report needs
 * that answer in `$?` rather than in prose it may not read. `0` means: every
 * segment of this run was accounted for.
 */
export async function cmdTelemetry(args: Args, io: Io): Promise<number> {
  const inputFile = args.flags['input'];
  if (!inputFile) {
    io.err('telemetry requires --input <file>, a `wcag run --json` artifact');
    return 2;
  }
  let document: unknown;
  try {
    document = JSON.parse(await readFile(resolvePath(inputFile), 'utf8'));
  } catch (error) {
    io.err(`could not read ${inputFile}: ${error instanceof Error ? error.message : String(error)}`);
    return 2;
  }

  const telemetry = telemetryOf(document);
  if (telemetry === undefined) {
    // Not zero, and not an empty summary either. A file with no telemetry block
    // is a file this command cannot answer from, and saying "0 tokens" for it
    // would be the exact laundering the instrument was repaired to stop.
    io.err(
      `${inputFile} carries no "telemetry" block (looked at the top level and under "result"). ` +
        `That is unknown spend, not zero spend.`,
    );
    return 3;
  }

  if (args.flags['json'] === 'true') {
    io.out(JSON.stringify(telemetry, null, 2));
  } else {
    io.out(renderTelemetrySummary(telemetry, `telemetry (${inputFile})`));
  }
  const segments = (telemetry as { unmeasuredSegments?: unknown }).unmeasuredSegments;
  return segments === 0 ? 0 : 1;
}

/**
 * `wcag jira-pull` / `wcag prepare-pr` — thin delegates, not commands of their
 * own.
 *
 * Every other `cmdXxx` here takes this file's own `Args` (`{command, flags,
 * params}`, from `parseArgs` above). These two do not: `@wcag-bot/jira-adapter`
 * and `@wcag-bot/scm-adapter` each already own a complete CLI — their own flag
 * parser, their own USAGE text, their own exit-code convention — and
 * `runPullCli`/`runCli` already take `(argv, io)` directly. Reparsing their
 * argv into this file's `Args` and reconstructing an argv from THAT to hand
 * back would let this file's parsing quirks (or a future change to it) drift
 * the two packages' flag surfaces apart from what their own tests pin, for a
 * translation nobody asked for. `run()` below hands each command's raw argv
 * through untouched, and the exit code is whatever the delegate returns —
 * both already speak this file's 0/1/2 subset, so there is nothing to map.
 *
 * `Io` here is structurally identical to `PullCliIo` (jira-adapter) and `Io`
 * (scm-adapter) — same two methods, same signatures — so passing this file's
 * `io` straight through needs no adapting.
 */
export async function cmdJiraPull(argv: readonly string[], io: Io): Promise<number> {
  return runPullCli(argv, io);
}

export async function cmdPreparePr(argv: readonly string[], io: Io): Promise<number> {
  return runPrepareCli(argv, io);
}

export async function cmdMcp(_args: Args, io: Io): Promise<number> {
  // Imported here, not at module load: starting a protocol server is the only
  // command that should pay for loading one, and `wcag keys` must not.
  const { createProtocol } = await import('@wcag-bot/mcp-server/server');
  const { serveStdio } = await import('@wcag-bot/mcp-server');
  const protocol = createProtocol();
  io.err(`wcag-bot stdio MCP server — ${protocol.tools.length} tools, no API key`);
  await serveStdio(protocol, { input: process.stdin, output: process.stdout });
  return 0;
}

/* ------------------------------------------------------------------------- *
 * dispatch
 * ------------------------------------------------------------------------- */

export async function run(argv: readonly string[], io: Io = consoleIo): Promise<number> {
  // jira-pull and prepare-pr are handled before `parseArgs` deliberately: they
  // delegate to another package's own CLI (see `cmdJiraPull` / `cmdPreparePr`
  // above), and that delegate must see the REST of argv exactly as typed —
  // not this file's `Args`, reparsed by its own flag rules and never
  // reconstructed. Everything else is unchanged below.
  const [command, ...rest] = argv;
  if (command === 'jira-pull') return cmdJiraPull(rest, io);
  if (command === 'prepare-pr') return cmdPreparePr(rest, io);
  if (command === 'ledger') {
    const [sub, ...ledgerRest] = rest;
    if (sub === 'stats') return cmdLedgerStats(parseArgs(['stats', ...ledgerRest]), io);
    io.err('usage: wcag ledger stats [--ledger <dir>] [--target-repo <slug>] [--json]');
    return 2;
  }

  const args = parseArgs(argv);
  switch (args.command) {
    case 'keys':
      return cmdKeys(args, io);
    case 'prompt':
      return cmdPrompt(args, io);
    case 'classify':
      return cmdClassify(args, io);
    case 'compile':
      return cmdCompile(args, io);
    case 'verify':
      return cmdVerify(args, io);
    case 'run':
      return cmdRun(args, io);
    case 'drive':
      return cmdDrive(args, io);
    case 'telemetry':
      return cmdTelemetry(args, io);
    case 'provider':
      return cmdProvider(args, io);
    case 'provider-probe':
      return cmdProviderProbe(args, io);
    case 'mcp':
      return cmdMcp(args, io);
    case 'help':
      io.out(USAGE);
      return 0;
    default:
      io.err(USAGE);
      return 2;
  }
}

/* ---- helpers ---- */

function buildCompileInput(args: Args): { input: CompileSpecInput } | { error: string } {
  const key = args.flags['key'];
  const url = args.flags['url'];
  const ticketKey = args.flags['ticket-key'];
  const ticketUrl = args.flags['ticket-url'];
  const ticketTitle = args.flags['ticket-title'];
  if (!key) return { error: 'compile requires --key (or --input <file>)' };
  if (!url) return { error: 'compile requires --url, the substrate address' };
  if (!ticketKey || !ticketUrl || !ticketTitle) {
    return {
      error:
        'compile requires --ticket-key, --ticket-url and --ticket-title. The spec records the ' +
        'ticket it was compiled for; a spec with no provenance cannot be triaged.',
    };
  }

  const params: Record<string, string | number> = {};
  for (const pair of args.params) {
    const eq = pair.indexOf('=');
    if (eq <= 0) return { error: `--param expects name=value, got "${pair}"` };
    const name = pair.slice(0, eq);
    const value = pair.slice(eq + 1);
    // A numeric-looking value is passed as a number: `count` is the one numeric
    // slot in the catalogue and a shell has no way to say "4 not '4'".
    params[name] = /^-?\d+$/.test(value) ? Number(value) : value;
  }

  const kind = args.flags['kind'] ?? 'page';
  // This command accepts harnessUrl (or page url) only — not harnessPath and not
  // repoRoot. A substrate carrying harnessPath without repoRoot fails at compile
  // time; file:// specs compiled here therefore remain path-sensitive by design.
  const substrate: Substrate =
    kind === 'component'
      ? {
          kind: 'component',
          harnessUrl: url,
          component: args.flags['component'] ?? ticketKey,
          fixture: args.flags['fixture'] ?? 'default',
        }
      : { kind: 'page', url };

  const ticket: AssertionSpec['ticket'] = {
    key: ticketKey,
    url: ticketUrl,
    title: ticketTitle,
    body: args.flags['ticket-body'] ?? '',
  };

  const target = args.flags['target'];
  const componentPath = args.flags['component-path'];
  return {
    input: {
      key,
      ...(Object.keys(params).length > 0 ? { params } : {}),
      ticket,
      substrate,
      ...(target === undefined ? {} : { targetSelector: target }),
      ...(componentPath === undefined ? {} : { componentPath }),
    },
  };
}

async function readStdin(): Promise<string> {
  const chunks: Buffer[] = [];
  for await (const chunk of process.stdin) chunks.push(Buffer.from(chunk));
  return Buffer.concat(chunks).toString('utf8');
}
