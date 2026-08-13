#!/usr/bin/env node
/**
 * Full product loop on this machine: Jira fixture pull → classify → wcag run →
 * local PR artifact. Chains bins that already exist; invents nothing.
 *
 * Default classification is `--key act:97a4e1` (skip the live model) because
 * DMSMVR-4569 has a bounded codemod (`name-card-icon-buttons`) and that key is
 * what `eval/phase5/run.mjs` / `make-run-input.mjs` already pin for a PR-READY
 * path without a credential. Pass `--classify` to pipe the real host model
 * instead — never invoked by this script's authoring/verification path.
 *
 * Always regenerates the run input (see make-run-input.mjs): a stale input
 * points at an already-fixed staged file and the codemod refuses, handing the
 * ticket to cursor-agent for reasons that have nothing to do with this ticket.
 *
 * Usage:
 *   node eval/demo/full-loop.mjs
 *   node eval/demo/full-loop.mjs --key act:97a4e1
 *   node eval/demo/full-loop.mjs --classify
 */
import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const HERE = dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = resolve(HERE, '..', '..');

const TICKET_KEY = 'DMSMVR-4569';
const JIRA_BASE = 'https://jira.granicus.com';
const FIXTURES = join(REPO_ROOT, 'eval', 'phase1', 'tickets');
const DEFAULT_KEY = 'act:97a4e1';

const PULL_BIN = join(REPO_ROOT, 'packages', 'jira-adapter', 'dist', 'bin', 'pull.js');
const WCAG_CLI = join(REPO_ROOT, 'packages', 'cli', 'dist', 'cli.js');
const PREPARE_PR_BIN = join(REPO_ROOT, 'packages', 'scm-adapter', 'dist', 'bin', 'prepare-pr.js');
const MAKE_RUN_INPUT = join(HERE, 'make-run-input.mjs');
const FIXER_HREF = pathToFileURL(join(REPO_ROOT, 'packages', 'fix-agent', 'dist', 'loadable.js')).href;

const USAGE = `eval/demo/full-loop.mjs — pull → classify → run → local PR artifact

  node eval/demo/full-loop.mjs [--key <catalogue-key>] [--classify]

  --key <k>     Classification key baked into the run input (default: ${DEFAULT_KEY}).
                Default skips the live model on purpose: DMSMVR-4569 is solved by
                the name-card-icon-buttons codemod under act:97a4e1, so the demo
                reaches PR-READY without cursor-agent or a credential. Override
                only when you mean to drive a different catalogue key through the
                same substrate/codemod wiring make-run-input.mjs emits.

  --classify    Instead of --key, pipe:
                  wcag prompt --ticket <t>
                    | cursor-agent -p --output-format text
                    | wcag classify --ticket-key ${TICKET_KEY} --answer -
                Requires cursor-agent on PATH. Mutually exclusive with --key
                when --key is given explicitly; with bare --classify the default
                --key is ignored.

Exit: 0 only if every stage succeeded; otherwise the first failing stage's code.
Intermediate files live under a fresh os.tmpdir() directory (printed).
`;

/* ------------------------------------------------------------------------- */

function parseArgs(argv) {
  let key = DEFAULT_KEY;
  let keyExplicit = false;
  let classify = false;
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === '--help' || a === '-h') return { help: true };
    if (a === '--classify') {
      classify = true;
      continue;
    }
    if (a === '--key' || a.startsWith('--key=')) {
      const v = a.startsWith('--key=') ? a.slice('--key='.length) : argv[++i];
      if (!v || v.startsWith('--')) {
        process.stderr.write('full-loop: --key requires a catalogue key\n');
        process.exit(2);
      }
      key = v;
      keyExplicit = true;
      continue;
    }
    process.stderr.write(`full-loop: unknown argument: ${a}\n\n${USAGE}`);
    process.exit(2);
  }
  if (classify && keyExplicit) {
    process.stderr.write('full-loop: pass --classify or --key, not both\n');
    process.exit(2);
  }
  return { help: false, key, classify };
}

/**
 * @param {string} command
 * @param {readonly string[]} args
 * @param {{ cwd?: string, input?: string | Buffer }} [opts]
 * @returns {Promise<{ code: number, stdout: string, stderr: string }>}
 */
function runCapture(command, args, opts = {}) {
  return new Promise((resolvePromise, reject) => {
    const child = spawn(command, args, {
      shell: false,
      cwd: opts.cwd,
      stdio: ['pipe', 'pipe', 'pipe'],
      env: process.env,
    });
    let stdout = '';
    let stderr = '';
    child.stdout.setEncoding('utf8');
    child.stderr.setEncoding('utf8');
    child.stdout.on('data', (chunk) => {
      stdout += chunk;
    });
    child.stderr.on('data', (chunk) => {
      stderr += chunk;
    });
    child.on('error', reject);
    if (opts.input !== undefined) {
      child.stdin.end(opts.input);
    } else {
      child.stdin.end();
    }
    child.on('close', (code, signal) => {
      resolvePromise({
        code: code === null ? (signal ? 1 : 0) : code,
        stdout,
        stderr,
      });
    });
  });
}

/**
 * Pipe three processes without a shell: a | b | c. Captures c's stdout/stderr
 * and a non-zero from any stage.
 * @param {readonly { command: string, args: readonly string[] }[]} stages
 */
function runPipeline(stages) {
  return new Promise((resolvePromise, reject) => {
    if (stages.length === 0) {
      resolvePromise({ code: 0, stdout: '', stderr: '' });
      return;
    }
    /** @type {import('node:child_process').ChildProcess[]} */
    const kids = [];
    let stdout = '';
    let stderr = '';
    let settled = false;

    const fail = (err) => {
      if (settled) return;
      settled = true;
      for (const k of kids) k.kill('SIGTERM');
      reject(err);
    };

    for (let i = 0; i < stages.length; i++) {
      const stage = stages[i];
      const isFirst = i === 0;
      const isLast = i === stages.length - 1;
      const prev = kids[i - 1];
      const child = spawn(stage.command, stage.args, {
        shell: false,
        stdio: [isFirst ? 'ignore' : 'pipe', isLast ? 'pipe' : 'pipe', 'pipe'],
        env: process.env,
      });
      kids.push(child);
      child.on('error', fail);
      child.stderr.setEncoding('utf8');
      child.stderr.on('data', (chunk) => {
        stderr += chunk;
      });
      if (!isFirst && prev?.stdout) {
        prev.stdout.pipe(child.stdin);
        prev.stdout.on('error', fail);
        child.stdin.on('error', fail);
      }
      if (isLast) {
        child.stdout.setEncoding('utf8');
        child.stdout.on('data', (chunk) => {
          stdout += chunk;
        });
      }
    }

    let remaining = kids.length;
    /** @type {number[]} */
    const codes = [];
    for (let i = 0; i < kids.length; i++) {
      kids[i].on('close', (code, signal) => {
        codes[i] = code === null ? (signal ? 1 : 0) : code;
        remaining -= 1;
        if (remaining === 0 && !settled) {
          settled = true;
          const bad = codes.find((c) => c !== 0);
          resolvePromise({ code: bad === undefined ? 0 : bad, stdout, stderr, codes });
        }
      });
    }
  });
}

function progress(stage, index, total, code, ms, detail) {
  const label = stage.padEnd(12);
  const status = `exit=${code}`.padEnd(8);
  const timing = `${ms}ms`.padStart(7);
  process.stdout.write(`[${index}/${total}] ${label} ${status} ${timing}  ${detail}\n`);
}

async function git(cwd, args) {
  const full = ['-c', 'core.autocrlf=false', '-c', 'user.name=wcag-fix-bot', '-c', 'user.email=wcag-fix-bot@users.noreply.github.com', ...args];
  const r = await runCapture('git', full, { cwd });
  if (r.code !== 0) {
    const err = new Error(`git ${args.join(' ')} failed (${r.code}): ${r.stderr.trim() || r.stdout.trim()}`);
    err.code = r.code;
    throw err;
  }
  return r;
}

/**
 * prepare-pr needs a git work tree whose dirty paths are exactly the patch
 * files. make-run-input stages a plain directory — turn it into a nested repo
 * with the pristine fixture committed before wcag run dirties it.
 */
async function ensureStagedGitRepo(repoRoot, files) {
  const gitDir = join(repoRoot, '.git');
  if (existsSync(gitDir)) {
    await rm(gitDir, { recursive: true, force: true });
  }
  await git(repoRoot, ['init', '-q']);
  // Unborn HEAD cannot be a baseRef — empty commit first, then add the fixture.
  await git(repoRoot, ['commit', '--allow-empty', '-q', '-m', 'demo staged substrate (empty root)']);
  for (const f of files) {
    await git(repoRoot, ['add', '--', f]);
  }
  await git(repoRoot, ['commit', '-q', '-m', 'demo staged substrate (pristine fixture)']);
}

function parseAcceptedClassification(text) {
  const accepted = /ACCEPTED(?: \(abstention\))? — (\S+)/.exec(text);
  if (!accepted) {
    return null;
  }
  const key = accepted[1];
  const paramsMatch = /params:\s*(\{[\s\S]*\})/.exec(text);
  let params = {};
  if (paramsMatch) {
    try {
      params = JSON.parse(paramsMatch[1]);
    } catch {
      params = {};
    }
  }
  return { key, params };
}

async function main() {
  const args = parseArgs(process.argv.slice(2));
  if (args.help) {
    process.stdout.write(USAGE);
    process.exit(0);
  }

  for (const p of [PULL_BIN, WCAG_CLI, PREPARE_PR_BIN, MAKE_RUN_INPUT]) {
    if (!existsSync(p)) {
      process.stderr.write(`full-loop: missing ${p} — run pnpm build from the repo root first\n`);
      process.exit(2);
    }
  }

  const work = await mkdtemp(join(tmpdir(), 'wcag-full-loop-'));
  process.stdout.write(`work dir: ${work}\n`);

  const fragmentPath = join(work, 'ticket-fragment.json');
  const ticketTextPath = join(work, 'ticket.txt');
  const runInputPath = join(work, 'run-input.json');
  const runResultPath = join(work, 'run-result.json');
  const outcomePath = join(work, 'prepare-pr-outcome.json');
  const prPath = join(work, 'pr.md');

  const TOTAL = 4;
  /** @type {Record<string, unknown>} */
  const summary = {
    workDir: work,
    ticket: null,
    key: null,
    outcome: null,
    provenance: null,
    artifacts: {},
  };

  // --- 1. pull -------------------------------------------------------------
  {
    const t0 = Date.now();
    const r = await runCapture(process.execPath, [
      PULL_BIN,
      '--fixtures',
      FIXTURES,
      '--key',
      TICKET_KEY,
      '--base-url',
      JIRA_BASE,
      '--out',
      fragmentPath,
    ]);
    if (r.stderr) process.stderr.write(r.stderr.endsWith('\n') ? r.stderr : `${r.stderr}\n`);
    progress('pull', 1, TOTAL, r.code, Date.now() - t0, fragmentPath);
    if (r.code !== 0) {
      process.exit(r.code);
    }
    summary.artifacts.ticketFragment = fragmentPath;
  }

  const fragment = JSON.parse(await readFile(fragmentPath, 'utf8'));
  const ticket = fragment.ticket;
  summary.ticket = ticket.key;
  await writeFile(
    ticketTextPath,
    `${ticket.key}: ${ticket.title}\n\n${ticket.body}\n`,
    'utf8',
  );
  summary.artifacts.ticketText = ticketTextPath;

  // --- 2. classify ---------------------------------------------------------
  /** @type {{ key: string, params: Record<string, unknown> }} */
  let classification;
  {
    const t0 = Date.now();
    if (args.classify) {
      const r = await runPipeline([
        { command: process.execPath, args: [WCAG_CLI, 'prompt', '--ticket', ticketTextPath] },
        { command: 'cursor-agent', args: ['-p', '--output-format', 'text'] },
        {
          command: process.execPath,
          args: [WCAG_CLI, 'classify', '--ticket-key', TICKET_KEY, '--answer', '-'],
        },
      ]);
      if (r.stderr) process.stderr.write(r.stderr.endsWith('\n') ? r.stderr : `${r.stderr}\n`);
      const parsed = parseAcceptedClassification(r.stdout);
      progress(
        'classify',
        2,
        TOTAL,
        r.code,
        Date.now() - t0,
        parsed ? `key=${parsed.key} (via --classify)` : `classify failed — see stderr/stdout`,
      );
      if (r.stdout.trim()) process.stdout.write(r.stdout.endsWith('\n') ? r.stdout : `${r.stdout}\n`);
      if (r.code !== 0 || !parsed) {
        process.exit(r.code !== 0 ? r.code : 1);
      }
      classification = parsed;
    } else {
      classification = { key: args.key, params: {} };
      progress(
        'classify',
        2,
        TOTAL,
        0,
        Date.now() - t0,
        `key=${classification.key} (default --key; live model skipped — see --help)`,
      );
    }
    summary.key = classification.key;
    summary.artifacts.classification = classification;
  }

  // --- 3. make-run-input + git-init staged repo + wcag run -----------------
  /** @type {string} */
  let stagedRepoRoot;
  {
    const t0 = Date.now();
    const made = await runCapture(process.execPath, [MAKE_RUN_INPUT]);
    if (made.stderr) process.stderr.write(made.stderr.endsWith('\n') ? made.stderr : `${made.stderr}\n`);
    if (made.code !== 0) {
      progress('run', 3, TOTAL, made.code, Date.now() - t0, 'make-run-input failed');
      process.exit(made.code);
    }

    const runInput = JSON.parse(made.stdout);
    runInput.ticket = ticket;
    runInput.classification = classification;
    stagedRepoRoot = runInput.fixHint.repoRoot;
    const files = runInput.fixHint.files;
    if (typeof stagedRepoRoot !== 'string' || !Array.isArray(files)) {
      process.stderr.write('full-loop: make-run-input JSON missing fixHint.repoRoot / fixHint.files\n');
      process.exit(1);
    }

    try {
      await ensureStagedGitRepo(stagedRepoRoot, files);
    } catch (err) {
      const code = typeof err?.code === 'number' ? err.code : 1;
      progress('run', 3, TOTAL, code, Date.now() - t0, `git init of staged repo failed: ${err instanceof Error ? err.message : String(err)}`);
      process.exit(code);
    }

    await writeFile(runInputPath, `${JSON.stringify(runInput, null, 2)}\n`, 'utf8');
    summary.artifacts.runInput = runInputPath;
    summary.artifacts.stagedRepo = stagedRepoRoot;

    const ran = await runCapture(process.execPath, [
      WCAG_CLI,
      'run',
      '--input',
      runInputPath,
      '--fixer',
      FIXER_HREF,
      '--json',
    ]);
    if (ran.stderr) process.stderr.write(ran.stderr.endsWith('\n') ? ran.stderr : `${ran.stderr}\n`);
    await writeFile(runResultPath, ran.stdout, 'utf8');
    summary.artifacts.runResult = runResultPath;

    let outcomeKind = 'unreadable';
    let provenance = null;
    try {
      const result = JSON.parse(ran.stdout);
      outcomeKind = result?.outcome?.kind ?? 'unreadable';
      provenance = result?.outcome?.patch?.provenance ?? null;
      summary.outcome = outcomeKind;
      summary.provenance = provenance;
    } catch {
      summary.outcome = 'unreadable-json';
    }

    progress(
      'run',
      3,
      TOTAL,
      ran.code,
      Date.now() - t0,
      `${outcomeKind}  input=${runInputPath}  fixer=${FIXER_HREF}`,
    );
    if (ran.code !== 0) {
      process.exit(ran.code);
    }
  }

  // --- 4. prepare-pr -------------------------------------------------------
  {
    const t0 = Date.now();
    const runResult = JSON.parse(await readFile(runResultPath, 'utf8'));
    const envelope = {
      outcome: runResult.outcome,
      ticket: {
        key: ticket.key,
        ...(ticket.title !== undefined ? { title: ticket.title } : {}),
        ...(ticket.url !== undefined ? { url: ticket.url } : {}),
        ...(ticket.wcagSc !== undefined ? { wcagSc: ticket.wcagSc } : {}),
      },
    };
    await writeFile(outcomePath, `${JSON.stringify(envelope, null, 2)}\n`, 'utf8');
    summary.artifacts.preparePrOutcome = outcomePath;

    const r = await runCapture(process.execPath, [
      PREPARE_PR_BIN,
      '--outcome',
      outcomePath,
      '--repo',
      stagedRepoRoot,
      '--out',
      prPath,
    ]);
    if (r.stderr) process.stderr.write(r.stderr.endsWith('\n') ? r.stderr : `${r.stderr}\n`);
    if (r.stdout) process.stdout.write(r.stdout.endsWith('\n') ? r.stdout : `${r.stdout}\n`);
    progress('prepare-pr', 4, TOTAL, r.code, Date.now() - t0, prPath);
    if (r.code !== 0) {
      process.exit(r.code);
    }
    summary.artifacts.prMarkdown = prPath;
  }

  process.stdout.write('\n--- summary ---\n');
  process.stdout.write(`ticket:      ${summary.ticket}\n`);
  process.stdout.write(`key:         ${summary.key}\n`);
  process.stdout.write(`outcome:     ${summary.outcome}\n`);
  process.stdout.write(
    `provenance:  ${summary.provenance === null || summary.provenance === undefined ? '(not recorded)' : JSON.stringify(summary.provenance)}\n`,
  );
  process.stdout.write('artifacts:\n');
  for (const [name, path] of Object.entries(summary.artifacts)) {
    if (name === 'classification') {
      process.stdout.write(`  ${name}: ${JSON.stringify(path)}\n`);
    } else {
      process.stdout.write(`  ${name}: ${path}\n`);
    }
  }
  process.stdout.write('---------------\n');
  process.exit(0);
}

main().catch((err) => {
  process.stderr.write(`${err instanceof Error ? (err.stack ?? err.message) : String(err)}\n`);
  process.exit(1);
});
