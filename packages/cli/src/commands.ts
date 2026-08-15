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
import { resolve as resolvePath } from 'node:path';
import {
  CLASSIFIER_PROMPT,
  buildClassificationRequest,
  MAX_ATTEMPTS,
} from '@wcag-bot/inference';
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
import type { AssertionSpec, Substrate } from '@wcag-bot/assertion-spec';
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
      The 33-key namespace: 23 act:*, 7 pattern:*, 3 abstain:*.

  wcag prompt [--ticket <file>]
      Print the classifier prompt — the exact text the MCP tool hands to the
      host's model. With --ticket, append that ticket, fenced as untrusted data.

  wcag classify --ticket-key <id> --answer <file|-> [--ticket <file>] [--json]
      Validate one classifier answer server-side, with the real retry budget
      (${MAX_ATTEMPTS} attempts, and only an unreadable envelope buys the second).
      An abstain:* answer is ACCEPTED — it is a correct answer, not a failure.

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

  wcag ledger stats [--ledger <dir>] [--target-repo <slug>] [--json]
      Read-only counts by ruleKey / outcome / provenance. Same activation as run.

  wcag jira-pull --fixtures <dir> --key <ISSUE> --base-url <url> [--out <file>]
      Fetch one Jira issue from a fixtures directory (no network) and emit a
      runner-ready {ticket, rawRef} fragment — the "ticket" part of a
      RunTicketInput for wcag run. Thin delegate to @wcag-bot/jira-adapter's
      own runPullCli; its flags, not this file's. Exit codes 0/1/2 only — this
      adapter has no INCONCLUSIVE-shaped outcome.

  wcag prepare-pr --outcome <file> --repo <dir> --out <file> [--publish]
                  [--base-ref <ref>] [--remote <name>] [--base <branch>]
      Turn a PR-READY outcome (wrap wcag run --json's result as
      {outcome, ticket: {key, title?, url?, wcagSc?}}) into a branch + commit +
      local PR markdown artifact. --publish additionally pushes and opens a
      draft PR (never non-draft). Thin delegate to @wcag-bot/scm-adapter's own
      runCli; its flags, not this file's. Exit codes 0/1/2 only.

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
  const answerPath = args.flags['answer'];
  if (!ticketKey || !answerPath) {
    io.err('classify requires --ticket-key and --answer <file|->');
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
        : `ACCEPTED — ${p.key}\n  params: ${JSON.stringify(p.params)}`,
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

  const result = compileSpec(input);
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
    io.out(JSON.stringify(r, null, 2));
  } else {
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
  const result = await runTicket(input, {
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
    io.out(JSON.stringify(result.result, null, 2));
  } else {
    io.out(renderRunResult(result.result));
  }
  const outcome = (result.result as { outcome?: { kind?: string } } | null)?.outcome?.kind;
  if (outcome !== 'PR-READY') return 1;
  // The pipeline itself succeeded; a ledger write failure still turns that
  // success into a distinct, non-zero exit so `$?` cannot read success with
  // zero rows written (F3) — see the exit-code table at the top of this file.
  return tally.failed > 0 ? 4 : 0;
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
