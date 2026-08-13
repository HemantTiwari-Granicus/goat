/**
 * `wcag-prepare-pr` — the standalone runnable. No edits to `packages/cli`
 * (that package is owned elsewhere in this parallel build): this is its own
 * small binary, `packages/scm-adapter/dist/bin/prepare-pr.js`.
 *
 * Reads a JSON envelope naming a `RunResult.outcome` plus the ticket metadata
 * the outcome itself cannot carry (`types.ts` explains the gap), renders a PR,
 * commits it to a branch in `--repo`, and always writes the local markdown
 * artifact. `--publish` additionally pushes and opens a draft PR.
 *
 * ## Exit codes
 *
 * Three, not `packages/cli`'s four (`packages/cli/src/commands.ts`) — this
 * tool has no INCONCLUSIVE-shaped middle state, so it keeps that scheme's 0/1/2
 * and drops its 3:
 *
 *   0  the operation completed: branch created, artifact written (and
 *      published, if asked)
 *   1  a definite negative outcome the caller should act on — the outcome was
 *      not PR-READY, a git precondition failed, or `--publish` was requested
 *      and refused
 *   2  the command was used wrongly — a missing flag, unreadable/malformed
 *      `--outcome` file
 */
import { readFile } from 'node:fs/promises';
import { resolve as resolvePath } from 'node:path';
import { createFixBranch } from './git.js';
import { git } from './git-exec.js';
import { realRunProcess } from './process.js';
import { publishDraft } from './publish.js';
import { classifyProvenance } from './provenance.js';
import { preparePullRequest, scopeFromEvidence } from './render.js';
import { writePrArtifact } from './artifact.js';
import { ScmAdapterError } from './errors.js';
import type { Outcome, PrReady, TicketMeta } from './types.js';

export interface Io {
  out(text: string): void;
  err(text: string): void;
}

export const consoleIo: Io = {
  out: (t) => process.stdout.write(t.endsWith('\n') ? t : `${t}\n`),
  err: (t) => process.stderr.write(t.endsWith('\n') ? t : `${t}\n`),
};

export const USAGE = `wcag-prepare-pr — render a PR-READY outcome into a branch + commit + PR artifact

  wcag-prepare-pr --outcome <file> --repo <dir> --out <file> [--publish]
                  [--base-ref <ref>] [--remote <name>] [--base <branch>]

  --outcome <file>   JSON: { "outcome": RunResult.outcome, "ticket": {"key", "title"?, "url"?, "wcagSc"?}, "baseRef"? }
  --repo <dir>       the already-patched git work tree to branch and commit in
  --out <file>       where to write the local, deterministic PR markdown artifact (always written)
  --publish          opt-in: push the branch and 'gh pr create --draft' (never the default; never non-draft)
  --base-ref <ref>   what to branch from — defaults to --repo's current HEAD, printed either way
  --remote <name>    remote to push to when --publish is set — defaults to 'origin'
  --base <branch>    'gh pr create --base' when --publish is set — omitted lets gh infer the default branch
`;

class CliUsageError extends Error {}

interface CliArgs {
  readonly outcome?: string;
  readonly repo?: string;
  readonly out?: string;
  readonly publish: boolean;
  readonly baseRef?: string;
  readonly remote?: string;
  readonly base?: string;
}

export function parseArgs(argv: readonly string[]): CliArgs {
  const flags: Record<string, string | true> = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i] ?? '';
    if (!a.startsWith('--')) continue;
    const name = a.slice(2);
    if (name === 'publish') {
      flags['publish'] = true;
      continue;
    }
    const next = argv[i + 1];
    if (next === undefined || next.startsWith('--')) {
      flags[name] = true;
    } else {
      flags[name] = next;
      i++;
    }
  }
  const str = (name: string): string | undefined => (typeof flags[name] === 'string' ? (flags[name] as string) : undefined);
  const outcome = str('outcome');
  const repo = str('repo');
  const out = str('out');
  const baseRef = str('base-ref');
  const remote = str('remote');
  const base = str('base');
  // `exactOptionalPropertyTypes` means an optional field must be OMITTED, not
  // set to `undefined` — so each is spread in only when present, matching the
  // pattern the rest of this codebase already uses (e.g. `run.ts`'s
  // `...(targetSelector ? { targetSelector } : {})`).
  return {
    ...(outcome !== undefined ? { outcome } : {}),
    ...(repo !== undefined ? { repo } : {}),
    ...(out !== undefined ? { out } : {}),
    publish: flags['publish'] === true,
    ...(baseRef !== undefined ? { baseRef } : {}),
    ...(remote !== undefined ? { remote } : {}),
    ...(base !== undefined ? { base } : {}),
  };
}

interface OutcomeFile {
  readonly outcome: Outcome;
  readonly ticket: TicketMeta;
  readonly baseRef?: string;
}

/**
 * `--outcome` crosses a trust boundary (a file on disk — REPO RULES applies
 * this to any such input, `@wcag-bot/assertion-spec`'s `parseSpec` is the
 * precedent), so it gets validated rather than cast. Deliberately shallow:
 * this checks the envelope's own shape (`outcome.kind`, `ticket.key`), not
 * every field of every `Outcome` variant — `preparePullRequest` is the real
 * validator for everything past that, and it throws a typed error already.
 */
function readOutcomeFile(raw: string, path: string): OutcomeFile {
  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch (err) {
    throw new CliUsageError(`${path} is not valid JSON: ${err instanceof Error ? err.message : String(err)}`);
  }
  if (typeof parsed !== 'object' || parsed === null) {
    throw new CliUsageError(`${path} must contain a JSON object with "outcome" and "ticket" fields`);
  }
  const obj = parsed as Record<string, unknown>;

  const outcome = obj['outcome'];
  if (
    typeof outcome !== 'object' ||
    outcome === null ||
    typeof (outcome as Record<string, unknown>)['kind'] !== 'string'
  ) {
    throw new CliUsageError(
      `${path}'s "outcome" field must be an object with a string "kind" — the shape ` +
        `runTicket()'s RunResult.outcome has.`,
    );
  }

  const ticketRaw = obj['ticket'];
  const key = typeof ticketRaw === 'object' && ticketRaw !== null ? (ticketRaw as Record<string, unknown>)['key'] : undefined;
  if (typeof key !== 'string' || key.trim() === '') {
    throw new CliUsageError(
      `${path}'s "ticket" field must be an object with a non-empty string "key" — the outcome alone ` +
        `does not carry the ticket's identity (see types.ts).`,
    );
  }
  const t = ticketRaw as Record<string, unknown>;
  const ticket: TicketMeta = {
    key,
    ...(typeof t['title'] === 'string' ? { title: t['title'] } : {}),
    ...(typeof t['url'] === 'string' ? { url: t['url'] } : {}),
    ...(typeof t['wcagSc'] === 'string' ? { wcagSc: t['wcagSc'] } : {}),
  };

  const baseRef = typeof obj['baseRef'] === 'string' ? obj['baseRef'] : undefined;
  return { outcome: outcome as Outcome, ticket, ...(baseRef ? { baseRef } : {}) };
}

/** `--repo`'s current HEAD, used as `baseRef` when neither the envelope nor `--base-ref` names one. */
async function resolveCurrentRef(repoDir: string): Promise<string> {
  const branch = await git(realRunProcess, repoDir, ['symbolic-ref', '--short', '-q', 'HEAD']);
  const name = branch.stdout.split(/\r?\n/)[0]?.trim();
  if (branch.code === 0 && name) return name;
  const sha = await git(realRunProcess, repoDir, ['rev-parse', 'HEAD']);
  const commit = sha.stdout.split(/\r?\n/)[0]?.trim();
  if (sha.code !== 0 || !commit) {
    throw new CliUsageError(
      `--base-ref was not given and ${repoDir}'s current HEAD could not be resolved ` +
        `(${sha.stderr.trim() || branch.stderr.trim() || 'git reported nothing'}). Pass --base-ref explicitly.`,
    );
  }
  return commit;
}

export async function runCli(argv: readonly string[], io: Io): Promise<number> {
  const args = parseArgs(argv);
  try {
    const missing = [
      !args.outcome && '--outcome <file>',
      !args.repo && '--repo <dir>',
      !args.out && '--out <file>',
    ].filter((x): x is string => Boolean(x));
    if (missing.length > 0) {
      io.err(USAGE);
      throw new CliUsageError(`missing required flag(s): ${missing.join(', ')}`);
    }
    const outcomePath = resolvePath(args.outcome as string);
    const repoDir = resolvePath(args.repo as string);
    const outPath = resolvePath(args.out as string);

    let raw: string;
    try {
      raw = await readFile(outcomePath, 'utf8');
    } catch (err) {
      // A bad --outcome path is a usage error (exit 2), not a runtime
      // surprise (exit 1) — the caller gave this tool an argument it could
      // not use, same as a missing flag.
      throw new CliUsageError(
        `could not read ${args.outcome as string}: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    const file = readOutcomeFile(raw, args.outcome as string);

    const outcome = file.outcome;
    let prepared;
    try {
      prepared = preparePullRequest(outcome, { ticket: file.ticket });
    } catch (err) {
      // A typed refusal (not PR-READY, a failed invariant) is a real, well-formed
      // answer — let the outer catch map it to exit 1. Anything else means the
      // JSON envelope's "outcome" was not actually a well-formed PrReady, which
      // readOutcomeFile only checks shallowly (it validates "kind", not every
      // nested field) — that is a usage error, not a business refusal.
      if (err instanceof ScmAdapterError) throw err;
      throw new CliUsageError(
        `${args.outcome}'s "outcome" is not a well-formed PR-READY outcome: ${err instanceof Error ? err.message : String(err)}`,
      );
    }
    if (outcome.kind !== 'PR-READY') {
      // preparePullRequest above throws OutcomeNotReadyError for every other
      // kind, so this branch is unreachable — asserted rather than cast past.
      throw new CliUsageError(`unreachable: outcome.kind is ${outcome.kind} after preparePullRequest succeeded`);
    }
    const ready: PrReady = outcome;

    const baseRef = file.baseRef ?? args.baseRef ?? (await resolveCurrentRef(repoDir));
    io.out(`base ref: ${baseRef}${file.baseRef ? ' (from --outcome)' : args.baseRef ? ' (from --base-ref)' : ` (repo's current HEAD)`}`);

    const branchResult = await createFixBranch(repoDir, {
      baseRef,
      branchName: prepared.branchName,
      files: ready.patch.files,
      commitMessage: prepared.commitMessage,
      scope: scopeFromEvidence(ready.scope),
    });
    const prev = branchResult.previousRef.kind === 'branch' ? branchResult.previousRef.name : `detached @ ${branchResult.previousRef.commit}`;
    io.out(
      `branched: ${branchResult.branch} @ ${branchResult.commit} — ${branchResult.filesCommitted.length} file(s) ` +
        `committed as ${branchResult.commitAuthor.name} <${branchResult.commitAuthor.email}> (repo was on ${prev})`,
    );
    for (const f of branchResult.filesCommitted) io.out(`  committed: ${f}`);

    const provenance = classifyProvenance(ready.patch);
    const artifact = await writePrArtifact(prepared, outPath, {
      ticket: file.ticket,
      compileKey: ready.compileKey,
      specId: ready.specId,
      provenance: provenance.raw ?? 'not recorded (treated as model-authored)',
    });
    io.out(`wrote local PR artifact: ${artifact.path} (${artifact.bytesWritten} bytes)`);

    if (args.publish) {
      const result = await publishDraft(repoDir, prepared, {
        publish: true,
        ...(args.remote ? { remote: args.remote } : {}),
        ...(args.base ? { base: args.base } : {}),
      });
      if (result.ok) {
        io.out(`published draft PR: ${result.prUrl}`);
      } else {
        io.err(`publish refused [${result.kind}]: ${result.reason}`);
        return 1;
      }
    } else {
      io.out('local artifact only — pass --publish to push the branch and open a draft PR');
    }

    return 0;
  } catch (err) {
    if (err instanceof CliUsageError) {
      io.err(err.message);
      return 2;
    }
    if (err instanceof ScmAdapterError) {
      io.err(`[${err.code}] ${err.message}`);
      return 1;
    }
    io.err(err instanceof Error ? (err.stack ?? err.message) : String(err));
    return 1;
  }
}
