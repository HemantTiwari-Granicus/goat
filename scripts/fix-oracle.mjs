#!/usr/bin/env node
/**
 * The bounded oracle the **fix seat itself** runs, from inside the target
 * worktree.
 *
 * ## The gap this closes
 *
 * North-star §5 says the fixer "reads the ticket, edits, **runs the verifier**,
 * reads the failures, iterates". Measured 2026-08-25: that inner loop did not
 * exist. The fix seat runs with `cwd` = the target worktree; the oracle
 * (`eval/mosaic/acceptance.mjs`) lives in the bot's repo, which the seat was
 * never given a path to. So across three rounds the seat never once saw a
 * verdict while it was working — every verdict reached it as text a human
 * pasted into the next round's prompt, after the round had ended.
 *
 * Round 2 is the proof. Handed a verdict saying the run proved nothing, the
 * seat left its component change **byte-identical** and changed the story
 * instead. A seat that could run this would have seen `fix: FAIL` on its own
 * branch in under two minutes, for $0.00.
 *
 * ## Why a wrapper and not "just call the harness"
 *
 * Three reasons, and the first is the one that matters.
 *
 * 1. **The cap.** The oracle takes 60–95 s per run and rebuilds both arms. An
 *    unbounded inner loop is a wall-clock and disk problem, not a token one.
 *    The budget lives in a counter file, so it survives the seat spawning a
 *    fresh process, and running out is a **refusal with a reason**, never a
 *    silent no-op. Batch one used four rounds, so four is the measured default.
 * 2. **The per-ticket constants.** Target repo, baseline ref and catalogue key
 *    do not change between attempts. Passing them each time is three chances
 *    per run for the seat to pass the wrong baseline and grade against the
 *    wrong tree.
 * 3. **The record.** Every run's transcript is written to the run directory,
 *    numbered. `docs/history/evidence/` is where a transcript belongs, and a
 *    verdict nobody kept is a verdict the next session does not have.
 *
 * ## Configuration comes from the environment, deliberately
 *
 * The harness sets these when it spawns the seat. The seat passes only what
 * genuinely varies per attempt — the story and its args.
 *
 *   WCAG_FIX_GOAT_REPO      absolute path to this repository
 *   WCAG_FIX_TARGET_REPO    absolute path to the target worktree being fixed
 *   WCAG_FIX_BASELINE_REF   the git ref the defect must reproduce on
 *   WCAG_FIX_KEY            the catalogue key the classifier accepted
 *   WCAG_FIX_SPEC_PATH      a compiled AssertionSpec. **Required for any key
 *                           that declares params** — see below
 *   WCAG_FIX_RUN_DIR        where transcripts and the counter are written
 *   WCAG_FIX_MAX_ORACLE_RUNS  the cap (default 4)
 *   WCAG_FIX_PORT           storybook port (default 10021)
 *
 * ## Why `--key` alone was not enough, measured on the first live run
 *
 * 2026-09-02, MOS-1914. The seat ran this wrapper exactly as instructed and got
 * back a **usage error**, not a verdict:
 *
 * > key `pattern:keyboard-focus-exposes-tooltip` requires param 'actions' ... it
 * > was not supplied. Gate 0 will not default it
 *
 * This wrapper passed `--key` and nothing else. `acceptance.mjs` accepts
 * `--key <key> | --spec <path>` and has no `--param` flag by design, so a key
 * declaring params cannot compile standalone through `--key`. **Every
 * `pattern:` key declares params** — this file's own header said so two
 * paragraphs above, and passed `--key` anyway.
 *
 * So the tool built to close "the seat cannot run the verifier that judges it"
 * could not reach a verdict for the class of keys it will mostly face. It cost
 * one run from the cap to say so.
 *
 * `WCAG_FIX_SPEC_PATH` takes precedence when set, and the caller has one to
 * give: the driver compiled a spec for its own baseline arm before the seat
 * ever started. Grading the seat against a different spec from the one the
 * baseline used would be two answers to one question.
 *
 * A missing one is a usage refusal at exit 2. None of them is inferred: a
 * guessed baseline ref grades a fix against the wrong tree and reports a
 * confident, wrong verdict.
 *
 * Usage:
 *   node scripts/fix-oracle.mjs --story <story id> [--args "<storybook args>"]
 *
 * Exit codes are the acceptance harness's own, passed through unchanged:
 *   0  baseline FAILed and the fix arm PASSed — the only success case
 *   3  baseline arm PASSed — vacuous
 *   4  baseline FAILed but the fix arm FAILs too
 *   5  either arm abstained, or a harness error
 *   6  teardown failed
 *   8  the fix arm PASSed its target but introduced a new accessibility
 *      violation outside the target subtree (a cross-arm regression) — not a
 *      PASS; the transcript names the new findings
 * plus this wrapper's own:
 *   2  usage error, or a required environment variable is missing
 *   7  the run cap for this round is spent (this wrapper reserves 7 for itself,
 *      which is why the harness's regression code is 8, not 7)
 */
import { spawnSync } from 'node:child_process';
import { appendFileSync, mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';

export const WRAPPER_EXIT = Object.freeze({
  USAGE: 2,
  CAP_SPENT: 7,
});

const USAGE = `Usage:
  node scripts/fix-oracle.mjs --story <story id> [--args "<storybook args>"]`;

class UsageError extends Error {}

export function parseArgs(argv) {
  const out = {};
  for (let i = 0; i < argv.length; i += 2) {
    const flag = argv[i];
    const value = argv[i + 1];
    if (value === undefined) throw new UsageError(`${flag} needs a value`);
    switch (flag) {
      case '--story': out.story = value; break;
      case '--args': out.args = value; break;
      default: throw new UsageError(`unknown flag ${flag} — this wrapper takes --story and --args only`);
    }
  }
  if (out.story === undefined || out.story.trim() === '') {
    throw new UsageError('--story is required. It is the storybook id the oracle loads.');
  }
  return out;
}

const REQUIRED_ENV = [
  'WCAG_FIX_GOAT_REPO',
  'WCAG_FIX_TARGET_REPO',
  'WCAG_FIX_BASELINE_REF',
  'WCAG_FIX_KEY',
  'WCAG_FIX_RUN_DIR',
];

/**
 * Read the configuration, refusing on any missing piece.
 *
 * Returns `{ ok: false, missing }` rather than throwing, so the caller reports
 * every missing variable at once instead of one per attempt.
 */
export function readConfig(env) {
  const missing = REQUIRED_ENV.filter((k) => {
    const v = env[k];
    return v === undefined || v.trim() === '';
  });
  if (missing.length > 0) return { ok: false, missing };

  const rawMax = env['WCAG_FIX_MAX_ORACLE_RUNS'];
  const maxRuns = rawMax === undefined || rawMax.trim() === '' ? 4 : Number(rawMax);
  if (!Number.isInteger(maxRuns) || maxRuns < 1) {
    return { ok: false, missing: [], badMax: rawMax };
  }
  const rawPort = env['WCAG_FIX_PORT'];
  const port = rawPort === undefined || rawPort.trim() === '' ? 10021 : Number(rawPort);
  if (!Number.isInteger(port) || port < 1) {
    return { ok: false, missing: [], badPort: rawPort };
  }

  const specPath = env['WCAG_FIX_SPEC_PATH'];
  const defaultArgs = env['WCAG_FIX_ARGS'];
  return {
    ok: true,
    goatRepo: env['WCAG_FIX_GOAT_REPO'],
    targetRepo: env['WCAG_FIX_TARGET_REPO'],
    baselineRef: env['WCAG_FIX_BASELINE_REF'],
    key: env['WCAG_FIX_KEY'],
    specPath: specPath === undefined || specPath.trim() === '' ? null : specPath.trim(),
    defaultArgs: defaultArgs === undefined || defaultArgs.trim() === '' ? null : defaultArgs,
    runDir: env['WCAG_FIX_RUN_DIR'],
    maxRuns,
    port,
  };
}

/** How many runs this round has already spent. A missing counter means zero spent. */
export function readSpent(runDir) {
  try {
    const n = Number(readFileSync(join(runDir, 'oracle-runs.count'), 'utf8').trim());
    return Number.isInteger(n) && n >= 0 ? n : 0;
  } catch {
    return 0;
  }
}

export function writeSpent(runDir, n) {
  writeFileSync(join(runDir, 'oracle-runs.count'), `${n}\n`);
}

export function main(argv, env = process.env, deps = {}) {
  const log = deps.log ?? ((m) => process.stderr.write(`${m}\n`));
  const run = deps.run ?? ((cmd, args, opts) => spawnSync(cmd, args, opts));

  let args;
  try {
    args = parseArgs(argv);
  } catch (e) {
    log(`${e.message}\n\n${USAGE}`);
    return WRAPPER_EXIT.USAGE;
  }

  const config = readConfig(env);
  if (!config.ok) {
    if (config.missing.length > 0) {
      log(
        `this wrapper is configured by the harness that spawned you, and ${config.missing.length} ` +
          `variable(s) are missing:\n${config.missing.map((k) => `  ${k}`).join('\n')}\n\n` +
          'Nothing is inferred from a missing one. A guessed baseline ref grades your fix against ' +
          'the wrong tree and reports a confident, wrong verdict.',
      );
    } else if (config.badMax !== undefined) {
      log(`WCAG_FIX_MAX_ORACLE_RUNS must be a positive integer, got ${JSON.stringify(config.badMax)}`);
    } else {
      log(`WCAG_FIX_PORT must be a positive integer, got ${JSON.stringify(config.badPort)}`);
    }
    return WRAPPER_EXIT.USAGE;
  }

  mkdirSync(config.runDir, { recursive: true });
  const spent = readSpent(config.runDir);
  if (spent >= config.maxRuns) {
    log(
      `oracle run cap spent: ${spent} of ${config.maxRuns} runs used this round.\n` +
        'This is a refusal, not a failure of your fix. Each run rebuilds both arms and takes 60-95 ' +
        'seconds, so the budget is real wall-clock.\n' +
        'Report what you have. If your last run did not pass, say so plainly in `summary` — an ' +
        'honest "not demonstrated" is a correct answer and a claimed pass you cannot show is not.',
    );
    return WRAPPER_EXIT.CAP_SPENT;
  }

  const attempt = spent + 1;
  // Written BEFORE the run, not after. A run that is killed mid-flight still
  // consumed its 60-95 seconds and its disk; not counting it would let a
  // repeatedly-timing-out loop spend the budget forever.
  writeSpent(config.runDir, attempt);

  const harness = join(config.goatRepo, 'eval', 'mosaic', 'acceptance.mjs');
  // `--spec` when the caller compiled one, `--key` otherwise. Never both:
  // `acceptance.mjs` takes one or the other, and a spec that disagrees with the
  // baseline's spec would grade the fix against a different question.
  const harnessArgs = [
    harness,
    '--target-repo', config.targetRepo,
    '--story', args.story,
    ...(config.specPath === null ? ['--key', config.key] : ['--spec', config.specPath]),
    '--baseline-ref', config.baselineRef,
    '--port', String(config.port),
  ];
  // The args the spec was compiled against, unless the seat named its own.
  //
  // Measured on the first successful live run (2026-09-02, MOS-1914): the seat
  // spent its first oracle run being refused for a URL mismatch. The driver had
  // compiled the spec WITH `--args`, so `substrate.harnessUrl` carried them; the
  // seat called this wrapper without `--args`, the computed URL had none, and
  // the harness correctly refused to grade a spec against a different page.
  //
  // The seat had no way to know. Nothing in its prompt said which args the spec
  // was built from, so it was asked to guess a value the harness already knew.
  const effectiveArgs =
    args.args !== undefined && args.args !== '' ? args.args : config.defaultArgs;
  if (effectiveArgs !== null && effectiveArgs !== undefined && effectiveArgs !== '') {
    harnessArgs.push('--args', effectiveArgs);
  }

  log(`oracle run ${attempt} of ${config.maxRuns} — story ${args.story}${effectiveArgs ? ` --args ${JSON.stringify(effectiveArgs)}` : ''}`);

  // A spawn that throws is reported as INCONCLUSIVE, never allowed to escape as
  // a stack trace. This tool is read by a model seat: a crash is the one output
  // shape it has no exit code for, and the fail-closed answer — "no verdict was
  // reached" — is the true one either way. `spawnSync` also returns
  // `status: null` for a child killed by a signal, which lands in the same arm.
  let result;
  try {
    result = run('node', harnessArgs, {
      cwd: config.goatRepo,
      encoding: 'utf8',
      maxBuffer: 64 * 1024 * 1024,
    });
  } catch (err) {
    result = { status: null, stdout: '', stderr: `oracle could not be spawned: ${err instanceof Error ? err.message : String(err)}\n` };
  }

  const transcript = `${result.stdout ?? ''}${result.stderr ?? ''}${result.error ? `spawn error: ${result.error.message}\n` : ''}`;
  const exitCode = result.status ?? 5;
  const file = join(config.runDir, `oracle-${String(attempt).padStart(2, '0')}.log`);
  writeFileSync(
    file,
    [
      `# oracle run ${attempt} of ${config.maxRuns}`,
      `story: ${args.story}`,
      `args: ${effectiveArgs ?? 'NONE'}`,
        `baseline-ref: ${config.baselineRef}`,
      config.specPath === null ? `key: ${config.key}` : `spec: ${config.specPath}`,
      `exit: ${exitCode}`,
      '',
      transcript,
    ].join('\n'),
  );
  appendFileSync(
    join(config.runDir, 'oracle-runs.jsonl'),
    `${JSON.stringify({ attempt, story: args.story, args: effectiveArgs ?? null, exit: exitCode, transcript: file })}\n`,
  );

  process.stdout.write(transcript);
  log('');
  log(`exit ${exitCode} — transcript written to ${file}`);
  if (exitCode === 0) {
    log('PASS: the defect reproduced on the baseline and does not reproduce on your fix.');
  } else {
    log(`${config.maxRuns - attempt} run(s) left this round.`);
  }
  return exitCode;
}

if (import.meta.url === `file://${process.argv[1]}`) {
  process.exit(main(process.argv.slice(2)));
}
